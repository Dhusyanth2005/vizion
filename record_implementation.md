# VizionDeck Screen Recorder & Studio Editor Implementation Plan

Goal: Implement a **Screen Studio-style screen recorder & editor** (matching `rammcodes/rust-studio` features and workflow) as an optional VizionDeck feature with **0 MB idle RAM**, a dedicated **Notch section (`Scissors` icon)**, a **Settings → Recording** section, and a **Rust-first architecture** that transfers cleanly into **Phase 4 (Tauri v2)**.

---

## Architecture & Phase 4 (Tauri v2) Readiness

- **Why build in Rust now**: Video/window capture, WASAPI audio, mouse/click telemetry, and MP4/GIF export live in a **Rust native engine** (`native/viziondeck-recorder/` or a module in `viziondeck-helper`), while the Editor UI is standard React + TypeScript (`src/renderer/recorder/`).
- **Zero-friction Phase 4 migration**: When migrating Electron → Tauri v2 in Phase 4, the Rust capture/export crate becomes a direct Tauri backend dependency (replacing Electron IPC with `tauri::command`), and the React editor UI reuses 100% of its components unchanged.
- **0 MB RAM at rest**: No capture session or Editor `BrowserWindow` exists until you start recording; the Editor window is destroyed on close.

---

## UI Integration Points

### 1. Notch — Dedicated Recorder Section (`Scissors` Icon)
- Add a new tab `'recorder'` to `Island.tsx` tab bar using the Lucide `Scissors` icon (`14px`).
- **Pre-recording view inside Notch**:
  - Source selector: **Full Screen** or **Window** (live list of open windows).
  - Audio toggles: **Microphone** and **System Audio** (WASAPI loopback).
  - Primary **Start Recording** button (`●`) + quick **Open Last / Sample** link.
- **While recording**:
  - Collapsed Notch pill switches to a live recording indicator (`● REC 00:14` + quick **Pause** / **Stop** controls).
  - Stopping immediately saves the raw recording + telemetry and opens the **Editor** window.

### 2. Settings Page — New `Recording` Section
- Add `'recording'` (`Recording`) tab to `Settings.tsx` (`tabs` + `SETTINGS_SEARCH_INDEX`).
- **Options & Details**:
  - **Enable Screen Recorder** toggle (hides/shows the `Scissors` tab in the Notch; `0 MB` when off).
  - **Shortcut**: Global start/stop hotkey (default `Ctrl + Shift + F9`).
  - **Capture Defaults**: Default FPS (`30` / `60`), resolution cap (`1080p` / `4K`), default Mic & System Audio state.
  - **Auto-Zoom & Cursor**: Auto-zoom on click toggle, zoom scale (`1.5x`–`2.5x`), cursor smoothing strength.
  - **Storage & Recent Recordings**: Output folder picker, total disk usage, and quick list to re-open or delete past recordings.

---

## Implementation Phases

### Phase R1 — Config Schema, Settings `Recording` Tab & Notch `Scissors` Tab
- [ ] Add `RecordingConfig` to [configSchema.ts](file:///d:/desktop/VizionDeck/src/shared/configSchema.ts) (`enabled`, `hotkey`, `fps`, `quality`, `micEnabled`, `systemAudioEnabled`, `autoZoom`, `zoomLevel`, `cursorSmooth`, `outputDir`).
- [ ] Add the **Recording** section to [Settings.tsx](file:///d:/desktop/VizionDeck/src/renderer/settings/Settings.tsx) with live controls and search index entries.
- [ ] Add the **`Scissors` tab** (`recorder`) and live `● REC` pill state to [Island.tsx](file:///d:/desktop/VizionDeck/src/renderer/island/Island.tsx).
- [ ] Register global shortcut (`Ctrl+Shift+F9`) and `recorder:*` IPC handlers in [ipcHandlers.ts](file:///d:/desktop/VizionDeck/src/main/ipcHandlers.ts).

### Phase R2 — Rust Capture Engine (`native/viziondeck-recorder` or `viziondeck-helper`)
- [ ] **Screen / Window Capture**: `Windows::Graphics::Capture` (`Direct3D11CaptureFramePool`) capturing the selected monitor or `HWND` at 60fps.
- [ ] **Audio Capture**: WASAPI loopback (desktop audio) + default/selected microphone capture, mixed or saved as separate tracks.
- [ ] **Cursor & Click Telemetry (`events.json`)**: Record timestamped `{ tMs, x, y, button, pressed, cursorType }` using `GetCursorPos` / `WH_MOUSE_LL` during capture.
- [ ] **Raw Encoding**: Encode raw frames + audio to disk via Windows Media Foundation (`IMFSinkWriter` H.264/AAC) with minimal CPU/RAM overhead.

### Phase R3 — On-Demand Studio Editor (`src/renderer/recorder/`)
- [ ] Add `recorder` entry point in `electron.vite.config.ts`, `src/preload/recorder.ts`, and `WindowManager.openRecorderWindow(projectPath)` (destroyed on close).
- [ ] **Auto-Zoom Generation**: Convert click clusters in `events.json` into smooth zoom-in/zoom-out keyframes automatically on open.
- [ ] **Real-Time Canvas/WebGL Preview**:
  - Video playback synced with smooth interpolated cursor (spring smoothing over shaky mouse paths).
  - **Look controls**: Background (solid, gradient, or wallpaper), padding, rounded corners, drop shadow, and aspect ratio (`16:9` Wide, `1:1` Square, `9:16` Vertical).
  - **Timeline**: Trim start/end, cut/split segments, playback speed (`1x`–`2x`), and add/move/resize/delete zoom blocks.

### Phase R4 — Local Export (MP4 & GIF)
- [ ] Send project timeline (`project.json`: trims, cuts, speed, zoom keyframes, background, corner radius, shadow, aspect ratio) to the Rust exporter.
- [ ] Render final frames (GPU shader / CPU compositor) → **MP4 (up to 4K)** via Media Foundation (`IMFSinkWriter`) or **GIF** palette encoder.
- [ ] Stream export progress (`0%–100%`) back to the Editor UI and offer **Open File** / **Show in Folder** on completion.

---

## Verification Checklist
- [ ] With Recorder disabled (or idle), VizionDeck RAM stays identical to baseline (`0 MB` overhead).
- [ ] Notch `Scissors` tab starts/pauses/stops screen & window recordings cleanly and shows live `● REC` timer in the collapsed pill.
- [ ] Settings **Recording** section saves preferences and manages output folder / recent recordings.
- [ ] Stopping a recording opens the Editor with click-based auto-zooms, smooth cursor, background/corner/shadow styling, timeline edits, and working MP4/GIF export.
