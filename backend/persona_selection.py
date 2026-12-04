"""Run the two Groq passes and checkpoint each completed batch in Supabase."""
import json
import os
from uuid import UUID

from .chunk_selection import (MODEL, STRING, RequestTooLarge, TruncatedAnswer, array,
                              evidence_words, groq_completion, lead_group_prompt, lead_signatures, prompt_directory, record, select_page, selection_fingerprint)
from .lead_import import ApiError, read_body

BATCH_SIZE = 24
FORMAT = {"type": "json_schema", "json_schema": {"name": "individual_persona_selection",
          "strict": True, "schema": record(selected_persona_ids=array(STRING))}}


def read_step(environ):
    try:
        data = json.loads(read_body(environ, "application/json"))
        if not isinstance(data, dict) or set(data) != {"simulation_id", "revision"}:
            raise ValueError
        run_id = UUID(data["simulation_id"])
        revision = data["revision"]
        if (run_id.version != 4 or str(run_id) != data["simulation_id"]
                or type(revision) is not int or not -1 <= revision < 2**31):
            raise ValueError
        return str(run_id), revision
    except (ValueError, AttributeError, TypeError, UnicodeError):
        raise ApiError(400, "Send a valid simulation ID and revision.") from None


def persona_prompt(legacy):
    return (prompt_directory(legacy) / "select_individual_personas.md").read_bytes()


def initial_state(audience):
    if not isinstance(audience, dict) or not isinstance(audience.get("groups"), list):
        raise ApiError(503, "Could not read the uploaded lead groups.")
    if not audience["groups"]:
        raise ApiError(422, "Upload leads to this campaign before running a simulation.")
    legacy = "department" not in audience["groups"][0]
    return {"phase": "chunks", "audience": audience, "legacy_groups": legacy, "total_rows": audience["total_rows"],
            "total_groups": len(audience["groups"]), "groups": [], "chunks": [], "checked_chunk_evidence": True,
            "chunk_position": 0, "group_position": 0, "member_position": 0, "reviewed": 0,
            "snapshot": "", "model": os.environ.get("GROQ_MODEL") or MODEL,
            "prompt_version": selection_fingerprint(persona_prompt(legacy))}


def check_saved_chunk_evidence(state):
    if state.get("checked_chunk_evidence"):
        return
    groups = state["groups"]
    signatures = lead_signatures(group["source"] for group in groups)
    seen = {}
    for group in groups:
        for match in group["matches"]:
            words = evidence_words(match["reason"])
            if words in signatures and seen.setdefault(words, match["chunk_id"]) != match["chunk_id"]:
                raise ApiError(409, "This run reused a lead description as evidence for different chunks. "
                                    "Start a new simulation with the saved upload.")
    state["checked_chunk_evidence"] = True


def select_chunks(state):
    saved_indices = {row["group_index"] for row in state["groups"]}
    page = select_page(state["audience"], len(saved_indices), state["snapshot"], saved_indices=saved_indices)
    state["groups"].extend(dict(g, selected_persona_ids=[]) for g in page["groups"])
    state["snapshot"] = page["snapshot"]
    if page["chunk_warning"]:
        state["chunk_warning"] = page["chunk_warning"]
    else:
        state.pop("chunk_warning", None)
    state["groups"].sort(key=lambda row: row["group_index"])
    if page["next_offset"] is not None:
        return
    groups_by_chunk = {}
    for group in state["groups"]:
        for match in group["matches"]:
            groups_by_chunk.setdefault(match["chunk_id"], []).append(group["group_index"])
    state["chunks"] = [{"chunk_id": cid, "groups": groups} for cid, groups in groups_by_chunk.items()]
    del state["audience"]
    state["phase"] = "personas" if state["chunks"] else "complete"


