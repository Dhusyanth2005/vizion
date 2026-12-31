import { BrowserWindow, screen } from 'electron'
import { join } from 'path'
import { is } from '@electron-toolkit/utils'
import { native } from './nativeBridge'
import { captureScreenBackdropForWindow, clearLastScreenBackdrop, sendBackdropToWindow } from './backdrop'
import type { ConfigManager } from './configManager'

export interface WindowRefs {
  taskbar: BrowserWindow | null
  island: BrowserWindow | null
  controls: BrowserWindow | null
  settings: BrowserWindow | null
  launchpad: BrowserWindow | null
  focus: BrowserWindow | null
  wallpaper: BrowserWindow | null
  widgets: BrowserWindow | null
  recorder: BrowserWindow | null
}

export class WindowManager {
  private windows: WindowRefs = {
    taskbar: null,
    island: null,
    controls: null,
    settings: null,
    launchpad: null,
    focus: null,
    wallpaper: null,
    widgets: null,
    recorder: null
  }
  private _activeRecorderProject: { videoPath: string; eventsPath?: string } | null = null

  private _taskbarAutoHideTimer: ReturnType<typeof setTimeout> | null = null
  private _taskbarHideTimeout: ReturnType<typeof setTimeout> | null = null
  private _taskbarBackdropTimer: ReturnType<typeof setTimeout> | null = null
  private _taskbarBackdropSeq = 0
  private _taskbarVisible = false
  private _taskbarHasBackdrop = false
  private _taskbarHeight = 64
  private _taskbarPillW = 0
  private _islandAutoHideTimer: ReturnType<typeof setTimeout> | null = null
  private _islandBackdropTimer: ReturnType<typeof setTimeout> | null = null
  private _islandBackdropSeq = 0
  private _stopFgWatch: (() => void) | null = null
  private _stopFgHwndWatch: (() => void) | null = null
  private _onDesktop = false
  private _screenLocked = false
  private _widgetsBackdropTimer: ReturnType<typeof setTimeout> | null = null
  private _widgetsBackdropSeq = 0
  private _glassBackdropTimer: ReturnType<typeof setTimeout> | null = null
  private _taskbarDesktopReadyAt = 0
  private _islandDesktopReadyAt = 0
  private _islandVisible = false
  private _islandW = 220
  private _islandH = 36
  private _launchpadVisible = false
  private _launchpadLastBlurAt = 0
  private _launchpadOpenedAt = 0
  private _launchpadCardW = 0
  private _launchpadCardH = 0
  private _launchpadRefreshTimer: ReturnType<typeof setTimeout> | null = null
  private _launchpadDestroyTimer: ReturnType<typeof setTimeout> | null = null
  private _controlsDestroyTimer: ReturnType<typeof setTimeout> | null = null
  private _wpPaused = false
  private _wpPauseReason = ''
  private _wpNativePath = ''
  private _stopWpPauseWatch: (() => void) | null = null

  constructor(private config: ConfigManager) {}

  async createAllWindows(): Promise<void> {
    await Promise.all([
      this.createTaskbarWindow(),
      this.createIslandWindow(),
      this.syncWidgetsWindow(),
    ])
  }

  async createTaskbarWindow(): Promise<BrowserWindow> {
    if (this.windows.taskbar && !this.windows.taskbar.isDestroyed()) {
      return this.windows.taskbar
    }
    const { width: screenWidth, height: screenHeight } = screen.getPrimaryDisplay().bounds
    const cfg = this.config.get('taskbar')
    const mode = cfg?.mode ?? 'floating'

    const taskbarHeight = cfg.height ?? 64
    const taskbarWidth  = cfg.width  ?? Math.round(screenWidth * 0.6)
    this._taskbarHeight = taskbarHeight

    const winW = mode === 'blurred' ? screenWidth : Math.max(taskbarWidth, Math.round(screenWidth * 0.92))
    const winH = 104
    const x = mode === 'blurred' ? 0 : Math.round((screenWidth - winW) / 2)
    const yShown = screenHeight - winH

    const win = new BrowserWindow({
      x,
      y: yShown,
      width:  winW,
      height: winH,
      transparent: true,
      backgroundColor: '#00000000',
      frame: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      resizable: false,
      hasShadow: false,
      show: false,
      webPreferences: {
        preload: join(__dirname, '../preload/taskbar.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        backgroundThrottling: false
      }
    })

    const autohide = cfg?.autohide ?? true
    win.setIgnoreMouseEvents(autohide)
    win.setOpacity(autohide ? 0 : 1)
    win.showInactive()
    win.setAlwaysOnTop(true, 'screen-saver')
    win.setVisibleOnAllWorkspaces(true)

    win.removeMenu()

    if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
      win.loadURL(`${process.env['ELECTRON_RENDERER_URL']}/taskbar/index.html`)
    } else {
      win.loadFile(join(__dirname, '../renderer/taskbar/index.html'))
    }

    this.windows.taskbar = win
    if (!autohide) {
      this._taskbarVisible = true
    }
    win.webContents.on('did-finish-load', () => {
      if (!win.isDestroyed() && this._taskbarVisible) {
        win.webContents.send('taskbar:visibility', true)
        if (this.config.get('appearance')?.surface === 'glass') {
          this._refreshTaskbarBackdrop(250)
        }
      }
    })
    win.webContents.on('did-fail-load', (_e, code, desc) => {
      console.error('[Taskbar] did-fail-load:', code, desc)
    })
    win.webContents.on('render-process-gone', (_e, details) => {
      console.error('[Taskbar] render-process-gone:', details)
    })
    win.webContents.on('console-message', (_e, level, msg) => {
      if (level >= 2) console.error('[Taskbar console]', msg)
    })
    this._startAutoHide(win, screenWidth, screenHeight, taskbarWidth, taskbarHeight, x, yShown, screenHeight + 10)
    return win
  }

  private _canShowWidgets(): boolean {
    return this._onDesktop && !this._screenLocked && !this._launchpadVisible
  }

  private _keepSettingsAboveWidgets(): void {
    const settings = this.windows.settings
    if (settings && !settings.isDestroyed() && settings.isVisible() && !settings.isMinimized()) {
      settings.moveTop()
    }
  }

  private _refreshWidgetsBackdrop(delayMs = 0): void {
    const widgets = this.windows.widgets
    if (!widgets || widgets.isDestroyed() || this._screenLocked) return
    if (this._widgetsBackdropTimer) {
      clearTimeout(this._widgetsBackdropTimer)
      this._widgetsBackdropTimer = null
    }
    const seq = ++this._widgetsBackdropSeq
    const wasVisible = widgets.isVisible() && widgets.getOpacity() > 0
    clearLastScreenBackdrop()
    widgets.webContents.send('backdrop:wallpaper', null)

    const doCapture = () => {
      this._widgetsBackdropTimer = null
      if (seq !== this._widgetsBackdropSeq || widgets.isDestroyed() || !this._canShowWidgets()) return
      const needsHide = widgets.isVisible() && widgets.getOpacity() > 0
      if (needsHide) widgets.setOpacity(0)
      const captureNow = () => {
        if (seq !== this._widgetsBackdropSeq || widgets.isDestroyed() || !this._canShowWidgets()) return
        void captureScreenBackdropForWindow(widgets, 250).finally(() => {
          if (seq !== this._widgetsBackdropSeq || widgets.isDestroyed() || !this._canShowWidgets()) return
          if (wasVisible || needsHide || this._onDesktop) {
            widgets.setOpacity(1)
            widgets.setIgnoreMouseEvents(true, { forward: true })
            this._keepSettingsAboveWidgets()
          }
        })
      }
      if (needsHide) {
        this._widgetsBackdropTimer = setTimeout(() => {
          this._widgetsBackdropTimer = null
          captureNow()
        }, 90)
      } else {
        captureNow()
      }
    }

    if (delayMs <= 0) {
      doCapture()
    } else {
      const waitBeforeHide = Math.max(0, delayMs - 90)
      if (waitBeforeHide === 0) {
        doCapture()
      } else {
        this._widgetsBackdropTimer = setTimeout(doCapture, waitBeforeHide)
      }
    }
  }

