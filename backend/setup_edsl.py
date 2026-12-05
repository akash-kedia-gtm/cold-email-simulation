"""Install the isolated EDSL runtime without modifying the embedding environment."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[1]


def main():
    with TemporaryDirectory(prefix="edsl-bootstrap-") as temp:
        uv = shutil.which("uv")
        if not uv:
            subprocess.run([sys.executable, "-m", "pip", "install", "--disable-pip-version-check",
                            "--target", temp, "uv==0.13.13"], check=True)
            uv = str(Path(temp) / "bin" / "uv")
        env = {**os.environ, "UV_PROJECT_ENVIRONMENT": str(ROOT / ".venv-edsl")}
        destination = ROOT / ".venv-edsl"
        if not (destination / "bin/python").exists():
            subprocess.run([uv, "venv", "--python", "3.11", str(destination)], env=env, check=True)
        subprocess.run([uv, "pip", "install", "--python", str(destination / "bin/python"), "-r",
                        str(ROOT / "backend/requirements-edsl.txt")], env=env, check=True)


if __name__ == "__main__":
    main()
