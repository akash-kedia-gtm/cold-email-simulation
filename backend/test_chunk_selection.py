import io
import json
import os
import unittest
from unittest.mock import patch
from urllib.error import HTTPError
from uuid import uuid4

from backend.app import application, guest_owner
from backend.chunk_selection import catalogue, PAGE_SIZE, RequestTooLarge


class ChunkSelectionTests(unittest.TestCase):
    def setUp(self):
        self.env = {"PATH_INFO": f"/api/campaigns/{uuid4()}/chunk-selection",
                    "REQUEST_METHOD": "POST", "HTTP_AUTHORIZATION": "Bearer " + "ef" * 32}
        self.groups = [{"company": "Acme", "role": "GTM", "seniority": "head",
                        "location": "New York", "rows": i + 1} for i in range(PAGE_SIZE + 1)]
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
        rows = [{"group_index": i, "lead_count": g["rows"], "matches": [
            {"chunk_id": self.chosen, "fit": "direct", "reason": "Comparable scope."}], "note": ""}
            for i, g in enumerate(data["groups"])]
        result = {"groups": rows, "requested_chunk_ids": [self.chosen]}
        return io.BytesIO(json.dumps({"choices": [{"finish_reason": "stop",
            "message": {"content": json.dumps(result)}}]}).encode())

    def test_pages_preserve_source_counts_and_global_group_positions(self):
        status, first = self.call()
        self.assertEqual(status, 200)
        self.db.assert_called_once_with("POST", {}, {"p_campaign": self.env["PATH_INFO"].split("/")[3],
            "p_owner": guest_owner(self.env)}, "rpc/group_campaign_audience")
        self.assertEqual(first["requested_chunk_ids"], [self.chosen])
        self.assertEqual(first["next_offset"], PAGE_SIZE)
        status, last = self.call(f"offset={PAGE_SIZE}&snapshot={first['snapshot']}")
        self.assertEqual(status, 200)
        self.assertIsNone(last["next_offset"])
        self.assertEqual(last["groups"][0]["group_index"], PAGE_SIZE)
        self.assertEqual(last["groups"][0]["source"], self.groups[-1])
        self.assertEqual(last["groups"][0]["lead_count"], self.groups[-1]["rows"])

    def test_directory_titles_roundtrip_and_examples_survive_fallback(self):
        _, full, chunks, _ = catalogue()
        def check(directory):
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
                if "additional_job_titles" in row:
                    titles = examples + [row["title_prefix"] + p for p in row["additional_job_titles"]]
                    self.assertCountEqual(titles, chunk["job_titles"])
        check(full)
        def ask(prompt, directory, groups, model, key, budget):
            if "additional_job_titles" in directory["columns"]:
                raise RequestTooLarge
            check(directory)
            return {"groups": [{"group_index": i, "lead_count": g["rows"], "matches": [],
                    "note": "No fit."} for i, g in enumerate(groups)], "requested_chunk_ids": []}
        with patch("backend.chunk_selection.ask_groq", side_effect=ask):
            self.assertEqual(self.call()[0], 200)

    @patch("backend.chunk_selection.ask_groq")
    def test_provider_size_fallback_keeps_every_chunk(self, ask):
        def respond(prompt, directory, groups, model, key, budget):
            if "additional_job_titles" in directory["columns"]:
                raise RequestTooLarge
            self.assertEqual(set(catalogue()[2]), {r[0] for r in directory["chunks"]})
            self.assertTrue(all(r[1] for r in directory["chunks"]))
            return {"groups": [{"group_index": i, "lead_count": g["rows"],
                    "matches": [], "note": "No comparable work."}
                    for i, g in enumerate(groups)], "requested_chunk_ids": []}
        ask.side_effect = respond
        self.assertEqual(self.call()[0], 200)
        self.assertEqual(ask.call_count, 2)
        self.assertIn("additional_job_titles", catalogue()[1]["columns"])

    def test_rejects_unlisted_chunk_and_validates_empty_matches(self):
        self.chosen = str(uuid4())
        self.assertEqual(self.call()[0], 502)
        self.groups[:] = self.groups[:1]
        self.audience["total_rows"] = 1
        def reply():
            result = {"groups": [{"group_index": 0, "lead_count": 1, "matches": [],
                                  "note": "Insufficient information."}], "requested_chunk_ids": []}
            return io.BytesIO(json.dumps({"choices": [{"finish_reason": "stop",
                "message": {"content": json.dumps(result)}}]}).encode())
        self.http.side_effect = lambda *a, **kw: reply()
        status, data = self.call()
        self.assertEqual((status, data["requested_chunk_ids"]), (200, []))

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

    def test_oversized_request_reported_as_429_uses_smaller_payload(self):
        message = {"error": {"message": "on tokens per minute (TPM). Limit 8,000, Requested 9,500."}}
        large = HTTPError("test", 429, "quota", {}, io.BytesIO(json.dumps(message).encode()))
        def first_too_large(request, timeout):
            if self.http.call_count == 1:
                raise large
            return self.groq(request, timeout)
        self.http.side_effect = first_too_large
        self.assertEqual(self.call()[0], 200)
        self.assertEqual(self.http.call_count, 2)
