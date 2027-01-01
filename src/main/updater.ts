import { app, BrowserWindow } from 'electron'
import { autoUpdater } from 'electron-updater'
import { native } from './nativeBridge'

export type UpdateState = {
  status: 'idle' | 'checking' | 'available' | 'not-available' | 'downloading' | 'downloaded' | 'error'
  currentVersion: string
  version?: string
  percent?: number
  message?: string
}

let state: UpdateState = {
  status: 'idle',
  currentVersion: app.getVersion(),
}

let initialized = false

function broadcast(next: Partial<UpdateState>): UpdateState {
  state = { ...state, ...next, currentVersion: app.getVersion() }
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) {
      win.webContents.send('updater:status', state)
    }
  }
  return state
}

export function getUpdateStatus(): UpdateState {
  return { ...state, currentVersion: app.getVersion() }
}

export function initUpdater(): void {
  if (initialized) return
  initialized = true

  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = true

  autoUpdater.on('checking-for-update', () => {
    broadcast({ status: 'checking', message: 'Checking for updates…' })
  })

  autoUpdater.on('update-available', (info) => {
    broadcast({
      status: 'available',
      version: info.version,
      percent: 0,
      message: `Update v${info.version} is available.`,
    })
  })

  autoUpdater.on('update-not-available', (info) => {
    broadcast({
      status: 'not-available',
      version: info.version,
      message: `You're up to date (v${app.getVersion()}).`,
    })
  })

  autoUpdater.on('download-progress', (progress) => {
    broadcast({
      status: 'downloading',
      percent: Math.round(progress.percent),
      message: `Downloading update… ${Math.round(progress.percent)}%`,
    })
  })

  autoUpdater.on('update-downloaded', (info) => {
    broadcast({
      status: 'downloaded',
      version: info.version,
      percent: 100,
      message: `Update v${info.version} is ready to install.`,
    })
  })

  autoUpdater.on('error', (err) => {
    broadcast({
      status: 'error',
      message: err?.message || 'Failed to check for updates.',
    })
  })

  if (app.isPackaged) {
    setTimeout(() => {
      void checkForUpdates()
    }, 5000)
  }
}

export async function checkForUpdates(): Promise<UpdateState> {
  if (!app.isPackaged) {
    return broadcast({
      status: 'not-available',
      message: 'Auto-updates are active in packaged .exe builds.',
    })
  }
  try {
    await autoUpdater.checkForUpdates()
  } catch (err: any) {
    return broadcast({
      status: 'error',
      message: err?.message || 'Failed to check for updates.',
    })
  }
  return getUpdateStatus()
}

export async function downloadUpdate(): Promise<UpdateState> {
  if (!app.isPackaged) return getUpdateStatus()
  try {
    broadcast({ status: 'downloading', percent: 0, message: 'Starting download…' })
    await autoUpdater.downloadUpdate()
  } catch (err: any) {
    return broadcast({
      status: 'error',
      message: err?.message || 'Failed to download update.',
    })
  }
  return getUpdateStatus()
}

export function installUpdate(): void {
  if (!app.isPackaged) return
  try {
    native.showWindowsTaskbar()
  } catch { /* ignore */ }
  for (const win of BrowserWindow.getAllWindows()) {
    try {
      if (!win.isDestroyed()) win.destroy()
    } catch { /* ignore */ }
  }
  setImmediate(() => {
    autoUpdater.quitAndInstall(true, true)
  })
}
