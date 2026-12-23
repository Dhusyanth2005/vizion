# VizionDeck Performance Optimization & Rust Helper Plan

Goal: **Significantly reduce idle & active RAM/CPU/GPU usage** without rewriting the React/Liquid Glass UI, and add a **low-overhead Live Wallpaper engine** inspired by `frame-rust`'s Win32 architecture (clean-room implementation — no GPL-3.0 code copied; VizionDeck stays MIT).

---

## Current RAM / CPU Hotspots (Verified in Codebase)

1. **Persistent PowerShell/.NET watchers in [nativeBridge.ts](file:///d:/desktop/VizionDeck/src/main/nativeBridge.ts)**
   - `ensureWin32Watcher()` (L963) — guards native Windows taskbar, emits `FG:D` / `FG:A`, `FGHWND:`, and `APPS:` (window list + icons).
   - `ensureWinRTWatcher()` (L1321) — tracks SMTC media, Bluetooth guard, and Windows toast notifications.
   - Ad-hoc `runPS()` / `runPSSync()` calls for system queries & controls.
   - Each PowerShell process carries .NET runtime memory (~30–60+ MB) and periodic GC overhead.
2. **Pre-warmed / hidden Electron `BrowserWindow`s in [windowManager.ts](file:///d:/desktop/VizionDeck/src/main/windowManager.ts)**
   - `launchpad` is parked off-screen at `(-32000, -32000)` with `opacity: 0` when closed (L675, L781), keeping an extra Chromium renderer + V8 heap alive permanently (~50–100 MB).
3. **Wallpaper tab is currently a placeholder** in [Settings.tsx](file:///d:/desktop/VizionDeck/src/renderer/settings/Settings.tsx#L1631-L1633) — ready for Static + Live Video/GIF Wallpaper.

---

## Phase 1 — Zero-Risk Electron Quick Wins (No Rust Needed)

- [x] **1.1 Destroy `launchpad` window when idle/closed**
  - Currently parked at `(-32000, -32000)` with `opacity: 0`.
  - Destroys the `BrowserWindow` after a 30s idle TTL on close (cancelled if re-opened sooner) so its Chromium/V8 RAM drops to `0 MB` when unused while rapid re-opens stay instant.
  - Keep `island` and `taskbar` persistent for instant hover response.
- [x] **1.2 Audit `controls` and `settings` window lifecycle**
  - `settings` already sets `this.windows.settings = null` on `closed`.
  - `controls` now registers `closed` cleanup and destroys after 30s hidden/blurred (cancelled if re-opened sooner).
- [x] **1.3 Drop stale `backdrop` data URLs when windows hide**
  - Verified `island`, `taskbar`, and `launchpad` all send `backdrop:wallpaper = null` when hidden or closed so old screenshots are garbage-collected immediately.
- [x] **1.4 Throttle / gate background polling**
  - Verified `Screen Time`, `System Stats`, and `Weather` only poll while their tab is active; clipboard watcher runs lightly every 1200ms only when `island` exists.

---

## Phase 2 — Rust Prerequisite & Minimal Sidecar (`native/viziondeck-helper`)

> **Note:** `rustc` / `cargo` are not currently installed on this machine. Install once before starting Phase 2:
> ```powershell
> winget install Rustlang.Rustup
> ```

- [x] **2.1 Scaffold `native/viziondeck-helper/` (Rust Edition 2021)**
  - Single tiny release binary (`viziondeck-helper.exe`, **366 KB** on disk, **7.58 MB WorkingSet / 1.4 MB Private** RAM).
  - Communicates with Electron main process over **stdin/stdout line protocol** — exact same contract `nativeBridge.ts` already uses:
    - `FG:D` / `FG:A` (Desktop vs external app, checking `IsIconic` + cloaked state)
    - `FGHWND:<hwnd>` (active foreground window handle)
    - `APPS:<json>` (visible top-level windows + cached PNG icons)
  - Built and bundled via `package.json` `extraResources` and `.github/workflows/release.yml`.
- [x] **2.2 Replace `ensureWin32Watcher()` PowerShell process**
  - Native Win32 `guard_all_trays` (`Shell_TrayWnd` / `Shell_SecondaryTrayWnd` hiding) and `restore-taskbar` / `quit` stdin commands with zero .NET GC.
  - `nativeBridge.ts` automatically spawns `viziondeck-helper.exe` when present and falls back to PowerShell seamlessly if missing.
- [x] **2.3 Replace `ensureWinRTWatcher()` PowerShell process**
  - Implemented native `windows` crate WinRT bindings in `native/viziondeck-helper/src/winrt.rs` (`--with-winrt`):
    - SMTC Media sessions + timeline + album art (`MEDIA:`)
    - Bluetooth radio transition guard (`BT:PAUSED`)
    - Windows toast notification listener (`NOTIF:`)
  - Single **`409.5 KB`** Rust binary (**`3.47 MB` Private RAM** with WinRT enabled!) replaces **all 3 persistent PowerShell processes**.
  - Automatic fallback to PowerShell remains intact if the binary is absent.
- [x] **2.4 Move frequent `runPS()` calls to Rust commands**
  - Implemented native Win32 `BAT` (`GetSystemPowerStatus`), `WIFI` (`wlanapi.dll` + `GetAdaptersAddresses`), `VOL` get/set (`CoreAudio` `IAudioEndpointVolume` + `SetMute`), and `WINA`/`WINN` (`keybd_event`) inside `viziondeck-helper.exe` (`373.5 KB`).
  - Added 30s idle auto-exit to `viziondeck_ctrl_*.ps1` so the remaining rare WinRT/WMI controls (`BRI`, `WIFI` toggle, `BT`, `NL`, `ADEV`, `MMUTE`, `WINTRAY`) use `0 MB` at rest.

---

## Phase 3 — Wallpaper Settings & Low-Overhead Live Wallpaper

Clean-room Win32 implementation using the proven patterns analyzed from `frame-rust`:

- [x] **3.1 Desktop embedding command in `viziondeck-helper.exe`**
  - Added `native/viziondeck-helper/src/wallpaper.rs` (`WP_EMBED:<hwnd>`).
  - Sends `WM_SPAWN_WORKER` (`0x052C`, `wParam=0xD`, `lParam=0x1`) to `Progman`.
  - **Windows 11 24H2+ Raised Desktop**: detects `WS_EX_NOREDIRECTIONBITMAP` on `Progman`, parents wallpaper window to `Progman`, Z-orders directly behind `SHELLDLL_DefView`.
  - **Windows 10 / 11 ≤23H2**: parents to the classic sibling top-level `WorkerW` behind `SHELLDLL_DefView`.
- [x] **3.2 Smart 0% GPU Auto-Pause**
  - Emits `WP:PAUSE:<reason>` / `WP:RESUME` from `viziondeck-helper.exe`'s existing 180ms loop (`WP_WATCH:<en>:<fs>:<max>:<bat>`) for fullscreen apps, maximized windows (`IsZoomed`), and battery / Battery Saver (`GetSystemPowerStatus`).
- [x] **3.3 Config schema (`src/shared/configSchema.ts`)**
  - Added `WallpaperConfig`: `mode` (`system` | `image` | `video`), `path`, `library`, `fit` (`cover` | `contain` | `fill`), `muted`, `volume`, `speed`, `pauseOnFullscreen`, `pauseOnMaximized`, `pauseOnBattery`.
- [x] **3.4 Static & Live Wallpaper playback**
  - **Static images**: applied directly via Win32 `SystemParametersInfoW` (`SPI_SETDESKWALLPAPER`) — `0%` RAM/GPU.
  - **Live Video / GIF**: lightweight dedicated renderer (`src/renderer/wallpaper/`, `2.19 kB` bundle) created **only** when `mode === 'video'` (destroyed immediately on `system`/`image`), muted by default, instant pause on `WP:PAUSE`.
- [x] **3.5 Build the Wallpaper tab in [Settings.tsx](file:///d:/desktop/VizionDeck/src/renderer/settings/Settings.tsx)**
  - Live preview card with status pill (`System` / `Static image` / `Live · Playing` / `Paused (<reason>)`)
  - Add Image / Add Live Video / GIF file pickers + saved gallery grid with remove button
  - Fit mode, playback speed, mute toggle, and auto-pause toggles

---

## Phase 4 — Optional Long-Term Migration (Only If Needed)

- [ ] **4.1 Evaluate Electron → Tauri v2**
  - Reuses the existing React / TypeScript / CSS / Framer Motion frontend with Windows' shared WebView2 + Rust backend (~40–60% lower total RAM than Electron).
  - Only pursue after Phases 1–3 if total RAM is still above target.

---

## Progress Tracker

| Phase | Status | Expected RAM Impact |
| --- | --- | --- |
| Phase 1 — Electron Quick Wins | Completed | Launchpad/Controls destroy after 30s idle (verified in Task Manager) |
| Phase 2 — Rust Helper (`viziondeck-helper.exe`) | Completed | **`434.9 MB` → `214.0 MB` idle (`-50.8%`)** · **0 PowerShell** · `409.5 KB` bin / `2.9 MB` idle (`0%` CPU) |
| Phase 3 — Wallpaper Settings + Live Wallpaper | Completed (relink helper after stopping dev) | `0 MB` for static/system · `0%` GPU when paused / in apps |
| Phase 4 — Optional Tauri v2 Migration | Deferred | ~40–60% total RAM reduction |

---

## Verification Checklist (After Each Phase)

- [x] `npx tsc -p tsconfig.web.json --noEmit` & `npx tsc -p tsconfig.node.json --noEmit` pass with exit code `0`
- [x] `npm run build` passes with exit code `0`
- [x] Task Manager check: idle RAM dropped from `434.9 MB` (`Electron (9)`, 2× PS) to `214.0 MB` (`Electron (7)`, 0× PS, `viziondeck-helper.exe` `2.9 MB` / `0%` CPU)
- [x] Verify Notch, Taskbar (including Liquid Glass & auto-hide), Launchpad, Screen Time, Media, Notifications, and Windows taskbar restore-on-exit all still work identically
