import { BrowserWindow, screen } from 'electron'
import { join } from 'path'
import { is } from '@electron-toolkit/utils'
import { native } from './nativeBridge'
import { captureScreenBackdropForWindow, sendBackdropToWindow } from './backdrop'
import type { ConfigManager } from './configManager'

export interface WindowRefs {
  taskbar: BrowserWindow | null
  island: BrowserWindow | null
  controls: BrowserWindow | null
  settings: BrowserWindow | null
  launchpad: BrowserWindow | null
  focus: BrowserWindow | null
}

export class WindowManager {
  private windows: WindowRefs = {
    taskbar: null,
    island: null,
    controls: null,
    settings: null,
    launchpad: null,
    focus: null
  }

  private _taskbarAutoHideTimer: ReturnType<typeof setTimeout> | null = null
  private _taskbarHideTimeout: ReturnType<typeof setTimeout> | null = null
  private _taskbarVisible = false
  private _taskbarHeight = 64
  private _taskbarPillW = 0
  private _islandAutoHideTimer: ReturnType<typeof setTimeout> | null = null
  private _stopFgWatch: (() => void) | null = null
  private _stopFgHwndWatch: (() => void) | null = null
  private _onDesktop = false
  private _taskbarDesktopReadyAt = 0
  private _islandVisible = false
  private _islandW = 220
  private _islandH = 36
  private _launchpadVisible = false
  private _launchpadLastBlurAt = 0
  private _launchpadOpenedAt = 0
  private _launchpadRefreshTimer: ReturnType<typeof setTimeout> | null = null

  constructor(private config: ConfigManager) {}

  async createAllWindows(): Promise<void> {
    await Promise.all([
      this.createTaskbarWindow(),
      this.createIslandWindow(),
    ])
  }

  async createTaskbarWindow(): Promise<BrowserWindow> {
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
    win.webContents.on('did-finish-load', () => {
      if (!win.isDestroyed() && this._taskbarVisible) {
        win.webContents.send('taskbar:visibility', true)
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
    if (!autohide) {
      this._taskbarVisible = true
      win.webContents.once('did-finish-load', () => {
        if (!win.isDestroyed()) win.webContents.send('taskbar:visibility', true)
      })
    }
    this._startAutoHide(win, screenWidth, screenHeight, taskbarWidth, taskbarHeight, x, yShown, screenHeight + 10)
    return win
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
          const wasFadingOut = this._taskbarHideTimeout !== null
          this._taskbarVisible = true
          if (this._taskbarHideTimeout) {
            clearTimeout(this._taskbarHideTimeout)
            this._taskbarHideTimeout = null
          }
          if (!win.isVisible()) win.showInactive()
          setIgnore(!(overShownBar || atBottomEdge))
          if (wasFadingOut) {
            win.setOpacity(1)
            win.setAlwaysOnTop(true, 'screen-saver')
            win.moveTop()
            win.webContents.send('taskbar:visibility', true)
          } else {
            void captureScreenBackdropForWindow(win, 250).finally(() => {
              if (win.isDestroyed() || !this._taskbarVisible) return
              win.setOpacity(1)
              win.setAlwaysOnTop(true, 'screen-saver')
              win.moveTop()
              win.webContents.send('taskbar:visibility', true)
            })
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
              win.webContents.send('backdrop:wallpaper', null)
            }
          }, 230)
        }
      }
      this._taskbarAutoHideTimer = setTimeout(tick, (this._taskbarVisible || atBottomEdge || overShownBar) ? 16 : 45)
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
    win.webContents.on('did-finish-load', () => {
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
      const lpWin = this.windows.launchpad
      const lpFocused = Boolean(
        this._launchpadVisible &&
        (this.config.get('launchpad')?.look ?? 'classic') === 'applications' &&
        lpWin &&
        !lpWin.isDestroyed() &&
        lpWin.isFocused(),
      )
      // Focusing/dragging the floating Applications card shouldn't switch app-mode into desktop-mode
      const effectiveOnDesktop = lpFocused ? prev : onDesktop
      this._onDesktop = effectiveOnDesktop
      if (prev && !effectiveOnDesktop) {
        if (!win.isDestroyed()) win.webContents.send('backdrop:wallpaper', null)
        const lp = this.windows.launchpad
        if (lp && !lp.isDestroyed() && this._launchpadVisible && (this.config.get('launchpad')?.look ?? 'classic') === 'applications') {
          if (this._launchpadRefreshTimer) clearTimeout(this._launchpadRefreshTimer)
          lp.setOpacity(0)
          lp.webContents.send('backdrop:wallpaper', null)
          this._launchpadRefreshTimer = setTimeout(() => {
            this._launchpadRefreshTimer = null
            if (lp.isDestroyed() || !this._launchpadVisible) return
            void captureScreenBackdropForWindow(lp, 250).finally(() => {
              if (lp.isDestroyed() || !this._launchpadVisible) return
              lp.setOpacity(1)
            })
          }, 320)
        }
      }
      // Wait for Windows minimize / Win+D animation to finish before showing/capturing Desktop on Taskbar & Applications Launchpad
      if (!prev && effectiveOnDesktop) {
        const lp = this.windows.launchpad
        if (lp && !lp.isDestroyed() && this._launchpadVisible && (this.config.get('launchpad')?.look ?? 'classic') === 'applications') {
          if (this._launchpadRefreshTimer) clearTimeout(this._launchpadRefreshTimer)
          lp.setOpacity(0)
          lp.webContents.send('backdrop:wallpaper', null)
          this._launchpadRefreshTimer = setTimeout(() => {
            this._launchpadRefreshTimer = null
            if (lp.isDestroyed() || !this._launchpadVisible) return
            void captureScreenBackdropForWindow(lp, 250).finally(() => {
              if (lp.isDestroyed() || !this._launchpadVisible) return
              lp.setOpacity(1)
            })
          }, 260)
        }
        if (!this._taskbarVisible) {
          this._taskbarDesktopReadyAt = Date.now() + 260
        } else {
          setTimeout(() => {
            const tb = this.windows.taskbar
            if (!tb || tb.isDestroyed() || !this._taskbarVisible || !this._onDesktop) return
            tb.setOpacity(0)
            tb.webContents.send('backdrop:wallpaper', null)
            setTimeout(() => {
              if (tb.isDestroyed() || !this._taskbarVisible) return
              void captureScreenBackdropForWindow(tb, 250).finally(() => {
                if (tb.isDestroyed() || !this._taskbarVisible) return
                tb.setOpacity(1)
              })
            }, 30)
          }, 260)
        }
      }
    })

