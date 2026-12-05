"""Campaign creation API. Run locally with python3 -m backend.app."""
import hashlib
import json
import logging
import os
import re
from http import HTTPStatus
from threading import Lock
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from uuid import UUID
from wsgiref.simple_server import make_server


from .lead_import import ApiError, handle_leads, read_body
from .group_embeddings import EmbeddingWorker, MODEL, REVISION
from .campaign_preparation import PreparationWorker
from .persona_candidates import handle_candidates


_worker = None
_preparation_worker = None
_worker_lock = Lock()


def wake_embeddings(campaign=None):
    global _worker, _preparation_worker
    if not os.environ.get("SUPABASE_URL") or not os.environ.get("SUPABASE_SECRET_KEY"):
        return
    with _worker_lock:
        if _worker is None:
            _worker = EmbeddingWorker(lambda name, args: database_request("POST", {}, args, "rpc/" + name))
        _worker.start(campaign)
        if _preparation_worker is None:
            _preparation_worker = PreparationWorker(
                lambda name, args: database_request("POST", {}, args, "rpc/" + name),
                lambda: bool(database_request("GET", {"select": "embedding_status", "limit": "1",
                             "embedding_status": "eq.ready", "embedding_model": "eq." + MODEL,
                             "embedding_model_revision": "eq." + REVISION}, path="synthetic-personas-vector")))
        _preparation_worker.start()


def read_creation(environ):
    if environ.get("CONTENT_TYPE", "").split(";")[0].strip() != "application/json":
        raise ApiError(415, "Send the campaign as JSON.")
    try:
        length = int(environ.get("CONTENT_LENGTH") or 0)
        if not 0 < length <= 4096:
            raise ApiError(413 if length > 4096 else 400, "Invalid request size.")
        body = json.loads(environ["wsgi.input"].read(length))
        if not isinstance(body, dict) or set(body) != {"campaign_id", "type", "daily_limit"}:
            raise ValueError
        campaign_id = UUID(body["campaign_id"])
        if campaign_id.version != 4 or str(campaign_id) != body["campaign_id"]:
            raise ValueError
        if body["type"] not in ("Email Sequence", "Automated Outreach"):
            raise ValueError
        if type(body["daily_limit"]) is not int or not 5 <= body["daily_limit"] <= 1000:
            raise ValueError
    except (ValueError, TypeError, AttributeError, UnicodeError):
        raise ApiError(400, "Invalid campaign ID, type, or daily limit.") from None
    return body


def database_request(method, params, row=None, path="campaigns"):
    url = os.environ.get("SUPABASE_URL", "").rstrip("/")
    key = os.environ.get("SUPABASE_SECRET_KEY")
    if not url or not key:
        raise ApiError(503, "Campaign storage is not configured.")
    headers = {"apikey": key, "Accept": "application/json"}
    data = None
    if row is not None:
        data = json.dumps(row).encode()
        headers["Content-Type"] = "application/json"
        if path == "campaigns":
            headers["Prefer"] = "resolution=ignore-duplicates,return=representation"
    request = Request(f"{url}/rest/v1/{path}?{urlencode(params)}",
                      data=data, method=method, headers=headers)
    try:
        with urlopen(request, timeout=60) as response:
            raw = response.read()
            return json.loads(raw) if raw else None
    except HTTPError as exc:
        if path.startswith("rpc/") and exc.code in (400, 404, 409, 422):
            try:
                detail = json.loads(exc.read())
            except ValueError:
                detail = {}
            if detail.get("code") == f"PT{exc.code}":
                raise ApiError(exc.code, detail["message"]) from None
        logging.warning("Campaign database returned HTTP %s", exc.code)
    except (URLError, TimeoutError, OSError, ValueError):
        logging.warning("Campaign database unavailable")
    raise ApiError(503, "Could not confirm the save. Please retry.")


def guest_owner(environ):
    token = re.fullmatch(r"Bearer ([0-9a-f]{64})", environ.get("HTTP_AUTHORIZATION", ""))
    if not token:
        raise ApiError(401, "A browser guest session is required.")
    # The public user ID cannot be used as the guest's bearer credential.
    return str(UUID(bytes=hashlib.sha256(bytes.fromhex(token[1])).digest()[:16], version=4))


