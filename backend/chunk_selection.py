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
    # The wire references change while saved matches continue to use canonical plan IDs.
    "c9a6ff2f230a5ad06beb5151b5962503c042b1e4cb870009c102bb6d3695fa68":
        "4ebf7efe26c8608ff3051d997b8d4e3bbf8169f8b3f7b7cdf2cc253a2992f86a",
    "f55ca67ca3a2188148842630a72a90d6c3875854bde58786a28889e9a09ddd26":
        "44ed5e067fbb8ae1cbedaf304a61efb4bd2fb9dc6f49cf645a633a52fa3c9e71",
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
    """Only newline-terminated decision lines are safe to recover from a cutoff."""

    def __init__(self, content="", usage=None):
        self.complete_lines = content.rpartition("\n")[0] if isinstance(content, str) else ""
        usage = usage if isinstance(usage, dict) else {}
        self.output_tokens = usage.get("completion_tokens")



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


def chunk_references(by_id):
    names = {cid: "/".join(re.sub(r"[^\w]+", "-", chunk[key].casefold()).strip("-")
                           for key in ("country", "department", "seniority"))
             for cid, chunk in by_id.items()}
    counts = Counter(names.values())
    return {cid: name if counts[name] == 1 else f"{name}/{cid}" for cid, name in names.items()}


def ask_groq(prompt, directory, groups, model, key, refs):
    prompt = lead_group_prompt(prompt, groups[0])
    index = dict(directory, columns=["chunk_ref", *directory["columns"][1:]],
                 chunks=[[refs[row[0]], *row[1:]] for row in directory["chunks"]])
    packed = pack_groups(groups)
    if "lead_contexts" in packed:
        prompt += ("\nEach lead_contexts entry gives the department, seniority and country for every numbered "
                   "group inside it. That group's two cells give its lead count and employer industry.")
        # Four-dimensional SQL groups contain no employer count or size evidence.
        # Keep all chunk descriptions, role titles and persona capacities.
        prompt = prompt.replace("Size-band indices are zero-based.", "")
        keep = [i for i, col in enumerate(index["columns"]) if col not in ("size_band_set_index", "company_count")]
        index = {"columns": [index["columns"][i] for i in keep],
                 "chunks": [[row[i] for i in keep] for row in index["chunks"]],
                 "title_format": index["title_format"]}
    elif "group_columns" in packed:
        prompt += ("\nGroup cells follow group_columns in order. Fill omitted trailing cells from "
                   "group_defaults. An explicit null means unknown.")
    inputs = {"chunk_index": index, **packed}
    prompt += ("\nWrite one newline-terminated decision per group in ascending order. "
               "Forms: GROUP | direct REF REASON or GROUP | none REF industry REASON. "
               "Copy REF from chunk_ref. Compare each group's own fields.")
    return groq_completion(prompt, inputs, None, model, key)


def groq_completion(prompt, inputs, response_format, model, key, output_budget=None):
    payload = {"model": model, "messages": [
        {"role": "system", "content": prompt},
        {"role": "user", "content": compact(inputs)}]}
    if response_format is None and model == MODEL:
        # Leave room for the reply on the 8K TPM tier, including GPT-OSS reasoning.
        payload.update(reasoning_effort="low", max_completion_tokens=2560)
    if response_format is not None:
        payload["response_format"] = response_format
    if output_budget is not None:
        payload["max_completion_tokens"] = output_budget
    request = Request("https://api.groq.com/openai/v1/chat/completions",
                      data=compact(payload).encode(), headers={"Content-Type": "application/json",
                      "Authorization": "Bearer " + key, "User-Agent": "cold-email-simulation/1"})
    try:
        with urlopen(request, timeout=90) as response:
            completion = json.load(response)
            choice = completion["choices"][0]
        if choice.get("finish_reason") == "length":
            message = choice.get("message") or {}
            raise TruncatedAnswer(message.get("content"), completion.get("usage"))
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
    numbers = set()
    for part in spec.split(","):
        span = re.fullmatch(r"([1-9][0-9]{0,8})(?:\s*[-–]\s*([1-9][0-9]{0,8}))?", part.strip())
        if not span:
            raise ValueError("Expected a lead-group number before the first |.")
        start, end = int(span[1]), int(span[2] or span[1])
        if not 1 <= start <= end <= total:
            raise ValueError(f"Expected an increasing group range within 1–{total}.")
        numbers.update(range(start, end + 1))
    return sorted(numbers)


REJECTION_DIMENSIONS = {"work": "work", "department": "work", "function": "work", "role": "work",
                        "seniority": "seniority", "level": "seniority", "industry": "industry",
                        "sector": "industry", "country": "country", "geography": "country", "location": "country"}


