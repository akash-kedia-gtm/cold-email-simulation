import copy
import io
import json
import os
import unittest
from unittest.mock import patch
from uuid import uuid4

from backend.app import application, guest_owner
from backend.chunk_selection import catalogue, RequestTooLarge
from backend.lead_import import ApiError
from backend.test_chunk_selection import unpack_groups
from backend.persona_selection import BATCH_SIZE, assess


class SelectionFixture:
    def __init__(self):
        self.runs = {}
        self.owner = guest_owner({"HTTP_AUTHORIZATION": "Bearer " + "ab" * 32})
        self.groups = [{"industry": "Software", "department": "GTM", "country": "USA",
                        "seniority": s, "rows": 2} for s in ("head", "manager")]
        self.chunk, self.empty = list(catalogue()[2])[:2]
        self.ids = sorted(str(uuid4()) for _ in range(BATCH_SIZE + 1))
        self.reviews = []
        self.bad_id = None

    def db(self, method, filters, row=None, path=""):
        if path == "persona_selection_runs":
            key = tuple(filters[k][3:] for k in ("campaign_id", "user_id", "simulation_id"))
            return [copy.deepcopy(self.runs[key])] if key in self.runs else []
        if path == "rpc/group_campaign_audience":
            if row["p_owner"] != self.owner:
                raise ApiError(404, "Campaign not found.")
            return {"groups": self.groups, "total_rows": sum(g["rows"] for g in self.groups)}
        if path == "rpc/save_persona_selection":
            key = tuple(row[k] for k in ("p_campaign", "p_owner", "p_run"))
            if self.runs.get(key, {"revision": -1})["revision"] != row["p_revision"]:
                return False
            self.runs[key] = {"state": copy.deepcopy(row["p_state"]), "revision": row["p_revision"] + 1}
            return True
        if path == "rpc/persona_chunk_members":
            return self.ids[:] if row["p_chunk"] == self.chunk else []
        if path == "rpc/persona_selection_profiles":
            return [{"persona_id": i, "current_title": "Commercial Lead", "country": "USA"}
                    for i in row["p_ids"] if i in self.ids and row["p_chunk"] == self.chunk]
        raise AssertionError(path)

    def groq(self, request, timeout):
        body = json.loads(request.data)
        system, data = body["messages"]
        data = json.loads(data["content"])
        source = unpack_groups(data)["1"] if "chunk_index" in data else data["lead_group"]
        if "department" in source:
            assert set(source) == {"industry", "department", "seniority", "country", "rows"}
            assert "industry, department, seniority and country" in system["content"]
            assert source in self.groups
        if "chunk_index" in data:
            assert "response_format" not in body
            content = f"1-{len(unpack_groups(data))} | direct india/performance-marketing/junior Comparable scope. | direct india/enterprise-applications/head Comparable duties."
        else:
            assert 'public."uploaded-leads"' in system["content"] and "persona_id" in system["content"]
            assert set(data) == {"lead_group", "candidates"}
            ids = [p["persona_id"] for p in data["candidates"]]
            level = data["lead_group"]["seniority"]
            self.reviews.extend((level, pid) for pid in ids)
            assert body["response_format"]["json_schema"]["strict"]
            assert "reasoning_effort" not in body
            content = json.dumps({"selected_persona_ids": [self.bad_id] if self.bad_id else ids[:1]})
        return io.BytesIO(json.dumps({"choices": [{"finish_reason": "stop", "message": {
            "content": content}}]}).encode())


