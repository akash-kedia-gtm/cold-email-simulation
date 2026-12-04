"""Select candidate persona chunks for all outstanding campaign audience groups."""
import hashlib
import json
import os
import re
from collections import Counter
from functools import lru_cache
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from .groq_limits import RequestTooLarge, groq_bad_request, groq_limit_error
from .lead_import import ApiError

ROOT = Path(__file__).resolve().parents[1]
MODEL = "openai/gpt-oss-20b"
STRING = {"type": "string"}


def record(**fields):
    return {"type": "object", "properties": fields, "required": list(fields),
            "additionalProperties": False}


def array(item):
    return {"type": "array", "items": item}


def compact(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


# Saved runs pin the prompt bytes, including the encoded directory in pass one.
# These exact editorial revisions keep the previous selection criteria and IDs.
EQUIVALENT_PROMPT_HASHES = {
    # New wire format, same grouping criteria and canonical catalogue.
    "4d69d0cedb631ad9e1d60eeaea8c2a463cf8a0a1ae7032532401f9843080361a":
        "898fdc13c35538dc4421c7ad06ac95e7b39f8e22a8f4c838a9dec66c206dc4cd",
    "c545ae95182aba99a1de45ec7d30e98d4b47fa90f4f84ebe3a93759be3033c05":
        "53bf53b9070fd3cd16667e5fe7e250d922a5ca2c683e0422d0918de7f58ceadc",
    "d26d531ec40ff0d8cf4f7e10159bb68b1dfc1b454c86838806ebaff95e01d3d7":
        "898fdc13c35538dc4421c7ad06ac95e7b39f8e22a8f4c838a9dec66c206dc4cd",
    "71ce1c53eeaff136f0d76295f6bfcdce02e3f2da6e3939afa62e5b9e36279798":
        "53bf53b9070fd3cd16667e5fe7e250d922a5ca2c683e0422d0918de7f58ceadc",
    "ec263997b1754e2cd8d9d9dc5e80efc933e64993d93f0cb95c73413c608fa5c2":
        "d6cce3859458a15fda545101b08c7256e67760efb46d703430fbe71d8f655525",
}


def selection_fingerprint(content):
    digest = hashlib.sha256(content).hexdigest()
    return EQUIVALENT_PROMPT_HASHES.get(digest, digest)


def prompt_directory(legacy):
    directory = ROOT / "backend/prompts"
    return directory / "legacy" if legacy else directory


@lru_cache(maxsize=2)
def catalogue(legacy=False):
    prompt = (prompt_directory(legacy) / "select_persona_chunks.md").read_text(encoding="utf-8")
    prompt += "\n" + (ROOT / "backend/prompts/chunk_decision_format.md").read_text(encoding="utf-8")
    index = json.loads((ROOT / "data/synthetic_personas/index.json").read_text(encoding="utf-8"))
    chunks = index["chunks"]
    by_id = {c["chunk_id"]: c for c in chunks}
    if len(by_id) != len(chunks) or len(chunks) != index["chunk_count"] or not chunks:
        raise ValueError("Invalid chunk directory")
    sizes = []
    entries = []
    for c in chunks:
        bands = c["company_size_bands"]
        if bands not in sizes:
            sizes.append(bands)
        titles = c["job_titles"]
        indices = c.get("example_title_indices")
        if indices is None:  # Original catalogues embedded the examples in the summary.
            indices = [i for i, title in enumerate(titles) if title in c["summary"]]
        if (not indices or any(type(i) is not int or not 0 <= i < len(titles) for i in indices)
                or len(set(indices)) != len(indices)):
            raise ValueError("Invalid example titles")
        # Only factor whole words common to every title in this chunk.
        stem, space, _ = os.path.commonprefix(titles).rpartition(" ")
        prefix = stem + space
        examples = [titles[i][len(prefix):] for i in indices]
        additional = [t[len(prefix):] for i, t in enumerate(titles) if i not in indices]
        entries.append([c["chunk_id"], c["department"], c["seniority"], c["industry"], c["country"], c["summary"], prefix, examples, additional,
                        sizes.index(bands), c["company_count"], c["persona_count"]])
    directory = {"index_id": index["index_id"], "company_size_band_sets": sizes,
                 "title_format": "Prepend the row's title_prefix to each example and additional title.",
                 "columns": ["chunk_id", "department", "seniority", "industry", "country", "summary",
                             "title_prefix", "example_titles", "additional_job_titles",
                             "size_band_set_index", "company_count", "persona_count"], "chunks": entries}
    version = selection_fingerprint((prompt + compact(directory)).encode())
    return prompt, directory, by_id, version


class TruncatedAnswer(Exception):
    """The completion budget was exhausted."""


def lead_group_prompt(prompt, group):
    if "job_title" in group:
        return prompt + ("\n\nThese lead groups also distinguish job_title, the uploaded job title. "
                         "Read it alongside role, the uploaded department or function, when present.")
    return prompt


def pack_groups(groups):
    """Keep each group reference next to its work context, using the legacy encoding for older rows."""
    if groups and all(group.keys() == {"rows", "industry", "department", "seniority", "country"} for group in groups):
        # Keep each lead group's work and location next to the industries that share them.
        contexts = {}
        for ref, group in enumerate(groups, 1):
            key = (group["department"], group["seniority"], group["country"])
            contexts.setdefault(key, {})[ref] = [group["rows"], group["industry"]]
        return {"context_columns": ["department", "seniority", "country", "groups"],
                "group_columns": ["rows", "industry"],
                "lead_contexts": [[*key, rows] for key, rows in contexts.items()]}

    if not groups or any(group.keys() != groups[0].keys() for group in groups):
        # Older checkpoints may contain rows with different sets of fields.
        return {"groups": dict(enumerate(groups, 1))}

    columns = ["rows", *(key for key in groups[0] if key != "rows")]
    defaults = {}
    frequency = {}
    for key in columns[1:]:
        value, count = Counter(group[key] for group in groups).most_common(1)[0]
        if count > 1 and count * 2 > len(groups):
            defaults[key] = value
            frequency[key] = count

    # Frequent defaults go last, so common rows need fewer positional cells.
    columns.sort(key=lambda key: frequency.get(key, 0))
    rows = {}
    for number, group in enumerate(groups, 1):
        cells = [group[key] for key in columns]
        while cells:
            key = columns[len(cells) - 1]
            if key not in defaults or cells[-1] != defaults[key]:
                break
            cells.pop()
        rows[number] = cells
    return {"group_columns": columns, "group_defaults": defaults, "groups": rows}


def ask_groq(prompt, directory, groups, model, key):
    prompt = lead_group_prompt(prompt, groups[0])
    # Use the canonical catalogue order for these request-local references.
    index = dict(directory, columns=["chunk_ref", *directory["columns"][1:]],
                 chunks=[[i, *row[1:]] for i, row in enumerate(directory["chunks"], 1)])
    packed = pack_groups(groups)
    if "lead_contexts" in packed:
        prompt += ("\nEach lead_contexts entry gives the department, seniority and country for every numbered "
                   "group inside it. That group's two cells give its lead count and employer industry.")
    elif "group_columns" in packed:
        prompt += ("\nGroup cells follow group_columns in order. Fill omitted trailing cells from "
                   "group_defaults. An explicit null means unknown.")
    inputs = {"chunk_index": index, **packed}
    return groq_completion(prompt, inputs, None, model, key)


def groq_completion(prompt, inputs, response_format, model, key, output_budget=None):
    payload = {"model": model, "messages": [
        {"role": "system", "content": prompt},
        {"role": "user", "content": compact(inputs)}]}
    if response_format is not None:
        payload["response_format"] = response_format
    if output_budget is not None:
        payload["max_completion_tokens"] = output_budget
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
        content = choice["message"]["content"]
        if not isinstance(content, str):
            raise ValueError("Missing selection")
        return json.loads(content) if response_format is not None else content
    except HTTPError as exc:
        if exc.code == 400:
            if "lead_contexts" in inputs:
                count = sum(len(rows) for _, _, _, rows in inputs["lead_contexts"])
                stage = f"chunk selection for {count} lead groups"
            elif "groups" in inputs:
                stage = f"chunk selection for {len(inputs['groups'])} lead groups"
            else:
                stage = "individual persona selection"
            raise groq_bad_request(exc, stage) from None
        if exc.code in (401, 403):
            raise ApiError(503, "Groq denied access. Check the server’s Groq API key and model permissions.") from None
        if exc.code in (413, 429):
            raise groq_limit_error(exc) from None
        if exc.code == 404:
            raise ApiError(503, "The configured Groq model is unavailable. Check GROQ_MODEL.") from None
        raise ApiError(502, f"Groq could not complete the selection (HTTP {exc.code}).") from None
    except (TimeoutError, URLError, OSError):
        raise ApiError(503, "Could not reach Groq. Please retry.") from None
    except (ValueError, TypeError, IndexError, KeyError):
        raise ApiError(502, "Groq returned an incomplete selection. Please retry.") from None


def group_numbers(spec, total):
    for part in spec.split(","):
        span = re.fullmatch(r"([1-9][0-9]*)(?:\s*[-–]\s*([1-9][0-9]*))?", part.strip())
        if not span:
            raise ValueError
        start, end = int(span[1]), int(span[2] or span[1])
        if not 1 <= start <= end <= total:
            raise ValueError
        yield from range(start, end + 1)


def read_choices(fields, chunk_ids):
    matches = {}
    note = ""
    for field in fields:
        parts = field.split(None, 1)
        if len(parts) != 2:
            raise ValueError
        kind, detail = parts[0].lower(), parts[1].strip()
        if kind == "none" and len(fields) == 1:
            comparison = detail.split(None, 1)
            if len(comparison) != 2 or (comparison[0] != "?" and comparison[0] not in chunk_ids):
                raise ApiError(502, "Groq rejected a group without identifying the closest chunk and its mismatch. Resume selection.")
            if comparison[0] != "?":
                field, _, reason = comparison[1].partition(" ")
                if field not in ("work", "seniority", "industry", "country") or not reason.strip():
                    raise ApiError(502, "Groq rejected a candidate without naming a conflicting dimension and reason. Resume selection.")
            return [], comparison[1], comparison[0]
        if kind == "note" and not note:
            note = detail
            continue
        choice = detail.split(None, 1)
        if len(choice) != 2:
            raise ValueError
        ref, reason = choice
        if kind not in ("direct", "proxy") or ref not in chunk_ids or ref in matches:
            raise ValueError
        matches[ref] = {"chunk_id": chunk_ids[ref], "fit": kind, "reason": reason.strip()}
    if not matches:
        raise ValueError
    return list(matches.values()), note, None


def validate(answer, groups, by_id):
    chunk_ids = {str(i): cid for i, cid in enumerate(by_id, 1)}
    records = {}
    lines = answer.strip().splitlines()
    if len(lines) >= 2 and lines[0].strip().lower() in ("```", "```text", "```plaintext") and lines[-1].strip() == "```":
        lines = lines[1:-1]
    try:
        for line in lines:
            if not line.strip():
                continue
            group_spec, *fields = [part.strip() for part in line.split("|")]
            matches, note, rejected_ref = read_choices(fields, chunk_ids)
            capacity = sum(by_id[match["chunk_id"]]["persona_count"] for match in matches)
            for number in group_numbers(group_spec, len(groups)):
                if number in records:
                    raise ValueError
                count = groups[number - 1]["rows"]
                group_note = note
                if rejected_ref == "?":
                    source = groups[number - 1]
                    unknown = {"", "unknown", "unspecified", "n/a", "not specified"}
                    if any(str(source.get(field) or "").strip().casefold() not in unknown
                           for field in ("department", "role", "job_title")):
                        raise ApiError(502, f"Groq skipped the comparison for lead group {number}, which has role information. Resume selection.")
                elif rejected_ref:
                    chunk = by_id[chunk_ids[rejected_ref]]
                    field, _, reason = note.partition(" ")
                    value = groups[number - 1].get(field)
                    if field != "work" and value and str(value).strip().casefold() == chunk[field].strip().casefold():
                        raise ApiError(502, f"Groq cited a {field} mismatch for group {number}, but both values agree. Resume selection.")
                    label = " · ".join(chunk[key] for key in ("department", "seniority", "industry", "country"))
                    group_note = f"Closest chunk considered ({label}). {reason.strip()}"
                if matches and capacity < count:
                    group_note = f"{note} Selected chunks contain at most {capacity} personas for {count} leads.".strip()
                records[number] = {"group_index": number - 1, "lead_count": count,
                                   "matches": [dict(m) for m in matches], "note": group_note}
    except ValueError:
        raise ApiError(502, "Groq returned an invalid chunk decision or repeated a group. Resume selection.") from None
    if len(records) != len(groups):
        raise ApiError(502, f"Groq returned decisions for {len(records)} of {len(groups)} lead groups. Resume selection.")
    ordered = [records[i] for i in range(1, len(groups) + 1)]
    return ordered, list(dict.fromkeys(m["chunk_id"] for row in ordered for m in row["matches"]))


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
    # Old checkpoints may already contain some group decisions.
    remaining = groups[offset:]
    records, ids = [], []
    if remaining:
        key = os.environ.get("GROQ_API_KEY", "").strip()
        if not key:
            raise ApiError(503, "Set GROQ_API_KEY on the Python server or restart npm run dev:local to enter it.")
        try:
            result = ask_groq(prompt, directory, remaining, model, key)
        except RequestTooLarge as exc:
            message = f"Groq rejected the full chunk-selection request for {len(remaining)} lead groups as too large."
            raise ApiError(413, f"{message} {exc}".rstrip()) from None
        except TruncatedAnswer:
            raise ApiError(502, f"Groq reached its output limit before completing chunk selection for "
                                f"{len(remaining)} lead groups.") from None
        records, ids = validate(result, remaining, by_id)
        for row in records:
            row["group_index"] += offset
            row["source"] = groups[row["group_index"]]
            for match in row["matches"]:
                chunk = by_id[match["chunk_id"]]
                match["label"] = " · ".join(chunk[f] for f in ("department", "seniority", "industry", "country"))
    return {"groups": records, "requested_chunk_ids": ids, "model": model,
            "snapshot": snapshot, "index_id": directory["index_id"], "total_groups": len(groups),
            "total_rows": audience["total_rows"], "next_offset": None}
