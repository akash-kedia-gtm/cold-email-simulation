"""Translate Groq quota responses without exposing the upstream response body."""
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


def groq_limit_error(response):
    try:
        body = json.loads(response.read(16384))
        detail = body["error"]["message"]
        if not isinstance(detail, str):
            detail = ""
    except (ValueError, TypeError, KeyError, OSError):
        detail = ""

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