  setScreenLocked(locked: boolean): void {
    this._screenLocked = locked
    clearLastScreenBackdrop()
    if (locked) {
      if (this._islandBackdropTimer) { clearTimeout(this._islandBackdropTimer); this._islandBackdropTimer = null }
      if (this._taskbarBackdropTimer) { clearTimeout(this._taskbarBackdropTimer); this._taskbarBackdropTimer = null }
      if (this._widgetsBackdropTimer) { clearTimeout(this._widgetsBackdropTimer); this._widgetsBackdropTimer = null }
      if (this._glassBackdropTimer) { clearTimeout(this._glassBackdropTimer); this._glassBackdropTimer = null }
      ++this._islandBackdropSeq
      ++this._taskbarBackdropSeq
      ++this._widgetsBackdropSeq
      this._taskbarHasBackdrop = false
      for (const key of ['island', 'taskbar', 'widgets'] as const) {
        const w = this.windows[key]
        if (w && !w.isDestroyed()) w.webContents.send('backdrop:wallpaper', null)
      }
    } else if (this.config.get('appearance')?.surface === 'glass') {
      // Wait for Windows unlock fade & live wallpaper to paint before recapturing
      this.refreshGlassBackdrops(750)
    }
  }

  private _refreshIslandBackdrop(delayMs = 0): void {
    const island = this.windows.island
    if (!island || island.isDestroyed() || this._screenLocked) return
    if (this._islandBackdropTimer) {
      clearTimeout(this._islandBackdropTimer)
      this._islandBackdropTimer = null
    }
    const seq = ++this._islandBackdropSeq
    const hadOpacity = island.getOpacity() > 0
    clearLastScreenBackdrop()
    island.webContents.send('backdrop:wallpaper', null)

    const doCaptureAfterHide = () => {
      this._islandBackdropTimer = null
      if (seq !== this._islandBackdropSeq || island.isDestroyed()) return
      const needsDwmFlush = island.getOpacity() > 0
      if (needsDwmFlush) {
        island.setOpacity(0)
      }
      const captureNow = () => {
        if (seq !== this._islandBackdropSeq || island.isDestroyed()) return
        void captureScreenBackdropForWindow(island, 250).finally(() => {
          if (seq !== this._islandBackdropSeq || island.isDestroyed()) return
          if (this._islandVisible) {
            island.setOpacity(1)
            island.webContents.send('island:visibility', true)
          }
        })
      }
      // Wait for DWM frames after setOpacity(0) so desktopCapturer never photographs the notch itself.
      if (needsDwmFlush || hadOpacity) {
        this._islandBackdropTimer = setTimeout(() => {
          this._islandBackdropTimer = null
          captureNow()
        }, 90)
      } else {
        captureNow()
      }
    }

    if (delayMs <= 0) {
      doCaptureAfterHide()
    } else {
      const waitBeforeHide = Math.max(0, delayMs - 90)
      if (waitBeforeHide === 0) {
        doCaptureAfterHide()
      } else {
        this._islandBackdropTimer = setTimeout(doCaptureAfterHide, waitBeforeHide)
      }
    }
  }

  private _refreshTaskbarBackdrop(delayMs = 0): void {
    const tb = this.windows.taskbar
    if (!tb || tb.isDestroyed() || this._screenLocked) return
    const isGlass =
      this.config.get('appearance')?.surface === 'glass' &&
      this.config.get('taskbar')?.mode !== 'blurred'
    if (!isGlass) {
      if (this._taskbarVisible) {
        tb.setOpacity(1)
        tb.setAlwaysOnTop(true, 'screen-saver')
        tb.moveTop()
        tb.webContents.send('taskbar:visibility', true)
      }
      return
    }
    if (this._taskbarBackdropTimer) {
      clearTimeout(this._taskbarBackdropTimer)
      this._taskbarBackdropTimer = null
    }
    const seq = ++this._taskbarBackdropSeq
    const hadOpacity = tb.getOpacity() > 0
    this._taskbarHasBackdrop = false
    clearLastScreenBackdrop()
    tb.webContents.send('backdrop:wallpaper', null)

    const doCaptureAfterHide = () => {
      this._taskbarBackdropTimer = null
      if (seq !== this._taskbarBackdropSeq || tb.isDestroyed() || !this._taskbarVisible) return
      const needsDwmFlush = tb.getOpacity() > 0
      if (needsDwmFlush) {
        tb.setOpacity(0)
      }
      const captureNow = () => {
        if (seq !== this._taskbarBackdropSeq || tb.isDestroyed() || !this._taskbarVisible) return
        void captureScreenBackdropForWindow(tb, 120).finally(() => {
          if (seq !== this._taskbarBackdropSeq || tb.isDestroyed() || !this._taskbarVisible) return
          this._taskbarHasBackdrop = true
          tb.setOpacity(1)
          tb.setAlwaysOnTop(true, 'screen-saver')
          tb.moveTop()
          tb.webContents.send('taskbar:visibility', true)
        })
      }
      if (needsDwmFlush) {
        this._taskbarBackdropTimer = setTimeout(() => {
          this._taskbarBackdropTimer = null
          captureNow()
        }, 140)
      } else {
        captureNow()
      }
    }

    if (delayMs <= 0) {
      doCaptureAfterHide()
    } else {
      const waitBeforeHide = Math.max(0, delayMs - 90)
      if (waitBeforeHide === 0) {
        doCaptureAfterHide()
      } else {
        this._taskbarBackdropTimer = setTimeout(doCaptureAfterHide, waitBeforeHide)
      }
    }
  }

  syncTaskbarConfig(): void {
    const win = this.windows.taskbar
    if (!win || win.isDestroyed()) return
    const { width: screenWidth, height: screenHeight } = screen.getPrimaryDisplay().bounds
    const cfg = this.config.get('taskbar')
    const mode = cfg?.mode ?? 'floating'
    const autohide = cfg?.autohide ?? true
    const taskbarWidth = cfg?.width ?? Math.round(screenWidth * 0.6)
    const winW = mode === 'blurred' ? screenWidth : Math.max(taskbarWidth, Math.round(screenWidth * 0.92))
    const winH = 104
    const x = mode === 'blurred' ? 0 : Math.round((screenWidth - winW) / 2)
    const y = screenHeight - winH
    const cur = win.getBounds()
    if (cur.x !== x || cur.y !== y || cur.width !== winW || cur.height !== winH) {
      win.setBounds({ x, y, width: winW, height: winH })
      win.setPosition(x, y)
    }
    if (!autohide) {
      if (this._taskbarHideTimeout) {
        clearTimeout(this._taskbarHideTimeout)
        this._taskbarHideTimeout = null
      }
      this._taskbarVisible = true
      if (!win.isVisible()) win.showInactive()
      win.setOpacity(1)
      win.webContents.send('taskbar:visibility', true)
    }
  }

