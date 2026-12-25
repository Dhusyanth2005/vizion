import { app, BrowserWindow, desktopCapturer, nativeImage, screen } from 'electron'
import { execFile } from 'child_process'
import { existsSync } from 'fs'
import { join } from 'path'

export interface BackdropWallpaperPayload {
  dataUrl: string
  screenW: number
  screenH: number
  winX: number
  winY: number
}

let cachedSourceKey = ''
let cachedDataUrl = ''
let cachedScreenW = 0
let cachedScreenH = 0
let refreshPromise: Promise<void> | null = null

function queryRegistryValue(keyPath: string, valueName: string): Promise<string> {
  return new Promise((resolve) => {
    execFile(
      'reg.exe',
      ['query', keyPath, '/v', valueName],
      { windowsHide: true, timeout: 3000 },
      (err, stdout) => {
        if (err || !stdout) {
          resolve('')
          return
        }
        const lines = stdout.split(/\r?\n/)
        for (const line of lines) {
          const idx = line.indexOf(valueName)
          if (idx === -1) continue
          const m = line.match(/REG_\w+\s+(.+)$/)
          if (m?.[1]) {
            resolve(m[1].trim())
            return
          }
        }
        resolve('')
      },
    )
  })
}

async function resolveWallpaperPath(): Promise<string> {
  const regPath = await queryRegistryValue('HKCU\\Control Panel\\Desktop', 'WallPaper')
  if (regPath && existsSync(regPath)) return regPath
  const transcoded = join(app.getPath('appData'), 'Microsoft', 'Windows', 'Themes', 'TranscodedWallpaper')
  if (existsSync(transcoded)) return transcoded
  return ''
}

async function ensureWallpaperCached(): Promise<void> {
  const { width: screenW, height: screenH } = screen.getPrimaryDisplay().bounds
  const wpPath = await resolveWallpaperPath()
  if (!wpPath) return

  const key = `${wpPath}|${screenW}x${screenH}`
  if (key === cachedSourceKey && cachedDataUrl) return

  if (refreshPromise) {
    await refreshPromise
    return
  }

  refreshPromise = (async () => {
    try {
      const img = nativeImage.createFromPath(wpPath)
      if (img.isEmpty()) return
      const size = img.getSize()
      if (size.width <= 0 || size.height <= 0) return

      // Match Windows "Fill" (cover) scaling to the primary display bounds
      const scale = Math.max(screenW / size.width, screenH / size.height)
      const scaledW = Math.max(screenW, Math.round(size.width * scale))
      const scaledH = Math.max(screenH, Math.round(size.height * scale))
      const resized = img.resize({ width: scaledW, height: scaledH, quality: 'good' })
      const cropX = Math.max(0, Math.floor((scaledW - screenW) / 2))
      const cropY = Math.max(0, Math.floor((scaledH - screenH) / 2))
      const cropped = resized.crop({
        x: cropX,
        y: cropY,
        width: Math.min(screenW, scaledW - cropX),
        height: Math.min(screenH, scaledH - cropY),
      })

      const jpeg = cropped.toJPEG(88)
      cachedDataUrl = `data:image/jpeg;base64,${jpeg.toString('base64')}`
      cachedScreenW = screenW
      cachedScreenH = screenH
      cachedSourceKey = key
    } catch {
      // ignore wallpaper read errors
    } finally {
      refreshPromise = null
    }
  })()

  await refreshPromise
}

let lastScreenPayload: BackdropWallpaperPayload | null = null
let lastScreenAt = 0

export function clearLastScreenBackdrop(): void {
  lastScreenPayload = null
  lastScreenAt = 0
}

export async function getBackdropForWindow(win: BrowserWindow): Promise<BackdropWallpaperPayload | null> {
  if (win.isDestroyed()) return null
  if (win.getOpacity() === 0) {
    return captureScreenPayloadForWindow(win, 250)
  }
  // Short TTL (startup-only race): if the renderer mounted right after the window
  // became visible, hand back the fresh capture offset to this window's bounds.
  if (lastScreenPayload && Date.now() - lastScreenAt < 2_000) {
    const bounds = win.getBounds()
    return {
      ...lastScreenPayload,
      winX: bounds.x,
      winY: bounds.y,
    }
  }
  return null
}

export async function sendBackdropToWindow(_win: BrowserWindow | undefined | null): Promise<void> {
  // Real-time capture is triggered on hidden->visible transitions
}

async function captureScreenPayloadForWindow(
  win: BrowserWindow,
  timeoutMs = 250,
): Promise<BackdropWallpaperPayload | null> {
  if (win.isDestroyed()) return null
  const { width: screenW, height: screenH } = screen.getPrimaryDisplay().bounds
  const bounds = win.getBounds()
  const halfW = Math.max(1, Math.round(screenW / 2))
  const halfH = Math.max(1, Math.round(screenH / 2))

  try {
    const sources = await Promise.race([
      desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: halfW, height: halfH },
      }),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
    ])
    if (!sources || sources.length === 0 || win.isDestroyed()) return null

    const thumb = sources[0].thumbnail
    if (!thumb || thumb.isEmpty()) return null

    const jpeg = thumb.toJPEG(82)
    const payload: BackdropWallpaperPayload = {
      dataUrl: `data:image/jpeg;base64,${jpeg.toString('base64')}`,
      screenW,
      screenH,
      winX: bounds.x,
      winY: bounds.y,
    }
    lastScreenPayload = payload
    lastScreenAt = Date.now()
    return payload
  } catch {
    return null
  }
}

/**
 * Capture the live screen region behind a hidden (opacity 0) window so
 * GlassBackdropLayer reflects whatever app or desktop is actually underneath.
 */
export async function captureScreenBackdropForWindow(
  win: BrowserWindow | undefined | null,
  timeoutMs = 250,
): Promise<void> {
  if (!win || win.isDestroyed()) return
  const payload = await captureScreenPayloadForWindow(win, timeoutMs)
  if (!payload || win.isDestroyed()) return
  win.webContents.send('backdrop:wallpaper', payload)
}
