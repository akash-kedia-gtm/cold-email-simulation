"""Campaign creation API. Run locally with python3 -m backend.app."""
import hashlib
import json
import logging
import os
import re
from http import HTTPStatus
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from uuid import UUID
from wsgiref.simple_server import make_server


from .lead_import import ApiError, handle_leads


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


def application(environ, start_response):
    try:
        path = environ["PATH_INFO"]
        match = re.fullmatch(r"/api/campaigns/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})/leads", path)
        if match:
            status, result = handle_leads(environ, match[1], guest_owner(environ),
                lambda name, params: database_request("POST", {}, params, "rpc/" + name))
        elif path == "/api/campaigns":
            if environ["REQUEST_METHOD"] != "POST":
                raise ApiError(405, "Use POST to create a campaign.")
            status, result = create_campaign(environ)
        else:
            raise ApiError(404, "Unknown route.")
    except ApiError as exc:
        status, result = exc.status, {"error": str(exc)}
    data = json.dumps(result).encode()
    headers = [("Content-Type", "application/json"), ("Cache-Control", "no-store"),
               ("Content-Length", str(len(data)))]
    if status == 405:
        headers.append(("Allow", "GET, POST, PATCH" if match else "POST"))
    start_response(f"{status} {HTTPStatus(status).phrase}", headers)
    return [data]


if __name__ == "__main__":
    with make_server("127.0.0.1", 8000, application) as server:
        server.serve_forever()
