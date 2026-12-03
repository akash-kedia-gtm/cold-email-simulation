import io
import json
import unittest
from unittest.mock import patch
from uuid import uuid4

from backend.app import application
from backend.lead_import import ApiError, parse_csv


class CsvImportTests(unittest.TestCase):
    def test_csv_preserves_original_cells_and_headers(self):
        raw = '\ufeffCompany,Company,user_id,Notes,\r\n007,"A, B",raw,"first\r\nsecond",\r\nX'.encode()
        headers, rows = parse_csv(raw)
        self.assertEqual(headers, ["Company", "Company", "user_id", "Notes", ""])
        self.assertEqual(rows, [["007", "A, B", "raw", "first\r\nsecond", ""],
                                ["X"]])

    def test_rejects_an_invalid_record_without_partial_import(self):
        for raw in (b'A,B\n1,2\n3,4,5', b'A\n"unclosed', b'\xff', b'A\n\x00'):
            with self.subTest(raw=raw), self.assertRaises(ApiError):
                parse_csv(raw)

    def test_endpoint_writes_and_reads_using_same_owner_and_campaign(self):
        campaign, upload = str(uuid4()), str(uuid4())
        data = b'Unfamiliar Column\r\n001\r\n'
        env = {"PATH_INFO": f"/api/campaigns/{campaign}/leads", "REQUEST_METHOD": "POST",
               "CONTENT_TYPE": "text/csv", "CONTENT_LENGTH": str(len(data)),
               "wsgi.input": io.BytesIO(data), "HTTP_X_UPLOAD_ID": upload,
               "HTTP_AUTHORIZATION": "Bearer " + "bc" * 32}
        statuses = []
        start = lambda status, headers: statuses.append(status)
        with patch("backend.app.database_request") as db:
            db.return_value = None
            self.assertEqual(json.loads(application(env,start)[0]), {"saved": 1})
            write = db.call_args.args
            self.assertEqual(write[3], "rpc/upload_campaign_leads")
            self.assertEqual(write[2]["p_rows"], [["001"]])
            self.assertEqual(write[2]["p_headers"], ["Unfamiliar Column"])
            self.assertEqual(write[2]["p_campaign"], campaign)
            self.assertEqual(write[2]["p_import"], upload)

            env.update(REQUEST_METHOD="GET", QUERY_STRING="after=500")
            db.return_value = {"columns": [], "rows": []}
            self.assertEqual(json.loads(application(env,start)[0]), db.return_value)
            read = db.call_args.args
            self.assertEqual(read[3], "rpc/read_campaign_leads")
            self.assertEqual(read[2], {"p_campaign":campaign,"p_owner":write[2]["p_owner"],"p_after":500})
            self.assertEqual(statuses, ["201 Created", "200 OK"])
