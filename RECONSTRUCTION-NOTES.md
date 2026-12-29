# Tonka Reconstruction 3D — Upstream Grounding & Reconstruction Notes

> **Reference Source (Read-Only):** [`Quackster/TonkaReconstruction`](https://github.com/Quackster/TonkaReconstruction) cloned with `--depth 1` into `reference/TonkaReconstruction/` (strictly gitignored, never bundled or shipped).
> **Target Remake:** **TONKA RECONSTRUCTION 3D — Premium Fan Remake** (Tauri v2 + Three.js + React + TypeScript, Windows-first native app + standalone offline Web SPA).

---

## 1. Upstream Repository Inventory (Inspected Files)

| Upstream File | Role in `Quackster/TonkaReconstruction` | Key Findings Mined |
|---|---|---|
| `README.md` | Compatibility patch & RE overview | Documents 32-bit PE `TONKA.EXE` (Borland C++, 1999 re-release), `CW3215.DLL` runtime, 640×480 logical resolution, 256-color palette with `0x0F` transparent index, mouse-click + Esc interaction, and zero-asset legal policy. |
| `patch/wing32.c` | WinG → GDI shim DLL + Win32 IAT hooks | Implements `WinGCreateDC`, `WinGCreateBitmap` (`CreateDIBSection`), `WinGBitBlt` (`BitBlt` `SRCCOPY`), `WinGSetDIBColorTable`. IAT-hooks `GetPrivateProfileStringA` / `WritePrivateProfileStringA` for `Tonka.ini`, `CreateFileA` relative-path fallback, `SetWindowPos` (`HWND_TOPMOST` → `HWND_TOP`), and `_getcwd` (8.3 short path) to avoid fixed-size buffer overflows. Auto-creates `Tonka.ini` (`SaveDir=.\saves`) and `saves/`. |
| `tools/decompiled_raw.txt` | Ghidra headless decompilation of `TONKA.EXE` (223 functions, 17,265 lines) | Recovers startup (`FUN_004101c8`), `MODULE%2.2d.DAT` loader (`FUN_00410a3a`), window procedure (`TonkaWndProc` at `0x00415f28`), mouse click dispatch (`0x202` → `FUN_00412a42` / `FUN_00413d95`), `0x400`/`0x401` module-switch messages, `waveOutOpen` 22050 Hz 8-bit mono PCM (`FUN_004296a4`), `VK_ESCAPE` (`0x1b`) polling (`FUN_0042bade`), `save%d.dat` persistence, and `PATH*`/`CONT*`/`M##OBJ##`/`*.POS` file usage. |
| `tools/dat_extractor.py` | `MODULE*.DAT` archive parser | Documents 2-byte entry count `N`, `N` × `uint32` overlay offsets, background entry (16B header, 64B path, 96B rect, 1024B BGRA `RGBQUAD` palette, 24B image header, raw `w*h` pixels), 128B overlay headers, animation offset tables (`f2*f4*f6`), 24B sprite headers, PackBits RLE decompression, and `0x0F` alpha key. |
| `tools/bin_parser.py` | `PATH*.BIN`, `CONT*.BIN`, `M##OBJ##.BIN`, `*.POS` parser | Documents `(int32 x, int32 y)` waypoint pairs with `0xFFFFFFFA` (`-6`) segment sentinel, `uint16` frame-index arrays in `CONT*.BIN`, and `(uint32 x, uint32 y)` placement coordinates in `*.POS`. |
| `tools/export_module_data.py` | Overlay placement metadata exporter | Extracts per-module `entry_count`, `bg_width`, `bg_height`, and overlay entry fields (`index`, `type`, `width`, `height`, `cx`, `cy`, `flag`, `frames`, `nav_module` at `+0x74`) to JSON. |

---

## 2. Original 1996 `TONKA.EXE` Architecture → 3D Remake Mappings

### 2.1 Display, Rendering & Viewport
- **1996 Original (`patch/wing32.c`, `FUN_004101c8`):**
  - Logical 640×480 8-bit indexed DIB (`WinGCreateBitmap`, `biBitCount = 8`, negative height top-down DIB), centered on desktop (`DAT_0043148c`, `DAT_00431490`) with `WinGBitBlt` blitting to screen DC and `WinGSetDIBColorTable` updating the 256-color palette.
  - Sprite transparency via palette index `0x0F` (`TRANSPARENT_INDEX` in `dat_extractor.py`).
  - `SetWindowPos` originally forced `HWND_TOPMOST`; `wing32.c` replaces it with `HWND_TOP` for alt-tab-friendly windowed mode.
- **3D Remake Mapping:**
  - `app/src-tauri/tauri.conf.json`: 1280×800 resizable window with fullscreen toggle, normal z-order, offline CSP.
  - `app/src/engine/`: Three.js WebGL renderer with capped `devicePixelRatio`, High/Medium/Low quality presets with automatic FPS drop protection, low-poly 3D vehicles/props, and original bundled WebP/PNG textures (no 8-bit palette or WinG).

### 2.2 Screen & Module Flow
- **1996 Original (`FUN_004101c8`, `FUN_00410a3a`, `TonkaWndProc`, `export_module_data.py`):**
  - Modules are numbered `1..99` (`module%2.2d.dat`). Startup loads `DAT_004325f8` (default `0x0F` = 15) and transitions via `PostMessageA(hwnd, 0x400, 0, 0)` (unload current module via `FUN_00411ac5`) followed by `PostMessageA(hwnd, 0x401, 0, moduleId)` (load target module via `FUN_00410a3a`).
  - Overlay entries carry `nav_module` (`+0x74` in the 128-byte entry header) to jump to another screen/module on click.
- **3D Remake Mapping (`app/src/scenes/SceneRegistry.ts`, `app/src/ui/App.tsx`):**
  - Explicit state machine:
    `Title Screen` → `Town Map Hub (6 Job Sites)` → `Job Site (1..6)` → `Site Certificate` → `Town Map Hub`
    and upon `6/6` site completions → `Master Builder Finale` (confetti parade + printable Master Builder certificate).

### 2.3 Mouse-Only Interaction Model & `Esc` = Back
- **1996 Original (`TonkaWndProc`, `FUN_00412a42`, `FUN_00413d95`, `FUN_0042bade`):**
  - `WM_LBUTTONUP` (`0x202`) converts screen coordinates to 640×480 logical coordinates (`ScreenToClient` minus centering offset plus scroll offset `DAT_004300c2`/`DAT_004300c4`), then dispatches to `FUN_00412a42` (navigation/hotspot/vehicle/object click) or `FUN_00413d95` (active tool/placement mode).
  - `WM_MOUSEMOVE` (`0x200`) updates hover cursor (`FUN_00414ab1`) using custom cursors (`LoadCursorA`).
  - `GetAsyncKeyState(0x1b)` (`VK_ESCAPE`) cancels active sequences/animations (`FUN_0042bade`) or returns to the previous screen; `WM_CLOSE`/`WM_DESTROY` prompts `"Exit?"` (`"Tonka Construction"`).
- **3D Remake Mapping (`app/src/engine/InputManager.ts`, `app/src/ui/SiteHud.tsx`):**
  - **Mouse/touch first:** Every action is clickable—clicking site cards, clicking vehicles to board/switch, clicking world objects/tools, plus on-screen drive arrows and gas button when a vehicle is boarded.
  - **Keyboard shortcuts:** `WASD` / Arrow keys + `Space` for driving/crane/dig actions.
  - **Back / `Esc`:** Every screen has a visible **Back** button bound to the same handler as the `Escape` key.

### 2.4 Waypoints (`PATH*.BIN`), Frame Sequencing (`CONT*.BIN`), Objects (`M##OBJ##.BIN`), Overlays (`*.POS`)
- **1996 Original (`tools/bin_parser.py`, `tools/dat_extractor.py`, `tools/export_module_data.py`, `decompiled_raw.txt`):**
  - `PATH*.BIN` (`path%d1.bin`, `path%d2.bin`): `(int32 x, int32 y)` waypoint pairs split into segments by sentinel `-6` (`0xFFFFFFFA`). Drives vehicle movement along predefined routes.
  - `CONT*.BIN` (`contdn%2.2d.bin`, `contup%2.2d.bin`): `uint16` sprite frame index sequences for deterministic step/tool animations.
  - `M##OBJ##.BIN` (`m%2.2dobj%2.2d.bin`): per-module object definitions and path/hotspot coordinates using the same `-6` sentinel structure.
  - `*.POS` (`fload.pos`, `excavt.pos`, `frames%2.2d.pos`): `(uint32 x, uint32 y)` overlay/prop placement coordinates, paired with `cx`/`cy` in `MODULE*.DAT` entry headers.
- **3D Remake Mapping (`app/src/scenes/sites/*Logic.ts`, `app/src/scenes/sites/*Site.ts`, `app/src/engine/`):**
  - **Waypoints:** `Vector3` spline/segment paths for autonomous/guided haul routes (e.g., Quarry crusher haul, Gold Mine sorting pan delivery, Snow Plow switchback checkpoints).
  - **Step/Frame Sequencing:** Pure deterministic `*Logic.ts` state machines per site (`garage`, `quarry`, `road`, `skyscraper`, `snowplow`, `goldmine`) driving multi-step tool animations (e.g., 3–4 step Repair Garage sequence, 3-stage Road Builder segment sequence, Skyscraper 3-bay × 6-floor grid).
  - **Overlay/Prop Placement:** Typed scene placement tables in each `*Site.ts` positioning 3D interactive targets, bounds colliders, and pooled particle emitters.

### 2.5 Audio Pipeline (22050 Hz `waveOut` → Procedural WebAudio)
- **1996 Original (`FUN_004296a4`, `FUN_004101c8`, `FUN_0042bb1e`):**
  - `waveOutOpen` initialized with `WAVE_FORMAT_PCM`, `nChannels = 1` (mono), `nSamplesPerSec = 0x5622` (**22050 Hz**), `wBitsPerSample = 8`.
  - Preloads `sfx1.wav`..`sfx7.wav` at startup; streams `ambnt%d.wav` and `SNDS/*.wav` (`SNDS\latch.wav`, `SNDS\timeclok.wav`, etc.) across 4 × 1-second (`0x5622` byte) `WAVEHDR` buffers + 2 SFX headers.
- **3D Remake Mapping (`app/src/audio/SoundEngine.ts`):**
  - 100% procedural WebAudio synthesizer (zero `.wav` files copied from original): engine idle/rev, ratchet/spark, boulder crush, asphalt roll, crane hoist/drop/bounce, snow plow push, gold nugget chime vs. rock thud, UI click, certificate fanfare, and cheerful background loop with persistent mute toggle.

### 2.6 Persistence, Profiles & Certificate Awarding
- **1996 Original (`FUN_004101c8`, `TonkaWndProc`, `wing32.c`):**
  - `Tonka.ini` `[Directories] SaveDir` points to `.\saves`; `save%d.dat` stores player progress and `%s\_TEMP%2.2d.sav` stores temporary module state.
- **3D Remake Mapping (`app/src/storage/`, `app/src/state/`, `app/src/certificates/`):**
  - Versioned `schemaVersion: 1` save document behind the 4-Tier `StorageAdapter<T>` contract (Tier 1 local default: `localStorage` in web, atomic JSON file in Tauri app data dir).
  - **4 isolated named family profiles** (`Builder 1`–`Builder 4`, renameable).
  - **Deduplicated certificates** keyed by `awardId` (`garage`, `quarry`, `road`, `skyscraper`, `snowplow`, `goldmine`, `master-builder`), rendered on an offscreen `1600×1130` HTML5 Canvas to PNG with player name, site, date, and gold seal, and exported to `<Documents>/TonkaReconstruction3D/Certificates/` on desktop or Blob download on web.

---

## 3. Zero-IP-Copying & Legal Compliance Checklist

- [x] `reference/TonkaReconstruction/` is cloned **read-only** for architectural reference only and is listed in `.gitignore`.
- [x] `reference/` is excluded from `app/` and from all Vite/Tauri/CI build bundles.
- [ ] **Zero copyrighted assets:** No Hasbro, Media Station, or Tonka `.EXE`, `.DLL`, `.DAT`, `.BIN`, `.POS`, `.WAV`, sprites, backgrounds, logos, characters, or fonts are copied into `app/` or shipped in any installer.
- [ ] **100% original content:** All 2D illustrations, UI icons, seamless textures, 3D vehicle/environment meshes, and WebAudio SFX/music are newly created for this remake.
- [ ] **In-app attribution & legal disclaimer:** Title screen and About modal display:
  - *"Unofficial fan remake, not affiliated with or endorsed by Hasbro. Tonka Construction © 1996 Hasbro / Media Station."*
  - Credit to `Quackster/TonkaReconstruction` with repository link and plain-English description of the WinG→GDI compatibility patch.
- [ ] **Optional 1996 Original Copy lane (Settings):** Never bundles `WING32.dll` or game files; if enabled on Windows, downloads `patch/WING32.dll` over HTTPS only on explicit user click with attribution, or provides read-only instructions pointing to `Quackster/TonkaReconstruction`.
