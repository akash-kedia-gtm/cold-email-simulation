"""Offline preparation of the existing synthetic-persona descriptions."""
import argparse
import hashlib
import json
import logging
import os
import sys
import time
from getpass import getpass
from uuid import uuid4

from .app import database_request
from .group_embeddings import MODEL, REVISION, encode_batch, load_model

TEMPLATE = "persona-description-v1"


def prepare_page(rows, batch_size, model_loader=load_model):
    results = []
    candidates = []
    for row in rows:
        text = (row["description"] or "").strip(" \t\r\n")
        result = {"persona_id": row["persona_id"], "hash": hashlib.sha256(text.encode("utf-8")).hexdigest()}
        results.append(result)
        if text and not text.isspace():
            candidates.append((text, result))
        else:
            result.update(status="skipped", error="The stored description is missing or empty.")
    if not candidates:
        return results
    try:
        model = model_loader()
    except Exception as exc:
        logging.exception("Could not load the pinned GTE model")
        for _, result in candidates:
            result.update(status="failed", error=f"Model loading failed ({type(exc).__name__}).")
        return results

    for offset in range(0, len(candidates), batch_size):
        accepted = []
        for text, result in candidates[offset:offset + batch_size]:
            try:
                ids = model.tokenizer(text, add_special_tokens=True, truncation=False, verbose=False)["input_ids"]
                if len(ids) > 512:
                    result.update(status="skipped", error=f"Description has {len(ids)} tokens including special tokens; maximum is 512.")
                else:
                    accepted.append((text, result))
            except Exception as exc:
                result.update(status="failed", error=f"Tokenization failed ({type(exc).__name__}).")
        if accepted:
            encode_batch(model, accepted)
    return results


def prepare(rpc, page_size, batch_size, retry_failed=False, max_pages=None, model_loader=load_model):
    started = time.monotonic()
    if retry_failed:
        rpc("retry_persona_embeddings", {"p_claim": None})
    pages = saved = 0
    while max_pages is None or pages < max_pages:
        claim = str(uuid4())
        try:
            rows = rpc("claim_persona_embeddings", {"p_limit": page_size, "p_claim": claim,
                "p_model": MODEL, "p_revision": REVISION, "p_template": TEMPLATE})
            if not rows:
                counts = rpc("persona_embedding_counts", {})
                if counts["processing"] or counts["pending"]:
                    # A crashed process's ten-minute lease can still be active.
                    time.sleep(5)
                    continue
                break
            results = prepare_page(rows, batch_size, model_loader)
            # Commit by inference batch, with the persona ID, current input hash and claim checked by SQL.
            for offset in range(0, len(results), batch_size):
                saved += rpc("finish_persona_embeddings", {"p_claim": claim, "p_results": results[offset:offset + batch_size]})
            pages += 1
            print(f"Pages committed: {pages}. Persona results saved: {saved}.", flush=True)
            if any(r.get("error", "").startswith("Model loading failed") for r in results):
                print("Model loading failed. Check the worker log and rerun with --retry-failed.", file=sys.stderr)
                break
        except (Exception, KeyboardInterrupt):
            # On a hard kill or network outage the lease provides the same recovery.
            try:
                rpc("retry_persona_embeddings", {"p_claim": claim})
            except Exception:
                logging.exception("Could not release the page; the claim will expire")
            raise
    counts = rpc("persona_embedding_counts", {})
    return dict(counts, pages=pages, saved_this_run=saved, seconds=round(time.monotonic()-started, 2))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--page-size", type=int, default=256)
    parser.add_argument("--batch-size", type=int, default=os.getenv("GTE_BATCH_SIZE", "16"))
    parser.add_argument("--retry-failed", action="store_true")
    parser.add_argument("--max-pages", type=int, help="Commit this many pages, then exit cleanly.")
    args = parser.parse_args()
    if not 1 <= args.page_size <= 1000 or not 1 <= args.batch_size <= 128 or (args.max_pages is not None and args.max_pages < 1):
        parser.error("page size must be 1–1000, batch size 1–128 and max pages positive")
    if not os.getenv("SUPABASE_URL"):
        parser.error("Set SUPABASE_URL to the campaign database URL.")
    if not os.getenv("SUPABASE_SECRET_KEY"):
        if not sys.stdin.isatty():
            parser.error("Set SUPABASE_SECRET_KEY in the job environment.")
        os.environ["SUPABASE_SECRET_KEY"] = getpass("Supabase server secret key (hidden): ").strip()
    report = prepare(lambda name, args: database_request("POST", {}, args, "rpc/"+name),
                     args.page_size, args.batch_size, args.retry_failed, args.max_pages)
    print(json.dumps(report))
    return int(report["failed"] > 0)


if __name__ == "__main__":
    sys.exit(main())
