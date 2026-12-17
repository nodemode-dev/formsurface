# Releasing

FormSurface builds nothing for release in this repository. formcompiler (`nodemode-dev/formcompiler`) builds, signs and drafts every release from its registry entry for formsurface, and its publishing pipeline feeds the download store and the download index at formai.tools. This repository's job is to land a version bump on `main` with CI green.

## The steps

1. **The work.** Work branches land on `main` through pull requests, each merged with a merge commit.
2. **The release commit.** The last commit of the series is `chore(release): X.Y.Z`. It changes every version site at once (below) and adds the release's section to `CHANGELOG.md`. `backend/tests/test_f4_versions.py` fails when the sites disagree.
3. **The pull request.** The owner's `fpush` (or `formpr`) signs the commits, opens the pull request and merges it with a merge commit when CI passes. Never squash.
4. **The build.** The owner runs `formai-build`. It offers formsurface when the version on `main` is new and, once confirmed, creates or moves `compile_vX.Y.Z` to main's head and starts formcompiler's release. Nobody pushes a `compile_v*` branch by hand. formcompiler's watch also runs every hour.
5. **The gate and the builds.** formcompiler waits for `ci.yml` to pass on that exact commit and checks the branch name against the version in `src-tauri/tauri.conf.json`. It builds macOS (Apple silicon and Intel), Linux x64 (AppImage and deb) and Windows x64 (installer, MSI and a zip), and the experimental Android extra (`setup/build_android "$FORMCOMPILER_VERSION"`, with the `aarch64-linux-android` and `wasm32-unknown-unknown` Rust targets). An experimental extra that fails does not block the release. See [[Android]].
6. **Publish.** formcompiler drafts `formsurface-vX.Y.Z` on its release page; the owner reviews it and publishes it.

Signing identities (Apple, Windows, the Tauri updater key, the Android release key `FORMAI_ANDROID_*`) live only in formcompiler. `plugins.updater.pubkey` in `src-tauri/tauri.conf.json` is empty, so the app does not check for updates yet.

## Version sites

The v0.72.1 release commit (`git show --stat 520c6f5`) changed these, and every release changes the same set:

| File | What changes |
| --- | --- |
| `VERSION` | The version |
| `src-tauri/tauri.conf.json` | `version` (formcompiler and the Android build read it here) |
| `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock` | The desktop shell crate |
| `native/Cargo.toml`, `native/Cargo.lock` | The engine crates |
| `frontend/package.json`, `frontend/package-lock.json` | `version` |
| `frontend/src/version.ts` | The editor's version |
| `backend/app/main.py` | The service's version |
| `formsurface` | The usage line of the launcher |
| `README.md` | The version badge and the `Status: Live - vX.Y.Z` badge |
| `.claude/skills/formsurface-harness/SKILL.md`, `.claude/skills/formsurface-painting/SKILL.md`, `.claude/skills/formsurface-painting/references/tools.md` | The skills' version lines, and their mirrors under `.agents/skills/` |
| `CHANGELOG.md` | The release's section |

## The CHANGELOG

`CHANGELOG.md` has one section per version, newest first, with Added, Changed and Fixed, written for the people who use the app. A section says plainly what was not run (for example a platform nobody started).

## Release state

The download index (generated 2026-12-16 at 6:04 PM Eastern) lists v0.72.1 with macOS (arm64 and x86_64 DMGs), Linux x64 (AppImage and deb), Windows x64 (installer, MSI and zip) and an Android arm64 APK. The APK came from the experimental job and has not been checked on a physical device.

## Related

[[Development-Workflow]] · [[Android]] · [[Getting-Started]]
