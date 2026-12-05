import io
import json
import os
import unittest
from urllib.error import HTTPError
from unittest.mock import patch
from uuid import UUID

from backend.app import application, guest_owner
from backend.groq_budget import MinuteBudget, QuotaWait, duration
from backend.lead_import import ApiError
from backend.persona_candidates import PROFILE_FIELDS, candidate_message, selected_ids

CAMPAIGN = "b3c3bf83-8915-487f-946c-8f8413cfd2ca"
INPUT_HASH = "a" * 64
QUERY = "shortlist_hash=" + INPUT_HASH + "&group_number=10"


def sample():
    group = {"group_number": 10, "industry": "Software", "department": "GTM", "seniority": "VP",
             "country": None, "lead_count": 12}
    other = dict(group, group_number=3, department="Marketing")
    candidates = [dict(group, persona_id=str(UUID(int=i+1)), similarity=1-i/110, embedding=[7],
                       best_group_number=10 if i % 3 else 3, current_title="VP Sales",
                       description="First" if i % 3 else "Second") for i in range(100)]
    return {"group_count": 114, "skipped_group_count": 0, "matched_groups": [other, group],
            "shortlist_hash": INPUT_HASH, "candidates": candidates}


class CandidatesTests(unittest.TestCase):
    def setUp(self):
        self.budget = MinuteBudget()
        self.addCleanup(patch.stopall)
        patch("backend.persona_candidates.BUDGET", self.budget).start()
        patch.dict(os.environ, {"GROQ_API_KEY": "fixture", "GROQ_MODEL": "openai/gpt-oss-20b"}).start()
        self.db = patch("backend.app.database_request", return_value=sample()).start()
        self.run = None
        self.db.side_effect = self.database
        self.send = patch("backend.persona_candidates.urlopen").start()
        patch("backend.app.wake_embeddings").start()

    def database(self, method, params, args, path):
        if path == "rpc/campaign_persona_candidates":
            return self.db.return_value
        if path == "rpc/read_simulation_run":
            return self.run
        if path == "rpc/save_simulation_group":
            return {"simulation_id": args["p_simulation"], "campaign_id": args["p_campaign"],
                    "shortlist_hash": args["p_shortlist_hash"], "group_number": args["p_group"],
                    "selected_persona_ids": args["p_ids"], "candidate_count": args["p_candidate_count"],
                    "model": args["p_model"], "request_id": args["p_request_id"]}
        raise AssertionError(path)

    def call(self, method="POST", query=QUERY, auth=True):
        self.env = {"PATH_INFO": f"/api/campaigns/{CAMPAIGN}/persona-candidates",
                    "REQUEST_METHOD": method, "QUERY_STRING": query}
        if auth:
            self.env["HTTP_AUTHORIZATION"] = "Bearer " + "01"*32
        response = []
        data = application(self.env, lambda status, headers: response.extend([int(status[:3]), dict(headers)]))
        return response[0], response[1], json.loads(data[0])

    def provider(self, refs, reason="stop"):
        obj = {"choices": [{"message": {"content": json.dumps({"selected_refs": refs})}, "finish_reason": reason}]}
        response = io.BytesIO(json.dumps(obj).encode())
        response.headers = {}
        self.send.return_value = response

    def test_preview_and_auth(self):
        status, _, data = self.call("GET", "")
        self.assertEqual(UUID(data.pop("simulation_id")).version, 4)
        self.assertEqual(data.pop("group_results"), {})
        self.assertEqual((status, data), (200, self.db.return_value))
        self.db.assert_called_once_with("POST", {}, {"p_campaign": CAMPAIGN, "p_owner": guest_owner(self.env),
                                       "p_expected_hash": None}, "rpc/campaign_persona_candidates")
        self.assertEqual(self.call(auth=False)[0], 401)
        self.assertEqual(self.call("DELETE")[0], 405)
        self.send.assert_not_called()

    def test_group_and_snapshot_required(self):
        for query in ("", "group_number=10", "shortlist_hash=bad&group_number=10",
                      "shortlist_hash="+INPUT_HASH, QUERY+"&group_number=1"):
            self.assertEqual(self.call(query=query)[0], 400)
        self.assertEqual(self.call(query=QUERY.replace("=10", "=2"))[0], 422)
        self.db.side_effect = ApiError(409, "Shortlist changed.")
        self.assertEqual(self.call()[0], 409)
        self.send.assert_not_called()

    def test_request_and_mapping(self):
        candidates = self.db.return_value["candidates"]
        refs = list(range(1, 101, 3))
        self.provider(refs[::-1])
        status, _, result = self.call()
        self.assertEqual(status, 200)
        self.assertEqual(self.db.call_args_list[-2].args[2]["p_expected_hash"], INPUT_HASH)
        self.assertEqual(self.db.call_args.args[-1], "rpc/save_simulation_group")
        self.assertEqual(self.db.call_args.args[2]["p_ids"], result["selected_persona_ids"])
        self.assertEqual(result["campaign_id"], CAMPAIGN)
        self.assertEqual(self.db.call_args.args[2]["p_simulation"], result["simulation_id"])
        self.assertEqual(result["selected_persona_ids"], [candidates[i-1]["persona_id"] for i in refs])
        self.assertEqual((result["group_number"], result["candidate_count"]), (10, 100))
        request = self.send.call_args.args[0]
        self.assertEqual(request.get_header("Authorization"), "Bearer fixture")
        body = json.loads(request.data)
        self.assertTrue(body["response_format"]["json_schema"]["strict"])
        payload = json.loads(body["messages"][1]["content"])
        self.assertEqual(payload["lead_group"], {"industry":"Software", "department":"GTM", "seniority":"VP", "country":"unknown"})
        profiles = payload["profiles"]
        self.assertEqual(len(profiles), 2)
        for profile in profiles:
            self.assertEqual(set(profile), {"refs", *PROFILE_FIELDS})
            for ref in profile["refs"]:
                self.assertEqual(profile["description"], candidates[ref-1]["description"])
        self.assertEqual(sorted(n for p in profiles for n in p["refs"]), list(range(1, 101)))

    def test_empty_and_all_can_match(self):
        for refs in ([], list(range(1, 101))):
            self.provider(refs)
            status, _, result = self.call()
            self.assertEqual(status, 200)
            self.assertEqual(len(result["selected_persona_ids"]), len(refs))

    def test_invalid_incomplete_and_inconsistent_results(self):
        rows = self.db.return_value["candidates"]
        profiles = candidate_message(self.db.return_value["matched_groups"][0], rows)["profiles"]
        for text in ("{}", "oops", '{"selected_refs":[true]}', '{"selected_refs":[101]}',
                     '{"selected_refs":[0]}', '{"selected_refs":[1,1]}', '{"selected_refs":[1]}'):
            with self.subTest(text=text), self.assertRaises(ApiError):
                selected_ids({"choices":[{"message":{"content":text},"finish_reason":"stop"}]}, rows, profiles)
        self.provider([], "length")
        self.assertEqual(self.call()[0], 502)

    def test_same_description_with_different_fields_stays_separate(self):
        payload = sample()
        payload["candidates"][0]["current_title"] = "Director"
        profiles = candidate_message(payload["matched_groups"][0], payload["candidates"])["profiles"]
        self.assertEqual(len(profiles), 3)
        self.assertEqual(profiles[0]["refs"], [1])

    def test_saved_group_retry_restores_receipt_without_calling_groq(self):
        run_id = "52de85cb-84e6-49a5-ad14-f164668f875a"
        self.provider([])
        status, _, original = self.call(query=QUERY+"&simulation_id="+run_id)
        self.assertEqual((status, original["simulation_id"]), (200, run_id))
        self.run = {"shortlist_hash": INPUT_HASH, "group_results": {"10": original}}
        self.send.reset_mock()
        self.db.reset_mock()
        self.assertEqual(self.call(query=QUERY+"&simulation_id="+run_id)[2], original)
        self.assertEqual(self.db.call_count, 1)
        self.send.assert_not_called()
        preview = self.call("GET", "simulation_id="+run_id)[2]
        self.assertEqual(preview["group_results"], {"10": original})
        self.assertEqual(preview["simulation_id"], run_id)
        self.assertEqual(self.call(query=QUERY.replace(INPUT_HASH, "f"*64)+"&simulation_id="+run_id)[0], 409)
        self.run["shortlist_hash"] = "c"*64
        self.assertNotEqual(self.call("GET", "simulation_id="+run_id)[2]["simulation_id"], run_id)
        self.assertEqual(self.call(query=QUERY+"&simulation_id=oops")[0], 400)

    def test_db_failure_does_not_report_selected_personas(self):
        self.provider([])
        def fail_write(method, params, args, path):
            if path == "rpc/save_simulation_group":
                raise ApiError(503, "Save unavailable")
            return self.database(method, params, args, path)
        self.db.side_effect = fail_write
        status, _, data = self.call()
        self.assertEqual(status, 503)
        self.assertNotIn("selected_persona_ids", data)

    def test_quota_and_size_failures(self):
        self.send.side_effect = HTTPError("https://api.groq.com", 429, "", {"Retry-After": "18"}, None)
        for _ in range(2):
            status, headers, data = self.call()
            self.assertEqual((status, headers["Retry-After"]), (429, "18"))
            self.assertNotIn("selected_persona_ids", data)
        self.send.assert_called_once()
        with patch("backend.persona_candidates.request_tokens", return_value=8001):
            self.assertEqual(self.call()[0], 413)
        self.send.assert_called_once()

    def test_empty_pool_and_missing_credentials(self):
        with patch.dict(os.environ, {"GROQ_API_KEY": ""}):
            self.assertEqual(self.call()[0], 503)
        self.db.return_value["candidates"] = []
        self.assertEqual(self.call()[0], 422)
        self.send.assert_not_called()

    def test_rolling_budget_and_provider_headers(self):
        with patch("backend.groq_budget.monotonic") as clock:
            clock.return_value = 20
            self.budget.reserve(7000)
            clock.return_value = 22
            with self.assertRaises(QuotaWait) as caught:
                self.budget.reserve(1001)
            self.assertEqual(caught.exception.retry_after, 58)
            self.budget.reserve(1000)
            clock.return_value = 80
            self.budget.reserve(7000)
            self.budget.observe({"x-ratelimit-remaining-tokens":"20", "x-ratelimit-reset-tokens":"1m3.6s"})
            clock.return_value = 83
            with self.assertRaises(QuotaWait) as caught:
                self.budget.reserve(500)
            self.assertEqual(caught.exception.retry_after, 61)
            clock.return_value = 144
            self.budget.reserve(8000)
        self.assertAlmostEqual(duration("1h2m3s40ms"), 3723.04)
