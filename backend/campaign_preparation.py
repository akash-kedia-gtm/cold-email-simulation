"""Advance the durable campaign preparation queue without involving the browser."""
import logging
from threading import Event, Lock, Thread
from uuid import UUID, uuid5

from .email_pilot import process_interview
from .groq_budget import QuotaWait
from .lead_import import ApiError
from .persona_candidates import send_to_groq


def advance_job(job, rpc, catalog_ready, select_personas=send_to_groq):
    campaign = job["campaign_id"]
    scope = {"p_campaign": campaign, "p_owner": job["owner"]}
    claim = {"p_campaign": campaign, "p_claim": job["claim_id"]}
    stage = job["stage"]
    attempts = job["attempts"]

    def update(next_stage, state="queued", **options):
        return rpc("advance_campaign_preparation", {**claim, "p_stage": next_stage, "p_state": state, **options})

    def wait(notice, delay, failures=0):
        return update(stage, "waiting", p_notice=notice, p_delay=delay, p_attempts=failures)

    try:
        if stage == "persona_embeddings":
            if not catalog_ready():
                return wait("catalog", 60)
            return update("grouping")

        if stage in ("grouping", "group_embeddings"):
            status = rpc("campaign_embedding_status", {**scope, "p_retry": False})
            if not any(status[k] for k in ("pending", "processing", "ready", "skipped", "failed")):
                return update("grouping", "no_leads")
            if stage == "grouping":
                return update("group_embeddings")
            if status["failed"]:
                rpc("campaign_embedding_status", {**scope, "p_retry": True})
                return wait("embeddings", min(300, 10 * 2**min(attempts, 5)), attempts + 1)
            if status["pending"] or status["processing"]:
                return wait(None, 3, attempts)
            if not status["ready"]:
                return update(stage, "no_matches", p_notice="unusable_groups")
            return update("matching")

        if stage == "matching":
            shortlist = rpc("campaign_persona_candidates", {**scope, "p_expected_hash": None})
            if not shortlist["candidates"] or not shortlist["matched_groups"]:
                return update(stage, "no_matches")
            fingerprint = shortlist["shortlist_hash"]
            saved = rpc("preparation_saved_run", {**scope, "p_hash": fingerprint})
            work = {"shortlist": shortlist, "simulation_id": str(uuid5(UUID(campaign), fingerprint)), "decisions": {}}
            if saved:
                work.update(saved)
            return update("confirming", p_work=work)

        if stage == "confirming":
            work = job["work"]
            shortlist = work["shortlist"]
            decisions = work["decisions"]
            for group in shortlist["matched_groups"]:
                number = str(group["group_number"])
                if number not in decisions:
                    # Checkpoint each reply before claiming another group or consuming more quota.
                    decisions[number] = select_personas(group, shortlist["candidates"])
                    break
            done = all(str(g["group_number"]) in decisions for g in shortlist["matched_groups"])
            return update("saving" if done else "confirming", p_work=work)

        if stage == "saving":
            return rpc("finish_campaign_preparation", {**scope, "p_claim": job["claim_id"]})
        raise ValueError("Unknown campaign preparation stage")
    except QuotaWait as exc:
        return wait("quota", exc.retry_after, attempts)
    except ApiError as exc:
        logging.warning("Preparation %s at %s: %s", campaign, stage, exc)
        if stage == "matching" and exc.status in (409, 422):
            return update("group_embeddings", "waiting", p_delay=3)
        if exc.status == 503:
            return wait("service", min(300, 10 * 2**min(attempts, 5)), attempts + 1)
        if exc.status == 502 and attempts < 3:
            return wait("service", 10 * 2**attempts, attempts + 1)
        return update(stage, "failed", p_notice="size" if exc.status == 413 else "failed")


class PreparationWorker:
    def __init__(self, rpc, catalog_ready):
        self.rpc = rpc
        self.catalog_ready = catalog_ready
        self.wake = Event()
        self.lock = Lock()
        self.thread = None

    def start(self):
        with self.lock:
            self.wake.set()
            if self.thread is None:
                self.thread = Thread(target=self.run, name="campaign-preparation", daemon=True)
                self.thread.start()

    def run(self):
        while True:
            self.wake.clear()
            try:
                job = self.rpc("claim_campaign_preparation", {})
                if job:
                    advance_job(job, self.rpc, self.catalog_ready)
                interview = self.rpc("claim_pilot_interview", {})
                if interview:
                    process_interview(interview, self.rpc)
                if job or interview:
                    continue
            except Exception:
                logging.exception("Campaign preparation worker could not advance a job")
            self.wake.wait(timeout=3)
