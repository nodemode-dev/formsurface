# frontend HASHOUT_LOG

Decisions, reasons and anything left out, newest first. Code carries no comments; the context lives here. Started in 0.64.0; earlier history is not backfilled.

## 0.76.0 (2026-12-29): 3,000 presets in the window (`src/patina/patina-window.ts`)

- Each shelf in the select box shows how many presets it has. The list is the same plain one: rows off screen are not laid out, and their pictures are not asked for.
- Run here in Chrome: 3,000 rows, a search, and a new preset as a fill layer. The same window was measured in FormShot with the CPU slowed four times. Not run: a slowed network, the installed app, macOS, Windows.

## 0.75.0 (2026-12-29): FormMaterials and own presets (`src/patina/`, `src/ui/patina.ts`, `src/main.ts`, `src/shell/app-shell.ts`, `index.html`, `src/i18n/more23`)

- `src/patina/maker.ts`: the recipe's text stays the one truth. Lines such as `rust = 0.3  # how much rust` become sliders, hex colours become swatches, and hue, strength, lightness, depth, width and shuffle are changes to the same text. So any recipe gets controls, also one a person wrote, and what is saved opens in every Form app. A control redraws when it is let go, and one drawing waits at most: the last one wanted.
- A list of a thousand: shelves in a select box, search over name, line and shelf, rows of a fixed height with `content-visibility: auto`, pictures loaded as they come into view. A small picture is the middle of the lit ball: the raking view is nearly black for dark glazes and metals.
- `layer.presets` (My Presets...) opens a window for the person, so agents may not run it, like `layer.patina`.
- `more23` holds all of the window's words, with FormMaterials in place of Patina; `more22` is gone. The translations are ours; no native speaker has read them. The presets' own names and lines are English.
- Run here in Chrome with a software Vulkan driver: search, sliders, colours, shuffle, save, share, add a file, rename, delete, use as a fill layer. Not run: CPU and network throttling, the installed app, macOS, Windows.

## 0.74.0 (2026-12-28): Patina materials (`src/patina/`, `src/ui/patina.ts`, `src/ui/png-gray.ts`, `src/ui/image-formats.ts`, `src/main.ts`, `src/shell/app-shell.ts`, `index.html`, `src/i18n/more22`)

- `src/patina/` is the family's window, the same bytes in four apps. It knows no app: the host gives the overlay, a request function, `t`, and the actions its buttons run. Everything in it is built once; rows, pictures and texts are patched in place, pictures are decoded before they are shown, and places that come and go keep their room. While it is open a key pressed outside it goes to it, because a button that is switched off loses the focus to the page.
- `ui/patina.ts` turns maps into a fill layer. Height is 16 bits and a canvas gives 8, which terraced the relief, so `png-gray.ts` reads gray PNGs at their own depth. Roughness, metallic, height and AO go to the engine as one half-float picture beside the layer's colour picture.
- `repeats()`: on a mesh in metres the material starts at its real size; on a mesh far too small or large to be in metres it repeats twice. Relief is the material's depth over its width, turned into the engine's 0.5-centred height.
- Projects keep the maps as `fill_maps` beside the fill picture, so a project opens without Patina. Saved, reopened and drawn again here: the same picture to the pixel.
- `strings.json` in the folder is the list of the window's English texts, for the apps' translation tables. 47 new strings in all 25 tables of `more22`, which the loader reads after `more21`; es-MX and fr-CA carry full copies. Translations are mine; no native speaker has read them.
- Layout was looked at in headless Chrome at normal speed, not under CPU and network throttling.

## 0.74.0 (2026-12-28): the window's Python reaches its tools again (`src/python/{httpx,api_init,mcpserver}.py`)

- `mcp/server.py` reads the outside agents' key with `httpx.get` before each call, and passes it as `headers`. The page's stand-in for httpx had neither, so every tool call from the Export tab's Python failed with "module 'httpx' has no attribute 'HTTPError'". Python in the page is the person's own and calls the editor directly, so `api_init.py` gives the server an `agent_headers` that answers nothing.
- A tool that answers a picture and a line (`patina_preview`) gives the picture's bytes, as `./formsurface script` does.
- `patina_info` and `patina_preview` have handlers in the window for the same reason: for agents the service answers them, for the page's Python the window asks `/api/patina/ask/`.
- Run here: `patina_materials`, `patina_preview`, `apply_patina` and a recipe with a mistake, from the Python panel.

## 0.74.0 (2026-12-28): fill layers with their own maps (`../native/fs-core/src/document.rs`, `../native/fs-engine/src/{gpu,lib,shaders}.rs`)

