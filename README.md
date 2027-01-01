<div align="center">
  <img src="resources/icons/icon.png" alt="VizionDeck Icon" width="96" height="96" />
  <h1>VizionDeck</h1>
  <p><strong>iOS &amp; macOS-inspired Liquid Glass desktop experience for Windows 11</strong></p>

  <p>
    <a href="https://github.com/Dhusyanth2005/vizion/releases/latest">
      <img src="https://img.shields.io/github/v/release/Dhusyanth2005/vizion?style=flat-square&color=ff453a&label=Download" alt="Latest Release" />
    </a>
    <img src="https://img.shields.io/badge/Platform-Windows%2011-0078D4?style=flat-square&logo=windows11&logoColor=white" alt="Windows 11" />
    <img src="https://img.shields.io/badge/Backend-Rust%20%2B%20Win32%2FWinRT-DEA584?style=flat-square&logo=rust&logoColor=white" alt="Rust Backend" />
    <img src="https://img.shields.io/badge/License-MIT-22c55e?style=flat-square" alt="MIT License" />
  </p>

  <p>
    <a href="https://github.com/Dhusyanth2005/vizion/releases/latest">Download Installer</a> •
    <a href="#screenshots">Screenshots</a> •
    <a href="#features">Features</a> •
    <a href="#architecture">Architecture</a> •
    <a href="#development">Development</a>
  </p>
</div>

---

## Overview

**VizionDeck** transforms your Windows 11 desktop with a refractive **Liquid Glass** Dynamic Notch, a macOS-style Taskbar, an App Launchpad, interactive Desktop Widgets, a low-overhead Live Wallpaper engine, and a built-in **Studio Screen Recorder & MP4 Editor** — powered by a lightweight **Rust** native helper (`viziondeck-helper.exe`).

---

## Screenshots

### Desktop Experience

<p align="center">
  <img src="resources/readme/fullview.png" alt="VizionDeck Desktop Overview" width="100%" />
</p>

<p align="center">
  <img src="resources/readme/fullview2.png" alt="VizionDeck Liquid Glass & Widgets" width="100%" />
</p>

### Dynamic Notch & Island Modules

<table>
  <tr>
    <td align="center" width="50%">
      <img src="resources/readme/music.png" alt="Music Player & Lyrics" width="380" height="193" /><br />
      <strong>SMTC Music &amp; Synced Lyrics</strong>
    </td>
    <td align="center" width="50%">
      <img src="resources/readme/music-accent.jpg" alt="Dynamic Album-Art Accent" width="380" height="193" /><br />
      <strong>Dynamic Album-Art Glow &amp; Controls</strong>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="resources/readme/dashboard.png" alt="Dashboard & Focus" width="380" height="193" /><br />
      <strong>Dashboard &amp; Pomodoro Focus</strong>
    </td>
    <td align="center" width="50%">
      <img src="resources/readme/notification.png" alt="Notifications" width="380" height="193" /><br />
      <strong>Windows Toast Notifications</strong>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="resources/readme/self.png" alt="File Shelf" width="380" height="193" /><br />
      <strong>Drag &amp; Drop File Shelf</strong>
    </td>
    <td align="center" width="50%">
      <img src="resources/readme/clipboard.png" alt="Clipboard History" width="380" height="193" /><br />
      <strong>Clipboard History</strong>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="resources/readme/screentimer.png" alt="Screen Time" width="380" height="193" /><br />
      <strong>App Screen Time</strong>
    </td>
    <td align="center" width="50%">
      <img src="resources/readme/studiorecorder.png" alt="Studio Screen Recorder" width="380" height="193" /><br />
      <strong>Studio Screen Recorder</strong>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="resources/readme/quickcontrols.png" alt="Quick Controls" width="380" height="193" /><br />
      <strong>System Quick Controls</strong>
    </td>
    <td align="center" width="50%">
      <img src="resources/readme/audio.png" alt="Calls & Audio Devices" width="380" height="193" /><br />
      <strong>Audio Devices &amp; Mic Control</strong>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="resources/readme/quicklinks.png" alt="Quick Links" width="380" height="193" /><br />
      <strong>Quick Links</strong>
    </td>
    <td align="center" width="50%">
      <img src="resources/readme/reminder.jpg" alt="Liquid Glass Reminder" width="380" height="193" /><br />
      <strong>Liquid Glass Reminders</strong>
    </td>
  </tr>
</table>

---

## Features

