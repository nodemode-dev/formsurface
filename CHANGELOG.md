# Changelog

Versions follow `v*.*.*` with dots. Dates are UTC. Entries before 0.61.0 were reconstructed from the commit history.

## 0.76.0 · 2026-12-29

FormMaterials: 3,000 material presets, each a surface of its own.

### Added

- 1,987 new presets, for 3,000 in all, on 25 shelves: star tiles and mosaics, minerals and gems, figured woods and parquet, brick bonds and roofs of the world, dunes, ice and planets, barks, leaves and flowers, fur, feathers and shells, weaves and lace, wallpaper and quilts, cables, rugs and basketry, machined and corroded metal, paint, food, glass, pottery, and stylised worlds.
- Six new shelves: Minerals and gems, Planets and space, Animals and shells, Prints and wallpaper, Basketry and rope, and Glass and ceramics. Every shelf shows how many presets it has.

### Changed

- 256 of the first presets were another one in a different colour. Each has a build of its own now: another bond, weave, profile or finish.
- Agents: `formsurface_formmaterials_info` answers the shelves and their numbers, and the presets that have the words you give it.

### Checked

- Every new and changed preset drawn, its edges compared, every slider tried at both ends, and its picture compared with all the others, on Linux with a software Vulkan driver. Not run: macOS, Windows, a graphics card, the installed app. The names of the presets are in English.

## 0.75.0 · 2026-12-29

FormMaterials: 1,013 material presets as fill layers, and a maker for your own.

### Added

- 991 new presets, for 1,013 in all, on 19 shelves: tiles, stone, wood, roofs, brick, plaster, streets, ground, plants, cloth, knitwear, leather, metal, paint, art, plastic, food, sci-fi and the 22 classics. Each has its real size and every map, and repeats without a seam. Find one by shelf or by a few words.
- Make your own. Every preset has sliders for what it is made of (rust, moss, depth of the joints), a swatch for each colour, hue, colour strength, lightness, depth and width, and Shuffle the pattern. Save it under a name, and it is in every Form app on the computer.
- My Presets... in the Layer menu opens yours. Rename, delete or share them: Share saves one file, and Add a file takes one from someone else.

### Changed

- Patina Materials is now FormMaterials, in the menus, the window, the messages and the manual. The program that draws is still Patina by Kim2091 (Apache License 2.0), as the line at the bottom of the window says.
- The three agent tools are `formsurface_formmaterials_info`, `formsurface_formmaterials_preview` and `formsurface_formmaterials_apply`. The first finds presets by words. In Python, `formmaterials()` and `apply_formmaterial()` take the place of `patina_materials()` and `apply_patina()`.

### Fixed

- A preset you saved after its last preview now has its picture in the list.

### Checked

- Every preset drawn, its edges compared and every slider tried at both ends, on Linux with a software Vulkan driver. In Chrome: making, saving, sharing, adding, renaming, deleting and using a preset. Not run: macOS, Windows, a graphics card, the installed app. No native speaker has read the new texts; the names of the presets are in English.

## 0.74.0 · 2026-12-28

Patina materials: brick, boards, cloth, stone, rust and more, as fill layers with every map.

### Added

- Patina Materials... in the Layer menu, and a brick button beside Fill layer. Patina, by Kim2091 under the Apache License 2.0, draws seamless materials from short recipes. FormSurface downloads it when you press its button, about 170 MB once for every Form app on the computer.
- Add a material as a new fill layer, or put it into the active one and keep that layer's mask. It starts at the material's real size on a mesh in metres.
- Change a recipe, check it, draw it and keep it among your own; or start one from a photo or an old texture.
- Fill layers can follow roughness, metallic, height and ambient occlusion pictures of their own (Use image maps), with a slider for how deep the height goes (Image relief). They are saved in the project, which opens without Patina.
- Three tools for agents: `formsurface_patina_info`, `formsurface_patina_preview` and `formsurface_patina_apply`. An agent can write a recipe; only you can download Patina.

### Fixed

- Python in the Export tab reaches FormSurface's tools again. Every call had failed with "module 'httpx' has no attribute 'HTTPError'".

## 0.73.2 · 2026-12-25

A fix release for saving, exporting and working with agents.

### Fixed