- `FillSettings` gains `image_maps` and `image_relief`, both with defaults, so older projects open as they were. The fill uniform grows from 76 to 80 floats; `FillUniform` names the type so the length is written once.
- The maps are sampled in the same place as the colour picture, per projection, and blended by the same weights, so relief and colour cannot part. AO is written to the extra channel only when the texture set's extra channel is ambient occlusion.

## 0.73.2 (2026-12-28): the window test waits long enough for the debug engine (`tests/window/test_window.py`)

- The check builds the engine in debug mode, 22.4 MB, and the test loads it at 1.6 Mbit/s. That alone takes 112 of the 120 seconds it had, so it passed or failed by chance, on main as well. It has 300 seconds now. The line speed, the slowed processor and what the test asks for are unchanged; how long the load takes was never one of them.

## 0.73.2 (2026-12-28): Vite 8.3.8 (`package.json`, `package-lock.json`)

- GHSA-p4f5-76q4-ffq7 (critical, Vite 8.3.0 to 8.3.6) lets a development server that is open to the network run foreign code. This one never is (`server.host` is false), and Vite does not ship in the app, so nobody was at risk. Pinned exactly; the lock file is npm's own and moves nothing but Vite, its bundler and PostCSS.

## 0.73.2 (2026-12-25): a save cannot land on another saved project (`src/main.ts`, `../mcp/server.py`)

- The guard is in `saveProjectFile`, not only in the `save_project` agent command, so a later caller cannot skip it. File, Save Project and a new project from a template are not affected: they save the open project or an id that `projects.create` has just made. The service's route still writes what it is given, because it has to replace the open project's own file.
- Names are compared in lower case and without dots or spaces at the end, because on macOS and Windows `Hero` and `hero.` can be the same folder.
- There is no override and no new question. A call that is refused loses nothing, and the message says what to do: a new name, or open that project first.
- `applyMesh` ends the link between the document and its project, so after `load_mesh` the mesh update step of a batch could not save its own project. `updatedProject` keeps the id that was open when an agent loaded the mesh, and that one name is still accepted. `load_sample` does not set it: a built-in sample is not a new version of a project's mesh.
- `load_mesh` now sets `meshSource`, as Open Mesh does, so the project keeps a copy of the mesh file.

## 0.73.2 (2026-12-25): the external editor link survives a change of texture set (`src/main.ts`)

- `layers()` lists the active set only, so the watcher took "not in this set" for "deleted" and stopped. It now remembers the set it started in, and stops only when that set is active and the layer is not in it. The engine cannot say whether a parked set holds a layer; comparing the set's index needs no engine change.
- The set can change while the new picture is being read. The picture is then dropped and the remembered time cleared, so the next look at that set reads it again instead of taking it as seen.
- All watchers stop when a project opens, a project closes or the engine starts again, because a layer id then means a layer of another document.

## 0.73.2 (2026-12-25): a lost GPU says what was cleared, and sizes follow the GPU (`src/main.ts`, `../native/fs-engine/src/lib.rs`, `gpu.rs`)

- `boot()` hides the notice as its last step, which hid the only warning. The sentence is now a dialog with a Close button, because the notice covers the viewport and would leave the restarted engine unusable behind it. The status line keeps the same sentence.
- `set_texture_set_size` refuses a size above `max_texture_size()`, as `export_size_begin` already did, and the engine starts at that limit when the wanted size is larger. The window greys out the larger entries of both size lists after each engine start. A project that needs a larger set is refused before the open document is touched.

## 0.73.2 (2026-12-25): map names (`src/ui/export-names.ts`, `src/ui/api.ts`, `src/main.ts`)

- The template's own text goes through the same rule as the service's names, so `#` becomes `_`. The length is checked in `saveMaps`, the one place that knows the whole name; it runs after the maps are rendered. The service's rule was not widened, since it is what keeps a map inside its folder.
- `exportedName` is the one place that joins the mesh name to a file name. The export tool, the render tool and the Render to File message use it, so they name the files that are on disk. The `export_finished` event for Python scripts still gives the short map names, because scripts may look maps up by them.

## 0.73.2 (2026-12-25): translations (`src/i18n/more21`)

- Four new strings in `strings.json` and in all 25 tables of `more21`, which the loader reads after `more20`; es-MX and fr-CA carry full copies. No native speaker has read them. The refusal of a save by an agent stays English, like the other messages only an agent gets.

## 0.73.1 (2026-12-23): right-click no longer opens the browser's menu (`src/shell/browser-menu.ts`, `src/main.ts`, `public/splash.html`)

- The window is a web page, so a right-click opened the browser's own menu (Back, Refresh, Save as, Print). `browser-menu.ts` is the family's file, the same in every Form app; `main.ts` calls `hideBrowserMenu()` right after `bootScale()`. The splash has one line of its own in its script.
- The menu stays only where text is typed. `closest("input")` alone would also keep it on sliders, checkboxes and colour swatches, so those types are named and left out. The terminal keeps it because xterm moves its text box under the pointer, so the menu there is Cut, Copy, Paste.
- Android is skipped: a long press there selects text and no browser menu exists.
- The listener sits on `document` in the bubble phase, so Home's own menu on a project card runs first and is not affected. The canvas keeps its own listener.

