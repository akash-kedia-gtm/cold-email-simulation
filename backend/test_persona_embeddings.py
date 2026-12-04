import hashlib
import os
import unittest
from unittest.mock import Mock

from backend import group_embeddings as grouped
from backend import persona_embeddings as persona


class PersonaEmbeddingTests(unittest.TestCase):
    def test_input_is_only_the_minimally_trimmed_description(self):
        rows = [
            {"persona_id":"one", "description":" \tLeads  the\nsales team. \r", "industry":"Hidden", "extra":"x"},
            {"persona_id":"two", "description":None},
            {"persona_id":"three", "description":" \t\n"},
            {"persona_id":"four", "description":"Other persona."},
            {"persona_id":"five", "description":"Leads  the\nsales team."},
        ]
        model = Mock()
        model.tokenizer.return_value = {"input_ids":[101,102]}
        encoded = []
        def encode(texts, **kwargs):
            self.assertTrue(kwargs["normalize_embeddings"])
            encoded.extend(texts)
            return [[1.]+[0.]*767 if "sales" in text else [0.,1.]+[0.]*766 for text in texts]
        model.encode.side_effect = encode
        original = [dict(r) for r in rows]
        results = persona.prepare_page(rows, 2, lambda:model)
        self.assertEqual(encoded, ["Leads  the\nsales team.", "Other persona.", "Leads  the\nsales team."])
        self.assertEqual(rows, original)
        self.assertEqual([r["persona_id"] for r in results], [r["persona_id"] for r in rows])
        self.assertEqual([r["status"] for r in results], ["ready","skipped","skipped","ready","ready"])
        self.assertEqual(results[0]["hash"], hashlib.sha256(encoded[0].encode()).hexdigest())
        self.assertEqual(results[1]["hash"], hashlib.sha256(b"").hexdigest())
        self.assertNotEqual(results[0]["embedding"], results[3]["embedding"])
        self.assertEqual(results[0]["embedding"], results[4]["embedding"])

    def test_special_tokens_and_invalid_vectors(self):
        model = Mock()
        def tokenize(text, **kw):
            self.assertTrue(kw["add_special_tokens"])
            self.assertFalse(kw["truncation"])
            return {"input_ids": [1]*(513 if text=="long" else 512)}
        model.tokenizer.side_effect = tokenize
        model.encode.return_value = [[0.]*767+[1.],[float("nan")]*768]
        actual = persona.prepare_page([{"persona_id":i,"description":s} for i,s in enumerate(("ok","long","bad"))],
                                      8, lambda:model)
        self.assertEqual([r["status"] for r in actual], ["ready","skipped","failed"])
        self.assertIn("513 tokens", actual[1]["error"])
        self.assertNotIn("embedding", actual[1])
        self.assertNotIn("embedding", actual[2])

    def test_no_eligible_rows_never_loads_a_model(self):
        def rpc(name, args):
            if name=="claim_persona_embeddings":
                self.assertEqual(args["p_model"], grouped.MODEL)
                self.assertEqual(args["p_revision"], grouped.REVISION)
                return []
            self.assertEqual(name, "persona_embedding_counts")
            return dict(total=5,ready=5,processing=0,pending=0,failed=0,skipped=0)
        self.assertEqual(persona.prepare(rpc,10,2,model_loader=lambda:self.fail("Unnecessary inference"))["saved_this_run"],0)

    def test_clean_page_stop_and_second_run(self):
        pending = [{"persona_id":str(i),"description":" "} for i in range(3)]
        saved = {}
        def rpc(name, args):
            if name=="claim_persona_embeddings":
                batch = pending[:args["p_limit"]]
                del pending[:len(batch)]
                return batch
            if name=="finish_persona_embeddings":
                for row in args["p_results"]:
                    self.assertNotIn(row["persona_id"],saved)
                    saved[row["persona_id"]]=row
                return len(args["p_results"])
            self.assertEqual(name, "persona_embedding_counts")
            return dict(total=3,ready=0,pending=len(pending),processing=0,failed=0,skipped=len(saved))
        self.assertEqual(persona.prepare(rpc,2,1,max_pages=1)["saved_this_run"],2)
        self.assertEqual(persona.prepare(rpc,2,1)["saved_this_run"],1)
        self.assertEqual(persona.prepare(rpc,2,1)["saved_this_run"],0)
        self.assertEqual(set(saved),{"0","1","2"})

    def test_interrupt_releases_only_its_own_claim(self):
        events = []
        def rpc(name, args):
            events.append((name,args))
            if name=="claim_persona_embeddings":
                return [{"persona_id":"one","description":"A description."}]
            return 1
        def interrupted():
            raise KeyboardInterrupt
        with self.assertRaises(KeyboardInterrupt):
            persona.prepare(rpc,10,2,model_loader=interrupted)
        self.assertEqual([e[0] for e in events],["claim_persona_embeddings","retry_persona_embeddings"])
        self.assertEqual(events[0][1]["p_claim"],events[1][1]["p_claim"])

    @unittest.skipUnless(os.getenv("RUN_GTE_TESTS")=="1", "requires the pinned GTE model")
    def test_real_vectors_match_individual_inference_and_oversize_is_skipped(self):
        texts=["Heads the marketing operations team in India.","Manages billing at a UK telecommunications company."]
        rows=[{"persona_id":i,"description":s} for i,s in enumerate([texts[0],None,"sales "*511,texts[1]])]
        result=persona.prepare_page(rows,4)
        self.assertEqual([r["status"] for r in result],["ready","skipped","skipped","ready"])
        model=grouped.load_model()
        for r,t in zip((result[0],result[3]),texts):
            expected=model.encode([t],normalize_embeddings=True,show_progress_bar=False)[0]
            self.assertLess(max(abs(a-b) for a,b in zip(r["embedding"],expected)),1e-5)