def evidence_words(text):
    return frozenset(re.findall(r"\w+", text.casefold()))


def lead_signatures(sources):
    signatures = set()
    for source in sources:
        values = [str(value) for key, value in source.items() if key != "rows" and value]
        if len(values) >= 2:
            signatures.add(evidence_words(" ".join(values)))
    return signatures


def read_choices(fields, chunk_ids):
    matches = {}
    note = ""
    for field in fields:
        parts = field.split(None, 1)
        if len(parts) != 2:
            raise ValueError("A choice needs a decision and its supporting details.")
        kind, detail = parts[0].lower().rstrip(":"), parts[1].strip()
        if kind == "none":
            if len(fields) != 1:
                raise ValueError("A rejection cannot be combined with another choice.")
            comparison = detail.split(None, 1)
            ref = comparison[0].strip("#:").casefold()
            if len(comparison) != 2 or (ref != "?" and ref not in chunk_ids):
                raise ValueError("The rejection needs a listed comparison chunk and a mismatch.")
            return [], comparison[1], ref
        if kind == "note":
            if note and note != detail:
                raise ValueError("The decision contains conflicting notes.")
            note = detail
            continue
        if kind not in ("direct", "proxy"):
            raise ValueError("Expected direct, proxy, none or note after |.")
        choice = detail.split(None, 1)
        ref = choice[0].strip("#:").casefold()
        if ref not in chunk_ids:
            raise ValueError("Copy a named chunk_ref from the index for this choice.")
        if len(choice) != 2 or not choice[1].strip():
            raise ValueError(f"Chunk {ref} has no supporting reason.")
        match = {"chunk_id": chunk_ids[ref], "fit": kind, "reason": choice[1].strip()}
        if ref in matches and matches[ref] != match:
            raise ValueError(f"Chunk {ref} has conflicting choices on the same line.")
        matches[ref] = match
    if not matches:
        raise ValueError("The line needs a chunk selection or a supported no-match decision.")
    return list(matches.values()), note, None


def group_record(number, source, matches, note, rejected_ref, by_id, chunk_ids):
    if rejected_ref == "?":
        unknown = {"", "unknown", "unspecified", "n/a", "not specified"}
        if any(str(source.get(field) or "").strip().casefold() not in unknown
               for field in ("department", "role", "job_title")):
            raise ValueError("A function was supplied. The rejection must compare a listed chunk.")
    elif rejected_ref:
        chunk = by_id[chunk_ids[rejected_ref]]
        # Accept labeled explanations or prose that explicitly compares both field values.
        label = re.match(r"^([a-z]+)\b[\s:–—-]*", note, re.I)
        field = REJECTION_DIMENSIONS.get(label[1].casefold()) if label else None
        reason = note[label.end():].strip() if field else note
        if not field:
            words = " " + " ".join(re.findall(r"\w+", note.casefold())) + " "
            for key in ("industry", "department", "seniority", "country"):
                values = [str(row.get(key) or "").casefold() for row in (source, chunk)]
                phrases = [" ".join(re.findall(r"\w+", value)) for value in values]
                if (all(phrases) and phrases[0] != phrases[1]
                        and all(f" {p} " in words for p in phrases)
                        and evidence_words(note) - evidence_words(" ".join(phrases))):
                    field = "work" if key == "department" else key
                    break
        if not field or not evidence_words(reason):
            raise ValueError("Explain the conflict using none REF FIELD reason, e.g. name the two industries.")
        value = source.get(field)
        if field != "work" and value and str(value).strip().casefold() == chunk[field].strip().casefold():
            raise ValueError(f"The rejection cites {field}, but both values agree.")
        label = " · ".join(chunk[key] for key in ("department", "seniority", "industry", "country"))
        note = f"Closest chunk considered ({label}). {reason.strip()}"
    capacity = sum(by_id[m["chunk_id"]]["persona_count"] for m in matches)
    count = source["rows"]
    if matches and capacity < count:
        note = f"{note} Selected chunks contain at most {capacity} personas for {count} leads.".strip()
    return {"group_index": number - 1, "lead_count": count, "matches": [dict(m) for m in matches], "note": note}


