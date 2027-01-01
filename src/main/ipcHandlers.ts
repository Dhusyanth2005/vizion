import { app, BrowserWindow, ipcMain, clipboard, shell, dialog, nativeImage, net, Menu, globalShortcut } from 'electron'
import { basename, join } from 'path'
import { execFile, spawn } from 'child_process'
import { createHash } from 'crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'fs'
import os from 'os'
import { native } from './nativeBridge'
import { screenTime } from './screenTime'
import { getBackdropForWindow } from './backdrop'
import type { WindowManager } from './windowManager'
import type { ConfigManager } from './configManager'
import { getUpdateStatus, checkForUpdates, downloadUpdate, installUpdate } from './updater'

let stopMediaWatcher:   (() => void) | null = null
let stopAppsWatcher:    (() => void) | null = null
let stopBtGuardWatcher: (() => void) | null = null
let mediaEpoch = 0
let cachedBinEmptyB64: string | null = null
let cachedBinFullB64: string | null = null

function isRecycleBinFull(): Promise<boolean> {
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        '(New-Object -ComObject Shell.Application).NameSpace(10).Items().Count',
      ],
      { windowsHide: true, timeout: 2500 },
      (err, stdout) => {
        if (err) {
          resolve(false)
          return
        }
        const count = parseInt(String(stdout).trim(), 10)
        resolve(!Number.isNaN(count) && count > 0)
      },
    )
  })
}

async function getCustomBinIcon(): Promise<string> {
  const full = await isRecycleBinFull()
  if (full && cachedBinFullB64) return cachedBinFullB64
  if (!full && cachedBinEmptyB64) return cachedBinEmptyB64

  const base = app.isPackaged ? process.resourcesPath : app.getAppPath()
  const fileName = full ? 'bin-full.png' : 'bin-empty.png'
  const candidates = [
    join(base, 'resources', 'icons', fileName),
    join(app.getAppPath(), 'resources', 'icons', fileName),
  ]
  for (const p of candidates) {
    if (existsSync(p)) {
      try {
        const b64 = readFileSync(p).toString('base64')
        if (full) cachedBinFullB64 = b64
        else cachedBinEmptyB64 = b64
        return b64
      } catch { /* ignore */ }
    }
  }
  return native.getRecycleBinIcon()
}