  private _startAutoHide(
    win: BrowserWindow,
    screenW: number,
    screenH: number,
    barW: number,
    _barH: number,
    _xPos: number,
    _yShown: number,
    _yHidden: number
  ): void {
    if (this._taskbarAutoHideTimer) clearTimeout(this._taskbarAutoHideTimer)

    // Tight vertical tolerance & short debounce so hide feels instant
    const TOP_TOLERANCE = 10   // px above the bar top edge
    const HIDE_DEBOUNCE = 200  // ms cursor must be outside before hiding
    let outsideSince = 0       // timestamp when cursor first left bar zone
    let wasOverBar = false
    let lastIgnoreMouse: boolean | null = null
    let lastForwardMouse: boolean | null = null
    const setIgnore = (ignore: boolean) => {
      const forward = ignore && this._islandVisible
      if (ignore !== lastIgnoreMouse || forward !== lastForwardMouse) {
        lastIgnoreMouse = ignore
        lastForwardMouse = forward
        win.setIgnoreMouseEvents(ignore, forward ? { forward: true } : undefined)
      }
    }

    const tick = () => {
      if (win.isDestroyed()) {
        this._taskbarAutoHideTimer = null
        return
      }

      const cfg = this.config.get('taskbar')
      const autohide = cfg?.autohide ?? true
      const mode = cfg?.mode ?? 'floating'
      const { x: cx, y: cy } = screen.getCursorScreenPoint()
      const { x: monX, width: monW, height: monH } = screen.getPrimaryDisplay().bounds
      const effectiveW = mode === 'blurred'
        ? monW
        : Math.max(barW, this._taskbarPillW || Math.round(monW * 0.72))
      const pillLeft = mode === 'blurred' ? monX : monX + Math.round((monW - effectiveW) / 2) - 40
      const pillRight = mode === 'blurred' ? monX + monW : pillLeft + effectiveW + 80
      const pillTop = mode === 'floating' ? monH - 76 : monH - 68

      // Trigger open: cursor touches the last 6 px of screen bottom (handles DPI scaling rounding)
      const { y: monY } = screen.getPrimaryDisplay().bounds
      const atBottomEdge = cy >= monY + monH - 6

      // Keep open: cursor is over (or within TOP_TOLERANCE above) the visible or fading bar
      const isStillVisible = this._taskbarVisible || this._taskbarHideTimeout !== null
      const overShownBar =
        isStillVisible &&
        cy >= monY + pillTop - TOP_TOLERANCE &&
        cx >= pillLeft && cx <= pillRight

      if (wasOverBar && !overShownBar) {
        win.webContents.send('taskbar:cursor-outside')
      }
      wasOverBar = overShownBar

      const launchpadLook = this.config.get('launchpad')?.look ?? 'classic'
      const appsLaunchpadOpen = this._launchpadVisible && launchpadLook === 'applications'
      if (this._launchpadVisible && !appsLaunchpadOpen) {
        outsideSince = 0
        if (this._taskbarHideTimeout) {
          clearTimeout(this._taskbarHideTimeout)
          this._taskbarHideTimeout = null
        }
        if (this._taskbarVisible) {
          this._taskbarVisible = false
          win.setOpacity(0)
          win.webContents.send('taskbar:visibility', false)
          win.webContents.send('backdrop:wallpaper', null)
        }
        setIgnore(true)
        this._taskbarAutoHideTimer = setTimeout(tick, 45)
        return
      }

      if (!autohide) {
        outsideSince = 0
        if (!this._taskbarVisible) {
          this._taskbarVisible = true
          if (!win.isVisible()) win.showInactive()
          win.setOpacity(1)
          win.webContents.send('taskbar:visibility', true)
        }
        setIgnore(!overShownBar)
        this._taskbarAutoHideTimer = setTimeout(tick, overShownBar || atBottomEdge ? 16 : 45)
        return
      }

      const desktopReady = this._onDesktop && Date.now() >= this._taskbarDesktopReadyAt
      const shouldBeVisible = desktopReady || atBottomEdge || overShownBar

      if (shouldBeVisible) {
        outsideSince = 0  // reset debounce counter
        if (!this._taskbarVisible) {
          this._taskbarVisible = true
          if (this._taskbarHideTimeout) {
            clearTimeout(this._taskbarHideTimeout)
            this._taskbarHideTimeout = null
          }
          if (!win.isVisible()) win.showInactive()
          setIgnore(!(overShownBar || atBottomEdge))
          const isGlass =
            this.config.get('appearance')?.surface === 'glass' &&
            this.config.get('taskbar')?.mode !== 'blurred'
          if (!isGlass || this._taskbarHasBackdrop) {
            win.setOpacity(1)
            win.setAlwaysOnTop(true, 'screen-saver')
            win.moveTop()
            win.webContents.send('taskbar:visibility', true)
          } else {
            this._refreshTaskbarBackdrop(0)
          }
        } else {
          setIgnore(!(overShownBar || atBottomEdge))
        }
      } else {
        // Start debounce timer on first miss
        if (outsideSince === 0) outsideSince = Date.now()

        if (this._taskbarVisible && Date.now() - outsideSince >= HIDE_DEBOUNCE) {
          this._taskbarVisible = false
          outsideSince = 0
          setIgnore(true)
          win.webContents.send('taskbar:visibility', false)
          this._taskbarHideTimeout = setTimeout(() => {
            this._taskbarHideTimeout = null
            if (!this._taskbarVisible && !win.isDestroyed()) {
              win.setOpacity(0)
            }
          }, 230)
        }
      }
      this._taskbarAutoHideTimer = setTimeout(tick, (this._taskbarVisible || atBottomEdge || overShownBar) ? 16 : 110)
    }
    this._taskbarAutoHideTimer = setTimeout(tick, 45)
  }

