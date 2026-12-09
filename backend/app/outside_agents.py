import asyncio
import hmac
import json
import os
import secrets
import time
from pathlib import Path

from fastapi import APIRouter, HTTPException, Request

from app import window_key
from app.agent import config

HEADER = "x-formsurface-agent-key"
KEY_FILE = "outside-agent.key"
KEY = secrets.token_urlsafe(32)
ASK_SECONDS = 90.0
OFFERS = ["deny", "once", "always"]
HEADLESS_ENV = "FORMSURFACE_AGENTS_HEADLESS"
READS = frozenset({"status", "list_commands", "texture_sets", "resources", "export_templates", "smart_list", "screenshot"})
NEEDS_KEY = ("FormSurface refused this call: it carries no agent key. Connect through ./formsurface mcp, which reads the key the running "
             "service writes for outside agents.")
DECLINED = "The person declined this request in the FormSurface window. Do not retry unless they ask you to."
NO_ANSWER = "Nobody answered the permission prompt in the FormSurface window within 90 s. Ask the person to watch the window, then retry."
NO_WINDOW = "No FormSurface editor is linked, so nobody can approve this change. Open the editor and turn on Agent link, then retry."
NOTE_LIMIT = 32
WAITING_LIMIT = 3
COMMAND_LIMIT = 80
BUSY = "Another request from an outside agent is already waiting in the FormSurface window. Wait for its answer, then retry."
VALUE_LIMIT = 120

router = APIRouter(tags=["agents"])
_waiting: dict[str, dict] = {}
_always: set[str] = set()


def key_path() -> Path:
    return config.data_dir() / "agent" / KEY_FILE


def write_key() -> Path:
    path = key_path()
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    os.chmod(path.parent, 0o700)
    part = path.with_name(f"{path.name}.part-{os.getpid()}")
    with os.fdopen(os.open(part, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w", encoding="utf-8") as fh:
        fh.write(KEY)
    os.replace(part, path)
    return path


def valid(value) -> bool:
    return isinstance(value, str) and bool(value) and hmac.compare_digest(value.encode("utf-8"), KEY.encode("utf-8"))


def headless_allowed() -> bool:
    return os.environ.get(HEADLESS_ENV) == "allow"


def _short(value) -> str:
    text = value if isinstance(value, str) else json.dumps(value, ensure_ascii=False, default=str)
    return text if len(text) <= VALUE_LIMIT else text[:VALUE_LIMIT] + "..."


def describe_args(args: dict) -> list[str]:
    lines = [f"{name}: {_short(value)}" for name, value in sorted(args.items())]
    if len(lines) > NOTE_LIMIT:
        return lines[:NOTE_LIMIT] + [f"and {len(lines) - NOTE_LIMIT} more arguments"]
    return lines


def public(request: dict) -> dict:
    return {k: request[k] for k in ("id", "agent", "what", "offers", "always", "expires", "escape", "notes")}


def pending() -> list[dict]:
    return [public(r) for r in _waiting.values()]


def action(command: str, args: dict) -> str:
    if command == "run_command":
        return f"run_command:{args.get('id')}"
    return command


async def permit(command: str, args: dict, window_linked: bool) -> str | None:
    if command in READS or action(command, args) in _always or headless_allowed():
        return None
    if not window_linked:
        return NO_WINDOW
    if len(_waiting) >= WAITING_LIMIT:
        return BUSY
    rid = secrets.token_urlsafe(12)
    shown = action(command, args)[:COMMAND_LIMIT]
    request = {"id": rid, "agent": "", "what": f"run {shown} in FormSurface", "offers": OFFERS, "always": "all",
               "expires": int((time.time() + ASK_SECONDS) * 1000), "escape": "deny", "notes": describe_args(args),
               "command": action(command, args), "event": asyncio.Event(), "answer": None}
    _waiting[rid] = request
    try:
        await asyncio.wait_for(request["event"].wait(), ASK_SECONDS)
    except asyncio.TimeoutError:
        return NO_ANSWER
    finally:
        _waiting.pop(rid, None)
    return None if request["answer"] in ("once", "always") else DECLINED


def answer(rid: str, reply: str) -> dict:
    request = _waiting.get(rid)
    if request is None:
        raise HTTPException(404, "That request is no longer waiting")
    if reply not in OFFERS:
        raise HTTPException(400, f"answer is one of {', '.join(OFFERS)}")
    if reply == "always":
        _always.add(request["command"])
    request["answer"] = reply
    _waiting.pop(rid, None)
    request["event"].set()
    return {"ok": True, "id": rid, "answer": reply}


@router.get("/api/agent/consent")
def consent_state(request: Request) -> dict:
    window_key.require(request)
    return {"requests": pending(), "always": sorted(_always)}


@router.post("/api/agent/consent/{rid}")
async def consent_answer(rid: str, request: Request) -> dict:
    window_key.require(request)
    try:
        body = await request.json()
    except ValueError:
        body = {}
    reply = body.get("answer") if isinstance(body, dict) else None
    return answer(rid, str(reply or ""))
