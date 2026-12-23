import { app } from 'electron'
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'fs'
import { basename, dirname, join } from 'path'
import { native, type AppInfo } from './nativeBridge'

export interface ScreenTimeAppEntry {
  key: string
  name: string
  icon: string
  fgSec: number
  bgSec: number
}

export interface ScreenTimeDay {
  date: string
  dayLabel: string
  fullDateLabel: string
  totalFgSec: number
  apps: ScreenTimeAppEntry[]
}

export interface ScreenTimeSnapshot {
  todayDate: string
  days: ScreenTimeDay[]
  weekTotalFgSec: number
  weekApps: ScreenTimeAppEntry[]
}

interface StoredDay {
  apps: Record<string, { name: string; icon?: string; fgSec: number; bgSec: number }>
}

interface StoredData {
  version: 1
  days: Record<string, StoredDay>
}

const FRIENDLY_NAMES: Record<string, string> = {
  'brave.exe': 'Brave',
  'chrome.exe': 'Chrome',
  'msedge.exe': 'Edge',
  'firefox.exe': 'Firefox',
  'opera.exe': 'Opera',
  'code.exe': 'VS Code',
  'cursor.exe': 'Cursor',
  'antigravity ide.exe': 'Antigravity IDE',
  'antigravity.exe': 'Antigravity',
  'telegram.exe': 'Telegram',
  'discord.exe': 'Discord',
  'whatsapp.exe': 'WhatsApp',
  'slack.exe': 'Slack',
  'spotify.exe': 'Spotify',
  'feishin.exe': 'Feishin',
  'vlc.exe': 'VLC',
  'explorer.exe': 'File Explorer',
  'systemsettings.exe': 'Settings',
  'windowsterminal.exe': 'Terminal',
  'powershell.exe': 'PowerShell',
  'cmd.exe': 'Command Prompt',
  'notion.exe': 'Notion',
  'figma.exe': 'Figma',
  'obs64.exe': 'OBS Studio',
  'steam.exe': 'Steam',
}

function getLocalDateKey(d = new Date()): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function formatDayLabel(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  const dt = new Date(y, (m || 1) - 1, d || 1)
  return dt.toLocaleDateString('en-US', { weekday: 'short' })
}

function formatFullDateLabel(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  const dt = new Date(y, (m || 1) - 1, d || 1)
  const weekday = dt.toLocaleDateString('en-US', { weekday: 'long' })
  const month = dt.toLocaleDateString('en-US', { month: 'long' })
  return `${weekday} ${d} ${month}`
}

function normalizeAppKey(exe: string, title?: string): string {
  const base = basename((exe || '').trim()).toLowerCase()
  if (base && base !== 'applicationframehost.exe') return base
  const cleanTitle = (title || 'app').trim().toLowerCase().slice(0, 40)
  return `uwp:${cleanTitle}`
}

function deriveAppName(exe: string, title?: string): string {
  const base = basename((exe || '').trim())
  const lower = base.toLowerCase()
  if (FRIENDLY_NAMES[lower]) return FRIENDLY_NAMES[lower]
  if (lower === 'applicationframehost.exe' && title) return title.trim()
  const stem = base.replace(/\.(exe|lnk)$/i, '').trim()
  if (!stem) return (title || 'App').trim()
  return stem.charAt(0).toUpperCase() + stem.slice(1)
}

class ScreenTimeTracker {
  private filePath = ''
  private data: StoredData = { version: 1, days: {} }
  private runningApps: AppInfo[] = []
  private fgHwnd = 0
  private onDesktop = false
  private lastTickMs = Date.now()
  private dirty = false
  private tickTimer: ReturnType<typeof setInterval> | null = null
  private saveTimer: ReturnType<typeof setInterval> | null = null
  private unsubs: (() => void)[] = []

  start(): void {
    if (this.tickTimer) return
    this.filePath = join(app.getPath('userData'), 'screentime.json')
    this.load()
    this.lastTickMs = Date.now()

    this.unsubs.push(
      native.watchRunningApps((apps) => {
        this.runningApps = apps || []
      }),
      native.watchForegroundDesktop((onDesk) => {
        this.onDesktop = onDesk
      }),
      native.watchForegroundHwnd((hwnd) => {
        this.fgHwnd = hwnd
      })
    )

    // Seed initial running apps once without blocking startup
    void native.getRunningApps().then((apps) => {
      if (apps && apps.length > 0 && this.runningApps.length === 0) {
        this.runningApps = apps
      }
    }).catch(() => {})

    this.tickTimer = setInterval(() => this.tick(), 1000)
    this.saveTimer = setInterval(() => this.saveIfDirty(), 30000)
  }

  stop(): void {
    if (this.tickTimer) { clearInterval(this.tickTimer); this.tickTimer = null }
    if (this.saveTimer) { clearInterval(this.saveTimer); this.saveTimer = null }
    for (const u of this.unsubs) { try { u() } catch { } }
    this.unsubs = []
    this.saveIfDirty()
  }

