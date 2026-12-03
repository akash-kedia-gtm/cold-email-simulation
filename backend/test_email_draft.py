import io
import json
import unittest
from unittest.mock import patch
from uuid import uuid4

from backend.app import ApiError, application, guest_owner


class EmailDraftTests(unittest.TestCase):
    def setUp(self):
        self.campaign = str(uuid4())
        self.auth = {"HTTP_AUTHORIZATION": "Bearer " + "ab" * 32}
        self.draft = {"step_id": "s1", "variant_id": "a", "subject_line": "Hi {{name}}",
                      "email_body": "First line\n\n  Second line"}
        self.receipt = {"campaign_id": self.campaign, "step_id": "s1", "variant_id": "a",
                        "updated_at": "2026-12-03T14:00:00Z"}
        mock = patch("backend.app.database_request", return_value=self.receipt)
        self.db = mock.start()
        self.addCleanup(mock.stop)

    def save(self):
        data = json.dumps(self.draft).encode()
        environ = {**self.auth, "PATH_INFO": "/api/campaigns/" + self.campaign + "/email-sequence",
                   "REQUEST_METHOD": "PUT", "CONTENT_TYPE": "application/json",
                   "CONTENT_LENGTH": str(len(data)), "wsgi.input": io.BytesIO(data)}
        status = []
        result = application(environ, lambda code, headers: status.append(int(code[:3])))
        return status[0], json.loads(result[0])

    def test_passes_exact_draft_and_guest_to_storage(self):
        self.assertEqual(self.save(), (200, self.receipt))
        self.db.assert_called_once_with("POST", {}, {
            "p_campaign": self.campaign, "p_owner": guest_owner(self.auth), "p_step": "s1",
            "p_variant": "a", "p_subject": "Hi {{name}}", "p_body": "First line\n\n  Second line",
        }, "rpc/save_email_draft")

    def test_no_success_without_matching_receipt(self):
        for receipt in (None, {}, dict(self.receipt, step_id="another")):
            self.db.return_value = receipt
            self.assertEqual(self.save()[0], 503)
        self.db.side_effect = ApiError(404, "Campaign not found for this guest.")
        self.assertEqual(self.save()[0], 404)

    def test_owner_is_required_and_cannot_be_overridden(self):
        self.draft["user_id"] = str(uuid4())
        self.assertEqual(self.save()[0], 400)
        self.auth.clear()
        self.assertEqual(self.save()[0], 401)
        self.db.assert_not_called()
