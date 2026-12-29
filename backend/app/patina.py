"""FormMaterials in FormSurface: the family's routes, and the two agent commands the service answers without the window."""

import base64
from pathlib import Path
from typing import Annotated, Literal

from fastapi import Body, HTTPException
from starlette.concurrency import run_in_threadpool

from app import form_patina, form_patina_routes, window_key
from app.agent import config, events

ANDROID = "FormMaterials is not available in FormSurface for Android: Android does not let an app run a program it downloads."
ANSWERS = frozenset({"formmaterials_info", "formmaterials_preview"})


def unavailable() -> str:
    return ANDROID if config.android() else ""


router = form_patina_routes.make_router(window_key.require, unavailable, lambda job: events.publish("patina.job", **job))


def _info(args: dict) -> dict:
    return {"topic": args.get("topic"), "text": form_patina.told(str(args.get("topic") or ""), args.get("name"))}


def _preview(args: dict) -> dict:
    made = form_patina.preview(args.get("id"), args.get("text"), bool(args.get("sheet")))
    picture = base64.b64encode(Path(made["path"]).read_bytes()).decode("ascii")
    return {"id": made["id"], "warnings": made["warnings"], "seconds": made["seconds"], "png_base64": picture}


async def answer(command: str, args: dict) -> dict:
    if unavailable():
        raise HTTPException(409, ANDROID)
    try:
        return await run_in_threadpool(_info if command == "formmaterials_info" else _preview, args)
    except form_patina.PatinaError as error:
        hint = next((d["hint"] for d in error.diagnostics if d["severity"] == "error" and d.get("hint")), "")
        raise HTTPException(error.code, f"{error} {hint}".strip()) from None


@router.post("/ask/{command}")
async def ask(command: Literal["formmaterials_info", "formmaterials_preview"], args: Annotated[dict, Body()]) -> dict:
    """The same two commands for the window's own Python, which has no agent key."""
    return await answer(command, args)
