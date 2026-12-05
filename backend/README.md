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

The former chunk-based selection routes return HTTP 410. Use the campaign shortlist on the Simulate screen for vector-based retrieval and group selection.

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

## Ranked persona candidates

In the Simulate tab, click **Find top 100 overall**. Supabase assigns each compatible, ready persona its maximum cosine similarity across the campaign's ready lead groups. It ranks distinct persona IDs by that score and returns up to 100 total. Equal scores are ordered by persona ID. If several groups tie for one persona, the lowest group number supplies the matching context. Lead counts do not weight the scores.

The authenticated endpoint is `GET /api/campaigns/{campaign_id}/persona-candidates`. Each candidate includes its ID, description, score and best group number. The result also includes the winning groups’ attributes and a shortlist hash. Pending or failed group embeddings must finish or be retried before ranking. Skipped groups are counted separately.

After previewing, choose a contributing lead group and click **Select personas for group**. When several groups contributed top-100 personas, **Review remaining groups** processes them in order. Each group is evaluated against the entire campaign shortlist. The tab keeps the simulation ID. Refreshing the same shortlist restores completed group decisions from Supabase. **Start new simulation** creates a separate run.

The authenticated POST to the same endpoint uses the preview’s `simulation_id`, `shortlist_hash` and `group_number`. The backend checks ownership, recomputes the shortlist and verifies that the group supplied a best score for at least one shortlisted persona. It sends that group's industry, department, seniority and country, plus each candidate's title, industry, department, seniority, country and stored description. Identical profiles share their text and list every associated reference. Python validates the JSON response and maps the references to actual `selected_persona_ids` in shortlist order. An empty selection is valid.

The local launcher prompts for the Groq key after the Supabase key. Press Enter to use the preview alone. For a separately managed backend, set `GROQ_API_KEY`. The default `GROQ_MODEL` is `openai/gpt-oss-20b`. GPT-OSS uses a strict JSON schema and low reasoning effort. An alternate model must support JSON object mode.

The backend budgets 8,000 tokens per rolling minute in the local Python process. Each call reserves its estimated input, 512 tokens for framing and 1,024 for completion. Install the updated embedding requirements for the GPT-OSS tokenizer. Its first use downloads the public tokenizer vocabulary. A conservative UTF-8 byte estimate is used when the tokenizer is unavailable or the model is overridden outside GPT-OSS. Oversized requests stop before sending. The server observes Groq's remaining-token and reset headers and forwards retry timing on HTTP 429. The browser waits and retries the affected group while the tab remains open. Provider limits also reflect traffic from other processes sharing the account.

## Saved simulation personas

After Groq returns, the backend validates the references and asks Supabase to resolve each selected UUID in `public.synthetic_personas`. In one transaction Supabase saves one row in `public.simulations` per simulation and persona. Each row has the campaign ID, simulation ID, persona ID, contributing group numbers, selection time and the complete source row in `persona_snapshot` (JSONB). Every original column, including null values and nested work history and traits, is captured at selection time.

All group decisions from the run share a simulation ID. A persona selected by two groups retains its first snapshot and both group numbers. Empty selections have a saved group receipt and zero persona rows. The private run record lets the backend recover the committed result after a lost response. Missing source profiles roll back the entire group. Only the backend service role can read or write these records through the app’s ownership-checked RPCs.
