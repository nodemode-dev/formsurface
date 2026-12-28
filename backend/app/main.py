import asyncio
import json
import mimetypes
import os
import re
import uuid
from array import array
from pathlib import Path

from fastapi import FastAPI, File, Form, HTTPException, Request, Response, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, JSONResponse

from app import environments, notices, ocio, outside_agents, patina, projects, window_key
from app.agent import agent_programs
from app.agent import config as agent_config
from app.agent import router as agent_router
from app.local_guard import LocalGuard

mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("text/javascript", ".mjs")
mimetypes.add_type("text/css", ".css")

VERSION = "0.74.0"
ROOT = Path(__file__).resolve().parents[2]
DATA = Path(os.environ.get("FORMSURFACE_DATA") or ROOT / "workspace").expanduser()
SAFE = re.compile(r"^[A-Za-z0-9 _.-]{1,80}\Z")
LOCAL_HOSTS = {"127.0.0.1", "::1", "localhost", "testclient"}
PROJECT_LIMIT = 8 << 30
project_writes = asyncio.Lock()

app = FastAPI(title="FormSurface service", version=VERSION, lifespan=agent_router.lifespan)
app.include_router(agent_router.router)
app.include_router(projects.router)
app.include_router(window_key.router)
app.include_router(notices.router)
app.include_router(outside_agents.router)
app.include_router(patina.router)


@app.middleware("http")
async def local_only(request: Request, call_next):
    if request.client and request.client.host not in LOCAL_HOSTS:
        return JSONResponse({"detail": "FormSurface only answers this computer"}, status_code=403)
    if agent_programs.TOKEN_HEADER in request.headers and request.url.path != "/api/agent":
        return JSONResponse({"detail": "This route belongs to the FormSurface window; an agent tab's token is not accepted here."}, status_code=403)
    return await call_next(request)


app.add_middleware(window_key.WindowKeyGuard)
app.add_middleware(LocalGuard, origins=agent_config.window_origins())


def folder(kind: str, name: str) -> Path:
    if not SAFE.match(name) or name.startswith("."):
        raise HTTPException(400, "Names may use letters, digits, spaces, dot, dash and underscore")
    path = DATA / kind / name
    if kind == "projects" and not projects.library.inside(path):
        raise HTTPException(404, "No such project")
    path.mkdir(parents=True, exist_ok=True)
    return path


MAP_SIGNATURES = {
    ".png": (b"\x89PNG\r\n\x1a\n",),
    ".tif": (b"II*\x00", b"MM\x00*"),
    ".exr": (b"\x76\x2f\x31\x01",),
    ".hdr": (b"#?RADIANCE",),
    ".jpg": (b"\xff\xd8\xff",),
    ".psd": (b"8BPS",),
}


async def write_maps(path: Path, maps: list[UploadFile]) -> list[str]:
    checked = []
    for upload in maps:
        name = Path(upload.filename or "").name
        signatures = MAP_SIGNATURES.get(Path(name).suffix.lower())
        if signatures is None or not SAFE.match(name):
            raise HTTPException(400, f"Unexpected map file {name!r}")
        if not (await upload.read(16)).startswith(signatures):
            raise HTTPException(400, f"{name} does not match its {Path(name).suffix} format")
        await upload.seek(0)
        checked.append((name, upload))
    staged: dict[str, Path] = {}
    try:
        for name, upload in checked:
            partial = staged[name] = path / f"{name}.part"
            # a link left at this name must not be written through
            partial.unlink(missing_ok=True)
            partial.write_bytes(await upload.read())
        for name, partial in staged.items():
            partial.replace(path / name)
    finally:
        for partial in staged.values():
            partial.unlink(missing_ok=True)
    return [name for name, _ in checked]


class Relay:
    def __init__(self) -> None:
        self.socket: WebSocket | None = None
        self.pending: dict[str, asyncio.Future] = {}

    async def send(self, command: str, args: dict, timeout: float) -> dict:
        if self.socket is None:
            raise HTTPException(409, "No FormSurface editor is linked. Open http://localhost:5176 and turn on Agent link in the top bar.")
        key = uuid.uuid4().hex
        future = asyncio.get_running_loop().create_future()
        self.pending[key] = future
        try:
            await self.socket.send_json({"id": key, "command": command, "args": args})
            reply = await asyncio.wait_for(future, timeout)
        except asyncio.TimeoutError as error:
            raise HTTPException(504, f"The editor did not answer {command} within {timeout:.0f} s") from error
        finally:
            self.pending.pop(key, None)
        if not reply.get("ok"):
            raise HTTPException(422, reply.get("error", "The editor refused the command"))
        return reply.get("result", {})