export function setupIpcHandlers(wm: WindowManager, config: ConfigManager): void {

  // ─── Media ─────────────────────────────────────────────────────────────────
  ipcMain.handle('taskbar:getVisibility', () => wm.getTaskbarVisible())
  ipcMain.handle('backdrop:get', (e) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    return win ? getBackdropForWindow(win) : null
  })
  ipcMain.handle('media:current', () => native.getCurrentMedia())
  ipcMain.handle('media:control', async (_e, action: string) => {
    if (action === 'play' || action === 'pause' || action === 'next' || action === 'prev') {
      const myEpoch = ++mediaEpoch
      await native.controlMedia(action)
      // Wait briefly for player UI/SMTC to update, then push fresh state
      setTimeout(async () => {
        if (myEpoch !== mediaEpoch) return
        try {
          const media = await native.getCurrentMedia()
          if (myEpoch !== mediaEpoch) return
          const island = wm.get('island')
          if (island && !island.isDestroyed()) {
            island.webContents.send('media:push', media)
          }
        } catch { /* ignore */ }
      }, 450)
    }
  })
  ipcMain.handle('media:seek', async (_e, posSec: number) => {
    const myEpoch = ++mediaEpoch
    const ok = await native.seekMedia(Number(posSec) || 0)
    setTimeout(async () => {
      if (myEpoch !== mediaEpoch) return
      try {
        const media = await native.getCurrentMedia()
        if (myEpoch !== mediaEpoch) return
        const island = wm.get('island')
        if (island && !island.isDestroyed()) {
          island.webContents.send('media:push', media)
        }
      } catch { /* ignore */ }
    }, 350)
    return ok
  })

  // ─── Volume ────────────────────────────────────────────────────────────────
  ipcMain.handle('volume:get', () => native.getVolume())
  ipcMain.handle('volume:set', (_e, level: number) => native.setVolume(level))
  ipcMain.handle('audio:devices', () => native.getAudioDevices())
  ipcMain.handle('audio:setDefault', (_e, id: string) => native.setDefaultAudioDevice(id))
  ipcMain.handle('mic:getMute', () => native.getMicMuted())
  ipcMain.handle('mic:setMute', (_e, muted: boolean) => native.setMicMuted(muted))
  ipcMain.handle('system:openQuickSettings', () => native.openWindowsQuickSettings())
  ipcMain.handle('system:openNotificationCenter', () => native.openWindowsNotificationCenter())

  // ─── Brightness ────────────────────────────────────────────────────────────
  ipcMain.handle('brightness:get', () => native.getBrightness())
  ipcMain.handle('brightness:set', (_e, level: number) => native.setBrightness(level))

  // ─── Taskbar apps ──────────────────────────────────────────────────────────
  ipcMain.on('taskbar:resize', (_e, width: number) => wm.setTaskbarPillWidth(width))
  ipcMain.handle('taskbar:apps',   () => native.getRunningApps())          // async ✓
  ipcMain.handle('taskbar:launch', async (_e, hwnd: number) => {
    const taskbarWin = wm.get('taskbar')
    // Drop alwaysOnTop so the target window can rise above us
    if (taskbarWin && !taskbarWin.isDestroyed()) {
      taskbarWin.setAlwaysOnTop(false)
    }
    // Focus the target window (PS is a child of Electron → has foreground privilege)
    await native.focusWindow(hwnd)
    wm.invalidateIslandBackdrop()
    // Restore alwaysOnTop after target has had time to come to front
    setTimeout(() => {
      if (taskbarWin && !taskbarWin.isDestroyed()) {
        taskbarWin.setAlwaysOnTop(true, 'screen-saver')
      }
    }, 400)
  })

  // ─── Pinned apps ───────────────────────────────────────────────────────────
  const broadcastPinned = () => {
    const keys = (config.get('pinnedApps' as any) as string[]) ?? []
    const meta = (config.get('pinnedAppMeta' as any) as Record<string, any>) ?? {}
    const tw = wm.get('taskbar')
    if (tw && !tw.isDestroyed()) tw.webContents.send('taskbar:pinned:update', { keys, meta })
    const lw = wm.get('launchpad')
    if (lw && !lw.isDestroyed()) lw.webContents.send('launchpad:pinned:update', keys)
  }

  ipcMain.handle('pinned:get', () => (config.get('pinnedApps' as any) as string[]) ?? [])
  ipcMain.handle('pinned:getMeta', () => (config.get('pinnedAppMeta' as any) as Record<string, any>) ?? {})
  ipcMain.handle('pinned:add', (_e, exe: string) => {
    const pinned: string[] = (config.get('pinnedApps' as any) as string[]) ?? []
    if (!pinned.includes(exe)) config.set('pinnedApps' as any, [...pinned, exe])
    broadcastPinned()
  })
  ipcMain.handle('pinned:addMeta', (_e, item: { key: string; name: string; appId: string; icon: string }) => {
    const pinned: string[] = (config.get('pinnedApps' as any) as string[]) ?? []
    if (!pinned.includes(item.key)) config.set('pinnedApps' as any, [...pinned, item.key])
    const meta = (config.get('pinnedAppMeta' as any) as Record<string, any>) ?? {}
    config.set('pinnedAppMeta' as any, {
      ...meta,
      [item.key]: { name: item.name, appId: item.appId, icon: item.icon }
    })
    broadcastPinned()
  })
  ipcMain.handle('pinned:remove', (_e, exe: string) => {
    const pinned: string[] = (config.get('pinnedApps' as any) as string[]) ?? []
    config.set('pinnedApps' as any, pinned.filter(p => p !== exe))
    const meta = { ...((config.get('pinnedAppMeta' as any) as Record<string, any>) ?? {}) }
    if (exe in meta) {
      delete meta[exe]
      config.set('pinnedAppMeta' as any, meta)
    }
    broadcastPinned()
  })
  const launchDetachedExe = (exePath: string) => {
    try {
      const child = spawn(exePath, [], { detached: true, stdio: 'ignore' })
      child.unref()
    } catch {
      void shell.openPath(exePath)
    }
  }
  ipcMain.handle('taskbar:launchInstalled', (_e, appId: string) => {
    if (appId && /\.exe$/i.test(appId.trim())) {
      launchDetachedExe(appId.trim())
      return
    }
    native.launchInstalledApp(appId)
  })

  ipcMain.on('taskbar:contextMenu', (event, payload: {
    name: string
    pinKey: string
    hwnd: number
    exe?: string
    icon?: string
    appId?: string
    running: boolean
    isPinned: boolean
  }) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win || win.isDestroyed()) return
    const items: Electron.MenuItemConstructorOptions[] = [
      { label: payload.name || 'App', enabled: false },
      { type: 'separator' },
    ]
    if (payload.running && payload.hwnd > 0) {
      items.push({
        label: 'Bring to Front',
        click: () => { void native.focusWindow(payload.hwnd) }
      })
    } else if (payload.appId) {
      items.push({
        label: 'Open',
        click: () => {
          if (/\.exe$/i.test(payload.appId!.trim())) {
            launchDetachedExe(payload.appId!.trim())
          } else {
            native.launchInstalledApp(payload.appId!)
          }
        }
      })
    }
    if (payload.isPinned) {
      items.push({
        label: 'Unpin from Taskbar',
        click: () => {
          const key = payload.pinKey
          const pinned: string[] = (config.get('pinnedApps' as any) as string[]) ?? []
          config.set('pinnedApps' as any, pinned.filter(p => p !== key))
          const meta = { ...((config.get('pinnedAppMeta' as any) as Record<string, any>) ?? {}) }
          if (key in meta) {
            delete meta[key]
            config.set('pinnedAppMeta' as any, meta)
          }
          broadcastPinned()
        }
      })
    } else {
      items.push({
        label: 'Pin to Taskbar',
        click: () => {
          const key = payload.pinKey
          const pinned: string[] = (config.get('pinnedApps' as any) as string[]) ?? []
          if (!pinned.includes(key)) config.set('pinnedApps' as any, [...pinned, key])
          const meta = (config.get('pinnedAppMeta' as any) as Record<string, any>) ?? {}
          const existing = meta[key] ?? {}
          const nextAppId = payload.appId || existing.appId || (payload.exe && /\.exe$/i.test(payload.exe) ? payload.exe : '')
          const nextIcon = payload.icon || existing.icon || ''
          const nextName = payload.name || existing.name || key
          if (nextAppId || nextIcon || !existing.name) {
            config.set('pinnedAppMeta' as any, {
              ...meta,
              [key]: { name: nextName, appId: nextAppId, icon: nextIcon }
            })
          }
          broadcastPinned()
        }
      })
    }
    Menu.buildFromTemplate(items).popup({ window: win })
  })

  // ─── Wi-Fi ─────────────────────────────────────────────────────────────────
  ipcMain.handle('wifi:status',    () => native.getWifiStatus())
  ipcMain.handle('wifi:set',       (_e, enabled: boolean) => native.setWifiEnabled(enabled))

  // ─── Bluetooth ─────────────────────────────────────────────────────────────
  ipcMain.handle('bluetooth:status', () => native.getBluetoothStatus())
  ipcMain.handle('bluetooth:set', (_e, enabled: boolean) => {
    const myEpoch = ++mediaEpoch
    native.setBluetoothEnabled(enabled)
    setTimeout(async () => {
      if (myEpoch !== mediaEpoch) return
      try {
        const media = await native.getCurrentMedia()
        if (myEpoch !== mediaEpoch) return
        const island = wm.get('island')
        if (island && !island.isDestroyed()) {
          island.webContents.send('media:push', media)
        }
      } catch { /* ignore */ }
    }, 500)
  })

  // ─── Battery ───────────────────────────────────────────────────────────────
  ipcMain.handle('battery:status', () => native.getBattery())

  // ─── Night Light ───────────────────────────────────────────────────────────
  ipcMain.handle('nightlight:get', () => native.getNightLight())
  ipcMain.handle('nightlight:set', (_e, enabled: boolean) => native.setNightLight(enabled))

  // ─── Config ────────────────────────────────────────────────────────────────
  const broadcastConfig = () => {
    const full = config.getAll()
    try {
      const openAtLogin = !!full.launchAtStartup
      app.setLoginItemSettings(
        app.isPackaged
          ? { openAtLogin }
          : { openAtLogin, path: process.execPath, args: [app.getAppPath()] }
      )
    } catch { /* ignore */ }
    wm.syncIslandPosition()
    wm.syncTaskbarConfig()
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.webContents.send('config:changed', full)
    }
    return full
  }
  ipcMain.handle('config:get',    (_e, key: string) => config.get(key as any))
  ipcMain.handle('config:set',    (_e, key: string, value: any) => {
    config.set(key as any, value)
    if (key === 'widgets') void wm.syncWidgetsWindow()
    return broadcastConfig()
  })
  ipcMain.handle('config:patch',  (_e, partial: any) => {
    config.patch(partial || {})
    if (partial?.widgets) void wm.syncWidgetsWindow()
    if (partial?.notch?.titleCardArt === false && config.get('appearance')?.surface === 'glass') {
      wm.refreshGlassBackdrops(50)
    }
    return broadcastConfig()
  })

  // ─── Auto-Updater ──────────────────────────────────────────────────────────
  ipcMain.handle('updater:getStatus', () => getUpdateStatus())
  ipcMain.handle('updater:check',     () => checkForUpdates())
  ipcMain.handle('updater:download',  () => downloadUpdate())
  ipcMain.handle('updater:install',   () => installUpdate())
  ipcMain.handle('config:getAll', () => config.getAll())

  // ─── Windows ───────────────────────────────────────────────────────────────
  ipcMain.handle('window:toggleControls', () => wm.toggleControls())
  ipcMain.handle('window:openSettings',   async () => { await wm.createSettingsWindow() })          // our own settings
  ipcMain.handle('window:toggleLaunchpad', () => wm.toggleLaunchpad())
  ipcMain.handle('window:closeLaunchpad',  () => wm.closeLaunchpad())
  ipcMain.handle('launchpad:getPos', () => {
    const win = wm.get('launchpad')
    if (!win || win.isDestroyed()) return null
    const b = win.getBounds()
    return { x: b.x, y: b.y }
  })
  ipcMain.on('launchpad:move', (_e, x: number, y: number) => {
    wm.moveLaunchpad(x, y)
  })
  ipcMain.handle('launchpad:refreshBackdrop', () => wm.refreshLaunchpadBackdrop())
  ipcMain.handle('launchpad:apps',   () => native.getInstalledApps())
  ipcMain.handle('launchpad:launch', (_e, appId: string) => {
    native.launchInstalledApp(appId)
    wm.closeLaunchpad()
  })
  ipcMain.handle('system:recycleBin', () => {
    spawn('explorer.exe', ['shell:RecycleBinFolder'], { detached: true, stdio: 'ignore' }).unref()
  })
  ipcMain.handle('system:recycleBinIcon', () => getCustomBinIcon())
  ipcMain.handle('system:stats', () => {
    const cpus = os.cpus()
    let idle = 0, total = 0
    for (const c of cpus) {
      for (const k of Object.keys(c.times) as (keyof typeof c.times)[]) total += c.times[k]
      idle += c.times.idle
    }
    const prev = (globalThis as any).__prevCpu ?? { idle, total }
    const dIdle = idle - prev.idle
    const dTotal = total - prev.total
    ;(globalThis as any).__prevCpu = { idle, total }
    const cpu = dTotal > 0 ? Math.max(0, Math.min(100, Math.round((1 - dIdle / dTotal) * 100))) : 4
    const totalMem = os.totalmem()
    const freeMem = os.freemem()
    const ram = Math.round(((totalMem - freeMem) / totalMem) * 100)
    const usedGb = Number(((totalMem - freeMem) / 1073741824).toFixed(1))
    const totalGb = Number((totalMem / 1073741824).toFixed(0))
    return { cpu, ram, usedGb, totalGb }
  })
  let appMemCache: { map: Record<string, number>; ts: number } | null = null
  const appMemScript = Buffer.from(
    `Get-CimInstance Win32_PerfFormattedData_PerfProc_Process -Property Name,WorkingSetPrivate | Where-Object { $_.Name -notin @('_Total','Idle') } | Group-Object { ($_.Name -replace '#\\d+$','').ToLower() } | ForEach-Object { $s = 0; foreach ($g in $_.Group) { $s += [double]$g.WorkingSetPrivate }; "$($_.Name)|$([math]::Round($s/1MB))" }`,
    'utf16le'
  ).toString('base64')
  ipcMain.handle('system:appMemory', async () => {
    if (appMemCache && Date.now() - appMemCache.ts < 2500) return appMemCache.map
    return new Promise<Record<string, number>>((resolve) => {
      execFile(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-EncodedCommand', appMemScript],
        { windowsHide: true, maxBuffer: 2 * 1024 * 1024 },
        (err, stdout) => {
          if (err || !stdout) return resolve(appMemCache?.map ?? {})
          const mbByExe: Record<string, number> = {}
          for (const line of stdout.split(/\r?\n/)) {
            const idx = line.lastIndexOf('|')
            if (idx <= 0) continue
            const name = line.slice(0, idx).trim().toLowerCase()
            const mb = parseInt(line.slice(idx + 1).trim(), 10)
            if (!name || isNaN(mb)) continue
            mbByExe[name] = mb
            mbByExe[`${name}.exe`] = mb
          }
          appMemCache = { map: mbByExe, ts: Date.now() }
          resolve(mbByExe)
        }
      )
    })
  })
  let weatherCache: { text: string; ts: number } | null = null
  let geoCache: { lat: number; lon: number; city: string } | null = null
  ipcMain.handle('system:weather', async () => {
    if (weatherCache && Date.now() - weatherCache.ts < 10 * 60_000) return weatherCache.text
    try {
      const fn = net?.fetch ? net.fetch.bind(net) : fetch
      let lat = geoCache?.lat ?? 0
      let lon = geoCache?.lon ?? 0
      let city = geoCache?.city ?? ''
      if (!lat && !lon) {
        try {
          const gRes = await fn('https://ipinfo.io/json', { signal: AbortSignal.timeout(4500) })
          if (gRes.ok) {
            const g: any = await gRes.json()
            if (typeof g?.loc === 'string' && g.loc.includes(',')) {
              const [la, lo] = g.loc.split(',').map(Number)
              if (Number.isFinite(la) && Number.isFinite(lo)) {
                lat = la; lon = lo; city = g.city || ''
              }
            }
          }
        } catch { /* ignore */ }
      }
      if (!lat && !lon) {
        try {
          const gRes2 = await fn('https://get.geojs.io/v1/ip/geo.json', { signal: AbortSignal.timeout(4500) })
          if (gRes2.ok) {
            const g2: any = await gRes2.json()
            const la = Number(g2?.latitude), lo = Number(g2?.longitude)
            if (Number.isFinite(la) && Number.isFinite(lo)) {
              lat = la; lon = lo; city = g2.city || ''
            }
          }
        } catch { /* ignore */ }
      }
      if (!lat && !lon) {
        try {
          const gRes3 = await fn('https://ipwho.is/', { signal: AbortSignal.timeout(4500) })
          if (gRes3.ok) {
            const g3: any = await gRes3.json()
            if (g3?.success && typeof g3.latitude === 'number') {
              lat = g3.latitude; lon = g3.longitude; city = g3.city || ''
            }
          }
        } catch { /* ignore */ }
      }
      if (!lat && !lon) return null
      geoCache = { lat, lon, city }
      const wRes = await fn(
        `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code`,
        { signal: AbortSignal.timeout(4500) }
      )
      if (!wRes.ok) return null
      const w: any = await wRes.json()
      const temp = w?.current?.temperature_2m
      const code = Number(w?.current?.weather_code ?? -1)
      if (typeof temp !== 'number') return null
      const cond =
        code === 0 ? 'Clear' :
        code <= 3 ? 'Cloudy' :
        code <= 48 ? 'Fog' :
        code <= 57 ? 'Drizzle' :
        code <= 67 ? 'Rain' :
        code <= 77 ? 'Snow' :
        code <= 82 ? 'Showers' :
        code >= 95 ? 'Storm' : 'Fair'
      const text = `${Math.round(temp)}°C · ${cond}${city ? ` · ${city}` : ''}`
      weatherCache = { text, ts: Date.now() }
      for (const key of ['widgets', 'island'] as const) {
        const w = wm.get(key)
        if (w && !w.isDestroyed()) w.webContents.send('system:weather', text)
      }
      return text
    } catch { return null }
  })
