# Campaign API

Use Python 3.9 or later. Set `SUPABASE_URL` to your project's HTTPS URL and `SUPABASE_SECRET_KEY` to a server-only Supabase secret key. Supply both as environment variables to the Python process. The schema is in `supabase/migrations`.

For local development, run `python3 -m backend.app` from the repository root. In a second terminal run `npm run dev`. Open the Vite URL on localhost. Vite proxies `/api` to Python on port 8000. For production, serve `backend.app:application` using a WSGI server and route same-origin HTTPS requests under `/api/` to it.

Both Create New buttons call `POST /api/campaigns`. A browser-generated random bearer credential identifies a guest across tabs and visits on the same origin. Clearing site data loses that identity. Python derives the public user ID from this credential. The same campaign UUID and creation parameters can safely be retried. This endpoint persists creation metadata. Later edits and the campaign list currently use browser storage.
