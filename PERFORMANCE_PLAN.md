# VizionDeck — Performance & Success Roadmap

Goal: Make **VizionDeck** run smoothly on all Windows 11 laptops (including 8 GB RAM / integrated GPU systems and during heavy workloads like Google Meet, multi-tab browsers, and IDEs) with **zero freezes**, **minimal PowerShell background processes**, **100% reliable notch/taskbar behavior**, and **~200–300 MB total RAM**.

---

## Current Baseline vs. Target

| Metric | Original | Current (Post-Consolidation) | Target (All Phases Complete) |
| --- | --- | --- | --- |
| Background `powershell.exe` processes | 7 processes (~273 MB) | 3 processes (~130 MB) | **1 process (~40 MB)** *(or 0 after full Win32 parity)* |
| Total App RAM (Idle) | 590–800+ MB | ~475 MB | **~220–300 MB** |
| Idle CPU Usage | 6.7%–9.7% | ~4%–7% | **< 1.5%** |
| Heavy GPU / Video Call Behavior | Notch & zoom freeze | Adaptive polling + cursor fallback | **Auto reduced-refraction + blur fallback** |

---

## Phase 1 — Instant Stability & Call/GPU Resilience (Electron + React)
*Keep the current UI/feature set intact while preventing stalls during Google Meet, Zoom, or gaming.*

1. **Main-Process Notch `blur` Safety Net** (`src/main/windowManager.ts`, `src/renderer/island/Island.tsx`)
   - When the expanded Notch/Island window loses focus (`win.on('blur')`) while `this._islandH > 50`, emit a collapse signal to the renderer so clicking away **always** closes the Notch even if a renderer frame was delayed by GPU load.
2. **Performance / Reduced Glass Mode** (`src/shared/configSchema.ts`, `src/renderer/settings/Settings.tsx`, `src/renderer/shared/GlassSurface.tsx`)
   - Add an `appearance.glassQuality` (or `performance.reducedGlass`) setting: **Full Liquid Glass** vs. **Lightweight Glass** (CSS `backdrop-filter` / translucent tint without 3-pass SVG `feDisplacementMap`).
   - Add **Auto-Reduce under Load / Fullscreen**: automatically fall back to lightweight glass when a fullscreen app/game is active or Windows Battery Saver is on.
3. **Pause Offscreen Animations** (`src/renderer/island/Island.tsx`, `src/renderer/taskbar/Taskbar.tsx`)
   - Pause CSS/Framer animations (equalizer bars, ambient art loops) whenever `opacity === 0` / hidden so Chromium GPU isn't waking up invisibly.

---

## Phase 2 — Electron & UI Smoothness Optimizations (Zero Risk to Notch/Taskbar)
*Eliminate Chromium layout thrashing, redundant IPC/Win32 calls, and idle renderer memory without touching `ensureWin32Watcher()`.*

1. **Eliminate Dock-Hover Layout Thrashing** (`src/renderer/taskbar/AppIcon.tsx`, `src/renderer/taskbar/Taskbar.tsx`)
   - Cache each icon's center X via `ResizeObserver` instead of calling `getBoundingClientRect()` on every `mousemove` pixel inside `useTransform`, eliminating ~12 forced synchronous layout reflows per frame.
2. **Cache & Debounce `GlassSurface` SDF Generation** (`src/renderer/shared/GlassSurface.tsx`)
   - Cache displacement PNGs by rounded `(w, h, r, bezel)` key so identical dimensions reuse the same PNG without re-encoding.
   - Increase the `ResizeObserver` debounce (e.g. `180ms`) and skip `< 6px` dimension changes so the liquid-glass SVG displacement map isn't regenerated mid-animation.
3. **Deduplicate `setIgnoreMouseEvents` & Taskbar Hitbox Sync** (`src/main/windowManager.ts`, `src/renderer/taskbar/Taskbar.tsx`)
   - Only call `win.setIgnoreMouseEvents()` when the boolean state actually changes instead of on every `16ms` tick.
   - Keep `pillMeasureRef` + debounced `reportPillWidth` synced so left/right edge icons (Launchpad, Clock/Bell) never trigger premature auto-hide.
