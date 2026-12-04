import io
import json
import os
import unittest
from unittest.mock import patch
from urllib.error import HTTPError
from uuid import uuid4

from backend.app import application, guest_owner
from backend.chunk_selection import catalogue, chunk_references, pack_groups, parse_decisions


MARKETING = "india/performance-marketing/junior"
APPLICATIONS = "india/enterprise-applications/head"
HR = "india/human-resources/cxo"


def choice(ref, fit="direct", why="Comparable duties."):
    return {"ref": ref, "fit": fit, "why": why}


def decision(groups, *choices):
    return {"groups": list(groups), "choices": list(choices)}


def completion(*decisions, cutoff=False):
    content = json.dumps({"decisions": decisions})
    if cutoff:
        content = content[:-2] + ', {"groups": [1], "choices": [{"why": "unfinished'
    return {"choices": [{"finish_reason": "length" if cutoff else "stop", "message": {"content": content}}]}


def unpack_groups(inputs):
    if "lead_contexts" in inputs:
        rows = {}
        for cells in inputs["lead_contexts"]:
            context = dict(zip(inputs["context_columns"], cells))
            fields = {key: context[key] for key in ("department", "seniority", "country")}
            for number, industry, *counts in context["groups"]:
                rows[str(number)] = {**fields, "industry": industry, "rows": counts[0] if counts else 1}
        return dict(sorted(rows.items(), key=lambda item: int(item[0])))
    if "group_columns" not in inputs:
        return inputs["groups"]
    columns = inputs["group_columns"]
    defaults = inputs["group_defaults"]
    return {ref: dict(zip(columns, [*cells, *(defaults[key] for key in columns[len(cells):])]))
            for ref, cells in inputs["groups"].items()}