## 0.73.0 (2026-12-21): Preferences as a window and a wired rail (`src/shell/settings-window.ts`, `preferences.ts`, `desktop-entry.ts`, `select-list.ts`, `app-shell.ts`, `src/styles/settings-window.css`, `select-list.css`, `index.html`)

- `settings-window.ts` is the family's two-panel frame with FormSurface's names: a rail of tabs, a wire drawn in SVG from the current tab to a port on the window's edge, folding sections, a scroll spy, drag by the head, a focus trap, and arrow keys, Home and End on the rail. It is built once, at the first open, and hidden after that, so opening it again rebuilds nothing.
- `preferences.ts` took the settings out of `app-shell.ts`. Save and Cancel are gone: every change applies and is saved at once, as the theme and the providers already were. A program path or a message is sent when its field is left; when the engine refuses it, the saved value comes back. The language still reloads the page.
- `typing()` counts the new window as a dialog, so a plain key pressed there never reaches the tools.
- Lists open as the family's glass list (`select-list.ts`): the select stays the control and gets the usual `change`, so nothing that reads one changed. Sixteen rows or more get a search field. Android keeps its own picker. `data-native` on a select leaves it alone.
- The titlebar's and Home's settings buttons use the family's gear, and each carries `data-prefs-open` with `aria-expanded`.

## 0.73.0 (2026-12-21): themes (`src/shell/themes.ts`, `index.html`)

- The family's 26 come first and in the family's order; the nine missing ones were added to both tables (the boot script's and the module's), with the family's values. Deep Ocean, Rose Noir, Terminal Green and High Contrast were kept out of the picker before and are offered again. The other 13 stay under More looks. No id changed, so a saved theme still opens.
- `setTheme` now sends `nm:ui-settings-changed`. The dock listened for it and nothing sent it, so an open terminal kept the old colours until it was opened again.

## 0.73.0 (2026-12-21): the dock's tour once (`src/shell/dock-tour.ts`, `dock-adapter.ts`)

- The dock module marked the tour as seen only when it closed. `firstRun` now writes the mark when the tour starts, so quitting in the middle does not bring it back, and it waits while Home or a dialog covers the dock. The close button says Skip. `src/dock` is unchanged.
- The mark is in the dock's own record (`formsurface.agentDock`), which the shell's `window_store.rs` keeps across restarts and updates.

## 0.73.0 (2026-12-21): Home's side panel (`src/shell/home.ts`, `src/styles/home.css`)

- 232 px to begin with, as FormDeck; the seam takes focus, arrow keys (Shift for bigger steps), Home, End and Enter, says its width to screen readers, and a double-click puts it back. Focus goes to the other arrow when the panel is folded or opened. A saved width is kept.

## 0.73.0 (2026-12-21): the version file for scripts in the window (`src/ui/python-worker.ts`, `src/python/mcpserver.py`)

- The Export tab's Python runs `mcp/server.py` itself, and that file now reads `VERSION` one folder up. The worker writes the window's version there, and the stand-in server class takes the `version` argument. Found by `tests/window/test_python_scripts.py`, which failed without it.

## 0.73.0 (2026-12-21): translations (`src/i18n/more20`)

- 18 new strings in `strings.json` and all 25 tables; es-MX and fr-CA carry full copies. Translations are mine; no native speaker has read them.
- Checked in headless Chrome with a stand-in for the GPU engine (the WebAssembly engine was not built here): Home, Preferences in dark, light and German, the Theme menu, the glass list, the tour first, skipped, and shown again.

## 0.72.0 (2026-12-15): titlebar and menus (`index.html`, `src/shell/titlebar.ts`, `src/shell/native-menu.ts`, `src/styles/app.css`)

- The boot script decides before the first paint: macOS in the desktop app gets `has-overlay-titlebar` and `has-native-menus` (the menus are never drawn in the window, even if the native menu fails to build; `native-menu.ts` no longer removes the class); Linux and Windows get `has-own-titlebar` unless the shell said `desktop`, and Linux `has-resize-edges`. Menus in Window and its key are gone.
- The caption buttons, the centred title and the resize edges are static markup in `index.html`, styled in `app.css` (loaded in the head), so they hold their place from the first paint. The same drag-region script the macOS overlay used marks the empty titlebar, which also gives double-click to maximise.
- `titlebar.ts` only wires clicks, the maximised state (`is-maximized`, the restore glyph) and the title from `document.title`, and asks the shell for the Linux setting.

