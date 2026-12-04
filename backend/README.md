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

## Persona chunk selection

Run `npm run dev:local` from the repository root. After the Supabase key, enter your Groq API key at the hidden terminal prompt. You can also configure `GROQ_API_KEY` in the Python server environment. Press Enter at the Groq prompt to use the other campaign features without a key. Obtain a key at https://console.groq.com/keys. Both secrets stay in the Python process.

Open the campaign’s Simulate tab and click **Simulate**. Python groups the lead rows for the current guest and campaign, then sends Groq the grouped fields, the persona catalogue and the instructions in `backend/prompts/select_persona_chunks.md`. The results show candidate chunks and reasons for each group. The default Groq model is `openai/gpt-oss-20b`. Set `GROQ_MODEL` on the Python server to use another Groq model that supports strict JSON schema output.

`POST /api/campaigns/{campaign_id}/chunk-selection` starts at offset zero. Further requests supply the returned `next_offset` as `offset` and echo `snapshot`. Each page includes its group results and deduplicated `requested_chunk_ids`. The UI combines the pages into the full fetch list. If Groq throttles a later page, wait for the indicated interval and use **Resume selection**. A changed group set, catalogue, prompt or model requires a fresh run. This stage produces chunk requests for subsequent persona retrieval.