def parse_decisions(answer, groups, by_id, *, truncated=False):
    chunk_ids = {ref: cid for cid, ref in chunk_references(by_id).items()}
    signatures = lead_signatures(groups)
    records, blocked = {}, set()
    issue = None
    lines = answer.strip().splitlines()
    first = 1
    if lines and re.fullmatch(r"```(?:text|plaintext|markdown)?", lines[0].strip(), re.I):
        if truncated or lines[-1].strip() == "```":
            lines = lines[1:-1] if lines[-1].strip() == "```" else lines[1:]
            first += 1
    for line_no, raw in enumerate(lines, first):
        line = raw.strip()
        if not line:
            continue
        line = re.sub(r"^(?:[-*]\s+|•\s*)", "", line).strip()
        line = line.removeprefix("|").removesuffix("|").strip()
        line = re.sub(r"^groups?\s+", "", line, flags=re.I)
        # Some replies use a colon after the group number and pipes between choices.
        line = re.sub(r"^([0-9][0-9,\s–-]*)\s*:\s*", r"\1 | ", line, count=1)
        spec, *fields = [part.strip() for part in line.split("|")]
        try:
            numbers = group_numbers(spec, len(groups))
        except ValueError as exc:
            # An unaddressable line could conflict with any of the other decisions.
            return [], f"Reply line {line_no}: {exc}"
        try:
            matches, note, rejected_ref = read_choices(fields, chunk_ids)
            if any(evidence_words(match["reason"]) in signatures for match in matches):
                raise ValueError("The reason repeats lead fields. Cite the selected chunk’s title or duties.")
        except ValueError as exc:
            blocked.update(numbers)
            issue = issue or f"Reply line {line_no}, group {numbers[0]}: {exc}"
            continue
        for number in numbers:
            if number in blocked:
                continue
            try:
                row = group_record(number, groups[number - 1], matches, note, rejected_ref, by_id, chunk_ids)
                decision = (row, rejected_ref)
                if number in records and records[number] != decision:
                    raise ValueError("Two different decisions were returned for this group.")
                records[number] = decision
            except ValueError as exc:
                blocked.add(number)
                issue = issue or f"Reply line {line_no}, group {number}: {exc}"

    ordered = [records[i][0] for i in sorted(records.keys() - blocked)]
    if not issue and not truncated and len(ordered) != len(groups):
        issue = f"Groq returned decisions for {len(ordered)} of {len(groups)} lead groups."
    return ordered, issue


def select_page(audience, offset, previous_snapshot, *, saved_indices=None):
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
    # Stateless callers resume from a prefix. Simulations can checkpoint out-of-order decisions.
    indices = (list(range(offset, len(groups))) if saved_indices is None
               else [i for i in range(len(groups)) if i not in saved_indices])
    remaining = [groups[i] for i in indices]
    next_offset = None
    records, ids = [], []
    warning = None
    if remaining:
        key = os.environ.get("GROQ_API_KEY", "").strip()
        if not key:
            raise ApiError(503, "Set GROQ_API_KEY on the Python server or restart npm run dev:local to enter it.")
        cutoff = None
        try:
            answer = ask_groq(prompt, directory, remaining, model, key, chunk_references(by_id))
        except RequestTooLarge as exc:
            message = f"Groq rejected the full chunk-selection request for {len(remaining)} lead groups as too large."
            raise ApiError(413, f"{message} {exc}".rstrip()) from None
        except TruncatedAnswer as exc:
            cutoff, answer = exc, exc.complete_lines
        records, warning = parse_decisions(answer, remaining, by_id, truncated=cutoff is not None)
        if saved_indices is None:
            # The public page cursor cannot represent gaps.
            prefix = next((i for i, row in enumerate(records) if row["group_index"] != i), len(records))
            records = records[:prefix]
        if not records and cutoff is not None and not warning:
            used = f" ({cutoff.output_tokens} completion tokens)" if type(cutoff.output_tokens) is int else ""
            raise ApiError(502, f"Groq reached its output limit{used} without a complete resumable decision "
                                f"for {len(remaining)} lead groups. Resume selection.")
        if not records and saved_indices is None:
            raise ApiError(502, warning or "No consecutive decisions were available. Resume selection.")
        if len(records) < len(remaining):
            next_offset = offset + len(records)
        ids = list(dict.fromkeys(m["chunk_id"] for row in records for m in row["matches"]))
        for row in records:
            row["group_index"] = indices[row["group_index"]]
            row["source"] = groups[row["group_index"]]
            for match in row["matches"]:
                chunk = by_id[match["chunk_id"]]
                match["label"] = " · ".join(chunk[f] for f in ("department", "seniority", "industry", "country"))
    return {"groups": records, "requested_chunk_ids": ids, "model": model,
            "snapshot": snapshot, "index_id": directory["index_id"], "total_groups": len(groups),
            "total_rows": audience["total_rows"], "next_offset": next_offset, "chunk_warning": warning}
