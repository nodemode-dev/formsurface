import asyncio
import hmac
import json
import os
import re
import secrets
import time
import unicodedata
from pathlib import Path

from fastapi import APIRouter, HTTPException, Request

from app import window_key
from app.relay_args import RELAY_ARGS
from app.agent import config

HEADER = "x-formsurface-agent-key"
KEY_FILE = "outside-agent.key"
KEY = secrets.token_urlsafe(32)
ASK_SECONDS = 90.0
OFFERS = ["deny", "once", "always"]
FREE_TEXT = frozenset({"run_command"})
HEADLESS_ENV = "FORMSURFACE_AGENTS_HEADLESS"
READS = frozenset({"status", "list_commands", "texture_sets", "resources", "export_templates", "smart_list", "screenshot", "formmaterials_info", "formmaterials_preview"})
NEEDS_KEY = ("FormSurface refused this call: it carries no agent key. Connect through ./formsurface mcp, which reads the key the running "
             "service writes for outside agents.")
DECLINED = "The person declined this request in the FormSurface window. Do not retry unless they ask you to."
NO_ANSWER = "Nobody answered the permission prompt in the FormSurface window within 90 s. Ask the person to watch the window, then retry."
NO_WINDOW = "No FormSurface editor is linked, so nobody can approve this change. Open the editor and turn on Agent link, then retry."
WAITING_LIMIT = 3
BUSY = "Another request from an outside agent is already waiting in the FormSurface window. Wait for its answer, then retry."
NAME = re.compile(r"^[a-z][a-z0-9_]{0,39}\Z")
VALUE_LIMIT = 2000
SHOWN_LIMIT = 8000
HIDDEN_CATEGORIES = frozenset({"Cc", "Cf", "Co", "Cs", "Cn", "Zl", "Zp", "Zs", "Mn", "Me"})
BLANK_LOOKING = frozenset({"\u2800", "\u3164", "\u115f", "\u1160", "\uffa0"})
UNKNOWN_COMMAND = "FormSurface refused this call: the editor has no command by that name. List the tools again; do not retry."
ODD_NAME = "FormSurface refused this call: an argument name is not a plain lower-case identifier."
TOO_LONG = ("FormSurface refused this call: its arguments are too long to show in full in the permission prompt ({size} characters; "
            "at most {each} per argument and {total} in all). Split the work into smaller calls, for example fewer points per stroke.")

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


def visible(text: str) -> str:
    """Escape control, format, separator, combining and blank-looking characters (all but the plain space) so a value cannot hide, stack over or reorder what the prompt shows."""
    return "".join(f"\\u{ord(c):04x}" if c != " " and (unicodedata.category(c) in HIDDEN_CATEGORIES or c in BLANK_LOOKING) else c for c in text)


def shown(value) -> str:
    return visible(json.dumps(value, ensure_ascii=False, default=str))


def check_args(command: str, args: dict) -> str | None:
    """Refuse a command the editor does not have, or any argument it does not take, before anyone is asked."""
    allowed = RELAY_ARGS.get(command)
    if allowed is None:
        return UNKNOWN_COMMAND
    if not all(isinstance(name, str) and NAME.match(name) for name in args):
        return ODD_NAME
    unknown = sorted(set(args) - allowed)
    if unknown:
        takes = ", ".join(sorted(allowed)) or "no arguments"
        return f"FormSurface refused this call: {command} does not take {', '.join(unknown)}. It takes {takes}."
    return None


def describe_args(args: dict) -> list[str] | str:
    """Every argument in full, one line each, or a refusal when they cannot all be shown."""
    lines = [f"{name}: {shown(value)}" for name, value in sorted(args.items())]
    longest = max((len(line) for line in lines), default=0)
    total = sum(len(line) for line in lines)
    if longest > VALUE_LIMIT or total > SHOWN_LIMIT:
        return TOO_LONG.format(size=max(longest, total), each=VALUE_LIMIT, total=SHOWN_LIMIT)
    return lines


def public(request: dict) -> dict:
    return {k: request[k] for k in ("id", "agent", "what", "offers", "always", "expires", "escape", "notes")}


def pending() -> list[dict]:
    return [public(r) for r in _waiting.values()]


def offers(command: str) -> list[str]:
    return [o for o in OFFERS if o != "always"] if command in FREE_TEXT else list(OFFERS)


async def permit(command: str, args: dict, window_linked: bool) -> str | None:
    refused = check_args(command, args)
    if refused:
        return refused
    if command in READS or command in _always or headless_allowed():
        return None
    notes = describe_args(args)
    if isinstance(notes, str):
        return notes
    if not window_linked:
        return NO_WINDOW
    if len(_waiting) >= WAITING_LIMIT:
        return BUSY
    rid = secrets.token_urlsafe(12)
    request = {"id": rid, "agent": "", "what": f"run {command} in FormSurface", "offers": offers(command), "always": "all",
               "expires": int((time.time() + ASK_SECONDS) * 1000), "escape": "deny", "notes": notes,
               "command": command, "event": asyncio.Event(), "answer": None}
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
    if reply not in request["offers"]:
        raise HTTPException(400, f"answer is one of {', '.join(request['offers'])}")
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
