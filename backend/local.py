"""Run the campaign API and Vite together on loopback for local development."""
import os
import subprocess
import sys
from getpass import getpass
from pathlib import Path
from threading import Thread
from wsgiref.simple_server import make_server

from .app import application, wake_embeddings


def main():
    root = Path(__file__).resolve().parents[1]
    vite = root / "node_modules" / "vite" / "bin" / "vite.js"
    if not vite.is_file():
        raise SystemExit("Run npm install from the repository root first.")

    ui_env = os.environ.copy()
    secret = ui_env.pop("SUPABASE_SECRET_KEY", "").strip()
    if not secret:
        if not sys.stdin.isatty():
            raise SystemExit("Start this command in a terminal to enter the Supabase secret key.")
        secret = getpass("Supabase secret key (hidden): ").strip()
    if not secret.startswith("sb_secret_"):
        raise SystemExit("Use the server secret key starting with sb_secret_ from Supabase API Keys.")

    groq_key = ui_env.pop("GROQ_API_KEY", "").strip()
    if not groq_key and sys.stdin.isatty():
        groq_key = getpass("Groq API key (hidden, Enter to skip): ").strip()
    if groq_key:
        os.environ["GROQ_API_KEY"] = groq_key
    os.environ["SUPABASE_SECRET_KEY"] = secret
    os.environ.setdefault("SUPABASE_URL", "https://oavhpcalbswucntnlbzr.supabase.co")
    try:
        server = make_server("127.0.0.1", 8000, application)
    except OSError as exc:
        raise SystemExit(f"Could not start the Python API on port 8000: {exc}") from None

    with server:
        wake_embeddings()
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            return subprocess.run(
                ["node", str(vite), "--host", "127.0.0.1", "--port", "5173", "--strictPort"],
                cwd=root, env=ui_env,
            ).returncode
        except KeyboardInterrupt:
            return 0
        finally:
            server.shutdown()
            thread.join()


if __name__ == "__main__":
    sys.exit(main())