| Feature | Highlights |
| --- | --- |
| **Dynamic Notch & Island** | Switch between floating **Island** and top-attached **Notch** modes. Shows a compact **Sun/Moon resting clock** (`12h`/`24h`) when idle, live **SMTC music controls & synced lyrics**, **Quick Links**, **Notifications**, **File Shelf**, **Clipboard History**, **Pomodoro Focus**, **Screen Time**, **System Controls**, and **Calls & Audio**. |
| **macOS-Style Taskbar** | Choose **Floating**, **Docked**, or **Blurred** modes with smooth dock magnification, auto-hide, pinned apps, system tray status, and automatic Windows taskbar hide/restore. |
| **App Launchpad** | Instant categorized app launcher supporting **Classic** fullscreen and compact macOS **Applications** card layouts. |
| **Desktop Widgets** | Draggable, resizable desktop-only widgets: **Weather** (Default, Ring, SVG Art), **Calendar** (Week, Ring, Arc, expandable Month), **To-Do**, **Date & Time** (transparent Anurati clock), **Focus Timer**, **Task Manager** (CPU/RAM & per-app memory), and **Screen Timer**. |
| **Static & Live Wallpapers** | Apply static images directly via Win32 (`0%` RAM/GPU) or play **MP4 / WebM / MOV / MKV / GIF** live wallpapers embedded behind desktop icons via Windows Media Foundation — with automatic pause on fullscreen, maximized windows, and battery. |
| **Studio Screen Recorder & Editor** | Built into the Notch (**Video** tab, `Ctrl+Shift+F9`) with `0 MB` idle RAM. Records full screen or a single window with Mic + System audio, then opens **VizionDeck Studio** for automatic **zoom-in & zoom-out click effects**, **fluid cursor smoothing**, custom backgrounds/padding/shadows (`16:9`, `1:1`, `9:16`), timeline trimming, and fast **MP4 export**. |
| **Liquid Glass & Themes** | Choose **Liquid Glass**, **Forest**, **Black**, **White**, **Lavender**, or **Acrylic** surfaces, dynamic accent colors (auto-synced to album art or custom), corner radius control, and Google Fonts (**Inter**, **Segoe UI**, **Google Sans**, **Raleway**, **Playfair Display**, **Ubuntu**). |
| **Searchable Settings & Auto-Updates** | Instant settings search, startup toggle, and one-click in-app updates via GitHub Releases. |

---

## Installation (Windows 11)

1. Download the latest **`VizionDeck-Setup-x.y.z.exe`** from [**GitHub Releases**](https://github.com/Dhusyanth2005/vizion/releases/latest).
2. Run the installer and launch **VizionDeck**.
3. Open **Settings** from the Notch gear icon or system tray to customize your surface, widgets, wallpaper, and recorder.

> **Safe Exit:** Quitting VizionDeck from the tray or **General → Turn Off** automatically restores the native Windows taskbar and notification settings.

---

## Architecture

```mermaid
flowchart TB
  subgraph UI["Renderer Windows (React 18 · TypeScript · Framer Motion)"]
    direction LR
    R1["Notch / Island"]
    R2["Taskbar"]
    R3["Launchpad"]
    R4["Widgets"]
    R5["Studio Editor"]
    R6["Settings"]
  end

  subgraph MAIN["Electron Main Process (Node.js)"]
    direction LR
    M1["WindowManager & Glass Backdrop"]
    M2["IPC Handlers & Config"]
    M3["Auto-Updater"]
  end

  subgraph RUST["Rust Native Helper (viziondeck-helper.exe)"]
    direction LR
    H1["main.rs<br/>Tray Guard · Apps"]
    H2["winrt.rs<br/>SMTC · Toasts"]
    H3["controls.rs<br/>Battery · Wi-Fi · Audio"]
    H4["wallpaper.rs · mf_player.rs<br/>Desktop Embed · Video"]
    H5["recorder.rs · exporter.rs<br/>Capture · MP4 Export"]
  end

  OS["Windows 11 Native APIs (Win32 · DWM · WinRT · DXGI · WASAPI · Media Foundation)"]

  UI <-->|"Electron IPC"| MAIN
  MAIN <-->|"JSON-RPC over stdin/stdout"| RUST
  RUST <-->|"Native System Calls"| OS
```

### Project Structure

```text
VizionDeck/
├── native/viziondeck-helper/   # Rust native backend (Win32, WinRT, DXGI, WASAPI, MF)
│   └── src/
│       ├── main.rs             # Window/tray guard, running apps & icons, RPC loop
│       ├── winrt.rs            # SMTC media session & Windows toast notifications
│       ├── controls.rs         # Battery, Wi-Fi, volume, Windows quick shortcuts
│       ├── wallpaper.rs        # Win11 24H2 Raised Desktop & WorkerW embedding
│       ├── mf_player.rs        # Media Foundation live wallpaper player
│       ├── recorder.rs         # DXGI/GDI capture, WASAPI audio, cursor/click telemetry
│       └── exporter.rs         # MP4 compositor & hardware H.264/AAC exporter
├── src/
│   ├── main/                   # Electron main process, WindowManager, IPC, Updater
│   ├── preload/                # Per-window context bridges
│   ├── shared/                 # AppConfig schema & defaults
│   └── renderer/
│       ├── island/             # Dynamic Notch / Island UI
│       ├── taskbar/            # Floating / Docked / Blurred Taskbar UI
│       ├── launchpad/          # Classic & Applications Launchpad UI
│       ├── widgets/            # Desktop Widgets UI
│       ├── wallpaper/          # Live Wallpaper renderer
│       ├── recorder/           # VizionDeck Studio Editor UI
│       └── settings/           # Searchable Settings UI
└── resources/icons/            # Application & tray icons
```

---

## Development

### Prerequisites

- **Windows 11**
- **Node.js 20+** and **npm**
- **Rust toolchain** (`cargo` / `rustc`) for building `viziondeck-helper.exe`

### Setup & Run

```bash
# 1. Install Node dependencies
npm install

# 2. Build the Rust native helper (release)
cargo build --release --manifest-path native/viziondeck-helper/Cargo.toml

# 3. Start in development mode
npm run dev
```

### Build & Package Installer

```bash
# Typecheck + production bundle + Windows NSIS installer (dist/)
npx tsc -p tsconfig.node.json --noEmit
npx tsc -p tsconfig.web.json --noEmit
npm run package
```

---

## License

MIT © [VizionDeck](https://github.com/Dhusyanth2005/vizion)
