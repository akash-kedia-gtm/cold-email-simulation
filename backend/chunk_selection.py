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
    "1d6f6c49544156fc6acaa24aa41bfcbfe367ae094a523ac208eabdab2dfc8139":
        "4ebf7efe26c8608ff3051d997b8d4e3bbf8169f8b3f7b7cdf2cc253a2992f86a",
    "25b0b48b16280ba25f7784ae05bb2cb2c2aa4c87fb501e6dfe65216d5659424f":
        "44ed5e067fbb8ae1cbedaf304a61efb4bd2fb9dc6f49cf645a633a52fa3c9e71",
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
    """Retain content so the caller can recover complete decision objects."""

    def __init__(self, content="", usage=None):
        self.content = content if isinstance(content, str) else ""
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
            cells = [ref, group["industry"]]
            if group["rows"] != 1:
                cells.append(group["rows"])
            contexts.setdefault(key, []).append(cells)
        return {"context_columns": ["department", "seniority", "country", "groups"],
                "group_columns": ["group", "industry", "rows"],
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


REJECT_FITS = {f"reject_{key}": key for key in ("work", "seniority", "industry", "country")}


def missing_role(group):
    unknown = {"", "unknown", "unspecified", "n/a", "not specified"}
    return all(str(group.get(key) or "").strip().casefold() in unknown
               for key in ("department", "role", "job_title"))


def decision_format(groups, refs):
    choices = list(refs.values())
    fits = ["direct", "proxy", *REJECT_FITS]
    if any(missing_role(group) for group in groups):
        choices.append("?")
        fits.append("missing_role")
    choice = record(ref={"type": "string", "enum": choices}, fit={"type": "string", "enum": fits},
                    why={"type": "string", "minLength": 1})
    numbers = array({"type": "integer", "minimum": 1, "maximum": len(groups)})
    decision = record(groups=dict(numbers, minItems=1), choices=dict(array(choice), minItems=1))
    return {"type": "json_schema", "json_schema": {"name": "chunk_decisions", "strict": True,
            "schema": record(decisions=dict(array(decision), minItems=1))}}


def ask_groq(prompt, directory, groups, model, key, refs):
    prompt = lead_group_prompt(prompt, groups[0])
    index = dict(directory, columns=["chunk_ref", *directory["columns"][1:]],
                 chunks=[[refs[row[0]], *row[1:]] for row in directory["chunks"]])
    packed = pack_groups(groups)
    if "lead_contexts" in packed:
        prompt += ("\nEach lead_contexts entry gives the department, seniority and country for every numbered "
                   "group inside it. Each group has its number, industry and lead count. An omitted count is one.")
        # Four-dimensional SQL groups contain no employer count or size evidence.
        # Keep all chunk descriptions, role titles and persona capacities.
        prompt = prompt.replace("Size-band indices are zero-based.", "")
        columns = index["columns"]
        rows = [dict(zip(columns, cells)) for cells in index["chunks"]]
        capacities = {row["persona_count"] for row in rows}
        packed_rows = []
        for row in rows:
            titles = row["example_titles"] + row["additional_job_titles"]
            suffixes = titles if any(" / " in title for title in titles) else " / ".join(titles)
            packed_rows.append([row["chunk_ref"], row["industry"], row["summary"], row["title_prefix"], suffixes])
        index = {"columns": ["chunk_ref", "industry", "summary", "title_prefix", "title_suffixes"],
                 "chunks": packed_rows}
        if len(capacities) == 1:
            index["personas_per_chunk"] = capacities.pop()
        else:
            index["columns"].append("persona_count")
            for cells, row in zip(packed_rows, rows):
                cells.append(row["persona_count"])
        prompt += ("\nThe chunk_ref spells country/department/seniority, with a plan ID suffix only for "
                   "collisions. Prepend title_prefix to each suffix. String suffixes are separated by ' / '.")
    elif "group_columns" in packed:
        prompt += ("\nGroup cells follow group_columns in order. Fill omitted trailing cells from "
                   "group_defaults. An explicit null means unknown.")
    inputs = {"chunk_index": index, **packed}
    return groq_completion(prompt, inputs, decision_format(groups, refs), model, key)


def groq_completion(prompt, inputs, response_format, model, key, output_budget=None):
    payload = {"model": model, "messages": [
        {"role": "system", "content": prompt},
        {"role": "user", "content": compact(inputs)}]}
    if "chunk_index" in inputs and model == MODEL:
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


def complete_decisions(content):
    """Read complete outer array elements from a JSON reply interrupted mid-generation."""
    start = re.match(r'\s*\{\s*"decisions"\s*:\s*\[\s*', content)
    decisions = []
    if start:
        pos = start.end()
        decoder = json.JSONDecoder()
        comma = re.compile(r"\s*,\s*")
        while pos < len(content):
            try:
                decision, end = decoder.raw_decode(content, pos)
            except ValueError:
                break
            decisions.append(decision)
            separator = comma.match(content, end)
            if not separator:
                break
            pos = separator.end()
    return {"decisions": decisions}


def evidence_words(text):
    return frozenset(re.findall(r"\w+", text.casefold()))


def lead_signatures(sources):
    signatures = set()
    for source in sources:
        values = [str(value) for key, value in source.items() if key != "rows" and value]
        if len(values) >= 2:
            signatures.add(evidence_words(" ".join(values)))
    return signatures


def read_choices(choices, chunk_ids):
    if not isinstance(choices, list) or not choices:
        raise ValueError("No supported chunk choice or comparison was supplied.")
    matches = {}
    for choice in choices:
        if not isinstance(choice, dict) or set(choice) != {"ref", "fit", "why"}:
            raise ValueError("The chunk decision is missing required fields.")
        ref, fit, reason = choice["ref"], choice["fit"], choice["why"]
        if not isinstance(reason, str) or not evidence_words(reason):
            raise ValueError("The decision needs supporting evidence.")
        reason = reason.strip()
        if fit == "missing_role" and ref == "?" and len(choices) == 1:
            return [], reason, ref, None
        if not isinstance(ref, str) or ref not in chunk_ids:
            raise ValueError("The comparison must identify a chunk from this index.")
        if isinstance(fit, str) and fit in REJECT_FITS and len(choices) == 1:
            return [], reason, ref, REJECT_FITS[fit]
        if fit not in ("direct", "proxy"):
            raise ValueError("Use ranked matches or one rejection per group.")
        match = {"chunk_id": chunk_ids[ref], "fit": fit, "reason": reason}
        if ref in matches and matches[ref] != match:
            raise ValueError("Conflicting choices were returned for the same chunk.")
        matches[ref] = match
    return list(matches.values()), "", None, None


def group_record(number, source, matches, note, rejected_ref, dimension, by_id, chunk_ids):
    if rejected_ref == "?":
        if not missing_role(source):
            raise ValueError("A function was supplied. Compare a listed chunk.")
    elif rejected_ref:
        chunk = by_id[chunk_ids[rejected_ref]]
        value = source.get(dimension)
        if dimension != "work" and value and str(value).strip().casefold() == chunk[dimension].strip().casefold():
            raise ValueError(f"The rejection cites {dimension}, but both values agree.")
        if dimension == "work":
            source_terms = " ".join(str(source.get(k) or "") for k in ("department", "role", "job_title"))
            chunk_terms = " ".join([chunk["department"], *chunk["job_titles"]])
        else:
            source_terms = str(value or (source.get("location") if dimension == "country" else "") or "")
            chunk_terms = chunk[dimension]
        evidence = evidence_words(note)
        if not (evidence & evidence_words(source_terms) and evidence & evidence_words(chunk_terms)):
            raise ValueError(f"Explain the {dimension} conflict with evidence from both the group and the chunk.")
        label = " · ".join(chunk[key] for key in ("department", "seniority", "industry", "country"))
        note = f"Closest chunk considered ({label}). {note}"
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
    if not isinstance(answer, dict) or not isinstance(answer.get("decisions"), list):
        return [], "Groq returned an unreadable chunk decision set."
    for index, decision in enumerate(answer["decisions"], 1):
        numbers = decision.get("groups") if isinstance(decision, dict) else None
        if (not isinstance(numbers, list) or not numbers or
                any(type(n) is not int or not 1 <= n <= len(groups) for n in numbers)):
            return [], f"Decision {index} does not identify a submitted lead group."
        try:
            matches, note, rejected_ref, dimension = read_choices(decision.get("choices"), chunk_ids)
            if any(evidence_words(match["reason"]) in signatures for match in matches):
                raise ValueError("The reason repeats lead fields. Cite the selected chunk’s title or duties.")
        except ValueError as exc:
            blocked.update(numbers)
            issue = issue or f"Decision {index}, group {numbers[0]}: {exc}"
            continue
        for number in numbers:
            if number in blocked:
                continue
            try:
                row = group_record(number, groups[number - 1], matches, note, rejected_ref, dimension, by_id, chunk_ids)
                result = (row, rejected_ref, dimension)
                if number in records and records[number] != result:
                    raise ValueError("Two different decisions were returned for this group.")
                records[number] = result
            except ValueError as exc:
                blocked.add(number)
                issue = issue or f"Decision {index}, group {number}: {exc}"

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
            cutoff, answer = exc, complete_decisions(exc.content)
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
