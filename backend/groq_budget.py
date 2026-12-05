"""Budget the local server's Groq calls in a rolling one-minute window."""
import math
import re
from collections import deque
from functools import lru_cache
from threading import Lock
from time import monotonic

from .lead_import import ApiError

TOKENS_PER_MINUTE = 8000
COMPLETION_TOKENS = 1024
FRAMING_ALLOWANCE = 512
GPT_OSS = {"openai/gpt-oss-20b", "openai/gpt-oss-120b"}


@lru_cache(maxsize=1)
def harmony_encoding():
    try:
        import tiktoken
        return tiktoken.get_encoding("o200k_harmony")
    except (ImportError, OSError, ValueError):
        return None


def request_tokens(model, parts):
    encoding = harmony_encoding() if model in GPT_OSS else None
    # UTF-8 byte length is a conservative fallback for the supported byte-based tokenizers.
    size = sum(len(encoding.encode_ordinary(s)) if encoding else len(s.encode("utf-8")) for s in parts)
    return size + FRAMING_ALLOWANCE + COMPLETION_TOKENS


class QuotaWait(ApiError):
    def __init__(self, seconds):
        self.retry_after = max(1, math.ceil(seconds))
        super().__init__(429, f"Groq token budget is busy. Retry in {self.retry_after} seconds.")


def duration(value):
    # Groq supplies reset intervals such as 7.66s or 2m59.56s.
    if not re.fullmatch(r"(?:\d+(?:\.\d+)?(?:ms|s|m|h))+", value or ""):
        return 0
    unit = {"ms": .001, "s": 1, "m": 60, "h": 3600}
    return sum(float(n) * unit[u] for n, u in re.findall(r"(\d+(?:\.\d+)?)(ms|s|m|h)", value))


class MinuteBudget:
    def __init__(self):
        self.lock = Lock()
        self.charges = deque()
        self.remaining = 0
        self.reset_at = 0
        self.retry_at = 0

    def reserve(self, amount):
        if amount > TOKENS_PER_MINUTE:
            raise ApiError(413, f"This group and its full shortlist need an estimated {amount:,} tokens "
                           f"including the reply allowance. The limit is {TOKENS_PER_MINUTE:,}.")
        with self.lock:
            now = monotonic()
            if self.retry_at > now:
                raise QuotaWait(self.retry_at - now)
            while self.charges and self.charges[0][0] <= now:
                self.charges.popleft()
            excess = sum(cost for _, cost in self.charges) + amount - TOKENS_PER_MINUTE
            if excess > 0:
                for expires, cost in self.charges:
                    excess -= cost
                    if excess <= 0:
                        raise QuotaWait(expires - now)
            if self.reset_at > now:
                if self.remaining < amount:
                    raise QuotaWait(self.reset_at - now)
                self.remaining -= amount
            self.charges.append((now + 60, amount))

    def observe(self, headers):
        remaining = headers.get("x-ratelimit-remaining-tokens", "")
        reset = duration(headers.get("x-ratelimit-reset-tokens"))
        if remaining.isdigit() and reset:
            with self.lock:
                self.remaining = int(remaining)
                self.reset_at = monotonic() + reset

    def throttled(self, headers):
        value = headers.get("Retry-After", "")
        seconds = float(value) if re.fullmatch(r"\d{1,8}(?:\.\d+)?", value) else 60
        with self.lock:
            self.retry_at = max(self.retry_at, monotonic() + seconds)
        return QuotaWait(seconds)
