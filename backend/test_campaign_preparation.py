import unittest
from unittest.mock import Mock, patch
from uuid import uuid4

from backend.app import application
from backend.campaign_preparation import advance_job
from backend.groq_budget import QuotaWait
from backend.lead_import import ApiError


class PreparationTests(unittest.TestCase):
    def setUp(self):
        self.job = {"campaign_id": str(uuid4()), "owner": str(uuid4()), "claim_id": str(uuid4()),
                    "stage": "persona_embeddings", "attempts": 0, "work": None}
        self.status = dict(ready=3, pending=0, processing=0, failed=0, skipped=1)
        self.shortlist = {"shortlist_hash": "a"*64, "matched_groups": [{"group_number": 7}, {"group_number": 9}],
                          "group_count": 114, "candidates": [{"persona_id": str(uuid4())} for _ in range(100)]}
        self.saved = None
        self.operations = []
        self.catalog = Mock(return_value=True)
        self.select = Mock(return_value={"selected_persona_ids": [], "model": "fixture", "request_id": "fixture"})

    def rpc(self, name, args):
        self.operations.append((name, args))
        if name == "advance_campaign_preparation":
            self.job["stage"] = args["p_stage"]
            self.job["attempts"] = args.get("p_attempts", 0)
            if "p_work" in args:
                self.job["work"] = args["p_work"]
            return True
        if name == "campaign_embedding_status":
            return self.status
        if name == "campaign_persona_candidates":
            return self.shortlist
        if name == "preparation_saved_run":
            return self.saved
        if name == "finish_campaign_preparation":
            return True
        self.fail(name)

    def step(self):
        advance_job(self.job, self.rpc, self.catalog, self.select)
        return self.operations[-1]

    def test_six_stages_and_only_contributing_groups(self):
        expected = ["grouping","group_embeddings","matching","confirming","confirming","saving"]
        for stage in expected:
            self.assertEqual(self.step()[1]["p_stage"], stage)
        self.assertEqual(self.step()[0], "finish_campaign_preparation")
        self.assertEqual([args[0][0]["group_number"] for args in self.select.call_args_list], [7,9])
        self.assertTrue(all(args[0][1] is self.shortlist["candidates"] for args in self.select.call_args_list))
        self.assertEqual(len(self.job["work"]["decisions"]), 2)
        self.assertEqual(sum(1 for name, _ in self.operations if name == "campaign_persona_candidates"), 1)

    def test_embedding_waits_and_no_data(self):
        self.catalog.return_value = False
        self.assertEqual(self.step()[1]["p_notice"], "catalog")
        self.job["stage"] = "group_embeddings"
        self.status["pending"] = 2
        self.assertEqual(self.step()[1]["p_state"], "waiting")
        self.status.update(pending=0,ready=0)
        self.assertEqual(self.step()[1]["p_state"], "no_matches")
        self.status.update(skipped=0)
        self.assertEqual(self.step()[1]["p_state"], "no_leads")
        self.select.assert_not_called()

    def test_reuses_saved_decisions_and_resumes_quota(self):
        self.job["stage"] = "matching"
        self.saved = {"simulation_id":str(uuid4()), "decisions":{"7": {"selected_persona_ids":[]}}}
        self.step()
        self.select.side_effect = QuotaWait(18)
        update = self.step()[1]
        self.assertEqual((update["p_stage"],update["p_state"],update["p_delay"]), ("confirming","waiting",18))
        self.assertEqual(set(self.job["work"]["decisions"]), {"7"})
        self.select.side_effect = None
        self.assertEqual(self.step()[1]["p_stage"], "saving")
        self.assertEqual(self.job["work"]["simulation_id"], self.saved["simulation_id"])
        self.assertEqual(self.select.call_args.args[0]["group_number"], 9)

    def test_empty_shortlist_and_error_messages(self):
        self.job["stage"] = "matching"
        self.shortlist["candidates"] = []
        self.assertEqual(self.step()[1]["p_state"], "no_matches")
        self.shortlist["candidates"] = [{"persona_id":"internal"}]
        self.job["stage"] = "matching"
        self.step()
        self.select.side_effect = ApiError(502,"internal persona detail")
        self.assertEqual(self.step()[1]["p_notice"], "service")
        self.job["attempts"] = 3
        self.assertEqual(self.step()[1]["p_state"], "failed")
        self.assertNotIn("internal persona", str(self.operations[-1]))

    @patch("backend.app.wake_embeddings")
    @patch("backend.app.database_request")
    def test_status_endpoint(self, database, wake):
        database.return_value = {"state":"running", "stage":"saving", "notice":None}
        env = {"PATH_INFO": "/api/campaigns/"+self.job["campaign_id"]+"/preparation", "REQUEST_METHOD":"POST"}
        statuses = []
        start = lambda status, headers: statuses.append(status[:3])
        application(env,start)
        self.assertEqual(statuses[-1],"401")
        database.assert_not_called()
        env["HTTP_AUTHORIZATION"] = "Bearer "+"a"*64
        for method in ("POST","GET"):
            env["REQUEST_METHOD"] = method
            self.assertIn(b'"stage": "saving"', application(env,start)[0])
            self.assertEqual(database.call_args.args[2]["p_start"], method=="POST")
            self.assertEqual(database.call_args.args[-1], "rpc/campaign_preparation_status")