relay = Relay()


@app.websocket("/api/live")
async def live(socket: WebSocket):
    host = socket.client.host if socket.client else ""
    if host not in LOCAL_HOSTS or agent_programs.TOKEN_HEADER in socket.headers:
        await socket.close(code=1008)
        return
    await socket.accept()
    if not await window_key.socket_admitted(socket):
        await socket.close(code=4403)
        return
    if relay.socket is not None:
        try:
            await relay.socket.close(code=1000)
        except RuntimeError:
            pass
    relay.socket = socket
    try:
        while True:
            message = await socket.receive_json()
            future = relay.pending.get(message.get("id", ""))
            if future and not future.done():
                future.set_result(message)
    except WebSocketDisconnect:
        pass
    finally:
        if relay.socket is socket:
            relay.socket = None


@app.post("/api/agent")
async def agent(request: Request):
    tab = request.headers.get(agent_programs.TOKEN_HEADER)
    if tab is not None and not agent_programs.valid(tab):
        raise HTTPException(403, agent_programs.CLOSED_REPLY)
    if tab is None and not outside_agents.valid(request.headers.get(outside_agents.HEADER)):
        raise HTTPException(401, outside_agents.NEEDS_KEY)
    body = await request.json()
    command = body.get("command")
    if not isinstance(command, str) or not command:
        raise HTTPException(400, "Body needs a command name")
    args = body.get("args") or {}
    if not isinstance(args, dict):
        raise HTTPException(400, "args must be an object")
    if tab is None:
        refused = await outside_agents.permit(command, args, relay.socket is not None)
        if refused:
            raise HTTPException(403, refused)
    if command in patina.ANSWERS:
        return {"command": command, "result": await patina.answer(command, args)}
    return {"command": command, "result": await relay.send(command, args, float(body.get("timeout", 60)))}


@app.get("/api/health")
def health():
    return {"ok": True, "version": VERSION, "data": str(DATA), "editor_linked": relay.socket is not None}


@app.post("/api/exports/{name}")
async def export_maps(name: str, maps: list[UploadFile] = File(...)):
    path = folder("exports", name)
    return {"folder": str(path), "files": await write_maps(path, maps)}


@app.post("/api/exports/{name}/mesh")
async def export_mesh(name: str, mesh: UploadFile = File(...)):
    path = folder("exports", name)
    file = Path(mesh.filename or "").name
    if not file.endswith(".obj") or not SAFE.match(file):
        raise HTTPException(400, f"Unexpected mesh file {file!r}")
    data = await mesh.read()
    if not data.startswith(b"# FormSurface"):
        raise HTTPException(400, f"{file} is not an OBJ written by FormSurface")
    (path / file).write_bytes(data)
    return {"folder": str(path), "file": file}


@app.post("/api/projects/{name}")
async def save_project(name: str, document: str = Form(...), maps: list[UploadFile] = File(...)):
    path = folder("projects", name)
    try:
        parsed = json.loads(document)
    except json.JSONDecodeError as error:
        raise HTTPException(400, f"Project document is not JSON: {error}") from error
    if not all(projects.library.inside(path / Path(item).name) for item in ["project.json", *(upload.filename or "" for upload in maps)]):
        raise HTTPException(400, projects.library.OUTSIDE)
    files = await write_maps(path, maps)
    (path / "project.json").write_text(json.dumps({"formsurface": VERSION, **parsed}, indent=2))
    return {"folder": str(path), "files": files}


@app.get("/api/library")
def list_library():
    root = DATA / "library"
    if not root.exists():
        return {"materials": []}
    materials = []
    for path in sorted(root.glob("*.json")):
        try:
            materials.append(json.loads(path.read_text()))
        except json.JSONDecodeError:
            continue
    return {"materials": materials}


