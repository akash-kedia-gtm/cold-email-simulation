"""Generate one locally inferred, normalized GTE vector per grouped lead row."""
import hashlib
import json
import logging
import math
import os
from functools import lru_cache
from queue import Empty, Queue
from threading import Lock, Thread
from time import sleep

MODEL = "thenlper/gte-base"
REVISION = "c078288308d8dee004ab72c6191778064285ec0c"
TEMPLATE = "group-v1"
FIELDS = ("industry", "department", "seniority", "country")
MISSING = {"unknown", "unspecified", "not provided", "not available", "n/a", "-"}


def canonical_input(row):
    lines = []
    usable = False
    for field in FIELDS:
        value = row[field]
        if value is None or not value.strip() or value.strip().casefold() in MISSING:
            value = "unknown"
        else:
            usable = True
            # Keep each label on one line, including for CSV cells with embedded newlines.
            value = json.dumps(value, ensure_ascii=False)[1:-1]
        lines.append(f"{field.title()}: {value}")
    return "\n".join(lines), usable


@lru_cache(maxsize=1)
def load_model():
    from sentence_transformers import SentenceTransformer
    model = SentenceTransformer(MODEL, revision=REVISION, device=os.getenv("GTE_DEVICE") or None,
                                trust_remote_code=False, model_kwargs={"use_safetensors": True})
    if model.get_sentence_embedding_dimension() != 768 or model.max_seq_length != 512:
        raise ValueError("Unexpected GTE dimension or token limit")
    return model


def checked_vector(vector):
    values = [float(x) for x in vector]
    if len(values) != 768 or not all(math.isfinite(x) for x in values):
        raise ValueError("Expected 768 finite values")
    if abs(math.sqrt(sum(x * x for x in values)) - 1) >= 0.0001:
        raise ValueError("Expected a unit-length vector")
    return values


def embed_rows(rows, model_loader=load_model):
    results = []
    candidates = []
    for row in rows:
        text, usable = canonical_input(row)
        result = {"campaign_id": row["campaign_id"], "claim_id": row["claim_id"],
                  "hash": hashlib.sha256(text.encode("utf-8")).hexdigest()}
        results.append(result)
        if usable and row.get("reusable_hash") == result["hash"]:
            result.update(status="ready", reuse=True)
        elif usable:
            candidates.append((text, result))
        else:
            result.update(status="skipped", error="All four matching attributes are unknown.")
    if not candidates:
        return results

    try:
        model = model_loader()
    except Exception as exc:
        logging.exception("Could not load the pinned GTE model")
        for _, result in candidates:
            result.update(status="failed", error=f"Model loading failed ({type(exc).__name__}). Check the worker log and retry.")
        return results

    accepted = []
    for text, result in candidates:
        try:
            ids = model.tokenizer(text, add_special_tokens=True, truncation=False, verbose=False)["input_ids"]
            if len(ids) > 512:
                result.update(status="skipped", error=f"Input has {len(ids)} tokens including special tokens; maximum is 512.")
            else:
                accepted.append((text, result))
        except Exception as exc:
            result.update(status="failed", error=f"Tokenization failed ({type(exc).__name__}).")
    if accepted:
        encode_batch(model, accepted)
    return results


def encode_batch(model, items):
    try:
        vectors = model.encode([text for text, _ in items], batch_size=len(items),
                               normalize_embeddings=True, convert_to_numpy=True, show_progress_bar=False)
        if len(vectors) != len(items):
            raise ValueError("Unexpected number of output vectors")
    except Exception as exc:
        if len(items) == 1:
            items[0][1].update(status="failed", error=f"Inference failed ({type(exc).__name__}).")
        else:
            # Isolate a bad input or an out-of-memory batch without losing other rows.
            middle = len(items) // 2
            encode_batch(model, items[:middle])
            encode_batch(model, items[middle:])
        return
    for (_, result), vector in zip(items, vectors):
        try:
            result.update(status="ready", embedding=checked_vector(vector))
        except (TypeError, ValueError, OverflowError) as exc:
            result.update(status="failed", error=f"Invalid model vector ({type(exc).__name__}).")


def process_batch(rpc, campaign_id, batch_size, reconcile=False, model_loader=load_model):
    rows = rpc("claim_group_embeddings", {"p_campaign": campaign_id, "p_limit": batch_size, "p_model": MODEL,
               "p_revision": REVISION, "p_template": TEMPLATE, "p_reconcile": reconcile})
    if not rows:
        return False
    # Both RPCs commit independently. The token, not a mutable group rank, ties the result to its row.
    results = embed_rows(rows, model_loader)
    rpc("finish_group_embeddings", {"p_results": results})
    return True


class EmbeddingWorker:
    def __init__(self, rpc):
        self.rpc = rpc
        try:
            self.batch_size = int(os.environ.get("GTE_BATCH_SIZE", "16"))
            if not 1 <= self.batch_size <= 128:
                raise ValueError
        except ValueError:
            logging.warning("Invalid GTE_BATCH_SIZE; using 16 (supported range is 1 to 128)")
            self.batch_size = 16
        self.queue = Queue()
        self.scheduled = set()
        self.lock = Lock()
        self.thread = None

    def start(self, campaign=None):
        with self.lock:
            if campaign is not None and campaign not in self.scheduled:
                self.scheduled.add(campaign)
                self.queue.put(campaign)
            if self.thread is None:
                self.thread = Thread(target=self.run, name="group-embeddings", daemon=True)
                self.thread.start()

    def run(self):
        # Reconcile version changes on startup. Idle recovery only picks pending or abandoned claims.
        startup = True
        while True:
            try:
                campaign = self.queue.get(timeout=0 if startup else 30)
                with self.lock:
                    self.scheduled.discard(campaign)
            except Empty:
                campaign = None
            try:
                while process_batch(self.rpc, campaign, self.batch_size, reconcile=startup or campaign is not None):
                    pass
                if campaign is None:
                    startup = False
            except Exception:
                logging.exception("Grouped embedding worker could not complete a database batch")
                # The durable row queue and claim leases survive network failures and process exits.
                if startup:
                    sleep(5)