  async createIslandWindow(): Promise<BrowserWindow> {
    const { width: screenWidth } = screen.getPrimaryDisplay().bounds
    const cfg = this.config.get('island')
    const notchMode = this.config.get('notch')?.mode ?? 'island'

    const islandWidth  = cfg.width  ?? 220
    const islandHeight = cfg.height ?? 36
    // Keep the transparent BrowserWindow permanently at expanded size so
    // expand/collapse animations run purely on the GPU with zero DWM resize lag.
    const winW = 540
    const winH = 276
    const x = Math.round((screenWidth - winW) / 2)

    const win = new BrowserWindow({
      x,
      y: notchMode === 'notch' ? 0 : 8,
      width:  winW,
      height: winH,
      transparent: true,
      backgroundColor: '#00000000',
      frame: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      resizable: false,
      hasShadow: false,
      webPreferences: {
        preload: join(__dirname, '../preload/island.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false
      }
    })

    win.setIgnoreMouseEvents(false)
    win.setAlwaysOnTop(true, 'screen-saver')
    win.setVisibleOnAllWorkspaces(true)

    win.removeMenu()

    if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
      win.loadURL(`${process.env['ELECTRON_RENDERER_URL']}/island/index.html`)
    } else {
      win.loadFile(join(__dirname, '../renderer/island/index.html'))
    }

    this.windows.island = win
    this.syncIslandPosition()
    // In Glass mode, trigger a proper hidden-window capture AFTER React mounts
    win.webContents.on('did-finish-load', () => {
      if (!win.isDestroyed()) {
        win.webContents.send('island:visibility', this._islandVisible)
      }
      if (this.config.get('appearance')?.surface === 'glass') {
        this._refreshIslandBackdrop(250)
      } else {
        // Re-sync visibility after React mounts its onVisibilityChange listener
        // (Glass mode already does this inside _refreshIslandBackdrop's finally).
        setTimeout(() => {
          if (!win.isDestroyed()) {
            win.webContents.send('island:visibility', this._islandVisible)
          }
        }, 250)
      }
      if (this._onDesktop) {
        void sendBackdropToWindow(win)
      }
    })
    this._islandW = islandWidth
    this._islandH = islandHeight
    win.setOpacity(0)
    this._startIslandAutoHide(win)

    win.on('blur', () => {
      if (this._islandH > 50) {
        win.webContents.send('island:cursor-outside')
      }
    })
    win.on('closed', () => {
      if (this._islandAutoHideTimer) { clearTimeout(this._islandAutoHideTimer); this._islandAutoHideTimer = null }
      if (this._stopFgWatch) { this._stopFgWatch(); this._stopFgWatch = null }
      if (this._stopFgHwndWatch) { this._stopFgHwndWatch(); this._stopFgHwndWatch = null }
    })

    return win
  }

  private _startIslandAutoHide(win: BrowserWindow): void {
    if (this._islandAutoHideTimer) clearTimeout(this._islandAutoHideTimer)
    if (this._stopFgWatch) this._stopFgWatch()
    if (this._stopFgHwndWatch) this._stopFgHwndWatch()

    this._stopFgWatch = native.watchForegroundDesktop((onDesktop) => {
      const prev = this._onDesktop
      const effectiveOnDesktop = onDesktop
      this._onDesktop = effectiveOnDesktop
      if (
        prev !== effectiveOnDesktop &&
        this._launchpadVisible &&
        (this.config.get('launchpad')?.look ?? 'classic') === 'applications' &&
        Date.now() - this._launchpadOpenedAt > 350
      ) {
        if (this._launchpadRefreshTimer) {
          clearTimeout(this._launchpadRefreshTimer)
          this._launchpadRefreshTimer = null
        }
        this.closeLaunchpad()
      }
      if (prev && !effectiveOnDesktop) {
        clearLastScreenBackdrop()
        this._taskbarHasBackdrop = false
        if (!win.isDestroyed()) win.webContents.send('backdrop:wallpaper', null)
        const tb = this.windows.taskbar
        if (tb && !tb.isDestroyed()) {
          if (this._taskbarVisible) {
            this._refreshTaskbarBackdrop(220)
          } else {
            tb.webContents.send('backdrop:wallpaper', null)
          }
        }
        const wg = this.windows.widgets
        if (wg && !wg.isDestroyed()) {
          if (this._widgetsBackdropTimer) {
            clearTimeout(this._widgetsBackdropTimer)
            this._widgetsBackdropTimer = null
          }
          ++this._widgetsBackdropSeq
          wg.setOpacity(0)
          wg.setIgnoreMouseEvents(true)
          wg.webContents.send('backdrop:wallpaper', null)
        }
      }
      // Wait for Windows minimize / close / Win+D animation to finish before capturing Desktop
      if (!prev && effectiveOnDesktop) {
        clearLastScreenBackdrop()
        this._taskbarHasBackdrop = false
        if (!this._taskbarVisible) {
          this._taskbarDesktopReadyAt = Date.now() + 260
          const tb = this.windows.taskbar
          if (tb && !tb.isDestroyed()) tb.webContents.send('backdrop:wallpaper', null)
        } else {
          this._refreshTaskbarBackdrop(260)
        }
        if (!win.isDestroyed() && this.config.get('appearance')?.surface === 'glass') {
          this._islandDesktopReadyAt = Date.now() + 340
          this._refreshIslandBackdrop(340)
          this._refreshWidgetsBackdrop(360)
        } else {
          const wg = this.windows.widgets
          if (wg && !wg.isDestroyed()) {
            const seq = ++this._widgetsBackdropSeq
            setTimeout(() => {
              if (seq === this._widgetsBackdropSeq && !wg.isDestroyed() && this._canShowWidgets()) {
                wg.setOpacity(1)
                wg.setIgnoreMouseEvents(true, { forward: true })
                this._keepSettingsAboveWidgets()
              }
            }, 340)
          }
        }
      }
    })

    this._stopFgHwndWatch = native.watchForegroundHwnd(() => {
      clearLastScreenBackdrop()
      if (!win.isDestroyed() && this.config.get('appearance')?.surface === 'glass') {
        if (this._islandVisible) {
          // Active window changed or closed: wait for Windows close/minimize/Alt+Tab
          // animation to finish so we never capture a ghost edge of the previous app.
          this._refreshIslandBackdrop(340)
        } else {
          if (this._islandBackdropTimer) {
            clearTimeout(this._islandBackdropTimer)
            this._islandBackdropTimer = null
          }
          ++this._islandBackdropSeq
          win.webContents.send('backdrop:wallpaper', null)
        }
      }
      const tb = this.windows.taskbar
      this._taskbarHasBackdrop = false
      if (tb && !tb.isDestroyed() && this._taskbarVisible && Date.now() >= this._taskbarDesktopReadyAt) {
        this._refreshTaskbarBackdrop(140)
      } else if (tb && !tb.isDestroyed() && !this._taskbarVisible) {
        tb.webContents.send('backdrop:wallpaper', null)
      }
      if (
        this._launchpadVisible &&
        (this.config.get('launchpad')?.look ?? 'classic') === 'applications' &&
        Date.now() - this._launchpadOpenedAt > 350
      ) {
        if (this._launchpadRefreshTimer) {
          clearTimeout(this._launchpadRefreshTimer)
          this._launchpadRefreshTimer = null
        }
        this.closeLaunchpad()
      }
    })

    let outsideSince = 0
    let expandedOutsideSince = 0
    let lastCollapseSentAt = 0
    let lastIgnoreMouse: boolean | null = null
    let lastForwardMouse: boolean | null = null
    const setIgnore = (ignore: boolean) => {
      const forward = ignore && this._islandVisible
      if (ignore !== lastIgnoreMouse || forward !== lastForwardMouse) {
        lastIgnoreMouse = ignore
        lastForwardMouse = forward
        win.setIgnoreMouseEvents(ignore, forward ? { forward: true } : undefined)
      }
    }

    const tick = () => {
      if (win.isDestroyed()) {
        this._islandAutoHideTimer = null
        return
      }

      const { x: cx, y: cy } = screen.getCursorScreenPoint()
      const { x: monX, y: monY, width: screenW } = screen.getPrimaryDisplay().bounds
      const notchX = monX + Math.round((screenW - this._islandW) / 2)

      // Trigger immediately when cursor reaches the very top edge (0..1px) within the center notch width
      const atTopEdge =
        cy <= monY + 1 &&
        cx >= notchX &&
        cx <= notchX + this._islandW

      // Cursor is physically inside the active notch bounds (pill or expanded)
      const isNotch = (this.config.get('notch')?.mode ?? 'island') === 'notch'
      const inHitbox =
        cy >= (isNotch || this._islandH > 50 ? monY : monY + 4) &&
        cy <= monY + (isNotch ? 0 : 8) + this._islandH + 12 &&
        cx >= notchX - 12 &&
        cx <= notchX + this._islandW + 12

      const overNotch = this._islandVisible && inHitbox
      const desktopReady = this._onDesktop && Date.now() >= this._islandDesktopReadyAt
      const shouldBeVisible = desktopReady || atTopEdge || overNotch || this._islandH > 50

      if (shouldBeVisible) {
        outsideSince = 0
        if (!this._islandVisible) {
          this._islandVisible = true
          const isGlass = this.config.get('appearance')?.surface === 'glass'
          if (!isGlass) {
            win.setAlwaysOnTop(true, 'screen-saver')
            win.moveTop()
            win.setOpacity(1)
            win.webContents.send('island:visibility', true)
          } else {
            void captureScreenBackdropForWindow(win, 120).finally(() => {
              if (win.isDestroyed() || !this._islandVisible) return
              win.setAlwaysOnTop(true, 'screen-saver')
              win.moveTop()
              win.setOpacity(1)
              win.webContents.send('island:visibility', true)
            })
          }
        }
        // Only capture mouse events when cursor is actually over the notch/top trigger;
        // otherwise pass clicks through the transparent 520x276 canvas!
        setIgnore(!(inHitbox || atTopEdge))

        // Fallback if a fast cursor exit misses DOM onMouseLeave before click-through engages
        if (this._islandH > 50 && !(inHitbox || atTopEdge)) {
          const now = Date.now()
          if (expandedOutsideSince === 0) expandedOutsideSince = now
          else if (now - expandedOutsideSince >= 360 && now - lastCollapseSentAt >= 400) {
            lastCollapseSentAt = now
            win.webContents.send('island:cursor-outside')
          }
        } else {
          expandedOutsideSince = 0
        }
      } else {
        expandedOutsideSince = 0
        if (outsideSince === 0) outsideSince = Date.now()
        if (this._islandVisible && Date.now() - outsideSince >= (this._onDesktop ? 240 : 80)) {
          this._islandVisible = false
          outsideSince = 0
          win.setOpacity(0)
          setIgnore(true)
          win.webContents.send('island:visibility', false)
          win.webContents.send('backdrop:wallpaper', null)
        }
      }
      const active = this._islandVisible || this._islandH > 50 || atTopEdge || inHitbox
      this._islandAutoHideTimer = setTimeout(tick, active ? 16 : 45)
    }
    this._islandAutoHideTimer = setTimeout(tick, 45)
  }

