import io
import json
import os
import unittest
from unittest.mock import patch
from urllib.error import HTTPError
from uuid import uuid4

from backend.app import application, guest_owner
from backend.chunk_selection import catalogue, chunk_references, pack_groups, parse_decisions


def unpack_groups(inputs):
    if "lead_contexts" in inputs:
        rows = {}
        for cells in inputs["lead_contexts"]:
            context = dict(zip(inputs["context_columns"], cells))
            fields = {key: context[key] for key in ("department", "seniority", "country")}
            for ref, cells in context["groups"].items():
                rows[ref] = {**fields, **dict(zip(inputs["group_columns"], cells))}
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
        self.assertNotIn("response_format", body)
        system, user = body["messages"]
        self.assertIn('public."uploaded-leads"', system["content"])
        self.assertNotIn("Acme", system["content"])
        data = json.loads(user["content"])
        self.assertEqual(len(data["chunk_index"]["chunks"]), len(catalogue()[2]))
        refs = list(catalogue()[2])
        ref = data["chunk_index"]["chunks"][refs.index(self.chosen)][0] if self.chosen in refs else "unlisted"
        reply = f"1-{len(unpack_groups(data))} | direct {ref} Comparable scope."
        return io.BytesIO(json.dumps({"choices": [{"finish_reason": "stop", "message": {"content": reply}}]}).encode())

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
        self.assertEqual(dict(zip(payload["context_columns"], payload["lead_contexts"][0])), {**common, "groups": {
            "1": [28, "IT Services & Consulting"], "3": [23, "Insurance"]}})
        directory = payload["chunk_index"]
        candidates = [dict(zip(directory["columns"], cells)) for cells in directory["chunks"]]
        self.assertTrue(any((r["country"], r["department"], r["seniority"], r["industry"]) ==
                            ("India", "Human Resources", "CXO", "IT Consulting and Systems Integration")
                            for r in candidates))

    def test_unsubstantiated_no_match_is_not_a_completed_decision(self):
        known = [{"department": "Human Resources", "seniority": "C-suite", "country": "India", "rows": 28}]
        by_id = catalogue()[2]
        for line in ("1 | none No matching chunk", "1 | none ? No function supplied",
                     "1 | none 9999 Wrong duties", "1 | none india/human-resources/cxo", "1 | none india/human-resources/cxo No matching chunk",
                     "1 | none india/human-resources/cxo country Wrong territory"):
            with self.subTest(line=line):
                rows, issue = parse_decisions(line, known, by_id)
                self.assertEqual(rows, [])
                self.assertIsNotNone(issue)
        unknown = [{"department": None, "rows": 1}]
        rows, issue = parse_decisions("1 | none ? No function supplied", unknown, by_id)
        self.assertEqual(rows[0]["matches"], [])
        self.assertIsNone(issue)

    def test_many_groups_can_share_a_chunk_but_row_numbers_and_copied_evidence_fail(self):
        by_id = catalogue()[2]
        groups = [{"country": "India", "department": "Human Resources", "seniority": "C-suite",
                   "industry": industry, "rows": 1} for industry in ("SaaS", "Hospitals", "Insurance")]
        echo = "Human Resources C-suite India SaaS"
        for reply in (f"1 | direct 1 {echo}", f"1-3 | direct india/human-resources/cxo {echo}"):
            rows, warning = parse_decisions(reply, groups, by_id)
            self.assertFalse(rows)
            self.assertTrue(warning)
        rows, warning = parse_decisions("1-3 | proxy india/human-resources/cxo "
                                        "Chief people officers share HR authority across sectors.", groups, by_id)
        self.assertIsNone(warning)
        self.assertEqual(len(rows), 3)
        self.assertEqual(len({row["matches"][0]["chunk_id"] for row in rows}), 1)

    def test_no_match_accepts_labeled_and_grounded_prose_comparisons(self):
        groups = [{"department": "Human Resources", "industry": "SaaS", "country": "India", "rows": 3}]
        by_id = catalogue()[2]
        prefix = "1 | none india/performance-marketing/junior "
        for explanation in ("Industry: SaaS software differs from Advertising Agencies.",
                            "Sector – SaaS software differs from Advertising Agencies.",
                            "The SaaS employer operates differently from Advertising Agencies."):
            with self.subTest(explanation=explanation):
                rows, warning = parse_decisions(prefix + explanation, groups, by_id)
                self.assertIsNone(warning)
                self.assertEqual(rows[0]["matches"], [])
                self.assertIn("Advertising Agencies", rows[0]["note"])
        for unsupported in ("Industry:", "Industry: ---", "No matching chunk", "SaaS / Advertising Agencies",
                            "Location: different countries"):
            with self.subTest(unsupported=unsupported):
                rows, warning = parse_decisions(prefix + unsupported, groups, by_id)
                self.assertFalse(rows)
                self.assertTrue(warning)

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
        reply = {"choices": [{"finish_reason": "length", "message": {"content":
                 "1 | direct india/performance-marketing/junior Comparable scope.\n3 | proxy india/enterprise-applications/head Adjacent sector.\n2 | direct india/learning-and-development/mid Part"}}]}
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
            return io.BytesIO(json.dumps({"choices": [{"finish_reason": "stop",
                "message": {"content": "1 | none india/performance-marketing/junior work Paid advertising duties differ from the supplied commercial role."}}]}).encode())
        self.http.side_effect = lambda *a, **kw: reply()
        status, data = self.call()
        self.assertEqual((status, data["requested_chunk_ids"]), (200, []))

    def test_compact_decisions_are_complete_ranked_and_mapped_by_explicit_reference(self):
        by_id = catalogue()[2]
        first, second = list(by_id)[:2]
        groups = [{"rows": n} for n in (1, 2, 3, 4, 100000)]
        answer = ("4 | none ? Missing function.\n"
                  "2-3,5 | proxy india/enterprise-applications/head Adjacent industry. | direct india/performance-marketing/junior Shared duties. | note Ambiguous title.\n"
                  "1 | direct india/performance-marketing/junior Comparable scope.")
        rows, issue = parse_decisions(answer, groups, by_id)
        self.assertIsNone(issue)
        self.assertEqual(rows[0]["matches"][0]["chunk_id"], first)
        self.assertEqual([row["lead_count"] for row in rows], [g["rows"] for g in groups])
        self.assertEqual([m["chunk_id"] for m in rows[1]["matches"]], [second, first])
        self.assertEqual(rows[2]["note"], "Ambiguous title.")
        self.assertIn("at most", rows[4]["note"])
        self.assertEqual(rows[3]["matches"], [])
        self.assertEqual(rows[3]["note"], "Missing function.")
        for bad in ("", "1 | direct india/performance-marketing/junior Missing group", "1,1-5 | none Unknown.",
                    "0-5 | none Unknown.", "1-6 | none Unknown.", "1-5 | direct 99 Unknown.",
                    "1-5 | direct india/performance-marketing/junior A. | proxy india/performance-marketing/junior B.", "1-5 | note Ambiguous.",
                    "1-5 | none Unknown. | direct india/performance-marketing/junior B.", "1-5 | proxy india/enterprise-applications/head"):
            with self.subTest(bad=bad):
                self.assertIsNotNone(parse_decisions(bad, groups, by_id)[1])

    def test_independent_decisions_survive_bad_and_conflicting_choices(self):
        groups = [{"rows": 1}] * 4
        answer = ("Group 1: DIRECT: #india/human-resources/cxo Shared scope.\n"
                  "| 1 | direct india/human-resources/cxo Shared scope. |\n"
                  "2,3 | proxy india/people-operations/director Different sector.\n"
                  "3 | direct india/human-resources/cxo Shared scope.\n"
                  "4 | direct 999 Unlisted reference.")
        rows, issue = parse_decisions(answer, groups, catalogue()[2])
        self.assertEqual([row["group_index"] for row in rows], [0, 1])
        self.assertIn("line 4, group 3", issue)
        self.assertIn("different decisions", issue)
        missing, issue = parse_decisions("1 | direct india/performance-marketing/junior Good.\nambiguous continuation", groups, catalogue()[2])
        self.assertEqual(missing, [])
        self.assertIn("line 2", issue)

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
