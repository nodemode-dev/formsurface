# Development Workflow

Engine: `native/` (Rust, wgpu, built to WebAssembly by `setup/build_engine`). Editor: `frontend/` (vanilla TypeScript and Vite on port 5176 with host false, three.js only for its file loaders). Service: `backend/` (FastAPI, in a virtual environment under `backend/` that install creates). Desktop: `src-tauri/`. Android: `android/`. The `formsurface-harness` skill in `.claude/skills/` maps the codebase for agents working on it; `CLAUDE.md` is the short rule set. Branches, tags and the release model are in `.docs/BRANCHING.md`; the release steps are on [[Releasing]].

## Repo rules

- **HASHOUT logs.** The reasons behind the code live in the living logs, anchored by file and symbol: `frontend/HASHOUT_LOG.md`, `backend/HASHOUT_LOG.md`, `src-tauri/HASHOUT_LOG.md` and `android/HASHOUT_LOG.md`. Read the log before editing a file; a change whose reason is not obvious adds an entry.
- **No comments in code.** New code explains itself in the HASHOUT log, not inline; leave existing comments unless the edit touches them.
- **Surgical edits.** Change one region at a time, by hand. No scripted or patch-applied changes.
- **Versions** are written with dots (`v0.72.1`), and the patch number is one digit.
- **Commands.** Every editor action is a command in `frontend/src/shell/app-shell.ts` (registry in `frontend/src/shell/commands.ts`); menus, the palette, title bar buttons and shortcuts all run commands.
- **No emoji, no em dashes**, in code, interface text or markdown. Use the interpunct, commas, colons or parentheses.
- **Icons** are inline `currentColor` SVG from `frontend/src/shell/icons.ts`. No icon libraries.
- **z-index** only through the layer tokens in `frontend/src/styles/tokens.css`.
- **Zero DOM flash.** Build structure once and patch nodes; reserve space for content that arrives later; apply the theme before first paint.
- **Languages.** A new user-visible string goes into `frontend/src/i18n/strings.json` and every language table under `frontend/src/i18n` in the same change.
- **Names.** Other products are named only for compatibility, export templates, file formats, `docs/PARITY.md` and the trademark notice. FormSurface's features carry its own names.
- **Licences.** Only permissive dependencies, each recorded in `NOTICE` in the same change.

## Checks

```
setup/build_engine debug
(cd frontend && npm run typecheck && npm run build)
(cd backend && python -m pytest tests -q -p no:cacheprovider)
(cd native && cargo check --locked --target wasm32-unknown-unknown -p fs-core -p fs-engine && cargo test --locked -p fs-core)
python -m pytest frontend/tests/window -q -p no:cacheprovider
```

The service suite includes the version check: every version site listed in `backend/tests/conftest.py` must carry the same version. The window smoke test loads the built editor and the splash page under a slow CPU and network and fails on a layout shift, a console error or a failed request.

## What CI checks

`.github/workflows/ci.yml` runs on pushes to `main` and `compile_v*` branches, on every pull request, and by hand. Runs on `main` and `compile_v*` are never cancelled, because formcompiler releases a commit only when CI passed on it.

| Job | What it runs |
| --- | --- |
| `frontend` | wasm-bindgen 0.2.129, `setup/build_engine debug`, `npm ci`, `npm audit --audit-level=low` (reported, does not fail the job), `npm run typecheck`, `npm run build` |
| `backend` | Installs the service, byte-compiles it, boots it and probes it |
| `rust` | `cargo check --locked --target wasm32-unknown-unknown -p fs-core -p fs-engine` |
| `test` | `setup/notices.py --check` (third-party notices cover what ships), the service and family pytest suites, `cargo test --locked -p fs-core` |
| `window` | Builds the engine and the window, then the window smoke test in `frontend/tests/window` with Playwright |
| `desktop-shell` | Installs the Tauri system packages and runs `cargo check --locked` on `src-tauri/` |
| `scripts` | Shell syntax of every script, and no em dash or emoji in tracked markdown |

`.github/workflows/wiki.yml` publishes `.docs/wiki/` to the GitHub wiki after a push to `main` that touches it. There is no Android workflow here: formcompiler builds the APK.

## Commits and pull requests

Conventional Commits with the version in the summary, `type(scope): summary (x.y.z)`, and a body. nodemode-ai's own work is committed as `nodemode-ai <mackin@nodemode.ai>`; a contributor, and any chat or agent working for one, commits under the contributor's own name and GitHub email, and nobody else's commits are re-authored, re-signed, squashed or rebased. The version bump is the last commit of a release and changes every version site at once ([[Releasing]]). Pull requests merge into `main` with a merge commit through the owner's `fpush` or `formpr`, never squashed. The full model is in `.docs/BRANCHING.md`.

## Docs

`docs/PARITY.md` tracks coverage against the reference painter. This wiki is `.docs/wiki/`, published by `.github/workflows/wiki.yml` on push to `main`. Planning documents (the plan, the build notes, the test plan) ship in the planning sidecar, not in this tree.