  async createControlsWindow(): Promise<BrowserWindow> {
    const { width: screenWidth } = screen.getPrimaryDisplay().workAreaSize
    const panelWidth  = 360
    const panelHeight = 480

    const win = new BrowserWindow({
      x: Math.round((screenWidth - panelWidth) / 2),
      y: 50,
      width:  panelWidth,
      height: panelHeight,
      transparent: true,
      frame: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      resizable: false,
      show: false,
      webPreferences: {
        preload: join(__dirname, '../preload/controls.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false
      }
    })

    win.removeMenu()

    if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
      win.loadURL(`${process.env['ELECTRON_RENDERER_URL']}/controls/index.html`)
    } else {
      win.loadFile(join(__dirname, '../renderer/controls/index.html'))
    }

    win.on('blur', () => {
      win.hide()
      if (this._controlsDestroyTimer) clearTimeout(this._controlsDestroyTimer)
      this._controlsDestroyTimer = setTimeout(() => {
        this._controlsDestroyTimer = null
        if (!win.isDestroyed() && !win.isVisible()) {
          win.destroy()
        }
      }, 30_000)
    })
    win.on('closed', () => {
      if (this._controlsDestroyTimer) {
        clearTimeout(this._controlsDestroyTimer)
        this._controlsDestroyTimer = null
      }
      this.windows.controls = null
    })

    this.windows.controls = win
    return win
  }

  getActiveRecorderProject(): { videoPath: string; eventsPath?: string } | null {
    return this._activeRecorderProject
  }

  async createRecorderWindow(project: { videoPath: string; eventsPath?: string }): Promise<BrowserWindow> {
    this._activeRecorderProject = project
    if (this.windows.recorder && !this.windows.recorder.isDestroyed()) {
      this.windows.recorder.webContents.send('recorder:projectLoaded', project)
      this.windows.recorder.focus()
      return this.windows.recorder
    }

    const { x: waX, y: waY, width: waW, height: waH } = screen.getPrimaryDisplay().workArea
    const w = Math.min(1180, Math.max(960, Math.round(waW * 0.8)))
    const h = Math.min(760, Math.max(620, Math.round(waH * 0.82)))
    const win = new BrowserWindow({
      width: w,
      height: h,
      x: Math.round(waX + (waW - w) / 2),
      y: Math.round(waY + (waH - h) / 2),
      minWidth: 940,
      minHeight: 600,
      title: 'VizionDeck Studio',
      frame: false,
      transparent: false,
      backgroundColor: '#0c0c10',
      autoHideMenuBar: true,
      resizable: true,
      webPreferences: {
        preload: join(__dirname, '../preload/recorder.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        webSecurity: false,
      },
    })

    win.removeMenu()
    if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
      win.loadURL(`${process.env['ELECTRON_RENDERER_URL']}/recorder/index.html`)
    } else {
      win.loadFile(join(__dirname, '../renderer/recorder/index.html'))
    }

    win.on('ready-to-show', () => {
      if (!win.isDestroyed()) {
        win.show()
        win.focus()
      }
    })
    win.on('closed', () => {
      this.windows.recorder = null
      if (this.config.get('appearance')?.surface === 'glass') {
        clearLastScreenBackdrop()
        this.refreshGlassBackdrops(450)
      }
    })
    this.windows.recorder = win
    return win
  }

  async createSettingsWindow(): Promise<BrowserWindow> {
    if (this.windows.settings && !this.windows.settings.isDestroyed()) {
      this.windows.settings.focus()
      return this.windows.settings
    }

    const { x: waX, y: waY, width: waW, height: waH } = screen.getPrimaryDisplay().workArea
    const w = 1020
    const h = 700
    const win = new BrowserWindow({
      width: w,
      height: h,
      x: Math.round(waX + (waW - w) / 2),
      y: Math.round(waY + (waH - h) / 2) + 45,
      minWidth: 840,
      minHeight: 580,
      title: 'VizionDeck Settings',
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      autoHideMenuBar: true,
      hasShadow: false,
      alwaysOnTop: false,
      resizable: true,
      webPreferences: {
        preload: join(__dirname, '../preload/settings.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        webSecurity: false
      }
    })

    win.removeMenu()

    if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
      win.loadURL(`${process.env['ELECTRON_RENDERER_URL']}/settings/index.html`)
    } else {
      win.loadFile(join(__dirname, '../renderer/settings/index.html'))
    }

    win.on('blur', () => {
      if (this._islandH > 50) {
        win.webContents.send('island:cursor-outside')
      }
    })
    win.on('closed', () => { this.windows.settings = null })
    this.windows.settings = win
    win.on('closed', () => {
      if (this.config.get('appearance')?.surface === 'glass') {
        this.refreshGlassBackdrops(340)
      }
    })
    return win
  }