- An agent can no longer save over a different saved project by using its name. After loading an updated mesh, it can still save into the project that was open by giving that project's name.
- A file name template with characters such as # or brackets no longer makes the whole map export fail; they become underscores.
- A map whose file name would be longer than 80 characters is named in the message, with what to shorten.
- A refused map leaves the previous export as it was, not part new and part old.
- After the GPU device is lost, a dialog says that the layers and bakes were cleared.
- A texture set size above what the GPU can make is greyed out or refused with the limit, not left blank.
- A project saved after an agent loads a mesh keeps its own copy of the mesh.
- Switching texture set no longer ends the link to an external editor, and a save made in that program while another set is open arrives when you come back.
- Saving a large project no longer holds the whole file in the service's memory. A project over 8 GB is refused.
- Render to File and the agent tools for exporting maps and rendering give the file names as they are on disk.

## 0.73.1 · 2026-12-23

A small fix release.

### Fixed

- Right-clicking the window no longer opens the browser's menu (Back, Refresh, Save as, Print). Text fields and the terminal keep Cut, Copy and Paste, and FormSurface's own right-click menu on a project works as before.

## 0.73.0 · 2026-12-21

One command for agents in every install, a safer start on Windows, and a new Preferences window.

### Added

- `formsurface run mcp` starts the tools for an AI agent from the installed app, from its engine and from the source folder alike; `mcp` and `--mcp` still work, and `run mcp --check` says whether everything is in place.
- Preferences is a window with a list of sections on the left, joined by a wire to the settings on the right. Every change applies at once; there is no Save button.
- Nine more themes, and four that were hidden, so all 26 of the family are in the list, with 13 more looks after them.
- Long lists open as a glass card you can search.
- Show agent dock tour again, in Preferences, AI agents.
- Home's side panel can be resized with the keyboard, and a double-click on its edge puts it back.

### Changed

- The settings button shows a gear.
- On Windows the engine is installed as a folder beside the app instead of unpacking itself at every start.
- Preferences says which keys are kept without opening your computer's password store.

### Fixed

- On Windows, two ways a start could hang are closed. The engine no longer asks a system service (WMI) that may never answer, and nothing it loads or starts can wait on the pipe to its window, which stopped FormWav on one PC. Neither was reported for FormSurface.
- The MCP server told agents an empty version; it now says FormSurface's.
- The agent dock's tour shows once. It no longer comes back after you skip it, restart or update.
- The theme, the layout and other window settings are kept when the engine starts on another port.
- A terminal that is open when you change the theme takes the new colours at once.

## 0.72.1 · 2026-12-16

A small fix release.

### Fixed

- The Android app builds again: the Python runtime it is built with now also comes from a second, identical source when the first is busy, and is checked against a fixed fingerprint either way.
- The Android app builds on a fresh build machine: the build now sets up the tools for the paint engine itself when they are missing, instead of stopping.

## 0.72.0 · 2026-12-15

FormSurface comes to Android, language model providers and an Assistant join the agent dock, OpenCode and Ollama run beside the other agent programs, and on Linux and Windows FormSurface draws its own titlebar with the menus inside it.

### Added

- FormSurface for Android (Android 14 and newer, arm64): the same window and engine in an Android app. Wide windows with a mouse get the desktop layout, tablets a touch-sized one and phones a single column, and the full menu row is on every size, scrolling sideways on a narrow phone. Painting runs on the GPU through WebGPU where the Android System WebView offers it and WebGL 2 otherwise; on WebGL 2 the path tracer and the ray-traced bake are off and large textures are slower, and the status bar says so. Meshes open from the Files app or from Share, exports are copied to a folder you pick, and screenshots and single files are saved where you choose.
- On Android, Claude Code, Codex, OpenCode and Grok Build run in Termux: the dock's Termux tab lists the ones Termux has and starts them, or shows the two steps Termux needs first. Ollama is reached by its address, on another computer or in Termux.
- Preferences, Providers: OpenCode, OpenCode Go, Anthropic, OpenAI, xAI, Google, OpenRouter, Ollama and LM Studio, and any OpenAI-compatible address of your own, each with its model (typed, or picked from its list) and its key.
- The Assistant (Window, Assistant), a tab of the agent dock: ask it in words and it runs FormSurface's own commands, the ones in the menus, in the open window, where you see every change and can undo it. It is off until you turn it on in Preferences, Providers.
- OpenCode and Ollama in the agent dock, the Agent menu and the Install commands. An OpenCode tab is connected to FormSurface's tools on its own; an Ollama tab runs the model chosen for Ollama in Preferences, Providers. `./formsurface agents install` registers FormSurface with OpenCode too.
- Linux and Windows: FormSurface's own titlebar, with the app icon, the menus, the project's name, and minimise, maximise or restore and close. Drag it by its empty space, double-click it to maximise, and on Linux resize the window from any edge.
- Linux: View, Use the Desktop's Titlebar brings back your desktop's titlebar, with the menus in a row under it.
- The installed desktop app answers `formsurface mcp`: its MCP server starts on stdio with no window.