## 0.72.0 (2026-12-15): providers, the Assistant and the dock (`src/shell/providers.ts`, `providers-prefs.ts`, `assistant.ts`, `dock-adapter.ts`)

- Preferences gains a Providers section; each change saves at once, like the theme. The Assistant is an own tab of the dock module (module unchanged, hash-locked), opened from Window, Assistant by clicking its tab.
- OpenCode and Ollama are extra program kinds of the adapter; Grok's label comes from the adapter's `strings`. The dock's first-run tour text still names four programs (module strings, English only).

## 0.72.0 (2026-12-15): Android (`src/shell/android.ts`, `termux.ts`, `ollama-tab.ts`, `src/styles/android.css`, `src/ui/api.ts`, `src/main.ts`)

- `data-platform` and `data-form` are set in the boot script from `__FORM_PLATFORM__`, so the layout is right on the first paint; `android.ts` repaints them on `form-platform`. Tablet: touch sizes and a wider panel. Phone: one column (tools as a row, viewport, panel, dock, status), the dock always at the bottom.
- The full menu row stays on every form factor and scrolls sideways; on a phone the agent buttons, Agent link, the palette button, the version and the texture size label leave the row to give it room. Checked at 400 px wide in headless Chrome: nine menus, row 503 px of content in 272 px, scrolling.
- Exports to the service are offered to the device after they are written (`saveFolder`); blob downloads (screenshot, layer, mask, asset) are routed to `saveData` by a wrapper on `HTMLAnchorElement.click`, Android only.
- On WebGL 2 the status line and the GPU readout's tooltip say what is off and slower. The GPU failure notice names the WebView instead of desktop browsers.

## 0.72.0 (2026-12-15): translations (`src/i18n/more19`)

- 79 new strings in `strings.json` and in all 25 tables of `more19`, which the loader reads after `more18`; es-MX and fr-CA carry full copies. Placeholders checked to match in every table. Translations are mine; no native speaker has read them. The old Grok sentences' keys are left in their tables, unused.

## 0.69.0 (2026-11-30): bar menus open below the bar's bottom edge (`src/shell/menu.ts`)

- The bar buttons are shorter than the title bar and centred in it, so `r.bottom + 4` from the button put a menu's top at 40 in a bar whose bottom edge (`.cv-menubar`) is at 43: the menu covered the bar's last pixels and its border. Measured in headless Chromium at 1280x800 and 1000x480. `MenuBar.open` now opens at `Math.max(r.bottom + 4, barFloor())`, the same floor right-click menus use, so every menu's top is 47 there. Removed:

```ts
b.menu.openUnder(r.left, r.bottom + 4);
```

## 0.69.0 (2026-11-30): menus opened at a point keep under the bar, take the cap and show the hint (`src/shell/menu.ts`, `src/shell/home.ts`, `src/styles/home.css`)

- FORM-MENU-OVERLAP-FIX 1.2.0, section 3b. Searched `src` and `index.html` for `openAt(`, `contextmenu`, `ContextMenu`, `place(` and `popover`. Two point-anchored menus: `PopupMenu.openAt` (no caller on main since the bar moved to `openUnder`; kept for standalone menus) and Home's project card menu (`Home.openMenu`, right-click on a card or its more button). The canvas `contextmenu` listener in `main.ts` only prevents the browser menu. The agent panel's More agents menu (`src/dock`) is anchored to its button inside the dock, far below the bar, and is the shared module copied byte for byte from FormVis and checked against its manifest, so it is left alone.
- `openAt` removed line, now floored at `barFloor()` (`.cv-menubar` bottom plus 4, or 4 when the bar is not drawn, as under the macOS system menu), with `menuCap(floor)` set before measuring and the hint set before the first paint; the pointer-corner flip is unchanged:

```ts
const top = Math.max(4, Math.min(fitsBelow ? y : y - h, window.innerHeight - h - 4));
```

- A standalone `PopupMenu` now also closes on `resize`, as the bar's menus do, so its inline cap never outlives the window size it was set for.
- Home's card menu. Home is `position: fixed; inset: 0` above the title bar (`--z-home` 60 over `--z-topbar` 30), so no in-window bar shows while it is open and its floor is the window top (4 px), which its placement already used. It takes `menuCap(4)` before measuring and the same hint: its rows moved into a `.cv-menu-list` inside the `.fs-menu` card, with the shared `MORE_PILL`, and `moreHint` runs on open (instant) and on the list's `scroll`. It closes on `resize`. The card rules live in `home.css` under `.fs-menu`; the list and pill rules are the shared ones in `shell.css`. The list keeps the card's hidden scrollbar. Removed from `Home.openMenu`:

```ts
patch(this.menu, rows, {
(this.menu.firstElementChild as HTMLElement | null)?.focus();
```