@app.post("/api/library/{name}")
async def save_library(name: str, request: Request):
    if not SAFE.match(name) or name.startswith("."):
        raise HTTPException(400, "Names may use letters, digits, spaces, dot, dash and underscore")
    body = await request.json()
    layers = body.get("layers") if isinstance(body, dict) else None
    if not isinstance(layers, list) or not layers or len(layers) > 64:
        raise HTTPException(400, "An intelligent material needs 1 to 64 layers")
    root = DATA / "library"
    root.mkdir(parents=True, exist_ok=True)
    path = root / f"{name}.json"
    entry = {"name": name, "layers": layers}
    thumbnail = clean_thumbnail(body.get("thumbnail"))
    if thumbnail:
        entry["thumbnail"] = thumbnail
    path.write_text(json.dumps(entry, indent=2))
    return {"file": str(path)}


THUMBNAIL = re.compile(r"^data:image/(png|webp|jpeg);base64,[A-Za-z0-9+/=]+$")


def clean_thumbnail(value):
    if value is None:
        return None
    if not isinstance(value, str) or len(value) > 200_000 or not THUMBNAIL.match(value):
        raise HTTPException(400, "A thumbnail is a base64 PNG, WebP or JPEG data URL under 200 KB")
    return value


TEMPLATE_SOURCES = {"basecolor", "normal_gl", "normal_dx", "roughness", "smoothness", "metallic", "height", "ao", "curvature", "thickness", "ao_high", "height_high", "opacity", "extra", "user2", "user3", "diffuse", "specular", "one", "zero"}
RGB_SOURCES = {"basecolor", "normal_gl", "normal_dx", "diffuse", "specular"}
SUFFIX = re.compile(r"^[A-Za-z0-9_-]{1,40}\Z")


@app.get("/api/templates")
def list_templates():
    root = DATA / "templates"
    templates = []
    for path in sorted(root.glob("*.json")) if root.exists() else []:
        try:
            templates.append(json.loads(path.read_text()))
        except json.JSONDecodeError:
            continue
    return {"templates": templates}


@app.post("/api/templates/{name}")
async def save_template(name: str, request: Request):
    if not SAFE.match(name) or name.startswith("."):
        raise HTTPException(400, "Names may use letters, digits, spaces, dot, dash and underscore")
    body = await request.json()
    maps = body.get("maps") if isinstance(body, dict) else None
    if not isinstance(maps, list) or not 1 <= len(maps) <= 16:
        raise HTTPException(400, "A template needs 1 to 16 maps")
    clean = []
    for item in maps:
        if not isinstance(item, dict) or not isinstance(item.get("suffix"), str) or not SUFFIX.match(item["suffix"]):
            raise HTTPException(400, "Each map needs a suffix of letters, digits, dash or underscore")
        entry = {"suffix": item["suffix"]}
        for key in ("rgb", "r", "g", "b", "a"):
            value = item.get(key)
            if value is None:
                continue
            color_only = value in {"diffuse", "specular"}
            if value not in TEMPLATE_SOURCES or (key == "rgb" and value not in RGB_SOURCES) or (key != "rgb" and color_only):
                raise HTTPException(400, f"Unknown source {value!r} for {key} in {item['suffix']}")
            entry[key] = value
        if "rgb" not in entry and "r" not in entry:
            raise HTTPException(400, f"Map {item['suffix']} needs rgb or r")
        clean.append(entry)
    root = DATA / "templates"
    root.mkdir(parents=True, exist_ok=True)
    path = root / f"{name}.json"
    path.write_text(json.dumps({"name": name, "label": str(body.get("label") or name)[:80], "maps": clean}, indent=2))
    return {"file": str(path)}


MASK_KEYS = {"generator", "generator_level", "generator_softness", "generator_invert", "generator_noise", "noise_scale", "generator_direction", "builder_ao", "builder_curvature", "builder_noise"}
GENERATORS = {"cavity", "edges", "thin", "top", "light", "position", "noise", "mask_builder", "dirt", "metal_edge_wear"}


@app.get("/api/smart-masks")
def list_smart_masks():
    root = DATA / "smart_masks"
    masks = []
    for path in sorted(root.glob("*.json")) if root.exists() else []:
        try:
            masks.append(json.loads(path.read_text()))
        except json.JSONDecodeError:
            continue
    return {"masks": masks}


