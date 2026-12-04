"""Translate Groq request and quota errors without echoing uploaded or generated content."""
import json
import math
import re
import time
from email.utils import parsedate_to_datetime

from .lead_import import ApiError


class RequestTooLarge(Exception):
    """A single request exceeds the model or tier's token budget."""


class GroqRateLimit(ApiError):
    def __init__(self, quota, retry_after):
        super().__init__(429, f"Groq reached its {quota} limit.")
        self.retry_after = retry_after


def retry_seconds(header):
    if not header:
        return None
    try:
        seconds = float(header)
    except ValueError:
        try:
            seconds = parsedate_to_datetime(header).timestamp() - time.time()
        except (ValueError, TypeError, OverflowError, OSError):
            return None
    return max(1, math.ceil(seconds)) if math.isfinite(seconds) else None


def provider_error(response):
    try:
        body = json.loads(response.read(1024 * 1024))
        error = body["error"]
        return error if isinstance(error, dict) else {}
    except (ValueError, TypeError, KeyError, OSError):
        return {}


def groq_bad_request(response, stage):
    error = provider_error(response)
    code = error.get("code")
    message = str(error.get("message") or "").lower()
    if code == "context_length_exceeded" or "context length" in message or "context window" in message:
        reason = "The request exceeds the model's context window."
    elif "max completion tokens" in message or "max_completion_tokens" in message or "output token limit" in message:
        reason = "Groq reported a completion-token limit."
    elif code in ("json_validate_failed", "structured_generation_failed") or "failed to generate json" in message:
        reason = "Groq could not generate an answer in the requested JSON format."
    elif "schema" in message or error.get("param") == "response_format":
        reason = "Groq rejected the requested response format or schema."
    elif code in ("model_decommissioned", "model_not_found") or error.get("param") == "model":
        reason = "Check GROQ_MODEL and the model's availability for your Groq project."
    else:
        reason = "Groq did not identify a recognized cause."

    details = []
    for label, value in (("code", code), ("type", error.get("type")), ("parameter", error.get("param"))):
        if (isinstance(value, str) and re.fullmatch(r"[a-z][a-z0-9_.\[\]-]{0,63}", value)
                and not value.startswith("gsk_")):
            details.append(f"{label}={value}")
    request_id = (response.headers or {}).get("x-request-id")
    if isinstance(request_id, str) and re.fullmatch(r"req_[A-Za-z0-9_-]{1,96}", request_id):
        details.append(f"request_id={request_id}")
    metadata = " (" + ", ".join(details) + ")" if details else ""
    return ApiError(502, f"Groq rejected {stage} (HTTP 400). {reason}{metadata}")


def groq_limit_error(response):
    detail = str(provider_error(response).get("message") or "")

    # Waiting cannot help if the request alone is over the total budget.
    numbers = re.search(r'\bLimit\s+(\d[\d,]{0,20})\b.*?\bRequested\s+(\d[\d,]{0,20})\b', detail, re.I)
    if response.code == 413 or "request too large" in detail.lower() or (numbers and
            int(numbers[2].replace(",", "")) > int(numbers[1].replace(",", ""))):
        if numbers:
            return RequestTooLarge(f"Groq reported a limit of {numbers[1]} and a requested amount of {numbers[2]}.")
        return RequestTooLarge()

    quota = "rate"
    for code, name in (("ITPM", "input tokens per minute"), ("OTPM", "output tokens per minute"),
                       ("TPM", "tokens per minute"), ("TPD", "tokens per day"),
                       ("RPM", "requests per minute"), ("RPD", "requests per day")):
        if re.search(r"\b" + code + r"\b", detail, re.I) or name in detail.lower():
            quota = name
            break
    delay = retry_seconds((response.headers or {}).get("Retry-After"))
    # Groq sometimes includes a more precise duration in the message.
    match = re.search(r"try again in\s+((?:\d+(?:\.\d+)?\s*(?:ms|[dhms])\s*)+)", detail, re.I)
    if match:
        units = {"d": 86400, "h": 3600, "m": 60, "s": 1, "ms": 0.001}
        parts = re.findall(r"(\d+(?:\.\d+)?)\s*(ms|[dhms])", match[1].lower())
        seconds = sum(float(value) * units[unit] for value, unit in parts)
        if math.isfinite(seconds):
            delay = max(delay or 1, math.ceil(seconds))
    return GroqRateLimit(quota, delay)
