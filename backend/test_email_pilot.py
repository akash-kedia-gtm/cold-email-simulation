import io
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import Mock, patch
from uuid import uuid4
from urllib.error import HTTPError

from backend.app import application
from backend.email_pilot import GroqRejected, groq_completion, edsl_exchange, interview_input, process_interview
from backend.groq_budget import QuotaWait
from backend.lead_import import ApiError


class PilotTests(unittest.TestCase):
    def setUp(self):
        self.job = {"simulation_id":str(uuid4()), "persona_id":str(uuid4()), "claim_id":str(uuid4()),
                    "subject":"Hello {{firstName}}", "body":"<p>Hi {{firstName}}</p><p>For {{companyName}}: <a href='https://example.com'>details</a></p>",
                    "profile":{"full_name":"Sam Lee","company_name":"Example","current_title":"Director",
                               "generation_metadata":"private","openness_to_unsolicited_contact":"cautious"}}
        self.rpc = Mock(return_value=True)
        self.provider = Mock(return_value={"id":"fixture","choices":[{"message":{"content":"NO_REPLY"},"finish_reason":"stop"}],
                                          "usage":{"prompt_tokens":100,"completion_tokens":1}})
        self.budget = patch("backend.email_pilot.BUDGET").start()
        self.addCleanup(patch.stopall)
        self.temp = TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.interpreter = Path(self.temp.name)/"python"
        self.interpreter.touch()
        patch.dict(os.environ, {"EDSL_PYTHON":str(self.interpreter), "GROQ_API_KEY":"fixture"}).start()

    @staticmethod
    def exchange(_python, task, complete):
        return complete([{"role":"user","content":task["body"]}])["choices"][0]["message"]["content"]

    def run_job(self, exchange=None):
        return process_interview(self.job,self.rpc,exchange or self.exchange,self.provider)

    def test_personalization_and_explicit_no_reply(self):
        task=interview_input(self.job,"model")
        self.assertEqual(task["subject"],"Hello Sam")
        self.assertIn("For Example: details (https://example.com)",task["body"])
        self.assertNotIn("generation_metadata",task["traits"])
        self.run_job()
        self.provider.assert_called_once()
        self.assertEqual(self.rpc.call_args_list[0].args[0],"dispatch_labelled_pilot_interview")
        args=self.rpc.call_args.args[1]
        self.assertEqual((args["p_status"],args["p_reply"],args["p_request_id"]),("no_reply",None,"fixture"))

    @patch("backend.email_pilot.build_opener")
    def test_provider_access_error_is_actionable_and_uses_app_identity(self, opener):
        from backend.persona_candidates import GROQ_USER_AGENT
        for body, code in ((b'{"error":{"code":"model_permission_blocked_project","message":"secret contents"}}',
                            "model_permission_blocked_project"), (b"error code: 1010","1010")):
            exc = HTTPError("https://example.invalid", 403, "forbidden", {"x-request-id":"req_example123"}, io.BytesIO(body))
            opener.return_value.open.side_effect = exc
            with self.assertRaises(GroqRejected) as caught:
                groq_completion("fixture", [], "fixture")
            self.assertEqual(opener.return_value.open.call_args.args[0].get_header("User-agent"), GROQ_USER_AGENT)
            self.provider.side_effect = caught.exception
            self.run_job()
            saved = self.rpc.call_args.args[1]
            self.assertIn(code, saved["p_error"])
            self.assertNotIn("secret contents", saved["p_error"])
            self.assertEqual(saved["p_request_id"], "req_example123")
        self.assertEqual(opener.return_value.open.call_count, 2)

    @patch("backend.app.wake_embeddings")
    @patch("backend.app.database_request")
    def test_recovery_api_uses_owner_and_expected_run(self, db, _wake):
        previous, campaign = str(uuid4()), str(uuid4())
        body = json.dumps({"simulation_id":previous}).encode()
        env = {"PATH_INFO":"/api/campaigns/"+campaign+"/pilot-retry","REQUEST_METHOD":"POST",
               "HTTP_AUTHORIZATION":"Bearer "+"a"*64, "CONTENT_TYPE":"application/json",
               "CONTENT_LENGTH":str(len(body)),"wsgi.input":io.BytesIO(body)}
        db.return_value = str(uuid4())
        statuses = []
        response = application(env, lambda status,headers: statuses.append(status))
        self.assertEqual(json.loads(response[0])["simulation_id"], db.return_value)
        self.assertTrue(statuses[-1].startswith("200"))
        self.assertEqual(db.call_args.args[-1], "rpc/retry_pilot_access")
        self.assertEqual(db.call_args.args[2]["p_previous"], previous)
        self.assertIn("p_owner", db.call_args.args[2])

    def test_labels_and_raw_reply_saved_together(self):
        for label in ("POSITIVE", "NEGATIVE"):
            with self.subTest(label=label):
                reply = "Hi Sam,\n\nThanks for reaching out."
                self.provider.return_value["choices"][0]["message"]["content"] = label + "\r\n" + reply
                self.provider.reset_mock()
                self.run_job()
                self.provider.assert_called_once()
                finish = self.rpc.call_args.args[1]
                self.assertEqual(self.rpc.call_args.args[0], "save_pilot_reply")
                self.assertEqual((finish["p_reply_intent"], finish["p_reply"]), (label.lower(), reply))
                self.assertEqual(self.rpc.call_args_list[-2].args[0], "dispatch_labelled_pilot_interview")

    def test_malformed_answers_are_failed_without_another_call(self):
        for answer in ("POSITIVE", "NEGATIVE\nNO_REPLY", "unknown label\nThanks."):
            with self.subTest(answer=answer):
                self.provider.reset_mock()
                self.provider.return_value["choices"][0]["message"]["content"] = answer
                self.run_job()
                self.provider.assert_called_once()
                self.assertEqual(self.rpc.call_args.args[1]["p_status"], "failed")

    def test_preflight_wait_and_missing_attribute_do_not_call_provider(self):
        self.budget.reserve.side_effect=QuotaWait(9)
        self.run_job()
        self.assertEqual(self.rpc.call_args.args[1]["p_delay"],9)
        self.job["subject"]="{{missing}}"
        self.run_job()
        self.assertEqual(self.rpc.call_args.args[1]["p_status"],"failed")
        self.provider.assert_not_called()

    def test_inflight_failure_counts_as_failure(self):
        self.provider.side_effect=TimeoutError()
        self.run_job()
        self.assertEqual(self.rpc.call_args.args[1]["p_status"],"failed")
        self.provider.assert_called_once()

    def test_duplicate_callback_and_lost_claim_cannot_send_again(self):
        def retry(py,task,complete):
            self.exchange(py,task,complete)
            return self.exchange(py,task,complete)
        self.run_job(retry)
        self.provider.assert_called_once()
        self.rpc.return_value=False
        self.run_job()
        self.provider.assert_called_once()

    @patch("backend.email_pilot.sleep")
    def test_save_retry_does_not_repeat_model(self,sleep):
        self.rpc.side_effect=[True,ApiError(503,"save"),True]
        self.run_job()
        self.provider.assert_called_once()
        self.assertEqual(self.rpc.call_args.args[1]["p_status"],"no_reply")

    def test_runtime_missing(self):
        self.interpreter.unlink()
        self.run_job()
        self.assertEqual(self.rpc.call_args.args[1]["p_error"],"runtime")
        self.provider.assert_not_called()

    @patch('backend.app.wake_embeddings')
    @patch('backend.app.database_request')
    def test_target_and_aggregate_progress(self,db,wake):
        campaign=str(uuid4())
        auth='Bearer '+'a'*64
        body=json.dumps({'step_id':'first','variant_id':'a'}).encode()
        env={'PATH_INFO':'/api/campaigns/'+campaign+'/pilot-target','REQUEST_METHOD':'PUT','HTTP_AUTHORIZATION':auth,
             'CONTENT_TYPE':'application/json','CONTENT_LENGTH':str(len(body)),'wsgi.input':io.BytesIO(body)}
        statuses=[]
        start=lambda status,headers: statuses.append(status)
        application(env,start)
        self.assertTrue(statuses[-1].startswith('200'))
        self.assertEqual(db.call_args.args[-1],'rpc/set_pilot_target')
        db.side_effect=[{'state':'ready'},{'stage':'simulating','state':'running','completed':2,'total':5}]
        env.update(REQUEST_METHOD='GET', PATH_INFO='/api/campaigns/'+campaign+'/preparation')
        self.assertEqual(json.loads(application(env,start)[0])['total'],5)
        self.assertEqual(db.call_args.args[-1], 'rpc/email_pilot_report')

    @unittest.skipUnless(os.environ.get("RUN_EDSL_TESTS"),"requires isolated EDSL runtime")
    def test_five_real_edsl_agents_one_transport_call_each(self):
        python=Path(os.environ["TEST_EDSL_PYTHON"])
        for i in range(5):
            reply="NO_REPLY" if i%2==0 else ("POSITIVE\nThanks.\n\nWhat does implementation involve?" if i==1 else "NEGATIVE\nPlease remove me.")
            self.provider.return_value["choices"][0]["message"]["content"]=reply
            task=interview_input(self.job,"openai/gpt-oss-20b")
            task["traits"]["current_title"]="Role "+str(i)
            result=edsl_exchange(python,task,self.provider)
            self.assertEqual(result,reply)
            self.assertIn("Role "+str(i),self.provider.call_args.args[0][0]["content"])
            self.assertIn("Hello Sam",self.provider.call_args.args[0][1]["content"])
            self.assertIn("NEGATIVE",self.provider.call_args.args[0][1]["content"])
        self.assertEqual(self.provider.call_count,5)