  async createLaunchpadWindow(): Promise<BrowserWindow> {
    if (this.windows.launchpad && !this.windows.launchpad.isDestroyed()) {
      return this.windows.launchpad
    }
    const { x, y, width, height } = screen.getPrimaryDisplay().bounds
    const win = new BrowserWindow({
      x,
      y,
      width,
      height,
      transparent: true,
      frame: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      resizable: false,
      hasShadow: false,
      show: false,
      webPreferences: {
        preload: join(__dirname, '../preload/launchpad.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        backgroundThrottling: false
      }
    })
    win.setAlwaysOnTop(true, 'screen-saver')
    win.setOpacity(0)
    win.setIgnoreMouseEvents(true)
    win.showInactive()
    win.setPosition(-32000, -32000)
    win.removeMenu()

    if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
      win.loadURL(`${process.env['ELECTRON_RENDERER_URL']}/launchpad/index.html`)
    } else {
      win.loadFile(join(__dirname, '../renderer/launchpad/index.html'))
    }
    win.on('blur', () => {
      const launchpadLook = this.config.get('launchpad')?.look ?? 'classic'
      const appsLaunchpadOpen = this._launchpadVisible && launchpadLook === 'applications'
      if (this._launchpadVisible && !appsLaunchpadOpen) {
        this._launchpadLastBlurAt = Date.now()
        this.closeLaunchpad()
      }
    })
    win.on('blur', () => {
      if (this._islandH > 50) {
        win.webContents.send('island:cursor-outside')
      }
    })
    win.on('closed', () => {
      this._launchpadVisible = false
      this.windows.launchpad = null
    })
    this.windows.launchpad = win
    return win
  }

  async toggleLaunchpad(): Promise<void> {
    if (this._launchpadDestroyTimer) {
      clearTimeout(this._launchpadDestroyTimer)
      this._launchpadDestroyTimer = null
    }
    const isNew = !this.windows.launchpad || this.windows.launchpad.isDestroyed()
    const win = await this.createLaunchpadWindow()
    if (this._launchpadVisible) {
      this.closeLaunchpad()
      return
    }
    // If Launchpad just hid on blur because user clicked the taskbar button,
    // treat that click as closing it rather than immediately re-opening.
    if (Date.now() - this._launchpadLastBlurAt < 250) {
      return
    }
    if (isNew) {
      await new Promise<void>(resolve => {
        if (!win.webContents.isLoading()) {
          setTimeout(resolve, 40)
        } else {
          win.webContents.once('did-finish-load', () => setTimeout(resolve, 40))
        }
      })
    } else if (win.webContents.isLoading()) {
      await new Promise<void>(resolve => win.webContents.once('did-finish-load', () => resolve()))
    }
    const isAppsLook = (this.config.get('launchpad')?.look ?? 'classic') === 'applications'
    // Hide taskbar immediately in Classic fullscreen Launchpad; keep it visible in Applications look
    const taskbar = this.windows.taskbar
    if (!isAppsLook && taskbar && !taskbar.isDestroyed() && this._taskbarVisible) {
      this._taskbarVisible = false
      taskbar.setIgnoreMouseEvents(true)
      taskbar.webContents.send('taskbar:visibility', false)
      taskbar.setOpacity(0)
    }
    const { x, y, width, height } = screen.getPrimaryDisplay().bounds
    this._launchpadVisible = true
    this._launchpadOpenedAt = Date.now()
    const wg = this.windows.widgets
    if (wg && !wg.isDestroyed()) {
      if (this._widgetsBackdropTimer) {
        clearTimeout(this._widgetsBackdropTimer)
        this._widgetsBackdropTimer = null
      }
      ++this._widgetsBackdropSeq
      wg.setOpacity(0)
      wg.setIgnoreMouseEvents(true)
    }
    if (isAppsLook) {
      const cardW = Math.min(Math.round(width * 0.86), 1020)
      const cardH = Math.min(Math.round(height * 0.78), 650)
      const cardX = x + Math.round((width - cardW) / 2)
      const cardY = y + Math.round((height - cardH) / 2)
      this._launchpadCardW = cardW
      this._launchpadCardH = cardH
      win.setBounds({ x: cardX, y: cardY, width: cardW, height: cardH })
      win.setAlwaysOnTop(true, 'floating')
      await captureScreenBackdropForWindow(win, 250)
    } else {
      win.setBounds({ x, y, width, height })
      win.setAlwaysOnTop(true, 'screen-saver')
    }
    win.setIgnoreMouseEvents(false)
    win.setOpacity(1)
    win.focus()
    win.webContents.send('launchpad:opened')
  }

  moveLaunchpad(x: number, y: number): void {
    const win = this.windows.launchpad
    if (!win || win.isDestroyed()) return
    const width = this._launchpadCardW || win.getBounds().width
    const height = this._launchpadCardH || win.getBounds().height
    win.setBounds({ x: Math.round(x), y: Math.round(y), width, height })
  }

  refreshLaunchpadBackdrop(): void {
    const lp = this.windows.launchpad
    if (!lp || lp.isDestroyed() || !this._launchpadVisible) return
    lp.setOpacity(0)
    lp.webContents.send('backdrop:wallpaper', null)
    setTimeout(() => {
      if (lp.isDestroyed() || !this._launchpadVisible) return
      void captureScreenBackdropForWindow(lp, 250).finally(() => {
        if (lp.isDestroyed() || !this._launchpadVisible) return
        lp.setOpacity(1)
      })
    }, 30)
  }

  closeLaunchpad(): void {
    if (this._launchpadRefreshTimer) {
      clearTimeout(this._launchpadRefreshTimer)
      this._launchpadRefreshTimer = null
    }
    const win = this.windows.launchpad
    if (win && !win.isDestroyed() && this._launchpadVisible) {
      this._launchpadVisible = false
      win.setOpacity(0)
      win.setIgnoreMouseEvents(true)
      win.setPosition(-32000, -32000)
      win.webContents.send('launchpad:closed')
      win.webContents.send('backdrop:wallpaper', null)
      const wg = this.windows.widgets
      if (wg && !wg.isDestroyed() && this._onDesktop && !this._screenLocked) {
        wg.setIgnoreMouseEvents(true, { forward: true })
        if (this.config.get('appearance')?.surface === 'glass') {
          this._refreshWidgetsBackdrop(80)
        } else {
          wg.setOpacity(1)
          this._keepSettingsAboveWidgets()
        }
      }
      if (this._launchpadDestroyTimer) clearTimeout(this._launchpadDestroyTimer)
      this._launchpadDestroyTimer = setTimeout(() => {
        this._launchpadDestroyTimer = null
        if (!this._launchpadVisible && !win.isDestroyed()) {
          win.destroy()
        }
      }, 30_000)
    }
  }