    this._stopFgHwndWatch = native.watchForegroundHwnd(() => {
      if (!win.isDestroyed() && this._islandVisible) {
        // Active window changed (e.g. Alt+Tab while Notch is open): drop opacity briefly,
        // wait 1 frame for DWM to paint the new window, recapture, and restore opacity.
        win.setOpacity(0)
        win.webContents.send('backdrop:wallpaper', null)
        setTimeout(() => {
          if (win.isDestroyed() || !this._islandVisible) return
          void captureScreenBackdropForWindow(win, 250).finally(() => {
            if (win.isDestroyed() || !this._islandVisible) return
            win.setOpacity(1)
          })
        }, 30)
      }
      const tb = this.windows.taskbar
      if (tb && !tb.isDestroyed() && this._taskbarVisible && Date.now() >= this._taskbarDesktopReadyAt) {
        tb.setOpacity(0)
        tb.webContents.send('backdrop:wallpaper', null)
        setTimeout(() => {
          if (tb.isDestroyed() || !this._taskbarVisible) return
          void captureScreenBackdropForWindow(tb, 250).finally(() => {
            if (tb.isDestroyed() || !this._taskbarVisible) return
            tb.setOpacity(1)
          })
        }, 30)
      }
      const lp = this.windows.launchpad
      if (
        lp &&
        !lp.isDestroyed() &&
        this._launchpadVisible &&
        (this.config.get('launchpad')?.look ?? 'classic') === 'applications' &&
        !lp.isFocused() &&
        Date.now() - this._launchpadOpenedAt > 350
      ) {
        if (this._launchpadRefreshTimer) clearTimeout(this._launchpadRefreshTimer)
        lp.setOpacity(0)
        lp.webContents.send('backdrop:wallpaper', null)
        this._launchpadRefreshTimer = setTimeout(() => {
          this._launchpadRefreshTimer = null
          if (lp.isDestroyed() || !this._launchpadVisible) return
          void captureScreenBackdropForWindow(lp, 250).finally(() => {
            if (lp.isDestroyed() || !this._launchpadVisible) return
            lp.setOpacity(1)
          })
        }, 220)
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
        cy >= (isNotch ? monY : monY + 4) &&
        cy <= monY + (isNotch ? 0 : 8) + this._islandH + 12 &&
        cx >= notchX - 12 &&
        cx <= notchX + this._islandW + 12

      const overNotch = this._islandVisible && inHitbox
      const shouldBeVisible = this._onDesktop || atTopEdge || overNotch || this._islandH > 50

      if (shouldBeVisible) {
        outsideSince = 0
        if (!this._islandVisible) {
          this._islandVisible = true
          void captureScreenBackdropForWindow(win, 150).finally(() => {
            if (win.isDestroyed() || !this._islandVisible) return
            win.setAlwaysOnTop(true, 'screen-saver')
            win.moveTop()
            win.setOpacity(1)
            win.webContents.send('island:visibility', true)
          })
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

    win.on('blur', () => win.hide())

    this.windows.controls = win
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
        sandbox: false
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
    if (isAppsLook) {
      const cardW = Math.min(Math.round(width * 0.86), 1020)
      const cardH = Math.min(Math.round(height * 0.78), 650)
      const cardX = x + Math.round((width - cardW) / 2)
      const cardY = y + Math.round((height - cardH) / 2)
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
    }
  }

  toggleControls(): void {
    if (!this.windows.controls || this.windows.controls.isDestroyed()) {
      this.createControlsWindow().then(win => win.show())
    } else if (this.windows.controls.isVisible()) {
      this.windows.controls.hide()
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

  get(name: keyof WindowRefs): BrowserWindow | null {
    return this.windows[name]
  }
}
