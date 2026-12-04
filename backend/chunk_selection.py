"""Select candidate persona chunks for one page of campaign audience groups."""
import hashlib
import json
import os
from functools import lru_cache
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from .groq_limits import RequestTooLarge, groq_limit_error
from .lead_import import ApiError

ROOT = Path(__file__).resolve().parents[1]
MODEL = "openai/gpt-oss-20b"
PAGE_SIZE = 6
STRING = {"type": "string"}
INTEGER = {"type": "integer"}


def record(**fields):
    return {"type": "object", "properties": fields, "required": list(fields),
            "additionalProperties": False}


def array(item):
    return {"type": "array", "items": item}


MATCH = record(chunk_id=STRING, fit={"type": "string", "enum": ["direct", "proxy"]}, reason=STRING)
GROUP = record(group_index=INTEGER, lead_count=INTEGER, matches=array(MATCH), note=STRING)
FORMAT = {"type": "json_schema", "json_schema": {"name": "chunk_selection", "strict": True,
          "schema": record(groups=array(GROUP), requested_chunk_ids=array(STRING))}}


def compact(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def prompt_directory(legacy):
    directory = ROOT / "backend/prompts"
    return directory / "legacy" if legacy else directory


@lru_cache(maxsize=2)
def catalogue(legacy=False):
    prompt = (prompt_directory(legacy) / "select_persona_chunks.md").read_text(encoding="utf-8")
    index = json.loads((ROOT / "data/synthetic_personas/index.json").read_text(encoding="utf-8"))
    chunks = index["chunks"]
    by_id = {c["chunk_id"]: c for c in chunks}
    if len(by_id) != len(chunks) or len(chunks) != index["chunk_count"] or not chunks:
        raise ValueError("Invalid chunk directory")
    # The summaries already cover country, industry, department, level and example titles.
    # Retain every other recorded title and share recurring employer-size lists across rows.
    sizes = []
    entries = []
    for c in chunks:
        bands = c["company_size_bands"]
        if bands not in sizes:
            sizes.append(bands)
        other_titles = [t for t in c["job_titles"] if t not in c["summary"]]
        entries.append([c["chunk_id"], c["summary"], other_titles, sizes.index(bands),
                        c["company_count"], c["persona_count"]])
    directory = {"index_id": index["index_id"], "company_size_band_sets": sizes,
                 "columns": ["chunk_id", "summary", "additional_job_titles", "size_band_set_index",
                             "company_count", "persona_count"], "chunks": entries}
    version = hashlib.sha256((prompt + compact(directory)).encode()).hexdigest()
    return prompt, directory, by_id, version


class TruncatedAnswer(Exception):
    """The completion budget was exhausted."""


def lead_group_prompt(prompt, group):
    if "job_title" in group:
        return prompt + ("\n\nThese lead groups also distinguish job_title, the uploaded job title. "
                         "Read it alongside role, the uploaded department or function, when present.")
    return prompt


def ask_groq(prompt, directory, groups, model, key, output_budget):
    prompt = lead_group_prompt(prompt, groups[0])
    return groq_completion(prompt, {"chunk_index": directory, "groups": groups}, FORMAT, model, key, output_budget)


def groq_completion(prompt, inputs, response_format, model, key, output_budget):
    payload = {"model": model, "messages": [
        {"role": "system", "content": prompt},
        {"role": "user", "content": compact(inputs)}],
        "response_format": response_format, "max_completion_tokens": output_budget}
    request = Request("https://api.groq.com/openai/v1/chat/completions",
                      data=compact(payload).encode(), headers={"Content-Type": "application/json",
                      "Authorization": "Bearer " + key, "User-Agent": "cold-email-simulation/1"})
    try:
        with urlopen(request, timeout=90) as response:
            choice = json.load(response)["choices"][0]
        if choice.get("finish_reason") == "length":
            raise TruncatedAnswer
        if choice.get("finish_reason") != "stop":
            raise ValueError("Incomplete selection")
        return json.loads(choice["message"]["content"])
    except HTTPError as exc:
        if exc.code in (401, 403):
            raise ApiError(503, "Groq denied access. Check the server’s Groq API key and model permissions.") from None
        if exc.code == 429:
            raise groq_limit_error(exc) from None
        if exc.code == 413:
            raise RequestTooLarge from None
        if exc.code == 404:
            raise ApiError(503, "The configured Groq model is unavailable. Check GROQ_MODEL.") from None
        raise ApiError(502, f"Groq could not complete the selection (HTTP {exc.code}).") from None
    except (TimeoutError, URLError, OSError):
        raise ApiError(503, "Could not reach Groq. Please retry.") from None
    except (ValueError, TypeError, IndexError, KeyError):
        raise ApiError(502, "Groq returned an incomplete selection. Please retry.") from None


def validate(result, groups, by_id):
    try:
        records = result["groups"]
        if not isinstance(records, list) or len(records) != len(groups):
            raise ValueError
        ids = {}
        for i, (row, source) in enumerate(zip(records, groups)):
            if (type(row["group_index"]) is not int or row["group_index"] != i
                    or type(row["lead_count"]) is not int or row["lead_count"] != source["rows"]
                    or not isinstance(row["matches"], list) or not isinstance(row["note"], str)):
                raise ValueError
            seen = set()
            for match in row["matches"]:
                cid = match["chunk_id"]
                if (cid not in by_id or cid in seen or match["fit"] not in ("direct", "proxy")
                        or not isinstance(match["reason"], str) or not match["reason"].strip()):
                    raise ValueError
                seen.add(cid)
                ids[cid] = None
            if not seen and not row["note"].strip():
                raise ValueError
        if result["requested_chunk_ids"] != list(ids):
            raise ValueError
    except (ValueError, KeyError, TypeError):
        raise ApiError(502, "Groq returned inconsistent group or chunk references. Please retry.") from None
    return records, list(ids)


def select_page(audience, offset, previous_snapshot):
    groups = audience["groups"]
    try:
        prompt, directory, by_id, version = catalogue(legacy=bool(groups and "department" not in groups[0]))
    except (OSError, ValueError, KeyError, TypeError):
        raise ApiError(503, "The persona chunk index could not be loaded.") from None
    model = os.environ.get("GROQ_MODEL") or MODEL
    snapshot = hashlib.sha256(compact([version, model, groups]).encode()).hexdigest()
    if previous_snapshot and previous_snapshot != snapshot:
        raise ApiError(409, "The lead groups or chunk index changed. Start the selection again.")
    if offset > len(groups) or (offset and not previous_snapshot):
        raise ApiError(400, "Invalid selection page.")
    size = min(PAGE_SIZE, len(groups) - offset)
    records, ids = [], []
    if size:
        key = os.environ.get("GROQ_API_KEY", "").strip()
        if not key:
            raise ApiError(503, "Set GROQ_API_KEY on the Python server or restart npm run dev:local to enter it.")
        budget = 1536
        slim = False
        while True:
            batch = groups[offset:offset + size]
            try:
                result = ask_groq(prompt, directory, batch, model, key, budget)
            except RequestTooLarge:
                if not slim:
                    # All 52 summaries still carry representative titles. Drop only the
                    # extra title list when an account cannot accept the larger request.
                    slim = True
                    directory = dict(directory, columns=directory["columns"][:2] + directory["columns"][3:],
                                     chunks=[r[:2] + r[3:] for r in directory["chunks"]])
                    budget = 1024
                    continue
                if size > 1:
                    size = max(1, size // 2)
                    continue
                raise ApiError(413, "This group and index exceed the Groq account’s token allowance. Check the model limits and uploaded field lengths.") from None
            except TruncatedAnswer:
                if size > 1:
                    size = max(1, size // 2)
                    continue
                if budget < 8192:
                    budget = min(8192, budget * 2)
                    continue
                raise ApiError(502, "Groq could not finish a selection for one group. Please retry.") from None
            records, ids = validate(result, batch, by_id)
            break
        for row in records:
            row["group_index"] += offset
            row["source"] = groups[row["group_index"]]
            for match in row["matches"]:
                chunk = by_id[match["chunk_id"]]
                match["label"] = " · ".join(chunk[f] for f in ("department", "seniority", "industry", "country"))
    end = offset + size
    return {"groups": records, "requested_chunk_ids": ids, "model": model,
            "snapshot": snapshot, "index_id": directory["index_id"], "total_groups": len(groups),
            "total_rows": audience["total_rows"], "next_offset": end if end < len(groups) else None}
