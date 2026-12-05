"""Run at most one provider completion per durable pilot interview slot."""
import json
import logging
import os
import re
import select
import subprocess
from html.parser import HTMLParser
from pathlib import Path
from tempfile import TemporaryDirectory
from time import sleep
from urllib.error import HTTPError
from urllib.request import HTTPRedirectHandler, Request, build_opener

from .groq_budget import COMPLETION_TOKENS, GPT_OSS, QuotaWait, request_tokens
from .lead_import import ApiError
from .persona_candidates import BUDGET, DEFAULT_MODEL, GROQ_URL, GROQ_USER_AGENT, compact

ROOT = Path(__file__).resolve().parents[1]
TRAITS = ("current_title", "job_function", "seniority", "industry", "company_size_band", "country",
          "day_to_day_work", "current_professional_priorities", "decision_scope", "communication_habits",
          "communication_directness_preference", "openness_to_unsolicited_contact", "evidence_threshold")
TOKENS = re.compile(r"{{\s*([^{}]*?)\s*}}")


class EmailText(HTMLParser):
    def __init__(self):
        super().__init__()
        self.parts = []
        self.href = None
        self.hidden = 0

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style"):
            self.hidden += 1
        elif not self.hidden:
            if tag in ("p", "div", "br", "li"):
                self.parts.append("\n")
            if tag == "a":
                self.href = dict(attrs).get("href")

    def handle_endtag(self, tag):
        if tag in ("script", "style"):
            self.hidden = max(0, self.hidden-1)
        elif not self.hidden and tag == "a" and self.href:
            self.parts.append(" (" + self.href + ")")
            self.href = None

    def handle_data(self, data):
        if not self.hidden:
            self.parts.append(data)


def interview_input(job, model):
    profile = job["profile"]
    name = (profile.get("full_name") or profile.get("display_name") or "").strip().split(maxsplit=1)
    fields = {"firstName": name[0] if name else None, "lastName": name[1] if len(name)>1 else None,
              "companyName": profile.get("company_name") or profile.get("current_company"),
              "jobTitle": profile.get("current_title"), "location": profile.get("country") or profile.get("region")}

    def replace(match):
        value = fields.get(match[1])
        if not value or not str(value).strip():
            raise ValueError("A personalization field is unavailable.")
        return str(value)

    body = job["body"]
    if re.search(r"<(?:html|body|p|div|span|br|a|ul|li|strong|em|b|i|table|h[1-6])\b[^>]*>", body, re.I):
        parser = EmailText()
        parser.feed(body)
        parser.close()
        body = "".join(parser.parts).strip()
    if not body.strip():
        raise ValueError("The draft contains no visible email body.")
    return {"model": model, "subject": TOKENS.sub(replace, job["subject"]), "body": TOKENS.sub(replace, body),
            "traits": {key: profile[key] for key in TRAITS if profile.get(key)}}


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


class GroqRejected(ValueError):
    def __init__(self, error):
        # Retain provider identifiers. Error prose and HTML can echo the submitted email.
        message = f"Groq returned HTTP {error.code}."
        self.request_id = None
        headers = error.headers or {}
        try:
            raw = error.read(8192).decode("utf-8", errors="replace").strip()
        except OSError:
            raw = ""
        try:
            payload = json.loads(raw)
        except ValueError:
            payload = {}
        if not isinstance(payload, dict):
            payload = {}
        detail = payload.get("error")
        detail = detail if isinstance(detail, dict) else {}
        code = detail.get("code") or detail.get("type") or ""
        if isinstance(code, str) and re.fullmatch(r"[a-z][a-z0-9_]{0,60}", code) and not code.startswith(("gsk_", "sb_")):
            message += f" Code: {code}."
        elif re.fullmatch(r"error code: [0-9]{3,5}", raw, re.I):
            message += f" Edge code: {raw.split()[-1]}."
        for token in (headers.get("x-request-id"), headers.get("x-groq-request-id"),
                      payload.get("request_id"), detail.get("request_id")):
            if isinstance(token, str) and re.fullmatch(r"(?:req_[a-zA-Z0-9_-]{1,80}|[a-fA-F0-9-]{16,64})", token):
                self.request_id = token
                message += f" Request ID: {token}."
                break
        super().__init__(message)


def groq_completion(model, messages, key):
    body = {"model": model, "messages": messages, "max_completion_tokens": COMPLETION_TOKENS}
    if model in GPT_OSS:
        body["reasoning_effort"] = "low"
    request = Request(GROQ_URL, data=compact(body).encode(), headers={
        "Authorization": "Bearer " + key, "Content-Type": "application/json", "User-Agent": GROQ_USER_AGENT})
    try:
        with build_opener(NoRedirect()).open(request, timeout=60) as response:
            BUDGET.observe(response.headers)
            result = json.load(response)
    except HTTPError as exc:
        if exc.code == 429:
            BUDGET.throttled(exc.headers)
        raise GroqRejected(exc) from None
    choice = result["choices"][0]
    if choice.get("finish_reason") != "stop" or not isinstance(choice["message"].get("content"), str):
        raise ValueError("Groq returned an incomplete interview.")
    return result