@app.post("/api/smart-masks/{name}")
async def save_smart_mask(name: str, request: Request):
    if not SAFE.match(name) or name.startswith("."):
        raise HTTPException(400, "Names may use letters, digits, spaces, dot, dash and underscore")
    body = await request.json()
    settings = body.get("settings") if isinstance(body, dict) else None
    if not isinstance(settings, dict) or settings.get("generator") not in GENERATORS:
        raise HTTPException(400, f"An intelligent mask needs a generator: {', '.join(sorted(GENERATORS))}")
    clean = {}
    for key, value in settings.items():
        if key not in MASK_KEYS:
            continue
        if key == "generator_direction":
            if not isinstance(value, list) or len(value) != 3 or not all(isinstance(v, (int, float)) for v in value):
                raise HTTPException(400, "generator_direction is three numbers")
        elif key == "generator":
            pass
        elif key == "generator_invert":
            value = bool(value)
        elif not isinstance(value, (int, float)):
            raise HTTPException(400, f"{key} must be a number")
        clean[key] = value
    root = DATA / "smart_masks"
    root.mkdir(parents=True, exist_ok=True)
    path = root / f"{name}.json"
    entry = {"name": name, "settings": clean}
    thumbnail = clean_thumbnail(body.get("thumbnail"))
    if thumbnail:
        entry["thumbnail"] = thumbnail
    path.write_text(json.dumps(entry, indent=2))
    return {"file": str(path)}


@app.get("/api/environments/{name}")
def read_environment(name: str):
    path = DATA / "environments" / name
    environments.ensure(name, DATA / "environments")
    if not SAFE.match(name) or name.startswith(".") or path.suffix.lower() != ".hdr" or not path.is_file():
        raise HTTPException(404, "Put the environment in the workspace environments folder as a Radiance .hdr file")
    return FileResponse(path)


@app.get("/api/images/{name}")
def read_image(name: str):
    path = DATA / "images" / name
    if not SAFE.match(name) or name.startswith(".") or path.suffix.lower() not in {".png", ".jpg", ".jpeg", ".webp"} or not path.is_file():
        raise HTTPException(404, "Put the image in the workspace images folder (png, jpg or webp)")
    return FileResponse(path)


@app.get("/api/scripts")
def list_scripts():
    folder = DATA / "scripts"
    names = sorted(p.name for p in folder.glob("*.py") if p.is_file() and SAFE.match(p.name) and not p.name.startswith(".")) if folder.is_dir() else []
    return {"scripts": names}


@app.get("/api/scripts/{name}")
def read_script(name: str):
    path = DATA / "scripts" / name
    if not SAFE.match(name) or name.startswith(".") or path.suffix.lower() != ".py" or not path.is_file():
        raise HTTPException(404, "Put the script in the workspace scripts folder (.py)")
    return FileResponse(path, media_type="text/plain")


MESH_SUFFIXES = {".glb", ".gltf", ".obj", ".fbx", ".usd", ".usda", ".usdc", ".usdz", ".ply", ".dae"}


@app.get("/api/meshes/{name}")
def read_mesh(name: str):
    path = DATA / "meshes" / name
    if not SAFE.match(name) or name.startswith(".") or path.suffix.lower() not in MESH_SUFFIXES or not path.is_file():
        raise HTTPException(404, "Put the mesh in the workspace meshes folder (glb, gltf, obj, fbx, usd, usda, usdc, usdz, ply or dae)")
    return FileResponse(path)


@app.get("/api/projects")
def list_projects(detail: int = 0):
    if detail:
        return {"projects": projects.detailed()}
    root = DATA / "projects"
    if not root.exists():
        return {"projects": []}
    return {"projects": sorted(p.name for p in root.iterdir() if (p / "project.json").exists() or (p / "project.fsproj").exists())}