- With at most five rows (about 164 px), Home's menu is cut off only in a window under about 220 px tall.

## 0.69.0 (2026-11-30): bar menus stay under the bar, take a three-quarter cap and show the more-below hint (`src/shell/menu.ts`, `src/styles/shell.css`, `tests/window/test_home_and_library.py`)

- Port of FORM-MENU-OVERLAP-FIX 1.2.0, sections 3 and 3a (FormVis 2.8.3 and 2.8.4). `MenuBar.open` placed its menus with `openAt`, the right-click placement: a menu taller than the room under the bar flipped above its point and was clamped to `top: 4px`, over the bar. The stylesheet's `max-height: calc(100vh - 8px)` is taller than the room under the bar, so it never stopped that. `openBeside` clamped submenus to the window top the same way.
- Removed from `MenuBar.open` and `PopupMenu.openBeside`:

```ts
b.menu.openAt(r.left, r.bottom + 4);
```

```ts
this.panel.scrollTop = 0;
const w = this.panel.offsetWidth, h = this.panel.offsetHeight, pad = 4;
const y = Math.max(pad, Math.min(row.top - pad, window.innerHeight - h - pad));
```

- `openUnder(x, y)` is the bar's placement: no flip, top fixed at the button's bottom plus 4, and an inline `max-height` of `menuCap(y)` (`min(75% of innerHeight, innerHeight - y - 4)`) written while the panel is `visibility: hidden`, before it is measured, so it never paints at the wrong size. It records `floor = y`. `openBeside` reads the floor of its root menu, takes the same cap before measuring and never puts a submenu's top above the floor. The bar still closes its menu on `resize`, so the cap follows the window.
- The hint. The panel is a card that does not scroll; its rows live in `.cv-menu-list`, which scrolls and carries the mask, so the rows fade into the card's own glass and the border and shadow are untouched. `.cv-menu-more` is the pill (56 by 12, 6 px above the bottom, glass border and fill, chevron in `currentColor`, no pointer events). `moreHint` sets `has-more` while rows remain below; opening calls it with `instant`, which sets `no-fade` for one style flush, so a menu opens with the hint already in place. Out in 160 ms, back in 490 ms (the entered state's transition runs), none under reduced motion. `--menu-more` is a registered `@property` so the mask animates.
- Everything that read rows or `scrollTop` from the panel now reads the list: `setItems`, `items()`, `subTop` and the list's `scroll` listener (it also closes an open submenu, as the panel's did). `max-height` stays on the panel. `has-checks` stays on the panel; its rule is a descendant selector.
- The window test's `menu_items` read rows as direct children of the panel (`:scope > .cv-menu-item`); it now reads `:scope > .cv-menu-list > .cv-menu-item`. No other change to the test.
- The CSS fallback `max-height: calc(100vh - 8px)` on `.cv-menu` stays for a panel shown before any opener runs; every opener writes the inline cap.

## Unreleased (2026-11-20): AMOLED Black, the theme profile (`src/shell/themes.ts`, `src/i18n/strings.json`, `src/i18n/more14/*.json`)

