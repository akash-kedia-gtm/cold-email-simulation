# Campaign API

## Run on your computer

From the repository root, install the frontend dependencies with `npm install`, then run `npm run dev:local`. Use Python 3.9+ and a Node version supported by Vite. At the hidden prompt, paste the server secret from the project's Supabase API Keys settings. The launcher keeps it in the Python process and starts both services. Open http://127.0.0.1:5173 and click **Create New**. Press Ctrl+C in the terminal to stop both services.

The launcher uses `https://oavhpcalbswucntnlbzr.supabase.co` by default. Set `SUPABASE_URL` to select another project. If `SUPABASE_SECRET_KEY` is already set in your environment, the launcher uses that value instead of prompting. The Python API listens on 127.0.0.1:8000. Vite forwards requests under `/api` to it.

## API

For a separately managed Python process, set both environment variables and run `python3 -m backend.app` for development. For production, serve `backend.app:application` using a WSGI server and route same-origin HTTPS requests under `/api/` to it. The schema is in `supabase/migrations`.

Both Create New buttons call `POST /api/campaigns`. A browser-generated random bearer credential identifies a guest across tabs and visits on the same origin. Clearing site data loses that identity. Python derives the public user ID from this credential. The same campaign UUID and creation parameters can safely be retried. This endpoint persists creation metadata. Later edits and the campaign list currently use browser storage.

## CSV uploads

The Leads screen posts the raw UTF-8 CSV to `/api/campaigns/{campaign_id}/leads` with the guest credential and an upload UUID. Python parses the CSV. One database transaction verifies ownership, adds or reuses text columns and inserts the records into `public."uploaded-leads"`. Replaying the same upload UUID and bytes is safe. A GET then reads the saved campaign columns and rows in import order, 500 records at a time. The table also reloads when the campaign is reopened.

Uploads append. Headers match exactly, including case. Blank, repeated, overlong or reserved headers receive stable database identifiers while the grid uses the original labels. Empty cells and leading zeros are preserved, and an email column is optional. The file limit is 16 MiB. PostgreSQL's column limit applies to the union of distinct columns across the shared table.

## Audience grouping

Supabase saves one row in `public."grouped-sql"` per campaign and combination of industry, department, seniority and contact country. `lead_count` counts matching leads across all CSVs in the campaign. Uploads, edits to CSV values and lead deletions refresh the groups in the same transaction. `group_number` is the group's current position and can change after an edit.

`GET /api/campaigns/{campaign_id}/audience-groups` verifies the guest owns the campaign and returns the saved groups. The API exposes each group's count as `rows`. Missing values appear as null. A lead with multiple departments in one cell contributes once, with the full cell value.

Header matching ignores case, spaces and punctuation. For example, Sector, Company Industry and Vertical identify industry. Departments, Dept, Job Function and Team identify department. Job Level, Management Level and Seniority Level identify seniority. Person Country, Country/Region and Country of Residence identify contact country. A preferred column takes precedence when populated; otherwise the function tries the next recognized alias for that lead. City and company headquarters country describe different information and are excluded from the country aliases. See the latest audience grouping migration for the complete alias lists.

The former chunk-based selection routes return HTTP 410. The Simulate screen shows the progress of automatic campaign preparation.

## Grouped-row embeddings