@app.post("/api/projects/{name}/file")
async def save_project_file(name: str, request: Request):
    """The editor's full project file (stack and layer pixels, see projectBlob in the editor), stored as sent."""
    path = folder("projects", name)
    declared = request.headers.get("content-length", "")
    if declared.isdigit() and int(declared) > PROJECT_LIMIT:
        raise HTTPException(400, "The project is larger than 8 GB")
    target = path / "project.fsproj"
    partial = path / "project.fsproj.part"
    if not projects.library.inside(partial):
        raise HTTPException(400, projects.library.OUTSIDE)
    # one writer at a time: two saves streaming into the same .part would mix their bytes
    async with project_writes:
        size, head = 0, b""
        try:
            with partial.open("wb") as handle:
                async for chunk in request.stream():
                    size += len(chunk)
                    if size > PROJECT_LIMIT:
                        raise HTTPException(400, "The project is larger than 8 GB")
                    if len(head) < 4:
                        head += chunk[: 4 - len(head)]
                        if not b"FSPJ".startswith(head):
                            raise HTTPException(400, "Not a FormSurface project file")
                    handle.write(chunk)
            if head != b"FSPJ":
                raise HTTPException(400, "Not a FormSurface project file")
            partial.replace(target)
        finally:
            partial.unlink(missing_ok=True)
    return {"folder": str(path), "file": str(target), "bytes": size}


@app.get("/api/projects/{name}/file")
def read_project_file(name: str):
    path = DATA / "projects" / name / "project.fsproj"
    if not SAFE.match(name) or name.startswith(".") or not path.exists() or not projects.library.inside(path):
        raise HTTPException(404, "No such project")
    return FileResponse(path, media_type="application/octet-stream")


@app.get("/api/projects/{name}")
def read_project(name: str):
    path = DATA / "projects" / name
    if not SAFE.match(name) or name.startswith(".") or not (path / "project.json").exists() or not projects.library.inside(path / "project.json"):
        raise HTTPException(404, "No such project")
    return {"folder": str(path), "document": json.loads((path / "project.json").read_text()), "maps": sorted(p.name for p in path.glob("*.png"))}


def ocio_config(name: str):
    if not SAFE.match(name) or name.startswith("."):
        raise HTTPException(400, "Config names may use letters, digits, spaces, dot, dash and underscore")
    try:
        return ocio.load(name, DATA / "ocio")
    except RuntimeError as error:
        raise HTTPException(501, str(error))
    except FileNotFoundError as error:
        raise HTTPException(404, str(error))
    except Exception as error:
        raise HTTPException(422, f"OpenColorIO could not read {name}: {error}")


@app.get("/api/ocio")
def list_ocio():
    folder = DATA / "ocio"
    files = sorted(p.name for p in folder.glob("*.ocio") if p.is_file() and SAFE.match(p.name)) if folder.is_dir() else []
    return {"available": ocio.available(), "version": ocio.version(), "builtin": ocio.builtin_names(), "files": files}


@app.get("/api/ocio/{name}")
def describe_ocio(name: str):
    return ocio.describe(ocio_config(name))


@app.post("/api/ocio/{name}/convert")
async def ocio_convert(name: str, request: Request, src: str, dst: str = ""):
    config = ocio_config(name)
    body = await request.body()
    if not body or len(body) % 12:
        raise HTTPException(400, "Send RGB float32 triples")
    rgb = array("f")
    rgb.frombytes(body)
    try:
        out = ocio.convert(config, src, list(rgb), dst)
    except Exception as error:
        raise HTTPException(422, f"OpenColorIO could not convert from {src}: {error}")
    return Response(array("f", out).tobytes(), media_type="application/octet-stream", headers={"X-Space": dst or ocio.viewport_space(config)})


@app.get("/api/ocio/{name}/lut")
def ocio_lut(name: str, display: str, view: str, look: str = "", source: str = ""):
    config = ocio_config(name)
    try:
        data, meta = ocio.bake(config, display, view, look, source)
    except Exception as error:
        raise HTTPException(422, f"OpenColorIO could not build {display} / {view}: {error}")
    return Response(array("f", data).tobytes(), media_type="application/octet-stream", headers={"X-Lut": json.dumps(meta)})


STATIC = Path(os.environ.get("FORMSURFACE_STATIC") or ROOT / "frontend" / "dist").expanduser()


@app.get("/{path:path}", include_in_schema=False)
def frontend_files(path: str):
    if path.startswith("api/") or not (STATIC / "index.html").is_file():
        raise HTTPException(404, "Not found")
    target = (STATIC / path).resolve()
    if path and target.is_file() and STATIC.resolve() in target.parents:
        return FileResponse(target)
    return FileResponse(STATIC / "index.html")