- The family's AMOLED Black (`/home/claude/form/work/AMOLED_SPEC.md`, FormTxt eb5bacd the reference) in FormSurface's nine token names: `--bg` and `--surface` `#000000` (the spec's `--bg-primary` and `--bg-secondary`), `--surface-2` `#141414` (`--bg-tertiary`: inputs, menus and selected rows use it as their only fill), `--border` `#262626`, `--surface-3` `#3a3a3a` (`--border-light`), `--text` `#ededed` (17.9 to 1 on black), `--text-muted` `#a6a6a6` (8.6 to 1), `--text-faint` `#858585` (5.7 to 1), `--canvas-bg` `#000000`. The accent stays the user's (orange by default).
- Id `amoled`, listed after High Contrast, so the Window menu's Theme list and the Preferences picker show it with no other change. It is not High Contrast: High Contrast keeps white text and grey panels.
- `OLED` names the profiles for OLED screens. `applyTheme` sets `data-oled` on html for them and removes it for every other, and touches the attribute only when it changes, so a switch between two other themes writes nothing.
- The theme's name is a lookup key, so it is in `strings.json` and in all 25 tables of `more14`, beside the other theme names, with the family's wording (FormRef's tables). No speaker has read them.

## Unreleased (2026-11-20): AMOLED Black, the true-black rules (`src/styles/tokens.css`, `src/styles/home.css`)

- Every rule hangs on `data-oled`, never on the theme id, so another OLED profile needs only the flag.
- `--bg-node` and `--surface-1` mix `--surface-2` into the background: `#0c0c0c` and `#090909` under AMOLED. `--bg-node` fills dialogs, the command palette, the glass menus (82% of it), the title bar's top and the plain buttons; `--surface-1` the title bar's foot and the agent panel's bar (`--dock-bar-bg` in `dock-tokens.css`). Both are the background under `data-oled`. The spec puts `--bg-node` at `#000000` too.
- `--line-0` mixes the background with black, so it was black on black: the dividers under the title bar, above the status bar, under the agent panel's head and beside Home's list vanished, and borders are what part the panels here. It is `--border` under `data-oled`, as `theme-light` already does.
- `--bg-hover` 10% white and `--border-soft` 12% white: the usual 6% and 8% give 1.10 and 1.14 to 1 on black.
- Home's drop area draws a 10% accent glow from its top left corner (`#180b02` measured at that corner under AMOLED). Under `data-oled` it is plain black with its dashed border; dragging a file over it still lights it.
- Left as they are, on purpose: `--surface-raised` (hover, the active tab and chips: a fill that marks something), the `#141414` fills of inputs, menus in the panel and the ask line (the spec keeps them), the scrim behind dialogs, Home's template pictures (content), and the 3D view's backdrop `#131416`, which the engine clears to in native code (`native/fs-engine/src/gpu.rs`) under every theme; it is not themed, and changing it is native work outside this change. The view's frame around it (`.viewport`, `--canvas-bg`) is black.
- The agent panel (`src/dock`, copied from FormVis) is not changed: it reads its colours through `dock-tokens.css`, whose sources are black under AMOLED.

## Unreleased (2026-11-20): AMOLED Black before first paint (`index.html`)

- The boot script's profile table has the `amoled` row and an `OLED = { 'amoled': 1 }` table and sets `data-oled` beside the tokens before first paint. A theme in one table and not the other would paint Studio Dark first and then switch.
- The critical style paints `html, body` `#0a0a0a` until the stylesheets arrive, and the boot script repaints only `html`; `html[data-oled] body` is `#000000` there, so the body is black from the first frame.
- Checked in headless Chromium at 1440 by 900, 4x CPU throttle, cache off, 150 ms latency and 4 Mbit/s: cold load and hard reload with `amoled` saved, every frame after navigation black or its settled value at 65 points (corners and centres of 13 surfaces).

## Unreleased (2026-11-20): every sentence that lists the agent programs names all four (`src/shell/app-shell.ts`, `src/shell/home.ts`, `index.html`, `src/i18n/strings.json`, `src/i18n/locales/*.json`)

- The Connect an Outside Agent dialog's first sentence, Home's Agents entry and the Agent link button's tooltip now say Claude Code, Codex, Cursor and Antigravity, in that order.
- The dialog sentence and the tooltip are lookup keys (the page is translated by matching its English text), so each key changed in `strings.json` and in all 23 tables that carry it, with the translation, in the same commit. `es-MX` and `fr-CA` carry neither key and take `es` and `fr`. Home's entry is product names only and has no table entry. No native speaker has read the new translations.
- The search was for "Cursor" across `src` (outside the shared `dock/` folder) and `index.html`; the remaining hits are the panel module, the menu row named Cursor and the four "Under Cursor" commands, which list no programs.

## 0.70.0 (2026-12-11): small fixes met on the way (`src/shell/home.ts`, `src/i18n/more18/zh-CN.json`)

- Home's Agents row lists five programs in a 250 px side panel, so its text ends in an ellipsis at every interface size (seen at 75% and 150%). The row now carries the full list as its tooltip.
- The Simplified Chinese notice about the applications menu named the settings 偏好设置; the app calls Preferences 首选项 everywhere else, so the notice does too.

## 0.70.0 (2026-12-11): About reads the version constant (`src/shell/app-shell.ts`)

- About FormSurface showed the text of the status bar's `#version` element, which `main.ts` fills from `VERSION`; it now reads `VERSION` from `src/version.ts` itself, so it never depends on that element being filled first. Home's side panel already opens with the FormSurface mark, its name and "by nodemode.ai" (FormDeck's header), so Home is unchanged.

## 0.70.0 (2026-12-11): 26 themes with FORM-DARK, FORM-DARK and FormSurface's accent for new users (`src/shell/themes.ts`, `src/shell/app-shell.ts`, `index.html`, `src/styles/tokens.css`, `src/main.ts`)

- FormSurface had 29 themes: 16 of the family set and 13 of its own (90s, Duck, the four Pro themes, Classic, Solarized Dark, Adwaita Light and Dark, Breeze Dark, Soft Light and Dark). All 13 of its own stay. FORM-DARK is added first (the family's values mapped onto the app's nine tokens: background, surface, surface 2, border, surface 3, text, muted, faint, canvas), which makes 30, so the last four family dark themes before AMOLED Black (Deep Ocean, Rose Noir, Terminal Green, High Contrast) leave the picker, the Window, Theme menu and the palette (`pickerThemes()`); 26 are offered. Anyone who has one of the four saved keeps it, and it stays in their list. Nine of the 26 are light.
- AMOLED Black takes the family's values: background and surface `#000000`, the third surface `#0d0d0d`, borders `#1f1f1f` and `#333333`. Under `data-oled` (now set for FORM-DARK too) `--bg-node` and `--surface-1` already follow the background, so dialogs, menus and panel bars are true black.
- New users (nothing saved under `nodemode_ui_settings`) get FORM-DARK and the accent `#f58f7c` (FormSurface's hue in the family list): the boot script in `index.html` applies FORM-DARK when no theme is saved, `currentTheme()` and `applyTheme` fall back to it, `--accent` in `tokens.css` is `#f58f7c`, and `setTheme` writes that accent for someone who had none saved. A saved theme and accent are applied exactly as before; no storage version changed.
- Readable text on the accent: `--accent-ink` already means a tinted text colour here, so the black-or-white colour is `--accent-contrast` (the reference's `accentInk()` rule, written into the boot script because the accent is only set there; FormSurface has no accent picker). `--text-on-accent` now uses it. No element draws text on the full accent today (primary buttons use the CTA colours, selected rows a soft wash), so nothing changes on screen.
- The theme names are not new strings except FORM-DARK, a name kept as it is in every language.

## 0.70.0 (2026-12-11): Interface size in Preferences, Zoom In, Zoom Out and Actual Size (`src/shell/app-shell.ts`, `src/styles/shell.css`)

- Preferences, Interface: "Interface size", a list of the family's presets (75, 90, 100, 110, 125, 150%) and Custom, beside a number field for any value from 50 to 200% (step 5). Choosing a preset applies it at once, as the theme list does; typing a value applies it on change and the list shows Custom unless it is a preset. The field and the list sit in one grid row (`.fs-scale-row`, the number field a fixed 88 px), so nothing moves when the choice changes.
- Three commands in the View menu after Render to File: Zoom In (Ctrl or Cmd with =, and with Shift and =, the + key), Zoom Out (with -) and Actual Size (with 0). They are commands like every other action, so the palette, the native macOS menu (with accelerators) and Keyboard Shortcuts list them, and they also work on Home. None of these keys was taken: the viewport zooms with the mouse wheel only.
- Five new strings in every language table (`more18`). The preset labels are numbers.

## 0.70.0 (2026-12-11): the applications menu notice and its Preferences switch (`src/shell/app-shell.ts`)

- In the desktop app the shell asks `desktop_entry_status` once at start. When the answer is `added` (the AppImage wrote its menu entry this start), one toast says so with a Remove button, which calls `desktop_entry_set(false)`. It uses the existing `toast` with an action, so no new overlay: the toast stays 12 s like the other toasts with a button. The sentence says Preferences, the name of the dialog in this app.
- Preferences, Interface, gets the switch "Add to the applications menu (AppImage)" only when the shell says it runs from an AppImage; the dialog is built after the answer, so the row is there from the first paint and nothing moves. Save turns it on or off when it changed.
- Three new strings in every language table (`more18`).

## 0.70.0 (2026-12-11): Install buttons and Install commands (`src/shell/dock-adapter.ts`, `src/shell/app-shell.ts`)

- The adapter gives the module `install(kind, {cols, rows})`, which calls the engine's `agents.install` and returns the tab record, so the panel shows its Install buttons. Five commands `agent.install.[kind]` (Install Claude Code, Install Codex, Install Cursor, Install Antigravity, Install Grok) run the panel's own `install`, which opens the panel when it is closed; they are in the palette and at the end of the Agent menu, after a separator, with no submenu so no new heading needs a translation. Their labels are translated through the "Install {program}" pattern in the language tables.

## 0.70.0 (2026-12-11): the shared panel module is 2.3.1 (`src/dock/`, `src/i18n/more18/`)

- All 16 files of the module are the family's 2.3.1 copied whole, `CONTRACT.md` and `MANIFEST.json` included; `setup/agents.py check` finds the folder whole against its manifest. The module now lists Grok, gives a missing program an Install button (shown only when the adapter offers `install`), and opens Claude Code first when the panel opens with no tab.
- `setup/agents.py` records `grok` in the dock's tab list, and `agents/manifest.json` was written again by `agents sync`.
- Until now FormSurface had no translations of the panel's own sentences. The five new or changed sentences about installing (the Install button, the installing and installed notes, and the two not-installed notes) are now in every language table, in the new folder `src/i18n/more18` (the loader lists it after `more17`); es-MX and fr-CA carry full copies, as `more17` does. The two changed first-run guide sentences stay English, like the rest of the guide.

## Unreleased (2026-11-20): the shared panel module is 2.2.1 (`src/dock/`)

- `CONTRACT.md`, `MANIFEST.json` and `strings.ts` are copied byte for byte from FormVis commit 23b01889 (the file `cp`d whole, as the family vendors the module); the other 13 files were already the same bytes. All 16 match FormVis at that commit, and `setup/agents.py check` finds the folder whole against its manifest.
- The only change a person sees: the first-run guide's two sentences for a computer with Claude Code now also say that Codex, Cursor and Antigravity each get a button of their own when they are on this computer.
- `shell/dock-adapter.ts` keeps `CONTRACT = '2.2.0'`. That string is the handshake with the engine (`backend/app/agent/agent_programs.py`, which reports 2.2.0): when the two differ the adapter shows only Claude Code. The 2.2.1 contract says an adapter written for 2.2.0 needs no change, and the engine's side is not part of this change, so both stay 2.2.0 and move together later.
- FormSurface has no translations of the panel's own sentences (the adapter's `t` looks the English up in the app's tables and falls back to it), so no language table changes here.

## 0.64.0 (2026-11-20): the window check hands each page the key the way the desktop app does (`tests/window/test_window.py`, `tests/window/test_home_and_library.py`)

- The window tests start one engine per module and open a new browser context per test. An engine started from source gives its key to the first page only, so from the second context on the page would be refused. The fixtures now claim the key once, right after the engine answers, and every page gets it through an init script that sets `window.__FORMSURFACE_WINDOW_KEY`, as the shell's initialization script does. The pages then make no bootstrap request at all.

## 0.64.0 (2026-11-20): the window claims its key before its first request (`src/shell/window-key.ts`, `src/main.ts`, `src/shell/events.ts`, `src/ui/agent-link.ts`, `src/shell/dock-adapter.ts`)

- `shell/window-key.ts` is FormVis's `io/window-key.ts` under formsurface's names. It is imported first in `main.ts`, so the key is in hand before any other module's first `fetch`: the shell's global `__FORMSURFACE_WINDOW_KEY` (read once, then deleted), else the key kept in `sessionStorage` for a reload of the same tab (checked with `prefs.get`), else `POST /api/window/key`. It wraps `window.fetch` so every same-origin request carries `X-Formsurface-Window-Key`; other origins are passed through untouched.
- The live socket (Agent link) sends the key message as soon as it opens, after the key has loaded. Terminal sockets send it first, before any input or resize, from `dock-adapter.ts`; the shared panel module is not changed.
- The event stream asks for a one-time ticket and opens `EventSource` with it. On any error it closes and opens again with a fresh ticket after 1.5 s, because the browser's own retry would reuse the spent ticket.
- Checked: `tsc --noEmit` reports only the two lines for the missing WebAssembly build (`src/engine/pkg`), which cannot be built on this machine (no `wasm-bindgen`).

## Unreleased (2026-11-20): Chat pictures are asked for with a ticket (`src/shell/chat-pane.ts`)

- Each picture in a Chat reply asks `streamTicket()` for a one-time ticket and only then sets its `src` with `&ticket=`, because an `<img>` cannot send the window key header. One ticket per picture, spent by its one load.

## Unreleased (2026-12-09): the window claims its key with the launcher's code (`src/shell/window-key.ts`, `src/shell/home.ts`, `src/shell/project-library.ts`)

- `window-key.ts` reads `#claim=<code>` from the address the service printed, removes it from the address bar at once (`history.replaceState`), keeps it in `sessionStorage`, and sends it in the body of `POST /api/window/key`. Without a code (or with a wrong one) the tab gets no key and shows one line asking the person to open the claim link from the terminal. The desktop shell still hands the key over before the page loads.
- Every `/api` read now needs the key, so the home page fetches each project thumbnail and shows it as an object URL (revoked when the next one replaces it); an `img` element cannot send the key header.
- The consent dock's "always" button reads "Always allow this tool for outside agents" and is hidden for `run_command`.
- The in-browser Python worker gets a small `mcp/types.py` with `ToolAnnotations`, because `mcp/server.py` now imports it for the tool hints; without it a Python script stopped at import. `seal()` does nothing under the worker's stand-in server. The window tests now send the window key on every `/api` call and the agent key on `/api/agent` (the engine they start runs with headless allow).

## 0.70.0 (2026-12-11): the About notices check waits as long as the other window waits (`tests/window/test_about_notices.py`)

- The menu bar is ready about half a second after load, and about half a second later the viewport compiles its shaders on the runner's software WebGL. That holds the page's main thread for several seconds, on main as on this branch. The test opens About straight after the menu appears, so its wait for the notices summary runs during that compile. On a slow CI runner the summary was found visible, but the page could not answer within 10 seconds, and the check failed on PR #20. The wait is now 60 seconds, the same as the wait for the Help menu just above it. Nothing else in the test changed.