function readCopiedFile(): { type: 'file'; filePath: string; text: string } | null {
  try {
    const raw = clipboard.readBuffer('FileNameW')
    if (raw && raw.length > 0) {
      const filePath = raw.toString('ucs2').split('\0')[0].trim()
      if (filePath) return { type: 'file', filePath, text: basename(filePath) }
    }
    const uriList = clipboard.read('text/uri-list')?.trim()
    if (uriList) {
      const first = uriList.split(/\r?\n/).find(l => l && !l.startsWith('#') && /^file:\/\//i.test(l))
      if (first) {
        const decoded = decodeURIComponent(first.replace(/^file:\/\/\/?/i, '')).replace(/\//g, '\\').trim()
        if (decoded) return { type: 'file', filePath: decoded, text: basename(decoded) }
      }
    }
  } catch { /* ignore */ }
  return null
}

  ipcMain.handle('clipboard:read', () => {
    const img = clipboard.readImage()
    if (!img.isEmpty()) {
      const sz = img.getSize()
      const out = sz.width > 640 ? img.resize({ width: 640 }) : img
      return { type: 'image', dataUrl: out.toDataURL(), width: sz.width, height: sz.height }
    }
    const fileItem = readCopiedFile()
    if (fileItem) return fileItem
    const text = clipboard.readText()
    return text && text.trim() ? { type: 'text', text } : null
  })
  ipcMain.handle('clipboard:write', (_e, item: string | { type: 'text' | 'image' | 'file'; text?: string; dataUrl?: string; filePath?: string }) => {
    if (typeof item === 'string') {
      clipboard.writeText(item)
    } else if (item?.type === 'image' && item.dataUrl) {
      const img = nativeImage.createFromDataURL(item.dataUrl)
      if (!img.isEmpty()) clipboard.writeImage(img)
    } else if (item?.type === 'file' && item.filePath) {
      native.copyFileToClipboard(item.filePath)
    } else if (item?.text) {
      clipboard.writeText(item.text)
    }
  })
  ipcMain.handle('system:openExternal', (_e, url: string) => {
    const clean = String(url || '').trim()
    if (/^https?:\/\//i.test(clean)) return shell.openExternal(clean)
  })
  ipcMain.handle('files:pick', async () => {
    const res = await dialog.showOpenDialog({ properties: ['openFile', 'multiSelections'] })
    return res.canceled ? [] : res.filePaths
  })
  ipcMain.handle('files:open',   (_e, filePath: string) => shell.openPath(filePath))
  ipcMain.handle('files:reveal', (_e, filePath: string) => shell.showItemInFolder(filePath))
  ipcMain.handle('files:copy',   (_e, filePath: string) => native.copyFileToClipboard(filePath))
  ipcMain.handle('files:preview', async (_e, filePath: string) => {
    try {
      if (/\.(png|jpe?g|webp|gif|bmp|ico|jfif)$/i.test(filePath)) {
        let img = nativeImage.createFromPath(filePath)
        if (img.isEmpty()) {
          const buf = readFileSync(filePath)
          img = nativeImage.createFromBuffer(buf)
          if (img.isEmpty() && buf.length > 0 && buf.length < 2_000_000) {
            const ext = filePath.split('.').pop()?.toLowerCase() || 'png'
            const mime = ext === 'jpg' || ext === 'jfif' ? 'jpeg' : ext
            return `data:image/${mime};base64,${buf.toString('base64')}`
          }
        }
        if (!img.isEmpty()) {
          return img.resize({ width: 160 }).toDataURL()
        }
      }
      const icon = await app.getFileIcon(filePath, { size: 'large' })
      return icon.isEmpty() ? '' : icon.toDataURL()
    } catch { return '' }
  })
  ipcMain.on('files:dragStart', async (event, filePath: string) => {
    try {
      const icon = await app.getFileIcon(filePath, { size: 'normal' })
      event.sender.startDrag({ file: filePath, icon })
    } catch { /* ignore */ }
  })
  ipcMain.handle('island:resize', (_e, w: number, h: number) => wm.resizeIsland(w, h))
  ipcMain.handle('focus:open', (_e, mins: number, secLeft: number) => wm.openFocusWindow(mins, secLeft))
  ipcMain.handle('focus:close', (_e, state?: { mins: number; secLeft: number; running: boolean }) => wm.closeFocusWindow(state))
  ipcMain.handle('system:wallpaper', () => native.getDesktopWallpaper())
  ipcMain.on('widgets:ignoreMouse', (_e, ignore: boolean) => {
    wm.setWidgetsMouseIgnore(Boolean(ignore))
  })

  ipcMain.handle('app:quit', () => {
    wm.destroyWallpaperWindow()
    wm.destroyWidgetsWindow()
    for (const w of BrowserWindow.getAllWindows()) {
      if (!w.isDestroyed()) w.hide()
    }
    native.showWindowsTaskbar()
    app.quit()
  })
  ipcMain.handle('app:restart', () => {
    if (app.isPackaged) {
      app.relaunch()
      app.quit()
      return
    }
    // In dev mode (electron-vite dev), app.relaunch() kills the Vite server.
    // Close Settings first so it never appears in the Glass backdrop capture,
    // then reload Island & Taskbar cleanly.
    const settingsWin = wm.get('settings')
    if (settingsWin && !settingsWin.isDestroyed()) {
      settingsWin.close()
    }
    setTimeout(() => {
      for (const key of ['island', 'taskbar'] as const) {
        const w = wm.get(key)
        if (w && !w.isDestroyed()) w.webContents.reload()
      }
      wm.refreshGlassBackdrops(350)
    }, 300)
  })
  ipcMain.handle('taskbar:hide',  () => native.hideWindowsTaskbar())
  ipcMain.handle('taskbar:show',  () => native.showWindowsTaskbar())
  ipcMain.handle('power:get',     () => native.getPowerMode())
  ipcMain.handle('power:set',     (_e, mode: string) => native.setPowerMode(mode))
  ipcMain.handle('screentime:get',   () => screenTime.getSnapshot())
  ipcMain.handle('screentime:reset', (_e, scope?: 'today' | 'all') => screenTime.reset(scope ?? 'today'))

  // ─── Wallpaper (Static Win32 SPI + Live Video/GIF Progman/WorkerW) ──────────
  const thumbsDir = join(app.getPath('userData'), 'wallpaper-thumbs')
  const toFileUrl = (p: string) => `file:///${p.replace(/\\/g, '/').replace(/^\/+/, '').replace(/#/g, '%23').replace(/\?/g, '%3F')}`
  const thumbInFlight = new Map<string, Promise<string>>()
  const getOrCreateWallpaperThumb = async (filePath: string, kind: 'image' | 'video'): Promise<string> => {
    if (!filePath || !existsSync(filePath)) return ''
    let sig = filePath
    try {
      const st = statSync(filePath)
      sig = `${filePath}|${Math.round(st.mtimeMs)}|${st.size}`
    } catch { /* ignore */ }
    const hash = createHash('sha1').update(sig).digest('hex').slice(0, 16)
    const outPath = join(thumbsDir, `${hash}.jpg`)
    if (existsSync(outPath)) return toFileUrl(outPath)

    const existing = thumbInFlight.get(hash)
    if (existing) return existing

    const job = (async () => {
      try {
        mkdirSync(thumbsDir, { recursive: true })
        const TW = 320
        const TH = 180
        let img = (kind === 'video' && !/\.gif$/i.test(filePath))
          ? await nativeImage.createThumbnailFromPath(filePath, { width: TW, height: TH })
          : nativeImage.createFromPath(filePath)
        if (!img || img.isEmpty()) return ''
        const sz = img.getSize()
        if (sz.width <= 0 || sz.height <= 0) return ''
        // Resize with cover aspect ratio to a tiny 320x180 JPEG
        const scale = Math.max(TW / sz.width, TH / sz.height)
        const sw = Math.max(TW, Math.round(sz.width * scale))
        const sh = Math.max(TH, Math.round(sz.height * scale))
        img = img.resize({ width: sw, height: sh, quality: 'good' })
        const cx = Math.max(0, Math.floor((sw - TW) / 2))
        const cy = Math.max(0, Math.floor((sh - TH) / 2))
        const cropped = img.crop({
          x: cx,
          y: cy,
          width: Math.min(TW, sw - cx),
          height: Math.min(TH, sh - cy),
        })
        const jpeg = cropped.toJPEG(78)
        if (!jpeg || jpeg.length === 0) return ''
        writeFileSync(outPath, jpeg)
        return toFileUrl(outPath)
      } catch {
        return ''
      } finally {
        thumbInFlight.delete(hash)
      }
    })()

    thumbInFlight.set(hash, job)
    return job
  }

  ipcMain.handle('wallpaper:getState',  () => wm.getWallpaperState())
  ipcMain.handle('wallpaper:getStatus', () => wm.getWallpaperStatus())
  ipcMain.handle('wallpaper:thumb', (_e, payload: { path: string; type: 'image' | 'video' }) => {
    if (!payload?.path) return ''
    return getOrCreateWallpaperThumb(payload.path, payload.type === 'video' ? 'video' : 'image')
  })
  ipcMain.handle('wallpaper:pick', async (_e, kind: 'image' | 'video') => {
    const filters = kind === 'video'
      ? [{ name: 'Live Wallpapers', extensions: ['mp4', 'webm', 'mov', 'mkv', 'gif'] }]
      : [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp'] }]
    const res = await dialog.showOpenDialog({
      properties: ['openFile'],
      filters,
    })
    if (res.canceled || res.filePaths.length === 0) return null
    const filePath = res.filePaths[0]
    void getOrCreateWallpaperThumb(filePath, kind)
    return {
      path: filePath,
      name: basename(filePath),
      type: kind,
    }
  })
  ipcMain.handle('wallpaper:apply', async (_e, payload: { mode: 'system' | 'image' | 'video'; path?: string }) => {
    const current = config.get('wallpaper')
    if (payload.mode === 'system') {
      config.patch({ wallpaper: { ...current, mode: 'system', path: '' } })
      wm.destroyWallpaperWindow()
      return { ok: true, mode: 'system' }
    }
    const targetPath = payload.path ?? current.path
    if (!targetPath) return { ok: false, error: 'No file selected' }
    if (payload.mode === 'image') {
      wm.destroyWallpaperWindow()
      const ok = await native.setStaticWallpaper(targetPath)
      config.patch({ wallpaper: { ...current, mode: 'image', path: targetPath } })
      return { ok, mode: 'image' }
    }
    config.patch({ wallpaper: { ...current, mode: 'video', path: targetPath } })
    await wm.syncWallpaper()
    return { ok: true, mode: 'video' }
  })
  ipcMain.handle('wallpaper:sync', async () => {
    await wm.syncWallpaper()
    return wm.getWallpaperStatus()
  })

  // ─── Screen Recorder (Phase R1 state + sources + storage) ──────────────────
  const getRecorderOutDir = () => {
    const custom = config.get('recording')?.outputDir?.trim()
    const dir = custom || join(app.getPath('videos'), 'VizionDeck Recordings')
    try { if (!existsSync(dir)) mkdirSync(dir, { recursive: true }) } catch { /* ignore */ }
    return dir
  }
  let recState: { recording: boolean; countdown: number; paused: boolean; startedAt: number; elapsedSec: number; source: string } = {
    recording: false,
    countdown: 0,
    paused: false,
    startedAt: 0,
    elapsedSec: 0,
    source: 'screen',
  }
  let recTicker: ReturnType<typeof setInterval> | null = null
  let recCountdownTimer: ReturnType<typeof setInterval> | null = null
  const emitRecState = () => {
    const island = wm.get('island')
    if (island && !island.isDestroyed()) {
      island.webContents.send('recorder:state', recState)
    }
  }
  ipcMain.handle('recorder:getState', () => recState)
  ipcMain.handle('recorder:getSources', async () => {
    const apps = await native.getRunningApps().catch(() => [])
    return {
      screens: [{ id: 'screen:primary', name: 'Entire Screen' }],
      windows: (Array.isArray(apps) ? apps : []).map((a) => ({
        id: `win:${a.hwnd}`,
        hwnd: a.hwnd,
        name: a.title || a.exe,
        icon: a.icon,
      })),
    }
  })
  const beginActualRecording = async (src: string) => {
    const cfg = config.get('recording')
    const res = await native.startRecording({
      outDir: getRecorderOutDir(),
      source: src,
      fps: cfg?.fps ?? 60,
      quality: cfg?.quality ?? '1080p',
      micEnabled: cfg?.micEnabled ?? true,
      sysAudioEnabled: cfg?.systemAudioEnabled ?? true,
    })
    if (!res.ok) {
      recState = { recording: false, countdown: 0, paused: false, startedAt: 0, elapsedSec: 0, source: 'screen:primary' }
      emitRecState()
      return
    }
    recState = {
      recording: true,
      countdown: 0,
      paused: false,
      startedAt: Date.now(),
      elapsedSec: 0,
      source: src,
    }
    if (recTicker) clearInterval(recTicker)
    recTicker = setInterval(() => {
      if (recState.recording && !recState.paused) {
        recState = { ...recState, elapsedSec: recState.elapsedSec + 1 }
        emitRecState()
      }
    }, 1000)
    emitRecState()
  }

  const startRecordingSession = async (source?: string) => {
    if (recState.recording || recState.countdown > 0) return recState
    const src = source || 'screen:primary'
    if (recCountdownTimer) { clearInterval(recCountdownTimer); recCountdownTimer = null }
    recState = {
      recording: false,
      countdown: 3,
      paused: false,
      startedAt: 0,
      elapsedSec: 0,
      source: src,
    }
    emitRecState()
    recCountdownTimer = setInterval(() => {
      if (recState.countdown > 1) {
        recState = { ...recState, countdown: recState.countdown - 1 }
        emitRecState()
      } else {
        if (recCountdownTimer) { clearInterval(recCountdownTimer); recCountdownTimer = null }
        void beginActualRecording(src)
      }
    }, 1000)
    return recState
  }

  const stopRecordingSession = async () => {
    if (recCountdownTimer) { clearInterval(recCountdownTimer); recCountdownTimer = null }
    if (recTicker) { clearInterval(recTicker); recTicker = null }
    const wasRecording = recState.recording
    recState = { recording: false, countdown: 0, paused: false, startedAt: 0, elapsedSec: 0, source: 'screen:primary' }
    emitRecState()
    const res = wasRecording ? await native.stopRecording() : { ok: false }
    if (res.ok && res.videoPath) {
      const win = await wm.createRecorderWindow({ videoPath: res.videoPath, eventsPath: res.eventsPath })
      if (!win.isDestroyed()) {
        win.show()
        win.focus()
        win.moveTop()
      }
    }
    return { ...recState, result: res }
  }

  ipcMain.handle('recorder:openEditor', (_e, videoPath: string) => {
    if (!videoPath || !existsSync(videoPath)) return false
    const eventsPath = videoPath.replace(/\.(mp4|webm|gif)$/i, '.events.json')
    void wm.createRecorderWindow({
      videoPath,
      eventsPath: existsSync(eventsPath) ? eventsPath : undefined,
    })
    return true
  })

  ipcMain.handle('recorder:getProject', () => {
    const proj = wm.getActiveRecorderProject()
    if (!proj) return null
    let events: any = null
    let savedProject: any = null
    try {
      if (proj.eventsPath && existsSync(proj.eventsPath)) {
        events = JSON.parse(readFileSync(proj.eventsPath, 'utf8'))
      }
    } catch { /* ignore */ }
    try {
      const projPath = proj.videoPath.replace(/\.(mp4|webm|gif)$/i, '.project.json')
      if (existsSync(projPath)) {
        savedProject = JSON.parse(readFileSync(projPath, 'utf8'))
      }
    } catch { /* ignore */ }
    return { ...proj, events, savedProject }
  })

  ipcMain.handle('recorder:saveProject', (_e, projectJson: string) => {
    const proj = wm.getActiveRecorderProject()
    if (!proj) return false
    try {
      const projPath = proj.videoPath.replace(/\.(mp4|webm|gif)$/i, '.project.json')
      writeFileSync(projPath, projectJson, 'utf8')
      return true
    } catch {
      return false
    }
  })

  ipcMain.handle('recorder:showInFolder', (_e, filePath: string) => {
    if (filePath && existsSync(filePath)) shell.showItemInFolder(filePath)
  })

  ipcMain.handle('recorder:openFile', (_e, filePath: string) => {
    if (filePath && existsSync(filePath)) shell.openPath(filePath)
  })

  ipcMain.handle('recorder:exportMp4', async (_e, project: any) => {
    const proj = wm.getActiveRecorderProject()
    if (!proj) return { ok: false, error: 'No active project' }
    const win = wm.get('recorder') ?? undefined
    const defaultPath = proj.videoPath.replace(/\.(mp4|webm|gif)$/i, '_studio.mp4')
    const saveRes = await dialog.showSaveDialog(win as any, {
      title: 'Export Studio MP4',
      defaultPath,
      filters: [{ name: 'MP4 Video', extensions: ['mp4'] }],
    })
    if (saveRes.canceled || !saveRes.filePath) return { ok: false, canceled: true }

    const off = native.onExportProgress((pct) => {
      const recWin = wm.get('recorder')
      if (recWin && !recWin.isDestroyed()) {
        recWin.webContents.send('recorder:exportProgress', pct)
      }
    })
    try {
      const res = await native.exportRecordingMp4({
        videoPath: proj.videoPath,
        eventsPath: proj.eventsPath,
        outPath: saveRes.filePath,
        project,
      })
      return res
    } finally {
      off()
    }
  })

  ipcMain.handle('recorder:windowAction', (_e, action: 'minimize' | 'maximize' | 'close') => {
    const win = wm.get('recorder')
    if (!win || win.isDestroyed()) return
    if (action === 'minimize') win.minimize()
    else if (action === 'maximize') {
      if (win.isMaximized()) win.unmaximize()
      else win.maximize()
    } else if (action === 'close') {
      win.close()
    }
  })

  ipcMain.handle('recorder:start', (_e, payload?: { source?: string }) =>
    startRecordingSession(payload?.source)
  )
  ipcMain.handle('recorder:pause', async () => {
    if (!recState.recording) return recState
    const res = await native.pauseRecording()
    if (res.ok) {
      recState = { ...recState, paused: Boolean(res.paused) }
      emitRecState()
    }
    return recState
  })
  ipcMain.handle('recorder:stop', () => stopRecordingSession())

  try {
    const recCfg = config.get('recording')
    if (recCfg?.enabled !== false) {
      const accel = (recCfg?.hotkey || 'Ctrl+Shift+F9').replace(/Ctrl/gi, 'CommandOrControl')
      globalShortcut.register(accel, () => {
        if (recState.recording) {
          void stopRecordingSession()
        } else {
          void startRecordingSession('screen:primary')
        }
      })
    }
  } catch { /* ignore hotkey registration failure */ }
  ipcMain.handle('recorder:pickDir', async () => {
    const parent = wm.get('settings') ?? undefined
    const res = await dialog.showOpenDialog(parent as any, {
      title: 'Choose Recordings Folder',
      defaultPath: getRecorderOutDir(),
      properties: ['openDirectory', 'createDirectory'],
    })
    if (res.canceled || !res.filePaths[0]) return null
    const dir = res.filePaths[0]
    const cur = config.get('recording')
    config.patch({ recording: { ...cur, outputDir: dir } })
    return dir
  })
  ipcMain.handle('recorder:openFolder', () => {
    shell.openPath(getRecorderOutDir())
  })
  ipcMain.handle('recorder:list', () => {
    const dir = getRecorderOutDir()
    try {
      return readdirSync(dir)
        .filter((f) => /\.(mp4|gif|webm)$/i.test(f))
        .map((f) => {
          const full = join(dir, f)
          const st = statSync(full)
          return { name: f, path: full, size: st.size, mtimeMs: st.mtimeMs }
        })
        .sort((a, b) => b.mtimeMs - a.mtimeMs)
        .slice(0, 20)
    } catch {
      return []
    }
  })
  ipcMain.handle('recorder:deleteFile', (_e, filePath: string) => {
    try {
      if (filePath && existsSync(filePath)) unlinkSync(filePath)
      return true
    } catch {
      return false
    }
  })

  // ─── Start background push loops ───────────────────────────────────────────
  startMediaPolling(wm)
  startAppsPolling(wm)
  // Watch Windows notifications and forward them to the Notch
  native.watchNotifications((notif) => {
    const island = wm.get('island')
    if (island && !island.isDestroyed()) {
      island.webContents.send('notification:new', notif)
    }
  })
  // Watch clipboard (text + screenshots/images) so copied items appear in Notch Clipboard tab
  let lastClipSig = ''
  let lastRawImgSig = ''
  setInterval(() => {
    const island = wm.get('island')
    if (!island || island.isDestroyed()) return
    const img = clipboard.readImage()
    if (!img.isEmpty()) {
      const sz = img.getSize()
      const bmp = img.getBitmap()
      const len = bmp.length
      let sample = 0
      const step = Math.max(1, Math.floor(len / 16))
      for (let i = 0; i < len; i += step) {
        sample = ((sample << 5) - sample + bmp[i]) | 0
      }
      const rawSig = `${sz.width}x${sz.height}:${len}:${sample}`
      if (rawSig === lastRawImgSig) return
      lastRawImgSig = rawSig
      const small = sz.width > 640 ? img.resize({ width: 640 }) : img
      const dataUrl = small.toDataURL()
      const sig = `img:${sz.width}x${sz.height}:${dataUrl.slice(0, 80)}:${dataUrl.length}`
      if (sig !== lastClipSig) {
        lastClipSig = sig
        island.webContents.send('clipboard:changed', { type: 'image', dataUrl, width: sz.width, height: sz.height })
      }
      return
    }
    lastRawImgSig = ''
    const fileItem = readCopiedFile()
    if (fileItem) {
      const sig = `file:${fileItem.filePath}`
      if (sig !== lastClipSig) {
        lastClipSig = sig
        island.webContents.send('clipboard:changed', fileItem)
      }
      return
    }
    const txt = clipboard.readText()
    if (txt && txt.trim()) {
      const sig = `txt:${txt}`
      if (sig !== lastClipSig) {
        lastClipSig = sig
        island.webContents.send('clipboard:changed', { type: 'text', text: txt })
      }
    }
  }, 1200)
  // Warm up Launchpad installed apps cache in background
  setTimeout(() => { native.getInstalledApps().catch(() => {}) }, 3000)
}

// ─── Media watcher (persistent PS worker — zero periodic spawns) ─────────────
function startMediaPolling(wm: WindowManager): void {
  stopMediaWatcher?.()
  stopBtGuardWatcher?.()
  let lastTitle   = ''
  let lastPlaying = false
  let lastEpoch   = mediaEpoch

  const pushMedia = (media: Awaited<ReturnType<typeof native.getCurrentMedia>>) => {
    const island = wm.get('island')
    if (!island || island.isDestroyed()) return
    island.webContents.send('media:push', media)
    const title   = media?.title ?? ''
    const playing = media?.isPlaying ?? false
    if (title !== lastTitle || playing !== lastPlaying) {
      lastTitle   = title
      lastPlaying = playing
      island.webContents.send('media:changed', media)
    }
  }

  stopMediaWatcher = native.watchMedia((media) => {
    try {
      // If user clicked a media control mid-tick, skip the first stale snapshot from that epoch
      if (lastEpoch !== mediaEpoch) {
        lastEpoch = mediaEpoch
        return
      }
      pushMedia(media)
    } catch { /* ignore */ }
  })

  // Auto-pause playing music whenever Windows Bluetooth toggles on/off or audio output changes
  stopBtGuardWatcher = native.watchBluetoothTransition(() => {
    const myEpoch = ++mediaEpoch
    setTimeout(async () => {
      if (myEpoch !== mediaEpoch) return
      try {
        const media = await native.getCurrentMedia()
        if (myEpoch !== mediaEpoch) return
        pushMedia(media)
      } catch { /* ignore */ }
    }, 350)
  })
}

// ─── App list watcher (persistent PS worker — emits only on window change) ───
function startAppsPolling(wm: WindowManager): void {
  stopAppsWatcher?.()

  stopAppsWatcher = native.watchRunningApps((apps) => {
    try {
      const taskbar = wm.get('taskbar')
      if (!taskbar || taskbar.isDestroyed()) return
      taskbar.webContents.send('taskbar:apps:update', apps)
    } catch { /* ignore */ }
  })
}
