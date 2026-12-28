import { app, BrowserWindow, Tray, powerMonitor } from 'electron'
import { join } from 'path'
import { electronApp, optimizer } from '@electron-toolkit/utils'
import { WindowManager } from './windowManager'
import { setupIpcHandlers } from './ipcHandlers'
import { initUpdater } from './updater'
import { ConfigManager } from './configManager'
import { setupTray } from './tray'
import { native } from './nativeBridge'
import { screenTime } from './screenTime'
import { spawnSync } from 'child_process'

let windowManager: WindowManager
let tray: Tray | null = null
let stopTaskbarGuard: (() => void) | null = null

// ── Restore taskbar on ANY exit path ─────────────────────────────────────────
// Called synchronously so it runs even on SIGTERM / force-kill
function restoreTaskbar(): void {
  try {
    if (stopTaskbarGuard) { stopTaskbarGuard(); stopTaskbarGuard = null }
    // Synchronous PS: show Shell_TrayWnd, Shell_SecondaryTrayWnd, and restore Windows toast popups
    spawnSync('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
      '-Command',
      `
Set-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\PushNotifications' -Name 'ToastEnabled' -Value 1 -Type DWord -Force -ErrorAction SilentlyContinue
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public class TBRestore {
    [DllImport("user32.dll")] public static extern IntPtr FindWindow(string c,string w);
    [DllImport("user32.dll")] public static extern IntPtr FindWindowEx(IntPtr p,IntPtr a,string c,string w);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h,int n);
}
'@ -IgnoreWarnings 2>$null
function Show-Tray($h){if($h -ne [IntPtr]::Zero){[TBRestore]::ShowWindow($h,1)|Out-Null}}
Show-Tray([TBRestore]::FindWindow("Shell_TrayWnd",$null))
$h=[TBRestore]::FindWindow("Shell_SecondaryTrayWnd",$null)
while($h -ne [IntPtr]::Zero){Show-Tray($h);$h=[TBRestore]::FindWindowEx([IntPtr]::Zero,$h,"Shell_SecondaryTrayWnd",$null)}
`
    ], { windowsHide: true, timeout: 5000 })
  } catch { /* best-effort */ }
}

// Hook every exit path
process.on('exit',    restoreTaskbar)
process.on('SIGINT',  () => { restoreTaskbar(); process.exit(0) })
process.on('SIGTERM', () => { restoreTaskbar(); process.exit(0) })
process.on('uncaughtException', (err) => {
  console.error('[VizionDeck] uncaughtException:', err)
  restoreTaskbar()
  process.exit(1)
})

const gotTheLock = app.requestSingleInstanceLock()
if (!gotTheLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    void windowManager?.createSettingsWindow()
  })
}

app.whenReady().then(async () => {
  if (!gotTheLock) return
  electronApp.setAppUserModelId('com.viziondeck.app')

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  const configManager = new ConfigManager()
  try {
    const openAtLogin = !!configManager.get('launchAtStartup')
    app.setLoginItemSettings(
      app.isPackaged
        ? { openAtLogin }
        : { openAtLogin, path: process.execPath, args: [app.getAppPath()] }
    )
  } catch { /* ignore */ }
  // Hide the native Windows taskbar & native toast popups immediately before creating windows
  native.hideWindowsTaskbar()
  native.setWindowsToastsEnabled(false)

  windowManager = new WindowManager(configManager)

  // Start live wallpaper first so it paints its initial frame before Glass backdrops capture
  void windowManager.syncWallpaper()
  await windowManager.createAllWindows()
  setupIpcHandlers(windowManager, configManager)
  initUpdater()
  tray = setupTray(windowManager)

  // Persistent event-style guard: wakes every 250ms in-memory with zero new process spawns
  stopTaskbarGuard = native.startTaskbarGuard()
  screenTime.start()

  powerMonitor.on('lock-screen', () => {
    windowManager?.setScreenLocked(true)
  })
  powerMonitor.on('unlock-screen', () => {
    windowManager?.setScreenLocked(false)
  })
  powerMonitor.on('resume', () => {
    windowManager?.setScreenLocked(false)
  })

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      windowManager.createAllWindows()
    }
  })
})

app.on('window-all-closed', () => {
  // Keep running in background — only quit via tray
})

app.on('before-quit', () => {
  windowManager?.destroyWallpaperWindow()
  screenTime.flush()
  restoreTaskbar()
})
