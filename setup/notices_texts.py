"""Licence texts kept in setup/licence_texts/ for packages whose published distribution carries no licence file.

Each package has a folder <ecosystem>/<name>-<version>/ with the upstream licence files (or a text reconstructed from
the SPDX standard text) and a SOURCE.txt; INDEX.json records where every file came from. The notices print these
files and a note naming their source in place of the bare "carries no licence file" note."""

import json
import os
import re
from typing import Dict, List, Optional, Tuple

TEXTS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "licence_texts")
ECOSYSTEM = {"crate": "crate", "npm": "npm", "python": "python"}
BLOB = re.compile(r"^https://github\.com/[^/]+/[^/]+/blob/([^/]+)/(.+)$")
Key = Tuple[str, str, str]


def load_index(folder: str = TEXTS) -> Dict[Key, dict]:
    path = os.path.join(folder, "INDEX.json")
    if not os.path.isfile(path):
        return {}
    with open(path, encoding="utf-8") as handle:
        packages = json.load(handle)["packages"]
    return {(entry["ecosystem"], entry["name"], entry["version"]): entry for entry in packages}


def _upstream_note(source: dict, label: str) -> str:
    parts = []
    for url in source.get("urls", []):
        match = BLOB.match(url)
        parts.append(f"{match.group(2)} at {match.group(1)}" if match else url)
    note = (f"The published {label} carries no licence file; the texts below are the upstream files from "
            f"{source['repository']}: {'; '.join(parts)}.")
    if source.get("extra_refs") or source.get("kind") == "upstream-later-commit":
        note += (" At the published commit the repository states the licence without its text; the text files come "
                 "from the later commit named.")
    return note


def _reconstructed_note(entry: dict, label: str) -> str:
    source = entry["source"]
    spdx = ", ".join(source.get("spdx") or [entry.get("spdx", "")])
    holders = ", ".join(source.get("holders") or [])
    urls = ", ".join(source.get("urls", []))
    note = (f"The published {label} carries no licence file and none exists upstream; the text below is reconstructed "
            f"from the SPDX {spdx} standard text (spdx/license-list-data {source.get('spdx_ref', '')}, {urls})")
    if holders:
        note += f", for the holders {holders} ({source.get('holders_from', 'from the package metadata')})"
    return note + "."


def note_for(entry: dict, label: str) -> str:
    if entry["source"].get("kind") == "reconstructed":
        return _reconstructed_note(entry, label)
    return _upstream_note(entry["source"], label)


def texts_for(kind: str, name: str, version: str, label: str, index: Optional[Dict[Key, dict]] = None,
              folder: str = TEXTS) -> Optional[Tuple[List[Tuple[str, str]], str]]:
    """The kept licence files and their source note for one package, or None when none are kept for it."""
    index = load_index(folder) if index is None else index
    entry = index.get((ECOSYSTEM.get(kind, kind), name, version))
    if entry is None:
        return None
    files = []
    for base in entry["files"]:
        if base == "SOURCE.txt":
            continue
        with open(os.path.join(folder, entry["folder"], base), encoding="utf-8", errors="replace") as handle:
            files.append((base, handle.read()))
    return (files, note_for(entry, label)) if files else None