def create_campaign(environ):
    user_id = guest_owner(environ)
    body = read_creation(environ)
    row = dict(body, user_id=user_id,
               tags=["Automated", "Outbound"] if body["type"] == "Automated Outreach" else ["Outbound"])
    created = database_request("POST", {"on_conflict": "campaign_id"}, row)
    if created:
        return 201, created[0]
    existing = database_request("GET", {"campaign_id": "eq." + body["campaign_id"],
                                        "user_id": "eq." + user_id, "limit": "1"})
    if existing and all(existing[0][key] == body[key] for key in ("type", "daily_limit")):
        return 200, existing[0]
    raise ApiError(409, "Campaign ID already used for a different creation request.")


def save_email_draft(environ, campaign_id):
    owner = guest_owner(environ)
    fields = {"step_id", "variant_id", "subject_line", "email_body"}
    try:
        draft = json.loads(read_body(environ, "application/json"))
        if not isinstance(draft, dict) or set(draft) != fields:
            raise ValueError
        if any(not isinstance(value, str) or "\x00" in value for value in draft.values()):
            raise ValueError
        if not all(0 < len(draft[key]) <= 128 for key in ("step_id", "variant_id")):
            raise ValueError
    except (ValueError, UnicodeError):
        raise ApiError(400, "Invalid email draft.") from None
    receipt = database_request("POST", {}, {
        "p_campaign": campaign_id, "p_owner": owner, "p_step": draft["step_id"],
        "p_variant": draft["variant_id"], "p_subject": draft["subject_line"],
        "p_body": draft["email_body"],
    }, "rpc/save_email_draft")
    expected = {"campaign_id": campaign_id, "step_id": draft["step_id"], "variant_id": draft["variant_id"]}
    if (not isinstance(receipt, dict) or not receipt.get("updated_at")
            or any(receipt.get(key) != value for key, value in expected.items())):
        raise ApiError(503, "Could not confirm the draft save. Please retry.")
    return 200, receipt