class ChunkSelectionTests(unittest.TestCase):
    def setUp(self):
        self.env = {"PATH_INFO": f"/api/campaigns/{uuid4()}/chunk-selection",
                    "REQUEST_METHOD": "POST", "HTTP_AUTHORIZATION": "Bearer " + "ef" * 32}
        self.groups = [{"company": "Acme", "role": "GTM", "seniority": "head",
                        "location": "New York", "rows": i + 1} for i in range(114)]
        self.audience = {"groups": self.groups, "total_rows": sum(g["rows"] for g in self.groups)}
        self.db = patch("backend.app.database_request", return_value=self.audience).start()
        self.http = patch("backend.chunk_selection.urlopen", side_effect=self.groq).start()
        patch.dict(os.environ, {"GROQ_API_KEY": "fixture", "GROQ_MODEL": "openai/gpt-oss-20b"}).start()
        self.addCleanup(patch.stopall)
        self.chosen = next(c["chunk_id"] for c in catalogue()[2].values()
                           if c["department"] == "GTM" and c["country"] == "USA")

    def call(self, query=""):
        self.env["QUERY_STRING"] = query
        statuses = []
        body = application(self.env, lambda status, headers: statuses.append(int(status[:3])))
        return statuses[0], json.loads(body[0])

    def groq(self, request, timeout):
        body = json.loads(request.data)
        self.assertEqual(request.full_url, "https://api.groq.com/openai/v1/chat/completions")
        self.assertEqual(request.get_header("Authorization"), "Bearer fixture")
        self.assertTrue(body["response_format"]["json_schema"]["strict"])
        system, user = body["messages"]
        self.assertIn('public."uploaded-leads"', system["content"])
        self.assertNotIn("Acme", system["content"])
        data = json.loads(user["content"])
        self.assertEqual(len(data["chunk_index"]["chunks"]), len(catalogue()[2]))
        refs = list(catalogue()[2])
        ref = data["chunk_index"]["chunks"][refs.index(self.chosen)][0] if self.chosen in refs else "unlisted"
        reply = completion(decision(range(1, len(unpack_groups(data)) + 1), choice(ref)))
        return io.BytesIO(json.dumps(reply).encode())

    def test_one_request_contains_every_group_and_the_complete_index(self):
        status, data = self.call()
        self.assertEqual(status, 200)
        self.db.assert_called_once_with("POST", {}, {"p_campaign": self.env["PATH_INFO"].split("/")[3],
            "p_owner": guest_owner(self.env)}, "rpc/group_campaign_audience")
        self.http.assert_called_once()
        body = json.loads(self.http.call_args.args[0].data)
        self.assertEqual(body["max_completion_tokens"], 2560)
        self.assertEqual(body["reasoning_effort"], "low")
        inputs = json.loads(body["messages"][1]["content"])
        self.assertEqual(unpack_groups(inputs), {str(i): g for i, g in enumerate(self.groups, 1)})
        index = inputs["chunk_index"]
        self.assertEqual(index["columns"][0], "chunk_ref")
        refs = chunk_references(catalogue(True)[2])
        self.assertEqual(index["chunks"], [[refs[row[0]], *row[1:]] for row in catalogue(True)[1]["chunks"]])
        self.assertEqual(data["requested_chunk_ids"], [self.chosen])
        self.assertIsNone(data["next_offset"])
        self.assertEqual([r["source"] for r in data["groups"]], self.groups)

    def test_schema_limits_comparisons_to_listed_refs_and_requires_reasons(self):
        self.call()
        request = json.loads(self.http.call_args.args[0].data)
        fmt = request["response_format"]["json_schema"]
        self.assertTrue(fmt["strict"])
        decisions = fmt["schema"]["properties"]["decisions"]
        self.assertEqual(decisions["minItems"], 1)
        block = decisions["items"]["properties"]
        self.assertEqual(block["groups"]["items"]["maximum"], len(self.groups))
        self.assertEqual(block["choices"]["minItems"], 1)
        picked = block["choices"]["items"]
        self.assertEqual(set(picked["required"]), {"ref", "fit", "why"})
        options = picked["properties"]
        refs = set(chunk_references(catalogue()[2]).values())
        self.assertEqual(set(options["ref"]["enum"]), refs)
        self.assertNotIn("missing_role", options["fit"]["enum"])
        self.assertGreater(options["why"]["minLength"], 0)
        self.groups[0]["role"] = None
        self.call()
        schema = json.loads(self.http.call_args.args[0].data)["response_format"]["json_schema"]["schema"]
        options = schema["properties"]["decisions"]["items"]["properties"]["choices"]["items"]["properties"]
        self.assertEqual(set(options["ref"]["enum"]), refs | {"?"})
        self.assertIn("missing_role", options["fit"]["enum"])

    def test_old_checkpoint_sends_only_remaining_groups_in_one_request(self):
        _, initial = self.call()
        self.http.reset_mock()
        status, result = self.call(f"offset=6&snapshot={initial['snapshot']}")
        self.assertEqual(status, 200)
        self.http.assert_called_once()
        body = json.loads(self.http.call_args.args[0].data)
        self.assertEqual(list(unpack_groups(json.loads(body["messages"][1]["content"])).values()), self.groups[6:])
        self.assertIsNone(result["next_offset"])
        self.assertEqual([r["group_index"] for r in result["groups"]], list(range(6, 114)))
        self.assertEqual([r["lead_count"] for r in result["groups"]], [r["rows"] for r in self.groups[6:]])

    def test_group_table_round_trips_nulls_overrides_counts_and_legacy_shapes(self):
        regular = [{"industry": i, "department": d, "country": c, "rows": n}
                   for n, (i, d, c) in enumerate([
                       ("Software", "HR", "India"), ("Software", "HR", "India"),
                       ("Retail", None, "India"), (None, "HR", None), ("", "HR", "UK")], 1)]
        for groups in (regular, regular[:1], [], [{"company": "A", "rows": 1}, {"role": None, "rows": 2}]):
            with self.subTest(groups=groups):
                packed = json.loads(json.dumps(pack_groups(groups)))
                self.assertEqual(list(unpack_groups(packed).values()), groups)
        table = pack_groups(regular)
        self.assertEqual(table["group_defaults"], {"department": "HR", "country": "India"})
        self.assertEqual(table["groups"][1], [1, "Software"])
        self.assertEqual(table["group_columns"], ["rows", "industry", "country", "department"])
        self.assertEqual(table["groups"][4], [4, None, None])

    def test_context_groups_and_candidate_dimensions_survive_the_request(self):
        common = {"country": "India", "seniority": "C-suite", "department": "Human Resources"}
        self.groups[:] = [{**common, "industry": "IT Services & Consulting", "rows": 28},
                          {**common, "department": None, "industry": None, "rows": 1},
                          {**common, "industry": "Insurance", "rows": 23}]
        self.audience["total_rows"] = 52
        status, _ = self.call()
        self.assertEqual(status, 200)
        payload = json.loads(json.loads(self.http.call_args.args[0].data)["messages"][1]["content"])
        self.assertEqual(list(unpack_groups(payload).values()), self.groups)
        self.assertEqual(dict(zip(payload["context_columns"], payload["lead_contexts"][0])), {**common, "groups": [
            [1, "IT Services & Consulting", 28], [3, "Insurance", 23]]})
        directory = payload["chunk_index"]
        candidates = [dict(zip(directory["columns"], cells)) for cells in directory["chunks"]]
        self.assertTrue(any((r["chunk_ref"], r["industry"]) == (HR, "IT Consulting and Systems Integration")
                            for r in candidates))

        refs = chunk_references(catalogue()[2])
        indexed = {row["chunk_ref"]: row for row in candidates}
        for cid, chunk in catalogue()[2].items():
            row = indexed[refs[cid]]
            self.assertEqual(row["summary"], chunk["summary"])
            self.assertEqual(row["industry"], chunk["industry"])
            self.assertEqual(row.get("persona_count", directory.get("personas_per_chunk")), chunk["persona_count"])
            self.assertCountEqual([row["title_prefix"] + title for title in row["title_suffixes"].split(" / ")],
                                  chunk["job_titles"])

    def test_unsubstantiated_no_match_is_not_a_completed_decision(self):
        known = [{"department": "Human Resources", "seniority": "C-suite", "country": "India", "rows": 28}]
        by_id = catalogue()[2]
        for picked in (choice("?", "missing_role"), choice("999", "reject_country"),
                       choice(HR, "reject_work", ""), choice(HR, "reject_work", "No matches"),
                       choice(HR, "reject_country", "Wrong territory")):
            rows, issue = parse_decisions({"decisions": [decision([1], picked)]}, known, by_id)
            self.assertEqual(rows, [])
            self.assertTrue(issue)
        unknown = [{"department": None, "rows": 1}]
        rows, issue = parse_decisions({"decisions": [decision([1], choice("?", "missing_role", "No role."))]},
                                      unknown, by_id)
        self.assertEqual(rows[0]["matches"], [])
        self.assertIsNone(issue)

    def test_many_groups_can_share_a_chunk_but_row_numbers_and_copied_evidence_fail(self):
        by_id = catalogue()[2]
        groups = [{"country": "India", "department": "Human Resources", "seniority": "C-suite",
                   "industry": industry, "rows": 1} for industry in ("SaaS", "Hospitals", "Insurance")]
        for ref in ("1", HR):
            picked = choice(ref, why="Human Resources C-suite India SaaS")
            rows, warning = parse_decisions({"decisions": [decision([1, 2, 3], picked)]}, groups, by_id)
            self.assertFalse(rows)
            self.assertTrue(warning)
        picked = choice(HR, "proxy", "Chief people officers share HR authority across sectors.")
        rows, warning = parse_decisions({"decisions": [decision([1, 2, 3], picked)]}, groups, by_id)
        self.assertIsNone(warning)
        self.assertEqual(len(rows), 3)
        self.assertEqual(len({row["matches"][0]["chunk_id"] for row in rows}), 1)

    def test_rejection_explains_both_sides_in_free_text(self):
        groups = [{"department": "Human Resources", "industry": "SaaS", "country": "India", "rows": 3}]
        by_id = catalogue()[2]
        for reason in ("SaaS software differs from Advertising Agencies.",
                       "The SaaS employer operates differently from advertising agencies."):
            answer = {"decisions": [decision([1], choice(MARKETING, "reject_industry", reason))]}
            rows, warning = parse_decisions(answer, groups, by_id)
            self.assertIsNone(warning)
            self.assertEqual(rows[0]["matches"], [])
            self.assertIn(reason, rows[0]["note"])
        for picked in (choice(MARKETING, "reject_industry", "No matching chunk."),
                       choice(MARKETING, "reject_country", "India is a different country.")):
            self.assertTrue(parse_decisions({"decisions": [decision([1], picked)]}, groups, by_id)[1])

    def test_named_chunk_references_remain_unique_when_dimensions_repeat(self):
        one = dict(country="India", department="Operations", seniority="Head")
        rows = {"id-a": one, "id-b": dict(one, industry="SaaS"), "id-c": dict(one, country="UK")}
        refs = chunk_references(rows)
        self.assertEqual(len(set(refs.values())), 3)
        self.assertEqual(refs, chunk_references(dict(reversed(list(rows.items())))))

    def test_directory_titles_roundtrip(self):
        _, directory, chunks, _ = catalogue()
        for entry in directory["chunks"]:
            row = dict(zip(directory["columns"], entry))
            chunk = chunks[row["chunk_id"]]
            examples = [row["title_prefix"] + part for part in row["example_titles"]]
            self.assertEqual(examples, [chunk["job_titles"][i] for i in chunk["example_title_indices"]])
            self.assertEqual(row["summary"], chunk["summary"])
            self.assertEqual((row["company_count"], row["persona_count"]),
                             (chunk["company_count"], chunk["persona_count"]))
            self.assertEqual(directory["company_size_band_sets"][row["size_band_set_index"]],
                             chunk["company_size_bands"])
            titles = examples + [row["title_prefix"] + p for p in row["additional_job_titles"]]
            self.assertCountEqual(titles, chunk["job_titles"])

    def test_truncated_answer_surfaces_without_splitting(self):
        self.http.side_effect = lambda *a, **kw: io.BytesIO(
            json.dumps({"choices": [{"finish_reason": "length"}]}).encode())
        status, result = self.call()
        self.assertEqual(status, 502)
        self.assertIn("114 lead groups", result["error"])
        self.assertIn("output limit", result["error"])
        self.http.assert_called_once()

    def test_cutoff_page_saves_only_a_validated_prefix_and_returns_its_cursor(self):
        reply = completion(decision([1], choice(MARKETING)), decision([3], choice(APPLICATIONS)), cutoff=True)
        self.http.side_effect = lambda *a, **kw: io.BytesIO(json.dumps(reply).encode())
        status, page = self.call()
        self.assertEqual(status, 200)
        self.assertEqual([row["group_index"] for row in page["groups"]], [0])
        self.assertEqual(page["next_offset"], 1)
        self.assertEqual(page["requested_chunk_ids"], [list(catalogue()[2])[0]])
        self.http.assert_called_once()

    def test_custom_model_does_not_receive_gpt_oss_parameters(self):
        with patch.dict(os.environ, {"GROQ_MODEL": "another-model"}):
            self.assertEqual(self.call()[0], 200)
            body = json.loads(self.http.call_args.args[0].data)
            self.assertNotIn("reasoning_effort", body)
            self.assertNotIn("max_completion_tokens", body)

    def test_rejects_unlisted_chunk_and_validates_empty_matches(self):
        self.chosen = str(uuid4())
        self.assertEqual(self.call()[0], 502)
        self.groups[:] = self.groups[:1]
        self.audience["total_rows"] = 1
        def reply():
            picked = choice(MARKETING, "reject_work", "Paid search duties differ from GTM leadership.")
            return io.BytesIO(json.dumps(completion(decision([1], picked))).encode())
        self.http.side_effect = lambda *a, **kw: reply()
        status, data = self.call()
        self.assertEqual((status, data["requested_chunk_ids"]), (200, []))

    def test_compact_decisions_are_complete_ranked_and_mapped_by_explicit_reference(self):
        by_id = catalogue()[2]
        first, second = list(by_id)[:2]
        groups = [{"rows": n} for n in (1, 2, 3, 4, 100000)]
        answer = {"decisions": [decision([4], choice("?", "missing_role", "Missing function.")),
                                decision([2, 3, 5], choice(APPLICATIONS, "proxy"), choice(MARKETING)),
                                decision([1], choice(MARKETING))]}
        rows, issue = parse_decisions(answer, groups, by_id)
        self.assertIsNone(issue)
        self.assertEqual(rows[0]["matches"][0]["chunk_id"], first)
        self.assertEqual([row["lead_count"] for row in rows], [g["rows"] for g in groups])
        self.assertEqual([m["chunk_id"] for m in rows[1]["matches"]], [second, first])
        self.assertIn("at most", rows[4]["note"])
        self.assertEqual(rows[3]["matches"], [])
        self.assertEqual(rows[3]["note"], "Missing function.")
        for bad in ([], [decision([1], choice(HR))], [decision([0, 5], choice(HR))],
                    [decision([1, 6], choice(HR))], [decision([True], choice(HR))],
                    [decision([1], choice("99"))], [decision([1], choice(HR), choice(HR, "proxy"))],
                    [decision([1])], [decision([1], choice("?", "missing_role"), choice(HR))]):
            self.assertTrue(parse_decisions({"decisions": bad}, groups, by_id)[1])

    def test_independent_decisions_survive_bad_and_conflicting_choices(self):
        groups = [{"rows": 1}] * 4
        valid = decision([1], choice(HR))
        answer = {"decisions": [valid, valid, decision([2, 3], choice(MARKETING, "proxy")),
                                decision([3], choice(HR)), decision([4], choice("unlisted"))]}
        rows, issue = parse_decisions(answer, groups, catalogue()[2])
        self.assertEqual([row["group_index"] for row in rows], [0, 1])
        self.assertIn("Decision 4, group 3", issue)
        self.assertIn("different decisions", issue)
        rows, issue = parse_decisions({"decisions": [valid, {}]}, groups, catalogue()[2])
        self.assertFalse(rows)
        self.assertIn("Decision 2", issue)

    def test_stale_snapshot_empty_input_missing_key_and_auth(self):
        self.assertEqual(self.call("offset=1&snapshot=stale")[0], 409)
        with patch.dict(os.environ, {"GROQ_API_KEY": ""}):
            self.assertEqual(self.call()[0], 503)
            self.db.return_value = {"groups": [], "total_rows": 0}
            status, result = self.call()
            self.assertEqual((status, result["groups"]), (200, []))
        del self.env["HTTP_AUTHORIZATION"]
        self.db.reset_mock()
        self.assertEqual(self.call()[0], 401)
        self.db.assert_not_called()
        self.http.assert_not_called()

    def test_quota_wait_and_category_reach_client_without_account_details(self):
        for message, retry, expected, quota in [
            ("Account private_org on tokens per minute (TPM). Limit 8000, Used 7000, "
             "Requested 1800. Please try again in 4.2s.", "3", "5", "tokens per minute"),
            ("on requests per day (RPD). Please try again in 2h1m3s.", None, "7263", "requests per day"),
            ("Quota exhausted", "12", "12", "rate"),
            ("Quota exhausted", None, None, "rate"),
        ]:
            with self.subTest(message=message, retry=retry):
                body = io.BytesIO(json.dumps({"error": {"message": message}}).encode())
                self.http.side_effect = HTTPError("test", 429, "quota", {"Retry-After": retry}, body)
                response = {}
                def capture(status, headers):
                    response.update(status=status, headers=dict(headers))
                data = json.loads(application(self.env, capture)[0])
                self.assertTrue(response["status"].startswith("429 "))
                self.assertEqual(response["headers"].get("Retry-After"), expected)
                self.assertIn(quota, data["error"])
                self.assertNotIn("private_org", data["error"])

    def test_groq_bad_request_reports_the_stage_and_safe_provider_details(self):
        for error, category in [
            ({"code": "context_length_exceeded"}, "context window"),
            ({"code": "json_validate_failed", "failed_generation": "private lead"}, "JSON format"),
            ({"message": "invalid JSON schema containing private lead", "param": "response_format"}, "schema"),
            ({"message": "unsupported max_completion_tokens"}, "completion-token"),
            ({"code": "model_decommissioned"}, "GROQ_MODEL"),
            ({"type": "invalid_request_error", "message": "private lead"}, "recognized cause"),
        ]:
            with self.subTest(error=error):
                self.http.reset_mock()
                self.http.side_effect = HTTPError("test", 400, "bad request", {"x-request-id": "req_test9"},
                                                  io.BytesIO(json.dumps({"error": error}).encode()))
                status, result = self.call()
                self.assertEqual(status, 502)
                self.assertIn("chunk selection for 114 lead groups", result["error"])
                self.assertIn(category, result["error"])
                for key in ("code", "type", "param"):
                    if key in error:
                        self.assertIn(error[key], result["error"])
                self.assertIn("request_id=req_test9", result["error"])
                self.assertNotIn("private lead", result["error"])
                self.http.assert_called_once()

    def test_oversized_requests_surface_without_resending(self):
        for code in (413, 429):
            with self.subTest(code=code):
                self.http.reset_mock()
                detail = {"error": {"message": "private_org on tokens per minute (TPM). "
                                    "Limit 8,000, Requested 9,500."}}
                self.http.side_effect = HTTPError("test", code, "too large", {},
                                                  io.BytesIO(json.dumps(detail).encode()))
                status, result = self.call()
                self.assertEqual(status, 413)
                self.assertIn("114 lead groups", result["error"])
                self.assertIn("8,000", result["error"])
                self.assertIn("9,500", result["error"])
                self.assertNotIn("private_org", result["error"])
                self.http.assert_called_once()
