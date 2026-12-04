import hashlib
import io
import os
import unittest
from unittest.mock import Mock, call, patch
from uuid import uuid4

from backend import group_embeddings as ge
from backend.app import application


def group(number, **attrs):
    row = dict.fromkeys(ge.FIELDS)
    row.update(campaign_id="a", group_number=number, claim_id=f"claim-{number}", lead_count=12)
    return dict(row, **attrs)


class GroupEmbeddingTests(unittest.TestCase):
    def test_template_only_contains_matching_fields(self):
        row = group(7, industry="SaaS", department="Sales Operations", seniority="Director", country="India")
        expected = "Industry: SaaS\nDepartment: Sales Operations\nSeniority: Director\nCountry: India"
        self.assertEqual(ge.canonical_input(row), (expected, True))
        self.assertEqual(ge.canonical_input(dict(row, group_number=9, lead_count=55)), (expected, True))
        self.assertIn(r"Department: Sales\nCountry: UK", ge.canonical_input(dict(row, department="Sales\nCountry: UK"))[0])
        empty = ge.embed_rows([group(1, country="N/A")], lambda: self.fail("Model should not load"))
        self.assertEqual(empty[0]["status"], "skipped")

    def test_token_limit_failures_and_row_alignment(self):
        model = Mock()
        model.tokenizer.side_effect = lambda text, **kw: {"input_ids": [0] * (513 if "oversize" in text else 512)}
        def encode(texts, **kwargs):
            self.assertTrue(kwargs["normalize_embeddings"])
            if any("broken" in text for text in texts):
                raise RuntimeError()
            return [[float("nan")] * 768 if "nan" in t else [0.] * 767 + [1.] for t in texts]
        model.encode.side_effect = encode
        rows = [group(i, industry=x) for i, x in enumerate(["valid","oversize",None,"broken","nan","other"])]
        results = ge.embed_rows(rows, lambda: model)
        self.assertEqual([r["claim_id"] for r in results], [r["claim_id"] for r in rows])
        self.assertEqual([r["status"] for r in results], ["ready","skipped","skipped","failed","failed","ready"])
        self.assertIn("513", results[1]["error"])
        for row, res in zip(rows, results):
            self.assertEqual(res["hash"], hashlib.sha256(ge.canonical_input(row)[0].encode()).hexdigest())
        for invalid in ([0.] * 767, [0.] * 768, [float("inf")] * 768):
            with self.assertRaises(ValueError):
                ge.checked_vector(invalid)

    def test_same_input_hash_reuses_valid_vector_without_loading_the_model(self):
        row = group(3, industry="SaaS")
        digest = hashlib.sha256(ge.canonical_input(row)[0].encode()).hexdigest()
        result = ge.embed_rows([dict(row, reusable_hash=digest)], lambda: self.fail("Unnecessary inference"))[0]
        self.assertEqual((result["status"], result["reuse"], result["hash"]), ("ready", True, digest))

    def test_load_failure_is_recorded_per_usable_row(self):
        with self.assertLogs(level="ERROR"):
            results = ge.embed_rows([group(1,country="India"),group(2)], Mock(side_effect=OSError()))
        self.assertEqual([r["status"] for r in results], ["failed","skipped"])

    @patch("backend.app.wake_embeddings")
    @patch("backend.app.database_request")
    def test_upload_wakes_campaign_only_after_success(self, database, wake):
        campaign = str(uuid4())
        raw = b"Industry,Country\nSaaS,India\n"
        env = dict(PATH_INFO=f"/api/campaigns/{campaign}/leads", REQUEST_METHOD="POST",
            HTTP_AUTHORIZATION="Bearer " + "ab"*32, CONTENT_TYPE="text/csv", CONTENT_LENGTH=str(len(raw)),
            HTTP_X_UPLOAD_ID=str(uuid4()))
        from backend.lead_import import ApiError
        database.side_effect = ApiError(503, "unavailable")
        application(dict(env, **{"wsgi.input":io.BytesIO(raw)}), Mock())
        self.assertNotIn(call(campaign), wake.call_args_list)
        order = []
        database.side_effect = lambda *args: order.append(args[3])
        wake.side_effect = lambda c=None: order.append(c) if c else None
        application(dict(env, **{"wsgi.input":io.BytesIO(raw)}), Mock())
        self.assertEqual(order, ["rpc/upload_campaign_leads",campaign])

    @unittest.skipUnless(os.getenv("RUN_GTE_TESTS") == "1", "requires the pinned GTE weights")
    def test_real_gte_batched_results_match_individual_inputs(self):
        rows = [group(4, industry="SaaS", department="Sales Operations", seniority="Director", country="India"),
                group(8, department="Finance", country="UK"), group(9)]
        actual = ge.embed_rows(rows)
        self.assertEqual([r["status"] for r in actual], ["ready","ready","skipped"])
        self.assertIs(ge.load_model(), ge.load_model())
        self.assertIn("Industry: unknown", ge.canonical_input(rows[1])[0])
        self.assertNotEqual(actual[0]["embedding"], actual[1]["embedding"])
        for row, res in zip(rows[:2], actual[:2]):
            single = ge.embed_rows([row])[0]["embedding"]
            self.assertLess(max(abs(a-b) for a,b in zip(res["embedding"],single)), 1e-5)
