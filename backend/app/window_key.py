import asyncio
import hashlib
import hmac
import json
import os
import re
import secrets
import sys
import time

from fastapi import APIRouter, HTTPException, Request, WebSocket

HEADER = "x-formsurface-window-key"
STDOUT_ENV = "FORMSURFACE_WINDOW_KEY_STDOUT"
CLAIM_ENV = "FORMSURFACE_CLAIM_CODE"
WINDOW_URL_ENV = "FORMSURFACE_WINDOW_URL"
DEV_WINDOW = "http://localhost:5176"
LOCAL_WINDOW = re.compile(r"^http://(?:localhost|127\.0\.0\.1):\d{1,5}\Z")
LINE = "formsurface-window-key: "
REFUSED = "Only the formsurface window can do this"
NO_CLAIM = ("This window was not opened from the claim link that FormSurface printed in the terminal that started it. "
            "Open that link, or restart the service from a terminal to get a new one.")
TERMINAL_ONLY = "formsurface: the window's claim link is printed only to a terminal; start the service from one, or set FORMSURFACE_CLAIM_CODE."
CODE_MAX = 200
# Health, the claim (it checks the launcher code), the agent relay (it checks the agent key) and the shipped license text.
OPEN = frozenset({"/api/health", "/api/window/key", "/api/agent", "/api/notices"})
TICKETED = frozenset({"/api/events", "/api/chat/image"})
TICKET_READS = ("GET", "HEAD")
SOCKET_WAIT = 5.0
TICKET_LIFE = 30.0
KEY = secrets.token_urlsafe(32)
TICKETS: dict[str, float] = {}


def _digest(code: str) -> bytes:
    return hashlib.sha256(code.encode("utf-8")).digest()


def _launcher_code() -> tuple[str, bool]:
    given = os.environ.pop(CLAIM_ENV, "")
    return (given, True) if given else (secrets.token_urlsafe(24), False)


_code, _given = _launcher_code()
CLAIM = {"digest": _digest(_code), "code": _code, "given": _given}
del _code, _given

router = APIRouter(prefix="/api/window", tags=["window"])


def stdout_mode() -> bool:
    return os.environ.get(STDOUT_ENV) == "1"


def valid(value) -> bool:
    return isinstance(value, str) and bool(value) and hmac.compare_digest(value.encode("utf-8"), KEY.encode("utf-8"))


def held(request: Request) -> bool:
    return valid(request.headers.get(HEADER))


def require(request: Request) -> None:
    if not held(request):
        raise HTTPException(403, REFUSED)


def set_claim_code(code: str) -> None:
    CLAIM.update({"digest": _digest(code), "code": "", "given": True})


def claim_ok(code) -> bool:
    if not isinstance(code, str) or not code or len(code) > CODE_MAX:
        return False
    return hmac.compare_digest(_digest(code), CLAIM["digest"])


def spend() -> None:
    """A claim code works once: after it, a stolen copy of the link gets nothing. A reload keeps the key in sessionStorage."""
    CLAIM["digest"] = _digest(secrets.token_urlsafe(32))


def window_url() -> str:
    url = os.environ.get(WINDOW_URL_ENV, "").rstrip("/")
    return url if LOCAL_WINDOW.match(url) else DEV_WINDOW


def announce(stream=None) -> None:
    """Print the claim link once, only to a terminal: logs, pipes and child programs never see the code."""
    out = stream or sys.stdout
    code = CLAIM.pop("code", "")
    if stdout_mode() or not code or CLAIM["given"]:
        return
    try:
        terminal = out.isatty()
    except (AttributeError, ValueError):
        terminal = False
    out.write(f"formsurface: open the window at {window_url()}/#claim={code}\n" if terminal else TERMINAL_ONLY + "\n")
    out.flush()


def ticket() -> str:
    now = time.monotonic()
    for old in [t for t, made in TICKETS.items() if now - made > TICKET_LIFE]:
        TICKETS.pop(old, None)
    value = secrets.token_urlsafe(24)
    TICKETS[value] = now
    return value


def redeem(value) -> bool:
    if not isinstance(value, str) or not value:
        return False
    made = TICKETS.pop(value, None)
    return made is not None and time.monotonic() - made <= TICKET_LIFE


def held_or_ticket(request: Request) -> None:
    if not held(request) and not redeem(request.query_params.get("ticket")):
        raise HTTPException(403, REFUSED)


async def socket_admitted(ws: WebSocket) -> bool:
    try:
        first = json.loads(await asyncio.wait_for(ws.receive_text(), timeout=SOCKET_WAIT))
    except Exception:
        return False
    return isinstance(first, dict) and first.get("type") == "key" and valid(first.get("key"))


@router.post("/key")
async def claim_key(request: Request) -> dict:
    if stdout_mode():
        raise HTTPException(404, "Not Found")
    try:
        body = await request.json()
    except ValueError:
        body = None
    if not claim_ok(body.get("code") if isinstance(body, dict) else None):
        raise HTTPException(403, NO_CLAIM)
    spend()
    return {"key": KEY}


@router.post("/ticket")
def stream_ticket() -> dict:
    return {"ticket": ticket()}


def guarded(path: str, method: str) -> bool:
    """Every /api route needs the window key unless it is in OPEN (each checks its own credential) or a ticketed stream read."""
    if path != "/api" and not path.startswith("/api/"):
        return False
    if path in OPEN:
        return False
    return not (method in TICKET_READS and path in TICKETED)


class WindowKeyGuard:
    def __init__(self, app) -> None:
        self.app = app

    async def __call__(self, scope, receive, send) -> None:
        path = str(scope.get("path", ""))
        if scope["type"] != "http" or not guarded(path, str(scope.get("method", ""))):
            await self.app(scope, receive, send)
            return
        given = next((v.decode("latin-1") for k, v in scope.get("headers", []) if k.decode("latin-1").lower() == HEADER), None)
        if valid(given):
            await self.app(scope, receive, send)
            return
        body = json.dumps({"detail": REFUSED}).encode("utf-8")
        await send({"type": "http.response.start", "status": 403, "headers": [(b"content-type", b"application/json"), (b"content-length", str(len(body)).encode())]})
        await send({"type": "http.response.body", "body": body})