class PersonaSelectionTests(unittest.TestCase):
    def setUp(self):
        self.fixture = SelectionFixture()
        self.campaign, self.run = str(uuid4()), str(uuid4())
        self.addCleanup(patch.stopall)
        patch.dict(os.environ, {"GROQ_API_KEY": "fixture"}).start()
        patch("backend.app.database_request", side_effect=self.fixture.db).start()
        patch("backend.chunk_selection.urlopen", side_effect=self.fixture.groq).start()

    def call(self, revision, token="ab", method="POST"):
        raw = json.dumps({"simulation_id": self.run, "revision": revision}).encode()
        env = {"PATH_INFO": f"/api/campaigns/{self.campaign}/persona-selection", "REQUEST_METHOD": method,
               "CONTENT_TYPE": "application/json", "CONTENT_LENGTH": str(len(raw)), "wsgi.input": io.BytesIO(raw),
               "HTTP_AUTHORIZATION": "Bearer " + token * 32}
        status = []
        body = application(env, lambda s, h: status.append(int(s[:3])))
        return status[0], json.loads(body[0])

    def test_complete_review_shared_chunk_empty_chunk_and_stale_retries(self):
        code, data = self.call(-1)
        self.assertEqual((code, data["phase"]), (200, "chunks"))
        _, data = self.call(data["revision"])
        self.assertEqual((data["chunk_count"], data["phase"]), (2, "personas"))
        while data["phase"] != "complete":
            revision = data["revision"]
            code, data = self.call(revision)
            self.assertEqual(code, 200)
            self.assertEqual(self.call(revision), (200, data))
        self.assertEqual(self.call(-1), (200, data))
        self.assertEqual(data["simulation_id"], self.run)
        expected = [(s, pid) for s in ("head", "manager") for pid in self.fixture.ids]
        self.assertEqual(self.fixture.reviews, expected)
        self.assertEqual(data["profile_reviews"], len(expected))
        self.assertEqual(data["selected_persona_ids"], [self.fixture.ids[0], self.fixture.ids[-1]])
        for group in data["groups"]:
            self.assertEqual(group["selected_persona_ids"], data["selected_persona_ids"])

    def test_legacy_run_resumes_with_original_groups_and_prompts(self):
        groups = self.fixture.groups = [
            {"company": "Example", "location": "New York", "seniority": level, "rows": 2}
            for level in ("head", "manager")]
        groups[0].update(job_title="Revenue Lead", role="Revenue Operations")
        groups[1].update(job_title="Partnerships Lead", role="Business Development")
        self.fixture.ids = self.fixture.ids[:1]
        reviewed = []

        def capture(request, timeout):
            system, message = json.loads(request.data)["messages"]
            self.assertIn("job_title", system["content"])
            payload = json.loads(message["content"])
            if "chunk_index" in payload:
                self.assertEqual(list(unpack_groups(payload).values()), groups)
            else:
                reviewed.append(payload["lead_group"])
            return self.fixture.groq(request, timeout)

        with patch("backend.chunk_selection.urlopen", side_effect=capture):
            status, result = self.call(-1)
            self.fixture.runs[(self.campaign, self.fixture.owner, self.run)]["state"].pop("legacy_groups")
            while status == 200 and result["phase"] != "complete":
                status, result = self.call(result["revision"])
        self.assertEqual(status, 200)
        self.assertEqual(reviewed, groups)
        self.assertEqual([row["source"] for row in result["groups"]], groups)

    def test_invalid_response_does_not_advance_then_resume(self):
        self.call(-1)
        _, first = self.call(0)
        self.fixture.bad_id = str(uuid4())
        self.assertEqual(self.call(first["revision"])[0], 502)
        self.assertEqual(self.call(-1)[1], first)
        self.fixture.bad_id = None
        self.assertEqual(self.call(first["revision"])[1]["profile_reviews"], BATCH_SIZE)

    def test_old_run_with_copied_reasons_stops_before_profile_lookup(self):
        self.call(-1)
        _, started = self.call(0)
        key = (self.campaign, self.fixture.owner, self.run)
        state = self.fixture.runs[key]["state"]
        state.pop("checked_chunk_evidence")
        for group in state["groups"]:
            for match in group["matches"]:
                match["reason"] = "GTM head USA Software"
        with patch("backend.chunk_selection.urlopen") as groq:
            status, data = self.call(started["revision"])
        self.assertEqual(status, 409)
        self.assertIn("Start a new simulation", data["error"])
        groq.assert_not_called()
        self.assertEqual(self.fixture.runs[key]["revision"], started["revision"])

    def test_blanket_rejection_leaves_the_chunk_checkpoint_available(self):
        _, first = self.call(-1)
        rejected = {"choices": [{"finish_reason": "stop",
                                 "message": {"content": "1-2 | none No matching chunk"}}]}
        with patch("backend.chunk_selection.urlopen", return_value=io.BytesIO(json.dumps(rejected).encode())):
            status, _ = self.call(first["revision"])
        self.assertEqual(status, 200)
        _, held = self.call(-1)
        self.assertEqual((held["phase"], held["group_count"]), ("chunks", 0))
        self.assertIn("Reply line 1", held["chunk_warning"])
        _, resumed = self.call(held["revision"])
        self.assertEqual(resumed["phase"], "personas")
        self.assertNotIn("chunk_warning", resumed)

    def test_invalid_line_in_a_finished_answer_leaves_only_that_group_pending(self):
        self.call(-1)
        reply = {"choices": [{"finish_reason": "stop", "message": {"content":
                 "1 | direct india/performance-marketing/junior Comparable scope.\n2 | direct 999 Invalid."}}]}
        with patch("backend.chunk_selection.urlopen", return_value=io.BytesIO(json.dumps(reply).encode())) as http:
            status, saved = self.call(0)
            self.assertEqual((status, saved["phase"], saved["group_count"]), (200, "chunks", 1))
            self.assertIn("Reply line 2, group 2", saved["chunk_warning"])
            self.assertEqual(self.call(0), (200, saved))
            http.assert_called_once()
        def resume(request, timeout):
            data = json.loads(json.loads(request.data)["messages"][1]["content"])
            self.assertEqual(unpack_groups(data), {"1": self.fixture.groups[1]})
            return self.fixture.groq(request, timeout)
        with patch("backend.chunk_selection.urlopen", side_effect=resume):
            _, done = self.call(saved["revision"])
        self.assertEqual((done["phase"], done["group_count"]), ("personas", 2))
        self.assertNotIn("chunk_warning", done)

    def test_cutoff_can_resume_sparse_groups_without_skipping_or_repeating_one(self):
        self.call(-1)
        reply = {"choices": [{"finish_reason": "length", "message": {"content":
                 "2 | direct india/performance-marketing/junior Comparable duties.\n1 | direct india/enterprise-applications/head Incomp"}}]}
        with patch("backend.chunk_selection.urlopen", return_value=io.BytesIO(json.dumps(reply).encode())) as http:
            status, saved = self.call(0)
            self.assertEqual((status, saved["phase"], saved["group_count"]), (200, "chunks", 1))
            self.assertEqual(self.call(0), (200, saved))
            http.assert_called_once()

        def resume(request, timeout):
            data = json.loads(json.loads(request.data)["messages"][1]["content"])
            self.assertEqual(unpack_groups(data), {"1": self.fixture.groups[0]})
            return self.fixture.groq(request, timeout)

        with patch("backend.chunk_selection.urlopen", side_effect=resume) as http:
            status, done = self.call(saved["revision"])
            http.assert_called_once()
        self.assertEqual((status, done["phase"], done["group_count"]), (200, "personas", 2))
        state = self.fixture.runs[(self.campaign, self.fixture.owner, self.run)]["state"]
        self.assertEqual([g["source"] for g in state["groups"]], self.fixture.groups)
        self.assertEqual([job["groups"] for job in state["chunks"]], [[0, 1], [0]])

    def test_cutoff_with_only_reasoning_leaves_checkpoint_intact(self):
        _, first = self.call(-1)
        reply = {"choices": [{"finish_reason": "length", "message": {"content": "", "reasoning": "private"}}],
                 "usage": {"completion_tokens": 2560}}
        with patch("backend.chunk_selection.urlopen", return_value=io.BytesIO(json.dumps(reply).encode())):
            status, failed = self.call(first["revision"])
        self.assertEqual(status, 502)
        self.assertIn("2560 completion tokens", failed["error"])
        self.assertNotIn("private", failed["error"])
        self.assertEqual(self.call(-1), (200, first))

    def test_access_and_empty_audience(self):
        self.call(-1)
        self.assertEqual(self.call(-1, token="cd")[0], 404)
        self.assertEqual(self.call(0, token="cd")[0], 404)
        self.assertEqual(self.call(0, method="GET")[0], 405)
        self.run = str(uuid4())
        self.fixture.groups.clear()
        self.assertEqual(self.call(-1)[0], 422)

    def test_empty_matches_and_batch_shrink(self):
        profiles = [{"persona_id": i} for i in self.fixture.ids[:4]]
        with patch("backend.persona_selection.groq_completion",
                   side_effect=[RequestTooLarge(), {"selected_persona_ids": []}]) as groq:
            self.assertEqual(assess(self.fixture.groups[0], profiles, "judge work", "model"), (2, []))
            self.assertEqual(groq.call_args.args[1]["candidates"], profiles[:2])
        with patch("backend.persona_selection.groq_completion",
                   return_value={"selected_persona_ids": [self.fixture.ids[0]] * 2}):
            with self.assertRaises(ApiError):
                assess(self.fixture.groups[0], profiles, "judge work", "model")