def application(environ, start_response):
    retry_after = None
    try:
        # WSGI servers may fork after importing this module. Start inside the serving process.
        if _worker is None:
            wake_embeddings()
        path = environ["PATH_INFO"]
        allowed = "POST"
        match = re.fullmatch(r"/api/campaigns/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})/(leads|email-sequence|audience-groups|group-embeddings|chunk-selection|persona-selection|preparation|pilot-target|pilot-retry)", path)
        candidates = re.fullmatch(r"/api/campaigns/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})/persona-candidates", path)
        if candidates:
            allowed = "GET, POST"
            if environ["REQUEST_METHOD"] not in ("GET", "POST"):
                raise ApiError(405, "Use GET to preview candidates or POST to send them to Groq.")
            status, result = handle_candidates(environ, candidates[1], guest_owner(environ),
                lambda name, args: database_request("POST", {}, args, "rpc/" + name))
        elif match and match[2] == "pilot-retry":
            if environ["REQUEST_METHOD"] != "POST":
                raise ApiError(405, "Use POST to retry a failed pilot.")
            owner = guest_owner(environ)
            try:
                body = json.loads(read_body(environ, "application/json"))
                if not isinstance(body, dict) or set(body) != {"simulation_id"}:
                    raise ValueError
                previous = str(UUID(str(body["simulation_id"])))
            except (ValueError, UnicodeError):
                raise ApiError(400, "Invalid previous simulation ID.") from None
            if not os.getenv("GROQ_API_KEY", "").strip():
                raise ApiError(503, "Restart the backend and enter your Groq API key at the hidden prompt.")
            simulation_id = database_request("POST", {}, {"p_campaign": match[1], "p_owner": owner,
                                             "p_previous": previous}, "rpc/retry_pilot_access")
            status, result = 200, {"simulation_id": simulation_id}
        elif match and match[2] == "pilot-target":
            allowed = "PUT"
            if environ["REQUEST_METHOD"] != "PUT":
                raise ApiError(405, "Use PUT to set the active first email.")
            owner = guest_owner(environ)
            try:
                target = json.loads(read_body(environ, "application/json"))
                if not isinstance(target, dict) or set(target) != {"step_id", "variant_id"} or not all(
                        isinstance(v, str) and 0 < len(v) <= 128 and "\x00" not in v for v in target.values()):
                    raise ValueError
            except (ValueError, UnicodeError):
                raise ApiError(400, "Invalid email step or variant.") from None
            database_request("POST", {}, {"p_campaign": match[1], "p_owner": owner, "p_step": target["step_id"],
                             "p_variant": target["variant_id"]}, "rpc/set_pilot_target")
            status, result = 200, {"saved": True}
        elif match and match[2] == "preparation":
            allowed = "GET, POST"
            if environ["REQUEST_METHOD"] not in ("GET", "POST"):
                raise ApiError(405, "Use GET or POST for preparation status.")
            status, result = 200, database_request("POST", {}, {"p_campaign": match[1],
                "p_owner": guest_owner(environ), "p_start": environ["REQUEST_METHOD"] == "POST"},
                "rpc/campaign_preparation_status")
            if result.get("state") == "ready":
                result = database_request("POST", {}, {"p_campaign": match[1], "p_owner": guest_owner(environ)},
                                          "rpc/email_pilot_report")
        elif match and match[2] == "email-sequence":
            allowed = "PUT"
            if environ["REQUEST_METHOD"] != "PUT":
                raise ApiError(405, "Use PUT to save an email draft.")
            status, result = save_email_draft(environ, match[1])
        elif match and match[2] == "group-embeddings":
            allowed = "GET, POST"
            if environ["REQUEST_METHOD"] not in ("GET", "POST"):
                raise ApiError(405, "Use GET for status or POST to retry failed embeddings.")
            retry = environ["REQUEST_METHOD"] == "POST"
            result = database_request("POST", {}, {"p_campaign": match[1], "p_owner": guest_owner(environ),
                "p_retry": retry}, "rpc/campaign_embedding_status")
            if retry:
                wake_embeddings(match[1])
            status = 200
        elif match and match[2] in ("audience-groups", "chunk-selection", "persona-selection"):
            grouping_only = match[2] == "audience-groups"
            allowed = "GET" if grouping_only else "POST"
            if environ["REQUEST_METHOD"] != allowed:
                raise ApiError(405, f"Use {allowed} for this action.")
            result = database_request("POST", {}, {
                "p_campaign": match[1], "p_owner": guest_owner(environ),
            }, "rpc/group_campaign_audience")
            if not isinstance(result, dict) or not isinstance(result.get("groups"), list) or type(result.get("total_rows")) is not int:
                raise ApiError(503, "Could not load the audience groups. Please retry.")
            if not grouping_only:
                raise ApiError(410, "Lead grouping is complete. Persona selection has been removed.")
            status = 200
        elif match:
            allowed = "GET, POST, PATCH"
            status, result = handle_leads(environ, match[1], guest_owner(environ),
                lambda name, params: database_request("POST", {}, params, "rpc/" + name))
            if environ["REQUEST_METHOD"] in ("POST", "PATCH"):
                wake_embeddings(match[1])
        elif path == "/api/campaigns":
            if environ["REQUEST_METHOD"] != "POST":
                raise ApiError(405, "Use POST to create a campaign.")
            status, result = create_campaign(environ)
        else:
            raise ApiError(404, "Unknown route.")
    except ApiError as exc:
        retry_after = getattr(exc, "retry_after", None)
        status, result = exc.status, {"error": str(exc)}
    data = json.dumps(result).encode()
    headers = [("Content-Type", "application/json"), ("Cache-Control", "no-store"),
               ("Content-Length", str(len(data)))]
    if retry_after is not None:
        headers.append(("Retry-After", str(retry_after)))
    if status == 405:
        headers.append(("Allow", allowed))
    start_response(f"{status} {HTTPStatus(status).phrase}", headers)
    return [data]


if __name__ == "__main__":
    with make_server("127.0.0.1", 8000, application) as server:
        wake_embeddings()
        server.serve_forever()