def edsl_exchange(python, task, complete):
    # EDSL runs locally; the child receives neither the provider key nor the database credentials.
    env = {k: os.environ[k] for k in ("HOME","PATH","LANG","TMPDIR","SYSTEMROOT","SSL_CERT_FILE") if k in os.environ}
    env.update(GROQ_API_KEY="parent-transport", EXPECTED_PARROT_URL="https://localhost:9",
               EDSL_FETCH_TOKEN_PRICES="False", PYTHON_DOTENV_DISABLED="1")
    with TemporaryDirectory(prefix="edsl-interview-") as directory:
        process = subprocess.Popen([str(python), str(ROOT / "backend/edsl_interview.py")],
                                   stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                   text=True, encoding="utf-8", cwd=directory, env=env)

        def write(value):
            process.stdin.write(compact(value) + "\n")
            process.stdin.flush()

        def read():
            if not select.select([process.stdout], [], [], 90)[0]:
                raise ValueError("EDSL interview timed out.")
            line = process.stdout.readline()
            if not line:
                raise ValueError("EDSL worker could not complete the interview.")
            return json.loads(line)

        try:
            write(task)
            messages = read()["messages"]
            write(complete(messages))
            return read()["answer"]
        finally:
            if process.poll() is None:
                process.kill()
            process.wait()
            process.stdin.close()
            process.stdout.close()


def process_interview(job, rpc, exchange=edsl_exchange, provider=groq_completion):
    claim = {"p_simulation": job["simulation_id"], "p_persona": job["persona_id"], "p_claim": job["claim_id"]}
    python = Path(os.getenv("EDSL_PYTHON") or ROOT / ".venv-edsl/bin/python").absolute()
    model = os.getenv("GROQ_MODEL") or DEFAULT_MODEL
    key = os.getenv("GROQ_API_KEY", "").strip()
    dispatched = False
    request_id = None

    def finish(status, **kwargs):
        return rpc("finish_pilot_interview", {**claim, "p_status": status, **kwargs})

    if not key or not python.is_file():
        return finish("queued", p_error="key" if not key else "runtime", p_delay=30)
    try:
        task = interview_input(job, model)

        def complete(messages):
            nonlocal dispatched, request_id
            if dispatched:
                raise ValueError("Interview already dispatched.")
            BUDGET.reserve(request_tokens(model, [m["content"] for m in messages]))
            if not rpc("dispatch_labelled_pilot_interview", {**claim, "p_model": model, "p_subject": task["subject"],
                                                    "p_body": task["body"]}):
                raise ValueError("Interview claim expired.")
            dispatched = True
            result = provider(model, messages, key)
            request_id = result.get("id")
            return result

        answer = exchange(python, task, complete)
        if not dispatched or not isinstance(answer,str) or not answer.strip():
            raise ValueError("Invalid interview result.")
        answer = answer.strip()
        if answer == "NO_REPLY":
            status, reply, intent = "no_reply", None, None
        else:
            label, _, reply = answer.partition("\n")
            reply = reply.strip()
            if label.strip() not in ("POSITIVE", "NEGATIVE") or not reply or reply == "NO_REPLY":
                raise ValueError("The interview did not provide a labelled email reply.")
            status, intent = "replied", label.strip().lower()
    except GroqRejected as exc:
        logging.warning("EDSL interview rejected: %s", exc)
        return finish("failed", p_error=str(exc), p_request_id=exc.request_id)
    except QuotaWait as exc:
        if not dispatched:
            return finish("queued", p_error="quota", p_delay=exc.retry_after)
        return finish("failed", p_error="Provider quota exhausted after dispatch.")
    except (ApiError, OSError, KeyError, IndexError, TypeError, ValueError) as exc:
        logging.warning("EDSL interview failed (%s, dispatched=%s)", type(exc).__name__, dispatched)
        reason = str(exc) if type(exc) is ValueError else "Could not complete the interview."
        return finish("failed", p_error=reason[:240], p_request_id=request_id)

    # Reconfirm only the database write if it times out. Never repeat inference.
    for attempt in range(3):
        try:
            if status == "replied":
                return rpc("save_pilot_reply", {**claim, "p_reply": reply, "p_reply_intent": intent,
                                                "p_request_id": request_id})
            return finish(status, p_reply=reply, p_request_id=request_id)
        except ApiError:
            if attempt == 2:
                raise
            sleep(1 << attempt)
