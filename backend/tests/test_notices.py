"""THIRD-PARTY-NOTICES.txt: the generator's check, its file format, how the file is bundled and the route that serves it."""

import importlib.util
import json
import subprocess
import sys
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]
SETUP = REPO / "setup"
NOTICES = REPO / "THIRD-PARTY-NOTICES.txt"


def _load(name: str, file: str):
    if name in sys.modules:
        return sys.modules[name]
    spec = importlib.util.spec_from_file_location(name, SETUP / file)
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


@pytest.fixture(scope="module")
def gen():
    _load("notices_crates", "notices_crates.py")
    _load("notices_texts", "notices_texts.py")
    return _load("formsurface_notices_under_test", "notices.py")


def test_the_check_passes_on_the_committed_file():
    done = subprocess.run([sys.executable, str(SETUP / "notices.py"), "--check"], cwd=REPO, capture_output=True, text=True, timeout=120)
    assert done.returncode == 0, done.stdout + done.stderr
    assert "cover everything that ships" in done.stdout


def test_the_file_parses_back_to_what_render_writes(gen):
    text = NOTICES.read_text(encoding="utf-8")
    assert gen.render(gen.parse(text)) == text


def test_every_kind_that_ships_is_in_the_file(gen):
    kinds = {(s.kind, s.name) for s in gen.parse(NOTICES.read_text(encoding="utf-8"))}
    for wanted in [("runtime", "python"), ("python", "fastapi"), ("python", "opencolorio"), ("python", "pywinpty"),
                   ("python", "cryptography"), ("python", "pyinstaller"), ("npm", "three"), ("npm", "pyodide"),
                   ("crate", "wgpu"), ("crate", "tauri"), ("crate", "cssparser")]:
        assert wanted in kinds, wanted


def test_full_texts_are_included_not_only_names(gen):
    sections = {s.name: s for s in gen.parse(NOTICES.read_text(encoding="utf-8"))}
    assert any("Permission is hereby granted" in body for _name, body in sections["three"].files)
    assert any("Mozilla Public License Version 2.0" in body for _name, body in sections["cssparser"].files)
    assert all(s.files or s.note for s in sections.values())


def test_packages_without_a_licence_file_carry_the_kept_texts_and_their_source(gen):
    sections = {(s.kind, s.name, s.version): s for s in gen.parse(NOTICES.read_text(encoding="utf-8"))}
    index = sys.modules["notices_texts"].load_index()
    assert len(index) >= 42
    for (kind, name, version), entry in index.items():
        section = sections[(kind, name, version)]
        assert section.files, name
        assert "carries no licence file" in section.note and "its SPDX licence and repository are given above" not in section.note
        if entry["source"]["kind"] == "reconstructed":
            assert "reconstructed from the SPDX" in section.note, name
        else:
            assert entry["source"]["ref"] in section.note and entry["source"]["repository"] in section.note, name
    assert any("Mozilla Public License Version 2.0" in body for _n, body in sections[("npm", "pyodide", "314.0.7")].files)


def test_kept_texts_name_their_upstream_file_and_ref_or_the_spdx_text(tmp_path):
    texts = sys.modules.get("notices_texts") or _load("notices_texts", "notices_texts.py")
    (tmp_path / "crate" / "a-1.0.0").mkdir(parents=True)
    (tmp_path / "crate" / "a-1.0.0" / "LICENSE").write_text("MIT text\n", encoding="utf-8")
    (tmp_path / "crate" / "b-2.0.0").mkdir(parents=True)
    (tmp_path / "crate" / "b-2.0.0" / "LICENSE").write_text("MPL text\n", encoding="utf-8")
    url = "https://github.com/o/a/blob/abc123/LICENSE"
    packages = [
        {"ecosystem": "crate", "name": "a", "version": "1.0.0", "spdx": "MIT", "folder": "crate/a-1.0.0",
         "files": ["LICENSE", "SOURCE.txt"], "source": {"kind": "upstream", "repository": "https://github.com/o/a",
                                                         "ref": "abc123", "urls": [url]}},
        {"ecosystem": "crate", "name": "b", "version": "2.0.0", "spdx": "MPL-2.0", "folder": "crate/b-2.0.0",
         "files": ["LICENSE", "SOURCE.txt"], "source": {"kind": "reconstructed", "spdx": ["MPL-2.0"], "spdx_ref": "v3.29.0",
                                                         "holders": ["B Authors"], "urls": ["https://spdx.example/MPL-2.0.txt"]}},
    ]
    (tmp_path / "INDEX.json").write_text(json.dumps({"packages": packages}), encoding="utf-8")
    files, note = texts.texts_for("crate", "a", "1.0.0", "crate", folder=str(tmp_path))
    assert files == [("LICENSE", "MIT text\n")] and "LICENSE at abc123" in note and "https://github.com/o/a" in note
    files, note = texts.texts_for("crate", "b", "2.0.0", "crate", folder=str(tmp_path))
    assert files == [("LICENSE", "MPL text\n")] and "reconstructed from the SPDX MPL-2.0" in note and "B Authors" in note
    assert texts.texts_for("crate", "c", "1.0.0", "crate", folder=str(tmp_path)) is None


