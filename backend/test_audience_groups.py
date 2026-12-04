import json
import unittest
from unittest.mock import patch
from uuid import uuid4

from backend.app import application, guest_owner


class AudienceGroupsTests(unittest.TestCase):
    def setUp(self):
        self.campaign = str(uuid4())
        self.env = {"REQUEST_METHOD": "GET", "PATH_INFO": f"/api/campaigns/{self.campaign}/audience-groups",
                    "HTTP_AUTHORIZATION": "Bearer " + "bc" * 32}
        self.status = None

    def request(self):
        def start(status, headers):
            self.status = int(status[:3])

        return json.loads(application(self.env, start)[0])

    @patch("backend.app.database_request")
    def test_only_queries_the_current_campaign_and_guest(self, database):
        database.return_value = {"groups": [{"company": "Acme", "role": "Sales", "seniority": "VP",
                                             "location": "NYC", "rows": 12}], "total_rows": 12}
        self.env["QUERY_STRING"] = "p_owner=" + str(uuid4())
        self.assertEqual(self.request(), database.return_value)
        self.assertEqual(self.status, 200)
        database.assert_called_once_with("POST", {}, {"p_campaign": self.campaign,
                                         "p_owner": guest_owner(self.env)}, "rpc/group_campaign_audience")

    @patch("backend.app.database_request")
    def test_simulation_stops_after_grouping(self, database):
        database.return_value = {"groups": [], "total_rows": 0}
        self.env["REQUEST_METHOD"] = "POST"
        for route in ("persona-selection", "chunk-selection"):
            with self.subTest(route=route):
                self.env["PATH_INFO"] = f"/api/campaigns/{self.campaign}/{route}"
                self.assertIn("Persona selection has been removed", self.request()["error"])
                self.assertEqual(self.status, 410)
                database.assert_called_once_with("POST", {}, {"p_campaign": self.campaign,
                    "p_owner": guest_owner(self.env)}, "rpc/group_campaign_audience")
                database.reset_mock()

    @patch("backend.app.database_request")
    def test_requires_guest_and_read_method(self, database):
        del self.env["HTTP_AUTHORIZATION"]
        self.request()
        self.assertEqual(self.status, 401)
        self.env["REQUEST_METHOD"] = "POST"
        self.request()
        self.assertEqual(self.status, 405)
        database.assert_not_called()
