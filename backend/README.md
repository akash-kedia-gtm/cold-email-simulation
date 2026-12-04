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

The Simulate screen can still request lead grouping. The former selection routes return HTTP 410 after grouping, and the screen displays “Lead grouping is complete. Persona selection has been removed.”
