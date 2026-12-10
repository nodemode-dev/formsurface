import json
import os
import secrets
import shutil
import signal
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[1]
SERVICE = os.environ.get("FORMSURFACE_SERVICE", "http://127.0.0.1:8766")
EDITOR = "http://localhost:5176"
CLAIM_ENV = "FORMSURFACE_CLAIM_CODE"
NOT_OURS = ("A FormSurface service is already running and headless did not start it, so it cannot open a window there. "
            "Stop that service and retry, or start it with FORMSURFACE_CLAIM_CODE set to the same value as here.")

BROWSERS = [
    "google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge", "microsoft-edge-stable", "msedge", "chrome",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
]


def up(url: str) -> bool:
    try:
        return httpx.get(url, timeout=1, trust_env=False).status_code < 500
    except httpx.HTTPError:
        return False


def find_browser() -> str:
    chosen = os.environ.get("FORMSURFACE_BROWSER")
    for candidate in [chosen] if chosen else BROWSERS:
        path = shutil.which(candidate) or (candidate if Path(candidate).is_file() else None)
        if path:
            return path
    raise SystemExit("No Chrome, Chromium or Edge found for a headless run. Install one or set FORMSURFACE_BROWSER to its executable.")


class Headless:
    """Starts whatever is missing (service, editor dev server, a headless browser with Agent link on) and stops what it started."""

    def __init__(self, quiet: bool = False, size: int | None = None) -> None:
        self.started: list[subprocess.Popen] = []
        self.profile: str | None = None
        self.quiet = quiet
        self.size = size

    def spawn(self, args: list[str], cwd: Path, env: dict | None = None) -> subprocess.Popen:
        out = subprocess.DEVNULL
        group = {"start_new_session": True} if os.name == "posix" else {"creationflags": getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)}
        process = subprocess.Popen(args, cwd=cwd, env=env or os.environ.copy(), stdout=out, stderr=out, stdin=subprocess.DEVNULL, **group)
        self.started.append(process)
        return process

    def wait(self, check, seconds: float, what: str) -> None:
        deadline = time.monotonic() + seconds
        while not check():
            if time.monotonic() > deadline:
                self.stop()
                raise SystemExit(f"{what} did not start within {seconds:.0f} s")
            time.sleep(0.5)

    def bootstrap(self, code: str) -> str:
        """A page only this account can read, in the private profile folder, that sends the browser to the editor with the claim
        code. The code never appears in the browser's arguments, which every account on the machine can list."""
        target = f"{EDITOR}/?agent=1" + (f"&size={self.size}" if self.size else "") + f"#claim={code}"
        page = Path(self.profile) / "open-editor.html"
        fd = os.open(page, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(f"<!doctype html><meta charset=utf-8><script>location.replace({json.dumps(target)});</script>")
        return page.as_uri()

    def say(self, text: str) -> None:
        if not self.quiet:
            print(f"headless: {text}", file=sys.stderr, flush=True)

    def __enter__(self) -> "Headless":
        try:
            return self.start()
        except BaseException:
            self.stop()
            raise

    def start(self) -> "Headless":
        code = os.environ.get(CLAIM_ENV, "")
        if not up(f"{SERVICE}/api/health"):
            code = code or secrets.token_urlsafe(24)
            self.say("starting the service")
            self.spawn([sys.executable, "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8766"], ROOT / "backend",
                       {**os.environ, "FORMSURFACE_AGENTS_HEADLESS": "allow", CLAIM_ENV: code})
            self.wait(lambda: up(f"{SERVICE}/api/health"), 30, "The FormSurface service")
        elif not code:
            raise SystemExit(NOT_OURS)
        if not up(EDITOR):
            npx = shutil.which("npx") or shutil.which("npx.cmd")
            if not npx:
                raise SystemExit("npx is not on PATH; run ./formsurface install first")
            self.say("starting the editor")
            self.spawn([npx, "vite", "--port", "5176", "--strictPort"], ROOT / "frontend")
            self.wait(lambda: up(EDITOR), 90, "The editor dev server")
        browser = find_browser()
        self.profile = tempfile.mkdtemp(prefix="formsurface-headless-")
        extra = os.environ.get("FORMSURFACE_BROWSER_ARGS", "").split()
        if sys.platform.startswith("linux") and hasattr(os, "geteuid") and os.geteuid() == 0 and "--no-sandbox" not in extra:
            extra.append("--no-sandbox")
        xvfb = shutil.which("xvfb-run") if sys.platform.startswith("linux") and os.environ.get("FORMSURFACE_HEADLESS_MODE") != "native" else None
        prefix = [xvfb, "-a"] if xvfb else []
        mode = [] if xvfb else ["--headless=new"]
        self.say(f"opening the editor in {Path(browser).name} without a window ({'virtual X display' if xvfb else 'native headless'})")
        self.spawn([*prefix, browser, *mode, "--enable-unsafe-webgpu", "--enable-features=Vulkan,WebGPUService", "--ignore-gpu-blocklist",
                    "--no-first-run", "--no-default-browser-check", f"--user-data-dir={self.profile}", "--window-size=1280,800", *extra,
                    self.bootstrap(code)], ROOT)
        self.wait(lambda: httpx.get(f"{SERVICE}/api/health", timeout=2, trust_env=False).json().get("editor_linked", False), 120, "A headless editor with Agent link")
        self.say("editor linked")
        return self

    @staticmethod
    def end_tree(process: subprocess.Popen, force: bool) -> None:
        """Ends the process and every child it started: its process group on POSIX (SIGTERM, then SIGKILL when forced), its whole tree through taskkill /T /F on Windows, where console children such as node and uvicorn do not answer a polite close."""
        if os.name == "posix":
            os.killpg(process.pid, signal.SIGKILL if force else signal.SIGTERM)
            return
        try:
            subprocess.run(["taskkill", "/PID", str(process.pid), "/T", "/F"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                           timeout=15, check=False)
        except (OSError, subprocess.TimeoutExpired):
            pass
        if process.poll() is None:
            process.kill()

    def stop(self) -> None:
        for process in reversed(self.started):
            if process.poll() is not None:
                continue
            try:
                self.end_tree(process, force=False)
                process.wait(timeout=10)
            except (ProcessLookupError, subprocess.TimeoutExpired):
                try:
                    self.end_tree(process, force=True)
                    process.wait(timeout=10)
                except (ProcessLookupError, subprocess.TimeoutExpired):
                    pass
        self.started.clear()
        if self.profile:
            shutil.rmtree(self.profile, ignore_errors=True)
            self.profile = None

    def __exit__(self, *_exc) -> None:
        self.stop()