def assess(source, candidates, prompt, model):
    prompt = lead_group_prompt(prompt, source)
    key = os.environ.get("GROQ_API_KEY", "").strip()
    if not key:
        raise ApiError(503, "Set GROQ_API_KEY on the Python server to select personas.")
    while True:
        try:
            result = groq_completion(prompt, {"lead_group": source, "candidates": candidates},
                                     FORMAT, model, key, 512 + 40 * len(candidates))
            break
        except (RequestTooLarge, TruncatedAnswer):
            if len(candidates) == 1:
                raise ApiError(502, "Groq could not process a single profile. Check the model limits and retry.") from None
            candidates = candidates[:max(1, len(candidates) // 2)]
    selected = result.get("selected_persona_ids") if isinstance(result, dict) else None
    allowed = {p["persona_id"] for p in candidates}
    if (not isinstance(selected, list) or any(not isinstance(i, str) or i not in allowed for i in selected)
            or len(set(selected)) != len(selected)):
        raise ApiError(502, "Groq returned an invalid persona ID or repeated a selection. Retry this batch.")
    return len(candidates), selected


def review_chunk(state, rpc, prompt):
    job = state["chunks"][state["chunk_position"]]
    chunk_id = job["chunk_id"]
    if "members" not in state:
        members = rpc("persona_chunk_members", {"p_chunk": chunk_id})
        if not isinstance(members, list) or any(not isinstance(i, str) for i in members) or len(set(members)) != len(members):
            raise ApiError(503, "Could not confirm the chunk's membership.")
        state["members"] = members
    members = state["members"]
    if members:
        group = state["groups"][job["groups"][state["group_position"]]]
        start = state["member_position"]
        ids = members[start:start + BATCH_SIZE]
        profiles = rpc("persona_selection_profiles", {"p_chunk": chunk_id, "p_ids": ids})
        if not isinstance(profiles, list) or [p.get("persona_id") for p in profiles] != ids:
            raise ApiError(409, "Chunk membership changed during review. Start a new simulation.")
        count, selected = assess(group["source"], profiles, prompt, state["model"])
        group["selected_persona_ids"].extend(selected)
        state["reviewed"] += count
        state["member_position"] += count
        if state["member_position"] < len(members):
            return
        state["member_position"] = 0
        state["group_position"] += 1
        if state["group_position"] < len(job["groups"]):
            return
    state["group_position"] = 0
    state["chunk_position"] += 1
    del state["members"]
    if state["chunk_position"] == len(state["chunks"]):
        state["phase"] = "complete"
        for group in state["groups"]:
            group["selected_persona_ids"] = list(dict.fromkeys(group["selected_persona_ids"]))


def present(run_id, revision, state):
    result = {"simulation_id": run_id, "revision": revision, "phase": state["phase"],
              "total_groups": state["total_groups"], "total_rows": state["total_rows"],
              "group_count": len(state["groups"]), "chunk_count": len(state["chunks"]),
              "chunks_reviewed": state["chunk_position"], "profile_reviews": state["reviewed"],
              "model": state["model"]}
    if state.get("chunk_warning"):
        result["chunk_warning"] = state["chunk_warning"]
    if state["phase"] == "complete":
        result["groups"] = state["groups"]
        result["selected_persona_ids"] = list(dict.fromkeys(
            pid for group in state["groups"] for pid in group["selected_persona_ids"]))
    return result


def selection_step(environ, campaign, owner, db):
    run_id, expected = read_step(environ)
    filters = {"campaign_id": "eq." + campaign, "user_id": "eq." + owner,
               "simulation_id": "eq." + run_id, "select": "revision,state"}
    def rpc(name, fields):
        return db("POST", {}, fields, "rpc/" + name)

    def load():
        rows = db("GET", filters, path="persona_selection_runs")
        return rows[0] if rows else None

    row = load()
    if row:
        rev, state = row["revision"], row["state"]
        if expected > rev:
            raise ApiError(409, "Invalid simulation revision. Reopen the simulation.")
        if expected < rev or state["phase"] == "complete":
            return present(run_id, rev, state)
        prompt = persona_prompt(state.get("legacy_groups", True))
        if (selection_fingerprint(prompt) != state["prompt_version"]
                or (os.environ.get("GROQ_MODEL") or MODEL) != state["model"]):
            raise ApiError(409, "The selection settings changed. Start a new simulation.")
        check_saved_chunk_evidence(state)
        if state["phase"] == "chunks":
            select_chunks(state)
        else:
            review_chunk(state, rpc, prompt.decode("utf-8"))
    else:
        if expected != -1:
            raise ApiError(404, "Simulation not found for this campaign.")
        state = initial_state(rpc("group_campaign_audience", {"p_campaign": campaign, "p_owner": owner}))
        rev = -1
    saved = rpc("save_persona_selection", {"p_campaign": campaign, "p_owner": owner, "p_run": run_id,
                                          "p_revision": rev, "p_state": state})
    if saved is True:
        return present(run_id, rev + 1, state)
    # Another request may already have committed the same batch.
    current = load()
    if current and current["revision"] > rev:
        return present(run_id, current["revision"], current["state"])
    raise ApiError(503, "Could not confirm simulation progress. Retry to resume.")