  toggleControls(): void {
    if (this._controlsDestroyTimer) {
      clearTimeout(this._controlsDestroyTimer)
      this._controlsDestroyTimer = null
    }
    if (!this.windows.controls || this.windows.controls.isDestroyed()) {
      this.createControlsWindow().then(win => win.show())
    } else if (this.windows.controls.isVisible()) {
      this.windows.controls.hide()
      this._controlsDestroyTimer = setTimeout(() => {
        this._controlsDestroyTimer = null
        const c = this.windows.controls
        if (c && !c.isDestroyed() && !c.isVisible()) {
          c.destroy()
        }
      }, 30_000)
    } else {
      this.windows.controls.show()
    }
  }

  invalidateIslandBackdrop(): void {
    const win = this.windows.island
    if (!win || win.isDestroyed()) return
    if (!this._onDesktop && this._islandVisible) {
      this._islandVisible = false
      win.setOpacity(0)
      win.webContents.send('island:visibility', false)
    }
    win.webContents.send('backdrop:wallpaper', null)
  }

  getTaskbarVisible(): boolean {
    return this._taskbarVisible
  }

  setTaskbarPillWidth(width: number): void {
    if (Number.isFinite(width) && width > 0) {
      this._taskbarPillW = Math.round(width)
    }
  }

  resizeIsland(width: number, height: number): void {
    // Only update active hitbox dimensions — BrowserWindow stays at fixed 520x276
    // so animations never stutter from OS window resizing.
    this._islandW = width
    this._islandH = height
    if (height > 50) {
      const win = this.windows.island
      if (win && !win.isDestroyed()) {
        this._islandVisible = true
        win.setAlwaysOnTop(true, 'screen-saver')
        win.moveTop()
        win.setOpacity(1)
      }
    }
  }

  syncIslandPosition(): void {
    const win = this.windows.island
    if (!win || win.isDestroyed()) return
    const { bounds } = screen.getPrimaryDisplay()
    const y = (this.config.get('notch')?.mode ?? 'island') === 'notch' ? bounds.y : bounds.y + 8
    const cur = win.getBounds()
    if (cur.y !== y) {
      win.setBounds({ x: cur.x, y, width: cur.width, height: cur.height })
      void sendBackdropToWindow(win)
    }
  }

  async openFocusWindow(mins: number, secLeft: number): Promise<void> {
    if (this.windows.focus && !this.windows.focus.isDestroyed()) {
      this.windows.focus.webContents.send('focus:init', { mins, secLeft })
      this.windows.focus.show()
      this.windows.focus.focus()
      return
    }
    const { x, y, width, height } = screen.getPrimaryDisplay().bounds
    const win = new BrowserWindow({
      x, y, width, height,
      frame: false,
      transparent: false,
      backgroundColor: '#09090d',
      alwaysOnTop: true,
      skipTaskbar: true,
      resizable: false,
      fullscreenable: true,
      webPreferences: {
        preload: join(__dirname, '../preload/focus.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false
      }
    })
    win.setAlwaysOnTop(true, 'screen-saver')
    win.removeMenu()

    if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
      await win.loadURL(`${process.env['ELECTRON_RENDERER_URL']}/focus/index.html?mins=${mins}&sec=${secLeft}`)
    } else {
      await win.loadFile(join(__dirname, '../renderer/focus/index.html'), {
        query: { mins: String(mins), sec: String(secLeft) }
      })
    }
    win.on('blur', () => {
      if (this._islandH > 50) {
        win.webContents.send('island:cursor-outside')
      }
    })
    win.on('closed', () => { this.windows.focus = null })
    this.windows.focus = win
  }

  closeFocusWindow(state?: { mins: number; secLeft: number; running: boolean }): void {
    if (state && this.windows.island && !this.windows.island.isDestroyed()) {
      this.windows.island.webContents.send('focus:sync', state)
    }
    if (this.windows.focus && !this.windows.focus.isDestroyed()) {
      this.windows.focus.close()
    }
    this.windows.focus = null
  }

  getWallpaperState(): { path: string; fit: 'cover' | 'contain' | 'fill'; muted: boolean; volume: number; speed: number; paused: boolean } {
    const wp = this.config.get('wallpaper')
    return {
      path: wp?.path ?? '',
      fit: wp?.fit ?? 'cover',
      muted: wp?.muted ?? true,
      volume: wp?.volume ?? 0,
      speed: wp?.speed ?? 1,
      paused: this._wpPaused,
    }
  }

  getWallpaperStatus(): { mode: string; paused: boolean; reason: string } {
    const wp = this.config.get('wallpaper')
    return {
      mode: wp?.mode ?? 'system',
      paused: this._wpPaused,
      reason: this._wpPauseReason,
    }
  }

  private _emitWallpaperStatus(): void {
    const s = this.windows.settings
    if (s && !s.isDestroyed()) {
      s.webContents.send('wallpaper:status', this.getWallpaperStatus())
    }
  }

  destroyWallpaperWindow(): void {
    native.stopNativeLiveWallpaper()
    native.setWallpaperWatch(false, false, false, false)
    if (this._stopWpPauseWatch) {
      this._stopWpPauseWatch()
      this._stopWpPauseWatch = null
    }
    this._wpPaused = false
    this._wpPauseReason = ''
    this._wpNativePath = ''
    const win = this.windows.wallpaper
    if (win && !win.isDestroyed()) {
      win.destroy()
    }
    this.windows.wallpaper = null
    this._emitWallpaperStatus()
    if (this.config.get('appearance')?.surface === 'glass') {
      this.refreshGlassBackdrops(900)
    }
  }

