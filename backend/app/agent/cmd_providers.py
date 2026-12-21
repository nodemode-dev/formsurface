import re
import secrets
import threading

from app.agent import config
from app.agent import providers as llm
from app.agent.commands import CommandError, command

KEPT = 8
STEP_MAX = 20000
TOOL_NAME = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
SYSTEM = ("You are the Assistant inside FormSurface, an app that paints PBR textures on 3D models with layers, masks, fills, "
          "intelligent materials, baking and export. You act only through the tools you are given; each one runs one of FormSurface's "
          "own window commands, the same ones its menus and shortcuts run, in the open window, where the person sees every change and "
          "can undo it. Use a tool only when the person asks for that action. Answer in short, plain sentences and say which commands you ran.")
_talks: dict[str, llm.Conversation] = {}
_lock = threading.Lock()


def _stored() -> tuple[dict, dict]:
    return llm.normalised(config.section("providers")), {"enabled": bool(config.section("assistant").get("enabled"))}


def _view(data: dict, assistant: dict) -> dict:
    return {"providers": data, "assistant": assistant, "keys": llm.key_views(data), "kept": llm.where_kept(),
            "presets": [{"id": p.id, "name": p.name, "base_url": p.base_url, "local": p.local} for p in llm.PRESETS]}


def _known(pid: str | None) -> tuple[dict, dict, dict]:
    data, assistant = _stored()
    found = llm.find(data, str(pid or ""))
    if found is None:
        raise CommandError("There is no such provider.", 404)
    return data, assistant, found


@command("providers.get", "Language Model Providers", {"settings": {"type": "boolean"}},
         description="The language model providers (the presets and your own), the one in use, whether each has a key (never the key itself) and whether the Assistant is on. The window only.")
def get(settings: bool = False) -> dict:
    if settings:
        llm.keys.adopt()
    return _view(*_stored())


@command("providers.set", "Save Language Model Providers", {"providers": {"type": "object"}, "assistant": {"type": "object"}},
         description="Saves the providers list and the one in use, or turns the Assistant on or off. The window only.")
def set_(providers: dict | None = None, assistant: dict | None = None) -> dict:
    data, current = _stored()
    patch: dict = {}
    if providers is not None:
        data = llm.normalised(providers)
        try:
            llm.check(data)
        except llm.ProviderError as exc:
            raise CommandError(str(exc)) from None
        patch["providers"] = data
    if isinstance(assistant, dict):
        current = {"enabled": bool(assistant.get("enabled"))}
        patch["assistant"] = current
    if patch:
        config.save_sections(patch)
    return _view(data, current)


@command("providers.key", "Save a Provider Key", {"id": {"type": "string"}, "key": {"type": "string"}},
         description="Keeps a provider's key in the system keychain, or in FormSurface's encrypted key file when there is none; an empty key removes it. The window only.")
def key(id: str, key: str | None = None) -> dict:
    data, assistant, found = _known(id)
    try:
        if key:
            llm.key_set(found["id"], key)
        else:
            llm.key_clear(found["id"])
    except llm.ProviderError as exc:
        raise CommandError(str(exc)) from None
    return _view(data, assistant)


@command("providers.models", "List a Provider's Models", {"id": {"type": "string"}},
         description="Asks a provider for the models it offers. The window only.")
def list_models(id: str) -> dict:
    _, _, found = _known(id)
    try:
        return {"models": llm.models(found)}
    except llm.ProviderError as exc:
        raise CommandError(str(exc), 502) from None


@command("providers.answers", "Check a Provider's Address", {"id": {"type": "string"}},
         description="Whether a provider's address answers, for Ollama or LM Studio on this device or the network. The window only.")
def answers(id: str) -> dict:
    _, _, found = _known(id)
    return {"id": found["id"], "address": found["base_url"], "answers": llm.answers(found)}


def _tools(raw: object) -> list[dict]:
    out = []
    for t in raw if isinstance(raw, list) else []:
        if isinstance(t, dict) and TOOL_NAME.match(str(t.get("name") or "")):
            out.append({"name": t["name"], "description": str(t.get("description") or t["name"])[:1024], "schema": {"type": "object", "properties": {}}})
    return out[:200]


def _keep(talk: llm.Conversation) -> str:
    sid = secrets.token_urlsafe(12)
    with _lock:
        _talks[sid] = talk
        for old in list(_talks)[:-KEPT]:
            del _talks[old]
    return sid


@command("assistant.ask", "Ask the Assistant", {"question": {"type": "string"}, "tools": {"type": "array"}, "session": {"type": "string"}, "results": {"type": "array"}},
         description="One step of the Assistant: a question with the window's commands as tools, or the results of the commands it asked for. The window runs the commands. The window only.")
def ask(question: str | None = None, tools: list | None = None, session: str | None = None, results: list | None = None) -> dict:
    data, assistant = _stored()
    if not assistant["enabled"]:
        raise CommandError("The Assistant is off. Turn it on in Preferences, Providers.", 409)
    p = llm.find(data)
    if p is None:
        raise CommandError("Choose a provider in Preferences, Providers.", 409)
    sid = str(session or "")
    try:
        if sid:
            with _lock:
                talk = _talks.get(sid)
            if talk is None:
                raise CommandError("That conversation has ended; ask again.", 410)
            given = [r for r in results or [] if isinstance(r, dict)]
            talk.answer([({"id": str(r.get("id") or "")}, str(r.get("text") or "")[:STEP_MAX]) for r in given])
        else:
            asked = str(question or "").strip()
            if not asked:
                raise CommandError("Ask the Assistant something first.")
            talk = llm.Conversation(p, SYSTEM, asked[:STEP_MAX], _tools(tools))
            sid = _keep(talk)
        text, calls = talk.step()
    except llm.ProviderError as exc:
        raise CommandError(str(exc), 502) from None
    return {"session": sid, "text": text, "calls": [{"id": c["id"], "name": c["name"]} for c in calls], "provider": p["name"], "model": p["model"]}