### Changed

- Grok is shown as Grok Build everywhere.
- macOS: the menus are only in the menu bar at the top of the screen. Menus in Window is gone.
- Keys for language model providers are kept in your system's password store; where there is none, in an encrypted file only your account can read, with its key kept apart in your config folder. A key is sent only to its own provider's address.

## 0.71.0 · 2026-12-11

`./formsurface agents install` registers FormSurface with Grok Build too.

### Added

- `./formsurface agents install` (and `agents install grok`) writes FormSurface's MCP server as `[mcp_servers.formsurface]` in Grok Build's user settings, `~/.grok/config.toml` (or `$GROK_HOME/config.toml`), so Grok started outside the app's own tab and outside this repository has FormSurface's tools. The file is backed up first and only FormSurface's table changes; every other setting, table and comment stays as written. A `formsurface` server that FormSurface did not write, or a file it cannot read, is left alone with a sentence saying so.

## 0.70.0 · 2026-12-11

Grok is the fifth agent program, every missing agent program installs with one click, and the agent programs, Chat and the Terminal start safely on Windows. The AppImage starts on Wayland desktops and adds itself to the applications menu, the interface has a size setting, and FormSurface offers 26 themes.

### Added

- Grok (xAI's Grok Build) is the fifth agent program beside Claude Code, Codex, Cursor and Antigravity: a dock tab, an Agent menu item and a palette command, connected to FormSurface's tools through a `.mcp.json` of the tab's own that is removed when the tab closes.
- Install buttons: an agent program that is not on the computer has an Install button in the dock, which runs its maker's official installer in a new terminal tab with the command shown, and opens the program when it is done. The Agent menu and the palette have Install Claude Code, Install Codex, Install Cursor, Install Antigravity and Install Grok.
- The dock opens on Claude Code when it is installed and nothing else is open (shared dock module 2.3.1).
- Interface size in Preferences: 75, 90, 100, 110, 125 or 150%, or any value from 50 to 200%. View has Zoom In, Zoom Out and Actual Size, on Ctrl or Cmd with +, - and 0. The desktop app uses the window's own page zoom, so text stays sharp, and the size is applied before the window shows.
- 26 themes, with FORM-DARK new. New users start in FORM-DARK with FormSurface's coral accent; existing users keep the theme and accent they saved and can switch at any time. Deep Ocean, Rose Noir, Terminal Green and High Contrast leave the list, and keep working for anyone who has one of them chosen.
- Linux AppImage: the app adds itself to the applications menu with its icon the first time it starts and keeps the entry pointing at the AppImage. A notice says so once, with a Remove button, and Preferences has "Add to the applications menu (AppImage)" to turn it off or on at any time.

### Fixed

- Linux AppImage no longer crashes at start on Wayland desktops; it uses the system's Wayland libraries when present; FORMSURFACE_BUNDLED_WAYLAND=1 keeps the AppImage's own copies; deb, rpm and Flatpak are not affected.
- Windows: Claude Code, Codex and Chat no longer fail when the command interpreter would change their words. The instructions go in a file, connection settings in a private file, spaced paths by their short names, and a first message the command interpreter would refuse is typed into the tab when it is ready.
- Chat sends your message to Claude Code on standard input instead of the command line, on every system.
- Windows: the Terminal tab starts your shell when COMSPEC is written with quotes or missing.
- Windows: installing or removing FormSurface while it runs no longer stops on the engine's files; the installer ends the engine first.
- AMOLED Black is true black on every surface.
- About shows the version from the app itself, and Home's Agents row shows the whole list as its tooltip.

## 0.69.1 · 2026-11-30

A small fix release for Windows. 0.69.0 was never published, so this release also carries everything listed under 0.69.0.

- On Windows the app builds again. The engine was packed without the third-party licence notices, so its own start check stopped the build.

## 0.69.0 · 2026-11-30

Menus never cover the menu bar, stay within three quarters of the window, and show when there is more below. This release also carries the fixes made since 0.68.0 for agents, Python scripts and third-party notices.

### Added

- A menu that is too long for its space fades out its last rows and shows a small pill with a down arrow at its bottom while more rows are below. The pill and the fade go away when you reach the last row and come back when you scroll up. A menu that fits shows neither, and with reduced motion turned on they appear and disappear without fading.
- Help, About FormSurface, Third-Party Notices shows the full licence texts of everything FormSurface ships, in every language. The same file is in every installer.

### Changed

- An agent that opens a project while yours has unsaved changes now waits for you: the Discard Changes dialog names the project the agent asked for, and Cancel, or no answer in time, keeps your document as it was. A name that is not a saved project is refused at once.
- Python scripts from the Python panel and the scripts folder run in a worker of their own and reach the editor through the same tools agents use, so they cannot change preferences or open terminals.

### Fixed

- Tall menus in the menu bar, such as Tools and Layer in a short window, no longer jump up over the menu bar. Every menu opens just below the bar, is at most three quarters of the window tall, and scrolls the rest. Before, a menu too long for the room under the bar was moved to the top of the window, over File, Edit and the rest of the bar.
- Submenus of menu bar menus keep below the bar and take the same height limit.
- Menus now start just below the bar's bottom edge instead of covering its last few pixels.
- The menu on a project in Home (right-click a project, or its more button) takes the same height limit and shows the same hint when it is cut off.
- An agent's save with no name saves into the open project, as the window's own Save does. Before, it used the mesh's name and could replace another project of that name.
- With `FORMSURFACE_DATA` set to a path starting with `~`, projects, exports, the library and scripts use the same data folder as preferences and logs.
- On Windows, Chat, the Claude Code tab and the other agent tabs start agent programs installed through npm, pnpm or bun directly, so a message with line breaks, quotes or percent signs reaches the program as typed; text the command interpreter would not keep as text is refused with a message.

## 0.68.0 · 2026-11-20

A new theme, AMOLED Black, for OLED screens.

### Added

- AMOLED Black in Window, Theme and in Preferences: a true-black window for OLED screens. Home, the project library, the title bar and its menus, the tool column, the panels, the status bar, dialogs and the agent panel are black and told apart by their borders; inputs and menus keep a dark grey fill; text is light grey and the accent is yours. It is black from the first frame when FormSurface starts, and its name is in every language the app has.

### Changed

- The wiki's status table says the desktop app is released, built and tested on macOS, Windows and Linux.

## 0.67.0 · 2026-11-20

Only FormSurface's own window can change things in FormSurface, the engine starts and stops cleanly, the Windows app holds its engine and says why a start failed, and every list of agent programs names all four. 0.64.0, 0.65.0 and 0.66.0 were not handed out; everything they had is in this release.

### Changed

- The engine keeps a log in the data folder's `Logs`. A second start on the same data folder is refused with "formsurface is already running on [folder] (engine process N)."; an engine left running by an app that is gone is stopped and replaced; the engine stops when the app that started it ends; and the engine opened on its own opens FormSurface instead.
- A terminal's output now always reaches the terminal tab that is showing it.
- On Windows the engine runs inside a job object, so it ends with the app however the app ends, and everything it started ends with it.
- The app waits at most 90 seconds for its engine. When the engine cannot start, the message says why, shows the engine's last lines, its exit code and where its log is, and appears before the loading window closes. A main window that cannot open now says so.
- The Windows engine is built with no console window; `FORMSURFACE_ENGINE_WINDOWED=0` keeps one. The engine runs with no standard output or error at all.
- The Connect an Outside Agent dialog, Home's Agents entry, the Agent link button's tooltip and the first-run guide name Claude Code, Codex, Cursor and Antigravity, in every language the app has. The shared panel module is 2.2.1.
- The backend test suite runs only with stand-in agent programs, and its socket tests give up after 20 seconds instead of waiting for ever.
- Pictures that Claude looked at, shown in a Chat reply, are now only given to FormSurface's own window.
- Each Antigravity tab works in a folder of its own, so two Antigravity tabs open at once each keep their own connection to FormSurface, and closing one leaves the other connected. The tab's folder is removed when the tab closes.
- The README now says that FormSurface is released, built and bundled for macOS, Windows and Linux and tested on all three.

- The engine gives one key to FormSurface's window when it starts, and every change asks for it: saving, deleting and exporting projects, the terminals, Claude Code, Codex, Cursor, Antigravity and Chat, Preferences, the external editor and closing the engine. A request without it is answered "Only the formsurface window can do this". The desktop app hands the window its key directly; a window opened from source asks for it once, and the engine gives it to the first page only.
- The editor's Agent link, the terminal tabs and the dock's event stream connect only from that window. Another program that tries to take over the Agent link is turned away, and the linked editor stays linked.
- Agents outside the app still reach the editor through `./formsurface mcp` while you have Agent link turned on, as before.

## 0.63.0 · 2026-11-20

The Form family's shared agent dock, module 2.2.0, replaces FormSurface's own terminal dock: the real Claude Code, Codex, Cursor and Antigravity programs run in tabs beside the model, each connected to FormSurface's MCP server, and `./formsurface agents install` registers that server with all four.

### Added

- Codex, Cursor and Antigravity tabs in the dock, beside the shell, Claude Code and Chat. Each has a head button and a row in the More agents menu; a program that is not installed shows its install line there. The Agent menu and the command palette have Codex, Cursor and Antigravity commands.
- Every agent tab gets its own MCP token, in its environment or in a file only you can read, never on its command line. The token ends when the tab closes; a shell tab gets none. Antigravity reads its servers from `.agents/mcp_config.json` in its tab folder, where the tab's `formsurface_tab` entry is written and taken out again when the tab closes.
- The service finds the four programs however FormSurface was started (from a terminal, the Dock, the Finder or a desktop launcher): the engine's PATH, the known install folders and your shell's PATH. The `agents.status` and `agents.open` commands report and start them.
- `./formsurface agents sync | check | install [--dry-run]` (and `formsurface.bat agents`): `sync` mirrors `.claude/skills` into `.agents/skills` and writes `agents/manifest.json`; `check` checks the skills, the MCP configs, the manifest and the dock module's hashes; `install` registers the `formsurface` MCP server with Claude Code, Codex, Cursor and Antigravity for your user, keeps every other entry, changes nothing on a second run and leaves alone a `formsurface` server it did not write.
- The dock can sit at the bottom of the window or in a column at its right, and has a short guide the first time it opens.

### Changed

- The dock is mounted once with the window and takes its space from the window's grid, so opening, closing and resizing it move nothing else. A saved dock height from 0.62 carries over.
- Opening Claude Code, Codex, Cursor, Antigravity or Chat in the dock turns Agent link on, as Claude Code and Chat did before.
- `terminal.close` succeeds for a tab that is already closed.
- `.agents/skills` mirrors both skills, the harness as well as the painting skill.

### Removed

- `frontend/src/shell/terminal-dock.ts`, the old dock, and the old dock styles; the chat styles stay in `frontend/src/styles/chat.css`.

## 0.62.2 · 2026-11-18

- Mac builds are signed with the new Developer ID and notarized by Apple, so macOS opens the downloaded app without asking first. Nothing in the app changed.

## 0.62.1 · 2026-11-17

- The desktop build runs again: `@tauri-apps/api` and `@tauri-apps/cli` move to 2.12.5 to match the `tauri` crate (2.12 in `src-tauri/Cargo.lock`). Tauri refuses to build when the two are on different minor releases, which stopped the 0.62.0 release on every platform.

## 0.62.0 · 2026-11-16

A polish round on 0.61.0: the app tracks unsaved changes and asks only when there are some, long operations take turns instead of getting in each other's way, the desktop app says so when its engine fails, and dialogs, menus and controls take the Form family look.

### Added

- Unsaved changes are tracked. The window title names the open document and marks it with a dot while it has changes that are not saved, in the browser and in the desktop window.
- Close Project has a shortcut in the desktop app: Cmd+W on macOS, Ctrl+W on Windows and Linux. In a browser the key stays with the browser.
- The engine reports a lost GPU device (WebGPU or WebGL 2) instead of failing every later call with a logged error. The editor then shows that the engine is not running and starts it again.
- `formsurface.bat` runs `backend`, `frontend`, `batch`, `script` and `desktop dev`, as `./formsurface` does.
- CI compile-checks the desktop shell on Linux.
- Window tests for Home, the project library from the window, export and save for a mesh named with brackets and a space, a failed engine download and agent commands with an unknown layer id; service tests for library links, the engine entry's address and the cleanup after a failed headless start.

### Changed

- Quit, Close Project, Open Mesh, the sample meshes, opening a project from Home and starting one from a template ask first only when the document has changes that are not saved. In 0.61.0 the question came whenever a project was open, also right after a save.
- Exports, bakes, renders, saving and opening a project take turns: while one runs, the others, painting, texture set changes and agent and Python edits wait with a message, and the buttons that start them show they are busy. Painting stays allowed during the high-poly bake.
- Dialogs, menus, the command palette, buttons, fields, tabs, panel headings, the title bar and the status bar look like the rest of the Form apps: glass menus with larger rows, rounder dialogs with a blurred backdrop, and white primary buttons.
- The top bar shows its labels whenever they fit and hides them step by step per language, so nothing is ever cut, also on macOS with the menus in the window.
- Home's side panel is 250 px wide by default, so Home shows five card columns at 1440 px like the other Form apps. The brand line stays whole.
- The Python panel says when this window's web engine cannot run Python (it lacks JavaScript Promise Integration) and disables its buttons, instead of failing at the first script.
- The figure sample and template are named "Figure with Three Texture Sets", for the three sets they load.
- `npm audit` in CI reports findings without failing the build, and CI actions are pinned to fixed versions as formcompiler pins them.
- Cargo commands on the native workspace work on the host (the engine crate is empty there).

### Fixed

- Changing the Texture size no longer clears every layer without asking. It asks first and says the cleared layers cannot be recovered; Cancel keeps the old size. Before, a later Save also overwrote the project with the empty layers.
- Desktop: the app shows a message and closes when its engine cannot start, does not answer within two minutes, or stops while the app runs, instead of closing silently or keeping the splash up for good.
- Desktop: the update feed is now https://dl.formai.studio/formsurface/updates/latest.json, the family download store. It named GitHub releases in an organisation the family has left, which the public cannot read, so the app could not find an update.
- Desktop: on Windows the app asks its engine to stop before ending it, so the unpacked engine no longer stays in the temp folder after each quit. On macOS and Linux, folders left by earlier forced closes are removed at start.
- Service: the project library no longer reads or writes through a symbolic link that leads out of the projects folder (project file, maps, previews, stored mesh, info, settings, Trash). A library whose own folder is a link still works.
- Fill layers that use an image keep the image after a project is saved and reopened, also through a resize, a working space change or a bake.
- After a lost GPU device, Save makes a new project instead of overwriting the saved one with empty layers.
- UV tiles: turning UV tiles on keeps every tile's paint; it wiped all tiles but the first. The MCP tool description no longer says it wipes them.
- A blurred mask is blurred as much in a larger export as in the viewport; at 4096 px it covered a quarter of what the viewport showed.
- An export or a page-out that does not fit in memory fails with a message instead of stopping the engine.
- Terminals, Claude Code and Chat in the Linux and macOS packages no longer load the app's bundled libraries.
- Opening Chat or Claude Code no longer starts an extra shell tab.
- Home: the confirm bar (Empty Trash, Delete permanently) no longer pushes the page down when it appears, so a second click cannot land on another row, and it keeps clear of the page title in every language.
- Home: template and project previews show the whole model instead of cutting off its top and bottom.
- Home: a stored side panel width outside 180 to 420 px is brought back within those limits.
- The accent colour chosen in another Form app applies from the first frame, so nothing recolours after load.
- Keyboard focus is visible on every control, disabled buttons look disabled, and hover colours work in the light themes.
- The Preferences dialog opens at its final size instead of moving when its Claude Code line appears.
- Languages: Redo in German and the Chat usage line are translated, and the new strings are in all 25 languages.
- `formsurface.bat` with an unknown command prints help instead of starting the app.
- The README asks for Python 3.12 or newer, as the installers do.

### Notes

- Nothing in this release was run on macOS or Windows. The desktop shell was compile-checked on Linux only; the engine start and stop messages, the Windows shutdown request, Cmd+W in the desktop app, the `.bat` twins, the frozen engine and the Python panel's check in WebKit were not run, and the WebGPU device-loss path was checked by compiling and reading only. No signing ran.

## 0.61.0 · 2026-11-15

FormSurface joins the Form family standard for Home, the menu bar and the splash, with a full review of the engine, the editor, the service and the desktop app behind it.

### Added

- Home: a start screen over a project library. A side panel carries Start, Recent, Templates and Trash with counts, the open project, Agents, Local only and Preferences; the main column shows your recent projects with previews and the templates, with filters and search. It shows at launch while no project is open and when the project closes (two preferences, both on by default), Esc leaves it while a project is open, and the brand in the title bar, File > Home and Alt+Ctrl+H (Alt+Cmd+H on macOS) bring it back.
- The project library: the projects folder now lists projects with dates and previews. From Home you can open, duplicate, pin, move to Trash, restore, delete for good and empty the Trash, each with an undo toast or a confirm bar.
- Templates: seven starting projects on meshes the app makes itself, from a plain sphere to a figure with two texture sets and a low and high-poly pair for baking.
- A project stores its mesh, so a project made from a mesh you picked from disk opens again.
- The family menu bar: one menu list feeds the bar in the window, the palette and the native macOS menu bar. The order is File, Edit, Tools, Layer, Bake, Agent, View, Window, Help. File starts with Home and gains Close Project and Exit, Edit (Cut, Copy, Paste, Select All) acts on a focused text field, and a new Window menu holds the panel items and themes. "Menus in Window" keeps the bar in the window on macOS.
- The family splash, with the app's own icon and "Starting formsurface".
- One running window: a second launch of the desktop app goes to the window that is already open.
- Quit, Cmd+Q and the window's close button ask first whenever a project is open. The app does not yet track unsaved changes, so the question also comes right after a save.
- Home, the library and the new menu items in all 25 languages.

### Changed

- The panel items moved from the View menu to the new Window menu.
- The dev service listens on 127.0.0.1 only.
- The desktop window opens once the engine is really listening, so it no longer opens blank on a slow start.

### Fixed

- Export and save work for any mesh file name. Export maps, Export mesh, Export layer or mask, Render and Save Project all failed for a name with a character such as a bracket or an accent, for example "model (1).glb".
- UV tiles: reloading a mesh keeps every UDIM tile's paint; it erased all tiles but the first while reporting that the layers were kept.
- Layers: removing a layer in the middle of a stroke no longer writes the stroke into another layer, and an unknown layer id is refused instead of acting on the bottom layer.
- Projects: a damaged project (no layers, or a layer id of 0) is refused instead of stopping or hanging the engine; projects made from the sample mesh open again.
- The editor says so when the engine download fails, when a mesh fails to load and when the graphics context is lost, instead of staying on "Starting the GPU engine" or freezing silently. After a lost context the engine starts again (layers are not recovered).
- Shortcuts: shortcut capture ends with its dialog instead of rebinding a command on the next key press, and the Path tool's keys no longer take Enter and Backspace from the Python editor.
- Languages: 58 strings that stayed English in every language are translated; nine translation folders were never loaded.
- The UV1 sample can be reached from the File menu.
- Terminals reconnect after a dropped connection, and Chat recovers after a failed load.
- Agents: handlers refuse an unknown layer id instead of reporting success; a headless run that fails to start stops what it started; Stop and exit end Claude Code's whole process tree.
- Service: project names and command arguments are checked (a name ending in a newline or ".." was accepted; bad arguments answered with an error 500).
- Desktop: the engine is asked to stop on quit and removes what it unpacked into the temp folder (Windows still leaves part of it).
- Windows: `formsurface.bat claude` builds valid settings, and the installed app's Terminal tab has a shell again.
- GPU memory is released explicitly on WebGPU.
- Home: the confirm bar (Empty Trash, Delete permanently) no longer covers the page title; it pushes the page down, as formdeck's does.
- Top bar: in a narrow window the version label, the Agent link label and the Export maps label collapse (the buttons keep their icons and tooltips), so nothing runs past the window's edge. The labels collapse below 1400 px, so languages with longer words are never cut.
- `NOTICE` names the single-instance plugin and the crates it brings, with their licences.
- An `.editorconfig`, as the family has it.

### Notes

- Nothing in this release was run on macOS or Windows. The desktop shell was compile-checked on Linux only, and the native macOS menu bar, Cmd+Opt+H beside the system's Hide Others, and the signed app were not run.

## 0.60.4 · 2026-11-05

- README rewritten to the Form family template, with dark screenshots of the main canvas, the v3 icons and the FormSurface app name. `.github/CODEOWNERS` added.

## 0.60.1 · 2026-10-31

- The Windows desktop app's window scripts keep their file types, so the window no longer opens blank.

## 0.60.0 · 2026-10-30

- `formsurface.bat desktop build` builds the desktop app on Windows, and the Windows installs stop on a failed step.
- `build_app` takes `--config`, and Linux builds the AppImage too.
- Headless runs end their whole process tree on Windows too.
- `.gitattributes`: LF in the tree and CRLF for Windows scripts.
- These changes were committed as 0.59.10 and ship as 0.60.0, because the patch number stays one digit.

## 0.59.5 to 0.59.9 · 2026-10-25 to 2026-10-26

- Only this computer's own window and agents reach the service; cross-site requests that carry no Origin are refused.
- The desktop release build keeps its symbols, so macOS builds succeed.
- A test suite for the family layers and the engine core runs in CI, with the window smoke test.
- The fps readout has its space reserved, so the status bar does not shift.

## 0.59.1 to 0.59.4 · 2026-10-22 to 2026-10-24

- Releases move to formcompiler, and the desktop app can take updates from it.
- Intelligent Materials and Intelligent Masks are the feature names in every language; a trademark notice; the parity table moved to `docs/PARITY.md`.
- Licence detail for components, frozen packages and the shell's crates; the copyright holder is NodeAgentc, Inc.; "by nodemode.ai" in About.

## 0.57.0 to 0.59.0 · 2026-10-22

- The Form family's 28 themes, chosen in Preferences and applied before first paint.
- The family splash card and the concealed reveal of the desktop window; the page side of the macOS overlay title bar.

## 0.56.0 to 0.56.3 · 2026-10-16 to 2026-10-21

- Save and reopen whole documents, with their layers and pixels.
- Built-in HDR environments for presentation.
- A new app icon.
- Fill names the texture set that owns a clicked part; image brush tips keep their proportions.

## 0.55.0 to 0.55.5 · 2026-10-15 to 2026-10-16

- Mirror across several axes at once, and file name templates for exported maps (`$mesh`, `$textureSet`, `$map`, `$udim` and more).
- Undo history follows a GPU memory budget per texture set.
- glTF meshes keep their texture orientation; export templates write an emissive map for emissive texture sets.
- Agent commands run one at a time and always close their strokes; Claude Code gets 30 minutes per tool call.

## 0.50.0 to 0.54.0 · 2026-10-15

- Paint across texture sets with one stroke.
- A docked HSV colour wheel under the base colour.
- The WebGL 2 path: painting, path cover, mesh bakes and depth of field work there; path tracing and the ray-traced bake are disabled with a reason.
- Layers whose mask is known to be blank are skipped when compositing.
- The desktop engine exits when the app is gone.

## 0.46.0 to 0.49.0 · 2026-10-15

- A second UV channel: import it, project fills through it and export maps onto it.
- Mask effect groups with nesting.
- A paintable cage offset for high-poly baking, and editing a layer in an external app.

## 0.43.0 to 0.45.0 · 2026-10-15

- Lasso and rectangle fills and limits, precise to the pixel; recent colours.
- Select the layer under the cursor; hide and isolate mesh parts.
- Menu commands for agents, and the Windows commands.

## 0.42.0 · 2026-10-15

- The new shell: a command registry, a menu bar, a command palette, a terminal dock and Chat, with Claude Code in the app.
- The interface in 25 more languages.
- The desktop app: `build_app`, a Tauri shell and the frozen service.

## 0.38.0 to 0.41.0 · 2026-10-12

- Export at another size, up to 8192, without touching the working textures, one layer at a time so memory does not grow with the stack.
- Two more named user channels per texture set.
- Idle texture sets can be paged out of GPU memory.

## 0.36.0 to 0.37.0 · 2026-10-12

- OpenColorIO: configs, displays, views and looks in the viewport, the background and the path tracer.
- An ACEScg working space.

## 0.32.0 to 0.35.0 · 2026-10-12

- A progressive path tracer in the viewport, with HDR importance sampling and a denoiser.
- Path render to a file at any size, depth of field, shadows through opacity cut-outs.
- Glass and subsurface scattering in the path tracer.

## 0.26.0 to 0.31.0 · 2026-10-12

- Instancing for every layer kind and for folders, across texture sets.
- A resolution per texture set or UV tile.
- Mask effect stacks.
- Python in the editor, with editor events and plugin buttons.
- An asset browser for saved materials and masks, with thumbnails and shared asset files.
- A fifth channel per texture set: user, opacity, ambient occlusion or emissive.

## 0.21.0 to 0.25.0 · 2026-10-12

- Layers are reprojected onto a reloaded mesh, and texture sets are carried across the reload.
- ACES, Standard, AgX and Filmic view transforms; headless batch and script runs.
- Ray-traced ambient occlusion and thickness baking.
- True polygon fill; n-gon, tessellated and displaced mesh export.
- Path ribbon and filled modes; warp projection and one fill image per UDIM tile.

## 0.14.0 to 0.20.0 · 2026-10-11

- The Path tool, the 2D UV view and text as a brush tip, stencil or fill.
- Export formats (TIFF, EXR, HDR, JPEG, PSD), padding modes and saved export templates.
- HDR environment lighting, more generators and saved masks.
- Merge down, flatten folder, export a layer, clone from a layer.
- 30 blend modes; levels, invert, posterize and pixelate filters; more high-poly bakes.
- Viewport post effects and custom cage meshes.
- USD, PLY and Collada import, a colour space per resource and the Python API.

## 0.7.0 to 0.13.0 · 2026-10-11

- Texture sets per material and UDIM tiles.
- Layer folders and export templates with channel packing.
- Polygon fill, 16-bit PNG export and baking in a worker.
- Quick mask, blur and sharpen filters.
- Mask sources; clone, flatten, mask export and mesh export.
- Matching low and high parts by name when baking, the batch runner and layer instancing.

## 0.2.0 to 0.6.0 · 2026-10-11

- Agent link, the MCP server and the agent skills.
- The brush engine: alignment, tips, jitter, lazy mouse, stencils and symmetry.
- Fill layers with projections, and layer masks.
- GPU mesh map baking, generators and filter layers.
- High-poly baking of normals and IDs with a cage; saved materials and masks.

## 0.1.0 · 2026-10-11

- The first version: a wgpu engine with 3D projection painting, the painting editor and the project and export service.
