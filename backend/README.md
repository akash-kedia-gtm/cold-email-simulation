# Campaign API

## Run on your computer

From the repository root, install the frontend dependencies with `npm install`, then run `npm run dev:local`. Use Python 3.9+ and a Node version supported by Vite. At the hidden prompt, paste the server secret from the project's Supabase API Keys settings. The launcher keeps it in the Python process and starts both services. Open http://127.0.0.1:5173 and click **Create New**. Press Ctrl+C in the terminal to stop both services.

The launcher uses `https://oavhpcalbswucntnlbzr.supabase.co` by default. Set `SUPABASE_URL` to select another project. If `SUPABASE_SECRET_KEY` is already set in your environment, the launcher uses that value instead of prompting. The Python API listens on 127.0.0.1:8000. Vite forwards requests under `/api` to it.

## API

For a separately managed Python process, set both environment variables and run `python3 -m backend.app` for development. For production, serve `backend.app:application` using a WSGI server and route same-origin HTTPS requests under `/api/` to it. The schema is in `supabase/migrations`.

Both Create New buttons call `POST /api/campaigns`. A browser-generated random bearer credential identifies a guest across tabs and visits on the same origin. Clearing site data loses that identity. Python derives the public user ID from this credential. The same campaign UUID and creation parameters can safely be retried. This endpoint persists creation metadata. Later edits and the campaign list currently use browser storage.