From the repository root, use Python 3.9–3.12 and an activated virtual environment for the backend:

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r backend/requirements-embeddings.txt
npm run dev:local
```

The first inference downloads the public GTE model into the Hugging Face cache. The Python process loads it once and uses it locally. Set `HF_HOME` to choose a persistent cache directory. The default batch size is 16. Set `GTE_BATCH_SIZE` to 1–128 or `GTE_DEVICE` to e.g. `cpu`, `cuda` or `mps` before starting the backend. Device selection is automatic by default.

Every committed lead upload or edit wakes an in-process worker for its campaign. Pending rows in `public."grouped-sql"` form the durable queue. The local server starts recovery at launch. Other WSGI deployments start it on the first request in each serving process and must allow background threads. The worker checks for pending work and abandoned ten-minute claims when idle. Model loading and inference happen between database transactions.

The `group-v1` input is four labelled lines in the order Industry, Department, Seniority, Country. Blank and recognized missing values appear as `unknown`. Embedded newlines, quotes and backslashes in CSV values use JSON string escaping. The worker hashes those exact UTF-8 bytes with SHA-256. It counts tokens with special tokens, skips inputs exceeding 512 and skips groups with no usable attributes. The saved model is `thenlper/gte-base` at revision `c078288308d8dee004ab72c6191778064285ec0c`. Each ready vector has 768 finite values and unit length.

Each group belongs to a campaign across all of its uploads. `group_number` can change as counts change. A count or rank change preserves the vector. A unique claim token prevents a stale result from being attached to a replacement group. Read vectors only from rows with `embedding_status = 'ready'`. Update the Python constants and the database claim function together when changing the model revision or input template. On startup the worker queues groups with an outdated configuration.

Use the campaign's existing bearer credential with `GET /api/campaigns/{campaign_id}/group-embeddings` for counts by status and per-group errors. `POST` to the same endpoint to retry failed rows. Skipped rows with missing or oversized inputs need an edit to their attributes. To run the model-backed regression test, set `RUN_GTE_TESTS=1` and run `python -m unittest discover -s backend`. The SQL regression fixture is in `backend/tests_sql/group_embeddings.sql`.

## Offline synthetic-persona preparation

Use the Python environment and embedding dependencies described above. From the repository root:

```bash
export SUPABASE_URL=https://oavhpcalbswucntnlbzr.supabase.co
python -m backend.persona_embeddings --page-size 256 --batch-size 16
```

The command prompts for the Supabase server secret if `SUPABASE_SECRET_KEY` is unset. In an unattended job, supply the key through the process environment. The job reads existing `description` values from `public."synthetic-personas-vector"` and writes embedding columns on the same `persona_id`. Launch it separately from the campaign server.

Run the same command to resume. Use `--retry-failed` to include previously failed rows or `--max-pages 1` to run one page. The default page size is 256 and the default inference batch size is 16. `GTE_BATCH_SIZE` and `GTE_DEVICE` work as in the grouped embedding worker. Pages are claimed in short transactions and results are saved by inference batch. A clean interruption releases the current claim. After a hard process exit another run can reclaim outstanding rows after ten minutes.

The `persona-description-v1` preprocessing step trims surrounding spaces, tabs, carriage returns and newlines. It preserves case, punctuation and internal whitespace. SHA-256 covers the exact UTF-8 input. Empty descriptions and descriptions above 512 tokens including special tokens are marked skipped with a reason. The job uses the grouped worker's pinned GTE loader, normalization and 768-dimensional vector validation. Only ready rows have a vector. A description edit invalidates its previous claim and vector when the trimmed text changes.

Each run prints saved progress and final counts by status. To change the embedding configuration, update the Python model or preprocessing version and the database claim function together, then rerun the job. To test model-backed behavior, set `RUN_GTE_TESTS=1` and run `python -m unittest discover -s backend`.

## Automatic simulation preparation

A committed change to the campaign's lead groups queues preparation in the same transaction. An upload opens the Simulate tab automatically. Opening Simulate for an existing upload starts or resumes preparation. The six stacked stages show persona embedding availability, grouping, lead-group embeddings, matching, LLM confirmation and saving. The browser receives only stage, state and notice from the authenticated `/api/campaigns/{campaign_id}/preparation` endpoint. POST ensures a job exists; GET reads its status.

Predefined persona embeddings come from the offline preparation job. The campaign worker checks for compatible ready vectors, waits for the grouped embeddings, then retrieves one exact, campaign-wide shortlist of up to 100 distinct personas. Only groups contributing to that shortlist receive LLM reviews. Each review compares its group with the same shortlist. Confirmed references map back to real persona IDs in Python.

The Python server runs a worker against the private Supabase queue. A claim expires after three minutes if the worker stops. Each validated group response is checkpointed, and rate limits release the worker until the retry time. Matching input changes invalidate outstanding claims. The final transaction saves all confirmed groups and marks the campaign ready, or records an empty outcome. Leaving the page does not interrupt the server. Restarting the backend resumes due work. Existing decisions for the same shortlist are reused.

The local launcher prompts for the Groq key after the Supabase key. A separately managed backend uses `GROQ_API_KEY`; the default `GROQ_MODEL` is `openai/gpt-oss-20b`. GPT-OSS uses a strict JSON schema and low reasoning effort. Each call reserves its input, 512 framing tokens and 1,024 completion tokens against the 8,000-token rolling minute budget. Other clients sharing the provider quota can also affect retry times.

## Saved simulation personas

After Groq returns, the backend validates the references and asks Supabase to resolve each selected UUID in `public.synthetic_personas`. In one transaction Supabase saves one row in `public.simulations` per simulation and persona. Each row has the campaign ID, simulation ID, persona ID, contributing group numbers, selection time and the complete source row in `persona_snapshot` (JSONB). Every original column, including null values and nested work history and traits, is captured at selection time.

All group decisions from the run share a simulation ID. A persona selected by two groups retains its first snapshot and both group numbers. Empty selections have a saved group receipt and zero persona rows. The private run record preserves the committed result after a lost response. Missing source profiles roll back the entire group. Only the backend service role can read or write these records through the app’s ownership-checked RPCs.

## Five-agent email pilot

From the repository root with the existing backend environment active, run `npm run setup:edsl` once, then start the app with `npm run dev:local`. Setup installs EDSL 1.0.9 in an isolated Python 3.11 environment. The pilot uses the same backend Groq key, model setting and minute budget as persona selection.

The pilot starts when Supabase has both a prepared audience and a saved subject and body for the active variant of the campaign’s first email. At that point it freezes the draft and takes a reproducible sample of up to five distinct confirmed persona snapshots. Each EDSL agent receives work and communication traits from its own snapshot and the personalized email. It answers one free-text question with either `NO_REPLY` or a positive/negative label followed by the email it would write. A positive reply shows willingness to continue. A negative reply declines or closes the conversation.

Supabase saves each outcome in `public.simulation_responses`, keyed by simulation and persona. One committed dispatch per interview caps the pilot at five Groq calls even across restarts. An interrupted or rejected request after dispatch counts as a failed interview. Waiting for local quota before dispatch can resume automatically. Editing the draft or reopening the same prepared simulation does not repeat its interviews.

The Simulate tab shows aggregate progress until every interview finishes. It then shows the number reached, positive replies, negative replies and explicit no-replies. Each participant has their saved name, short persona description, outcome and any reply text. Failed interviews are listed separately from the counts. Earlier unlabelled replies remain readable. Viewing results reads stored data and consumes no Groq calls. Run the backend suite with `python -m unittest discover -s backend`. To include the real EDSL runner with a mocked provider, set `RUN_EDSL_TESTS=1` and `TEST_EDSL_PYTHON="$PWD/.venv-edsl/bin/python"`. The rollback fixture in `backend/tests_sql/email_pilot.sql` exercises the slot cap, frozen draft, ownership and interrupted dispatch.

If Groq rejects the entire pilot with HTTP 401 or 403, the report offers **Retry simulation**. The retry starts a new simulation in the same campaign with the original audience, five or fewer interviewees, and the frozen email. It sends one interview first. A successful reply or explicit no-reply releases the remaining slots. A failed first interview leaves them unsent. Previous attempts remain recorded. The report includes safe provider error codes and request IDs when available.