  async syncWallpaper(): Promise<void> {
    const wp = this.config.get('wallpaper')
    const mode = wp?.mode ?? 'system'
    const filePath = wp?.path ?? ''

    if (mode !== 'video' || !filePath) {
      this.destroyWallpaperWindow()
      return
    }

    // Update helper auto-pause watcher flags
    native.setWallpaperWatch(
      true,
      wp?.pauseOnFullscreen ?? true,
      wp?.pauseOnMaximized ?? true,
      wp?.pauseOnBattery ?? false
    )
    if (!this._stopWpPauseWatch) {
      this._stopWpPauseWatch = native.watchWallpaperPause((paused, reason) => {
        this._wpPaused = paused
        this._wpPauseReason = reason
        const w = this.windows.wallpaper
        if (w && !w.isDestroyed()) {
          w.webContents.send('wallpaper:pause', paused)
        }
        this._emitWallpaperStatus()
      })
    }

    // For video files (non-GIF), play natively via Windows Media Foundation in viziondeck-helper.exe!
    // Zero Electron BrowserWindow, zero Chromium GPU memory leak!
    const isGif = /\.gif$/i.test(filePath)
    if (!isGif) {
      const oldWin = this.windows.wallpaper
      if (oldWin && !oldWin.isDestroyed()) {
        oldWin.destroy()
        this.windows.wallpaper = null
      }
      if (this._wpNativePath !== filePath) {
        const started = native.playNativeLiveWallpaper(filePath, wp?.muted ?? true, wp?.speed ?? 1)
        if (started) {
          this._wpNativePath = filePath
          this._emitWallpaperStatus()
          // Recapture Glass backdrops once the native live wallpaper paints its first frame
          if (this.config.get('appearance')?.surface === 'glass') {
            this.refreshGlassBackdrops(1500)
          }
          return
        }
      } else {
        native.setNativeLiveWallpaperMuted(wp?.muted ?? true)
        native.setNativeLiveWallpaperSpeed(wp?.speed ?? 1)
        this._emitWallpaperStatus()
        return
      }
    }

    // GIF fallback (or if helper unavailable) uses lightweight Electron window
    native.stopNativeLiveWallpaper()
    this._wpNativePath = ''

    let win = this.windows.wallpaper
    if (!win || win.isDestroyed()) {
      const { x, y, width, height } = screen.getPrimaryDisplay().bounds
      win = new BrowserWindow({
        x,
        y,
        width,
        height,
        frame: false,
        transparent: false,
        backgroundColor: '#000000',
        skipTaskbar: true,
        focusable: false,
        resizable: false,
        hasShadow: false,
        show: false,
        webPreferences: {
          preload: join(__dirname, '../preload/wallpaper.js'),
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: false,
          webSecurity: false,
          backgroundThrottling: false,
        },
      })
      win.removeMenu()
      win.on('closed', () => { this.windows.wallpaper = null })
      this.windows.wallpaper = win

      if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
        await win.loadURL(`${process.env['ELECTRON_RENDERER_URL']}/wallpaper/index.html`)
      } else {
        await win.loadFile(join(__dirname, '../renderer/wallpaper/index.html'))
      }

      // Embed behind desktop icons using Win32 Progman / WorkerW
      win.setAlwaysOnTop(false)
      let embedded = false
      try {
        const hwndBuf = win.getNativeWindowHandle()
        const hwndVal = hwndBuf.length >= 8 ? Number(hwndBuf.readBigUInt64LE(0)) : hwndBuf.readUInt32LE(0)
        if (hwndVal > 0) {
          const res = await native.embedWallpaperWindow(hwndVal)
          console.log('[Wallpaper] embed result:', res)
          embedded = res.startsWith('ok:')
        }
      } catch (err) {
        console.error('[Wallpaper] embed error:', err)
      }

      if (!embedded) {
        // Never leave an un-embedded wallpaper floating above Launchpad/apps
        this.destroyWallpaperWindow()
        return
      }

      if (!win.isDestroyed()) {
        win.setBounds({ x, y, width, height })
        win.showInactive()
      }
    }

    if (win && !win.isDestroyed()) {
      win.webContents.send('wallpaper:update', this.getWallpaperState())
    }
    this._emitWallpaperStatus()
    if (this.config.get('appearance')?.surface === 'glass') {
      this.refreshGlassBackdrops(900)
    }
  }

  destroyWidgetsWindow(): void {
    const win = this.windows.widgets
    if (win && !win.isDestroyed()) {
      win.destroy()
    }
    this.windows.widgets = null
  }

  async syncWidgetsWindow(): Promise<void> {
    const wcfg = this.config.get('widgets')
    const anyEnabled = Boolean(
      wcfg?.weather?.enabled ||
        wcfg?.calendar?.enabled ||
        wcfg?.todo?.enabled ||
        wcfg?.datetime?.enabled ||
        wcfg?.focus?.enabled ||
        wcfg?.taskmanager?.enabled ||
        wcfg?.screentime?.enabled
    )
    if (!anyEnabled) {
      this.destroyWidgetsWindow()
      return
    }
    if (this.windows.widgets && !this.windows.widgets.isDestroyed()) {
      return
    }
    const { x, y, width, height } = screen.getPrimaryDisplay().workArea
    const win = new BrowserWindow({
      x,
      y,
      width,
      height,
      transparent: true,
      backgroundColor: '#00000000',
      frame: false,
      alwaysOnTop: false,
      skipTaskbar: true,
      resizable: false,
      hasShadow: false,
      focusable: true,
      webPreferences: {
        preload: join(__dirname, '../preload/widgets.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        webSecurity: false,
      },
    })
    // Keep opacity at 0 until did-finish-load + backdrop capture finishes so
    // Windows DWM never flashes a 1-frame solid gray window on startup.
    win.setOpacity(0)
    win.setIgnoreMouseEvents(true, { forward: true })
    win.setVisibleOnAllWorkspaces(true)
    win.removeMenu()

    if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
      win.loadURL(`${process.env['ELECTRON_RENDERER_URL']}/widgets/index.html`)
    } else {
      win.loadFile(join(__dirname, '../renderer/widgets/index.html'))
    }

    win.webContents.once('did-finish-load', () => {
      if (win.isDestroyed() || !this._canShowWidgets()) return
      if (this.config.get('appearance')?.surface === 'glass') {
        void captureScreenBackdropForWindow(win, 250).finally(() => {
          if (!win.isDestroyed() && this._canShowWidgets()) {
            setTimeout(() => {
              if (!win.isDestroyed() && this._canShowWidgets()) {
                win.setOpacity(1)
                this._keepSettingsAboveWidgets()
              }
            }, 48)
          }
        })
      } else {
        setTimeout(() => {
          if (!win.isDestroyed() && this._canShowWidgets()) {
            win.setOpacity(1)
            this._keepSettingsAboveWidgets()
          }
        }, 48)
      }
    })
    win.on('focus', () => {
      this._keepSettingsAboveWidgets()
    })
    win.on('closed', () => {
      this.windows.widgets = null
    })
    this.windows.widgets = win
  }

  setWidgetsMouseIgnore(ignore: boolean): void {
    const w = this.windows.widgets
    if (!w || w.isDestroyed()) return
    const hidden = !this._onDesktop || w.getOpacity() === 0 || this._launchpadVisible
    if (hidden) {
      w.setIgnoreMouseEvents(true)
    } else {
      w.setIgnoreMouseEvents(ignore, { forward: true })
    }
  }

  refreshGlassBackdrops(delayMs = 350): void {
    if (this.config.get('appearance')?.surface !== 'glass') return
    if (this._glassBackdropTimer) {
      clearTimeout(this._glassBackdropTimer)
      this._glassBackdropTimer = null
    }
    this._glassBackdropTimer = setTimeout(() => {
      this._glassBackdropTimer = null
      if (this._screenLocked || this.config.get('appearance')?.surface !== 'glass') return
      const settings = this.windows.settings
      const hidSettings = !!(
        settings &&
        !settings.isDestroyed() &&
        settings.isVisible() &&
        settings.getOpacity() > 0
      )
      if (hidSettings) {
        settings!.setOpacity(0)
      }
      const recorder = this.windows.recorder
      const hidRecorder = !!(
        recorder &&
        !recorder.isDestroyed() &&
        recorder.isVisible() &&
        recorder.getOpacity() > 0
      )
      if (hidRecorder) {
        recorder!.setOpacity(0)
      }
      const island = this.windows.island
      if (island && !island.isDestroyed()) {
        this._refreshIslandBackdrop(0)
      }
      const tb = this.windows.taskbar
      if (tb && !tb.isDestroyed() && this._taskbarVisible) {
        this._refreshTaskbarBackdrop(0)
      }
      const widgets = this.windows.widgets
      if (widgets && !widgets.isDestroyed()) {
        this._refreshWidgetsBackdrop(0)
      }
      if (hidSettings || hidRecorder) {
        setTimeout(() => {
          if (hidSettings && !settings!.isDestroyed()) settings!.setOpacity(1)
          if (hidRecorder && !recorder!.isDestroyed()) recorder!.setOpacity(1)
        }, 380)
      }
    }, delayMs)
  }

  get(name: keyof WindowRefs): BrowserWindow | null {
    return this.windows[name]
  }
}