  flush(): void {
    this.saveIfDirty()
  }

  private load(): void {
    try {
      if (this.filePath && existsSync(this.filePath)) {
        const parsed = JSON.parse(readFileSync(this.filePath, 'utf8'))
        if (parsed && parsed.days && typeof parsed.days === 'object') {
          this.data = { version: 1, days: parsed.days }
          this.pruneOldDays()
        }
      }
    } catch {
      this.data = { version: 1, days: {} }
    }
  }

  private pruneOldDays(): void {
    const keys = Object.keys(this.data.days).sort()
    if (keys.length > 14) {
      for (const k of keys.slice(0, keys.length - 14)) {
        delete this.data.days[k]
      }
    }
  }

  private saveIfDirty(): void {
    if (!this.dirty || !this.filePath) return
    try {
      mkdirSync(dirname(this.filePath), { recursive: true })
      this.pruneOldDays()
      writeFileSync(this.filePath, JSON.stringify(this.data), 'utf8')
      this.dirty = false
    } catch { /* ignore */ }
  }

  private tick(): void {
    const now = Date.now()
    const dt = Math.max(1, Math.min(5, Math.round((now - this.lastTickMs) / 1000)))
    this.lastTickMs = now

    if (this.runningApps.length === 0) return

    const today = getLocalDateKey()
    if (!this.data.days[today]) {
      this.data.days[today] = { apps: {} }
    }
    const dayBucket = this.data.days[today].apps

    // Identify current foreground app if not on Desktop
    let fgKey: string | null = null
    if (!this.onDesktop && this.fgHwnd > 0) {
      const fgApp = this.runningApps.find((a) => a.hwnd === this.fgHwnd)
      if (fgApp) {
        fgKey = normalizeAppKey(fgApp.exe, fgApp.title)
      }
    }

    const seenKeys = new Set<string>()
    for (const a of this.runningApps) {
      const key = normalizeAppKey(a.exe, a.title)
      if (seenKeys.has(key)) continue
      seenKeys.add(key)

      const existing = dayBucket[key]
      const name = deriveAppName(a.exe, a.title)
      const icon = a.icon || existing?.icon || ''
      if (!existing) {
        dayBucket[key] = { name, icon, fgSec: 0, bgSec: 0 }
      } else {
        if (name && !existing.name) existing.name = name
        if (a.icon && a.icon !== existing.icon) existing.icon = a.icon
      }

      if (fgKey && key === fgKey) {
        dayBucket[key].fgSec += dt
      } else {
        dayBucket[key].bgSec += dt
      }
      this.dirty = true
    }
  }

  getSnapshot(): ScreenTimeSnapshot {
    const today = new Date()
    const todayDate = getLocalDateKey(today)
    const days: ScreenTimeDay[] = []
    const weekAgg: Record<string, ScreenTimeAppEntry> = {}
    let weekTotalFgSec = 0

    for (let offset = 6; offset >= 0; offset--) {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - offset)
      const dateStr = getLocalDateKey(d)
      const stored = this.data.days[dateStr]?.apps ?? {}

      let totalFgSec = 0
      const apps: ScreenTimeAppEntry[] = []
      for (const [key, val] of Object.entries(stored)) {
        const fgSec = val.fgSec || 0
        const bgSec = val.bgSec || 0
        if (fgSec === 0 && bgSec === 0) continue
        totalFgSec += fgSec
        const entry: ScreenTimeAppEntry = {
          key,
          name: val.name || key,
          icon: val.icon || '',
          fgSec,
          bgSec,
        }
        apps.push(entry)

        if (!weekAgg[key]) {
          weekAgg[key] = { ...entry }
        } else {
          weekAgg[key].fgSec += fgSec
          weekAgg[key].bgSec += bgSec
          if (!weekAgg[key].icon && entry.icon) weekAgg[key].icon = entry.icon
        }
      }

      apps.sort((a, b) => (b.fgSec - a.fgSec) || (b.bgSec - a.bgSec))
      weekTotalFgSec += totalFgSec

      days.push({
        date: dateStr,
        dayLabel: formatDayLabel(dateStr),
        fullDateLabel: formatFullDateLabel(dateStr),
        totalFgSec,
        apps,
      })
    }

    const weekApps = Object.values(weekAgg).sort(
      (a, b) => (b.fgSec - a.fgSec) || (b.bgSec - a.bgSec)
    )

    return {
      todayDate,
      days,
      weekTotalFgSec,
      weekApps,
    }
  }

  reset(scope: 'today' | 'all' = 'today'): ScreenTimeSnapshot {
    if (scope === 'all') {
      this.data.days = {}
    } else {
      delete this.data.days[getLocalDateKey()]
    }
    this.dirty = true
    this.saveIfDirty()
    return this.getSnapshot()
  }
}

export const screenTime = new ScreenTimeTracker()
