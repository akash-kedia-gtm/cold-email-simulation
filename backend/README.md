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

For each new simulation, Supabase groups the campaign's uploaded leads by industry, department, seniority and contact country. Each row contains the four values and a lead count. Missing values appear as null. A lead with multiple departments in one cell contributes once, with the full cell value.

Header matching ignores case, spaces and punctuation. For example, Sector, Company Industry and Vertical identify industry. Departments, Dept, Job Function and Team identify department. Job Level, Management Level and Seniority Level identify seniority. Person Country, Country/Region and Country of Residence identify contact country. A preferred column takes precedence when populated; otherwise the function tries the next recognized alias for that lead. City and company headquarters country describe different information and are excluded from the country aliases. See the latest audience grouping migration for the complete alias lists.

Saved simulations keep their original groups. **Start new simulation** creates a fresh snapshot from the existing uploads.

## Persona chunk selection

Run `npm run dev:local` from the repository root. After the Supabase key, enter your Groq API key at the hidden terminal prompt. You can also configure `GROQ_API_KEY` in the Python server environment. Press Enter at the Groq prompt to use the other campaign features without a key. Obtain a key at https://console.groq.com/keys. Both secrets stay in the Python process.

Open the campaign’s Simulate tab and click **Simulate**. Python groups the lead rows for the current guest and campaign, then sends Groq the grouped fields, the persona catalogue and the instructions in `backend/prompts/select_persona_chunks.md`. The server uses those chunk selections to review the individual professional profiles. The default Groq model is `openai/gpt-oss-20b`. Set `GROQ_MODEL` on the Python server to use another Groq model that supports strict JSON schema output.

`POST /api/campaigns/{campaign_id}/chunk-selection` sends all indexed chunks, selection instructions and all outstanding grouped rows in one Groq request per attempt. Groups with the same department, seniority and country appear under a shared heading, with each industry and lead count beside its group reference. The index names the same four matching dimensions for each chunk. A no-match decision for a group with a known function must identify the closest chunk considered and explain the mismatch. Every group retains its numbered reference and lead count. Groq returns a strict JSON decision array. Each decision lists its group numbers and ranked choices. Each choice includes a named reference from the supplied catalogue, a fit or rejection dimension, and a brief reason. Groups can share a chunk. The server rejects numeric chunk choices and reasons that only copy the lead attributes. Python checks coverage, resolves the original plan IDs, and builds the JSON result. Individual persona selection uses strict JSON as before. An older checkpoint can pass its saved `offset` and `snapshot` to send all remaining groups. On success, the response contains one decision per submitted group, the deduplicated `requested_chunk_ids`, and `next_offset: null`. For four-dimensional uploads, chunk selection sends matching fields, descriptions, every title and persona capacity. The default GPT-OSS model uses low reasoning effort and an explicit 2,560-token completion budget. When Groq cuts off its reply, the paged endpoint returns the validated contiguous prefix with its next offset. The simulation saves validated decisions by original group ID and pauses when any groups are unresolved. For a truncated reply, only fully closed decision objects can be recovered. Identical repeated decisions count once. An invalid choice or conflicting repeat leaves that group pending. The checkpoint identifies an invalid decision and its group when available. If a decision cannot be associated with a group, the whole reply remains pending. **Resume selection** sends all outstanding groups in one call. If no decision is recoverable, the error includes the completion token count when available. Oversized requests report the provider's limit. Temporary rate limits keep their normal retry behavior. A changed group set, catalogue, prompt or model requires a fresh run.

## Individual persona selection

**Simulate** calls `POST /api/campaigns/{campaign_id}/persona-selection` with the guest token, a fresh UUIDv4 `simulation_id` and `revision: -1`. Send the returned revision on each subsequent POST until `phase` is `complete`. Repeating a stale revision returns the saved progress. Sending -1 with an existing ID reads the latest checkpoint. A new simulation takes a fresh snapshot of the uploaded lead groups.

After chunk selection, the server retrieves the full membership of each selected database plan from Supabase and reviews every member against each lead group that requested that chunk. Each Groq call uses the instructions in `backend/prompts/select_individual_personas.md` and up to 24 professional profiles. The database projects only the persona ID, work, seniority, employer and location fields. The model chooses the qualifying individuals within each batch. The server validates IDs against the batch before committing progress. When Groq rate-limits a batch, the open Simulate tab shows the next retry time and retries the same revision. The server forwards the delay Groq reports. When no delay is supplied, the client starts at 60 seconds and doubles the wait up to 15 minutes between attempts. **Pause selection** stops automatic retries. After reopening the campaign, **Resume selection** continues from the saved checkpoint and honors any pending cooldown.

The complete response includes `simulation_id`, per-group `selected_persona_ids` and their deduplicated union. Lead counts describe the uploaded audience. A group can have zero, fewer or more qualifying synthetic personas than uploaded leads. Supabase stores results in `public.persona_selection_runs`; the app displays individual IDs under each lead group.