4. **On-Demand Secondary Windows** (`src/main/windowManager.ts`)
   - Keep **Taskbar** and **Island** preloaded for instant hover.
   - Destroy **Settings** on close (instead of keeping it hidden in memory) and lazy-create **Launchpad** & **Controls** on first open (~100–150 MB Chromium RAM saved at idle).

---

## Phase 3 — Safe Hybrid Native Addon (`native/`)
*Remove 2 of the 3 remaining `powershell.exe` processes (~85–90 MB RAM) while keeping `ensureWin32Watcher()` in PowerShell so Windows taskbar hiding (`TBGuard`), desktop notch visibility (`FgWatch`), and app focusing (`focusWindow`) remain 100% reliable.*

1. **Native Build & Packaging** (`native/binding.gyp`, `native/build.ps1`, `package.json`)
   - Compile `native/prebuilt/viziondeck_native.node` (host-agnostic N-API for Node, Electron, and packaged builds) and unpack via `asarUnpack` in `package.json`.
2. **Migrate System Controls & Status Queries** (`native/src/system_controls.cpp`)
   - Replace `ensureControlWorker()`:
     - Volume get/set & mute via Core Audio (`IAudioEndpointVolume`).
     - Brightness via WMI COM (`IWbemLocator` -> `WmiMonitorBrightness`) with DXVA2 (`MonitorConfigurationAPI`) fallback.
     - Battery via Win32 `GetSystemPowerStatus()`.
     - Wi-Fi / Ethernet status via Win32 `GetAdaptersAddresses` + WLAN API (`wlanapi.h`).
     - Bluetooth status via `bluetoothapis.h` and Night Light via Win32 Registry (`CloudStore`).
3. **Migrate Media & Toast Notifications** (`native/src/media_session.cpp`)
   - Replace `ensureWinRTWatcher()`:
     - Direct WinRT COM (`GlobalSystemMediaTransportControlsSessionManager`) for SMTC media info & playback controls.
     - Core Audio `IMMNotificationClient` for instant Bluetooth/audio endpoint change auto-pause.
     - Direct WinRT COM (`UserNotificationListener`) for toast notification forwarding.
4. **Keep `ensureWin32Watcher()` Untouched (Proven Stability)**
   - Retain the PowerShell `ensureWin32Watcher()` (`TBGuard` layered/off-screen `Shell_TrayWnd` hiding, `FgWatch` desktop detection, `IconExtractor`, and `focusWindow` Alt-key foreground-lock reset) unless full Win32 parity is verified across all edge cases.

---

## Phase 4 — Windows 11 Reliability, Packaging & Release Polish
*Make it safe and dependable for end users on any Windows 11 machine.*

1. **Taskbar Crash-Safety Watchdog**
   - Guarantee the native Windows taskbar (`Shell_TrayWnd`) is **always** restored if VizionDeck exits unexpectedly or crashes (exit hook / lightweight guard).
2. **DPI & Multi-Monitor Matrix Testing**
   - Verify **Floating**, **Docked**, and **Blurred** Taskbar + **Island** / **Notch** + **Launchpad** at `100%`, `125%`, and `150%` Windows DPI scaling (`1366×768`, `1920×1080`, `2560×1440`).
3. **Installer, Startup & Auto-Update**
   - Clean NSIS install/uninstall (restoring Windows taskbar on uninstall), optional "Launch at Windows Startup" toggle in Settings (`General`), and verified GitHub Releases updates via `.github/workflows/release.yml`.

---

## Recommended Implementation Order
1. **Phase 1 & Phase 2** — immediate stability, zero-lag dock hover, and ~100–150 MB Chromium RAM reduction with **0% risk** to notch/taskbar Win32 behavior.
2. **Phase 3 (Safe Hybrid Native)** — removes 2 of 3 PowerShell processes (~85–90 MB RAM) while keeping `ensureWin32Watcher()` rock-solid.
3. **Phase 4** — crash recovery, DPI matrix testing, and release verification.
