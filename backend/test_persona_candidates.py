import io
import json
import os
import unittest
from unittest.mock import patch
from uuid import UUID

from backend.app import application, guest_owner

CAMPAIGN = "b3c3bf83-8915-487f-946c-8f8413cfd2ca"
INPUT_HASH = "a" * 64


def sample():
    return {"group_count":114,"skipped_group_count":0,"matched_groups":[{"group_number":1,"industry":"Software","department":"GTM","seniority":"VP","country":None,
                     "lead_count":12,"embedding":[9]}], "shortlist_hash":INPUT_HASH, "embedding":[8],
            "candidates":[{"persona_id":str(UUID(int=i+1)),"similarity":1-i/110,"embedding":[7],
                           "best_group_number":1,"description":"first" if i%3 else "second"} for i in range(100)]}


class CandidatesTests(unittest.TestCase):
    def call(self, method, query="", auth=True):
        env={"PATH_INFO":f"/api/campaigns/{CAMPAIGN}/persona-candidates",
             "REQUEST_METHOD":method,"QUERY_STRING":query}
        if auth:
            env["HTTP_AUTHORIZATION"]="Bearer "+"01"*32
        statuses=[]
        with patch("backend.app.wake_embeddings"):
            data=json.loads(application(env,lambda status,_:statuses.append(int(status[:3])))[0])
        return statuses[0],data,env

    @patch("backend.app.database_request")
    def test_preview_is_authenticated_and_does_not_call_groq(self, database):
        database.return_value=sample()
        with patch("backend.persona_candidates.urlopen") as send:
            status,data,env=self.call("GET")
            self.assertEqual((status,data),(200,database.return_value))
            database.assert_called_once_with("POST",{},{"p_campaign":CAMPAIGN,
                "p_owner":guest_owner(env),"p_expected_hash":None},"rpc/campaign_persona_candidates")
            send.assert_not_called()
        self.assertEqual(self.call("GET",auth=False)[0],401)
        self.assertEqual(self.call("DELETE")[0],405)
        self.assertEqual(self.call("POST","shortlist_hash=bad")[0],400)

    @patch.dict(os.environ, {"GROQ_API_KEY":"fixture","GROQ_MODEL":"openai/gpt-oss-20b"})
    @patch("backend.persona_candidates.urlopen")
    @patch("backend.app.database_request")
    def test_handoff_sends_all_ids_scores_and_exact_descriptions(self,database,send):
        shortlist=sample()
        database.return_value=shortlist
        send.return_value=io.BytesIO(json.dumps({"id":"reply","model":"test","choices":[
            {"message":{"content":"Received."},"finish_reason":"stop"}]}).encode())
        status,receipt,_=self.call("POST","shortlist_hash="+INPUT_HASH)
        self.assertEqual((status,receipt["candidate_count"],receipt["groq"]["reply"]),(200,100,"Received."))
        self.assertEqual(database.call_args.args[2]["p_expected_hash"],INPUT_HASH)
        req=send.call_args.args[0]
        self.assertEqual(req.full_url,"https://api.groq.com/openai/v1/chat/completions")
        self.assertEqual(req.get_header("Authorization"),"Bearer fixture")
        text=json.loads(req.data)["messages"][1]["content"]
        self.assertNotIn("embedding",text)
        msg=json.loads(text)
        self.assertEqual(len(msg["descriptions"]),2)
        self.assertEqual([(pid,score,num,msg["descriptions"][index]) for pid,score,num,index in msg["candidates"]],
                         [(r["persona_id"],r["similarity"],r["best_group_number"],r["description"]) for r in shortlist["candidates"]])

    @patch.dict(os.environ, {"GROQ_API_KEY":""})
    @patch("backend.persona_candidates.urlopen")
    @patch("backend.app.database_request")
    def test_no_candidates_or_key(self,database,send):
        database.return_value=sample()
        self.assertEqual(self.call("POST")[0],503)
        database.return_value["candidates"]=[]
        self.assertEqual(self.call("POST")[0],422)
        send.assert_not_called()
