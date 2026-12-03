import io
import json
import unittest
from unittest.mock import patch
from uuid import uuid4

from backend.app import application


class CampaignCreationTests(unittest.TestCase):
    def setUp(self):
        self.rows = {}
        self.body = {"campaign_id": str(uuid4()), "type": "Email Sequence", "daily_limit": 50}
        self.db = patch("backend.app.database_request", side_effect=self.database).start()
        self.addCleanup(patch.stopall)

    def database(self, method, params, row=None):
        if method == "POST":
            if row["campaign_id"] in self.rows:
                return []
            self.rows[row["campaign_id"]] = row
            return [row]
        return [item for item in self.rows.values()
                if "eq." + item["user_id"] == params["user_id"]
                and "eq." + item["campaign_id"] == params["campaign_id"]]

    def post(self, token="ab" * 32):
        data = json.dumps(self.body).encode()
        environ = {"PATH_INFO": "/api/campaigns", "REQUEST_METHOD": "POST",
                   "CONTENT_TYPE": "application/json", "CONTENT_LENGTH": str(len(data)),
                   "HTTP_AUTHORIZATION": "Bearer " + token, "wsgi.input": io.BytesIO(data)}
        status = []
        result = application(environ, lambda code, headers: status.append(int(code[:3])))
        return status[0], json.loads(result[0])

    def test_same_guest_retries_and_creates_again(self):
        status, first = self.post()
        self.assertEqual(status, 201)
        self.assertEqual(self.post(), (200, first))
        self.body["campaign_id"] = str(uuid4())
        status, second = self.post()
        self.assertEqual(status, 201)
        self.assertEqual(second["user_id"], first["user_id"])
        self.assertEqual(len(self.rows), 2)

    def test_other_guest_cannot_replay_campaign(self):
        self.post()
        status, result = self.post("cd" * 32)
        self.assertEqual(status, 409)
        self.assertNotIn("user_id", result)
        self.assertEqual(len(self.rows), 1)

    def test_client_cannot_choose_owner_or_create_without_guest(self):
        self.assertEqual(self.post("")[0], 401)
        self.body["user_id"] = str(uuid4())
        self.assertEqual(self.post()[0], 400)
        self.db.assert_not_called()