def test_the_check_names_a_crate_or_package_the_file_misses(gen, tmp_path, monkeypatch):
    sections = [s for s in gen.parse(NOTICES.read_text(encoding="utf-8")) if s.name not in ("wgpu", "three", "fastapi")]
    trimmed = tmp_path / "THIRD-PARTY-NOTICES.txt"
    trimmed.write_text(gen.render(sections), encoding="utf-8")
    monkeypatch.setattr(gen, "OUT", str(trimmed))
    problems = "\n".join(gen.check())
    assert "crate wgpu " in problems and "npm three " in problems and "python fastapi " in problems


def test_the_check_names_a_notice_for_something_that_no_longer_ships(gen, tmp_path, monkeypatch):
    sections = gen.parse(NOTICES.read_text(encoding="utf-8"))
    extra = gen.Section("crate", "not-a-real-crate", "0.0.1", "MIT", "https://example.invalid", [], "test")
    trimmed = tmp_path / "THIRD-PARTY-NOTICES.txt"
    trimmed.write_text(gen.render([*sections, extra]), encoding="utf-8")
    monkeypatch.setattr(gen, "OUT", str(trimmed))
    assert gen.check() == ["crate not-a-real-crate 0.0.1 has a notice but no longer ships"]


def test_a_missing_file_fails_the_check(gen, tmp_path, monkeypatch):
    monkeypatch.setattr(gen, "OUT", str(tmp_path / "none.txt"))
    problems = gen.check()
    assert len(problems) == 1 and problems[0].endswith("none.txt is missing")


def test_requirement_extras_and_other_platforms_are_followed(gen):
    assert gen._wanted("pyjwt[crypto]>=2.10.1", set()) == ("pyjwt", {"crypto"})
    assert gen._wanted('cryptography>=3.4.0; extra == "crypto"', {"crypto"}) == ("cryptography", set())
    assert gen._wanted('cryptography>=3.4.0; extra == "crypto"', set()) is None
    assert gen._wanted("pywin32>=311; sys_platform == 'win32'", set()) == ("pywin32", set())
    assert gen._wanted("thing; python_version < '3.0'", set()) is None


def test_crates_come_from_both_lock_files(gen):
    crates = {name for _rel, (name, _version) in gen.shipped_crates()}
    assert {"wgpu", "wasm-bindgen", "tauri", "tauri-plugin-updater"} <= crates
    assert not {"formsurface", "fs-core", "fs-engine"} & crates


def test_the_desktop_app_and_the_frozen_engine_carry_the_file():
    conf = json.loads((REPO / "src-tauri" / "tauri.conf.json").read_text(encoding="utf-8"))
    assert conf["bundle"]["resources"].get("../THIRD-PARTY-NOTICES.txt") == "THIRD-PARTY-NOTICES.txt"
    assert '--add-data "$FORMSURFACE_ROOT/THIRD-PARTY-NOTICES.txt${sep}."' in (SETUP / "freeze_backend").read_text(encoding="utf-8")
    assert "notices_bundled" in (REPO / "backend" / "formsurface_engine.py").read_text(encoding="utf-8")


def test_ci_runs_the_check():
    assert "python setup/notices.py --check" in (REPO / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")


def test_the_route_serves_the_file_without_a_window_key(bare):
    res = bare.get("/api/notices")
    assert res.status_code == 200 and res.headers["content-type"].startswith("text/plain")
    assert res.text == NOTICES.read_text(encoding="utf-8")


def test_the_route_says_when_a_build_has_no_file(bare, tmp_path, monkeypatch):
    monkeypatch.setenv("FORMSURFACE_NOTICES", str(tmp_path / "missing.txt"))
    res = bare.get("/api/notices")
    assert res.status_code == 404 and "THIRD-PARTY-NOTICES.txt" in res.json()["detail"]


def test_the_frozen_engine_reads_the_file_beside_its_bundle(tmp_path, monkeypatch):
    from app import notices

    monkeypatch.delenv("FORMSURFACE_NOTICES", raising=False)
    monkeypatch.setattr(notices.sys, "_MEIPASS", str(tmp_path), raising=False)
    assert notices.notices_path() == tmp_path / "THIRD-PARTY-NOTICES.txt"
