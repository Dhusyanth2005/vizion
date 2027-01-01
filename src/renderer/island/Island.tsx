import React, { useEffect, useState, useCallback, useRef } from 'react'
import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter/700.css'
import { motion, AnimatePresence, type MotionStyle } from 'framer-motion'
import { useAppConfig } from '../shared/useConfig'
import { FONT_OPTIONS, SURFACE_OPTIONS, type ProgressStyleId } from '../../shared/configSchema'
import { useGlassSurface, GlassSurfaceSvg, useBackdropWallpaper, GlassBackdropLayer } from '../shared/GlassSurface'
import {
  Music, Globe, Bell, BellOff, Folder, Clipboard, LayoutGrid,
  SlidersHorizontal, Headphones, Settings, Palette,
  SkipBack, SkipForward, Play, Pause,
  Wifi, Bluetooth, Moon, Volume2, VolumeX, Sun, Battery, BatteryCharging,
  Mic, MicOff, Camera, ChevronDown, Minus, Plus, CloudSun, Clock,
  ArrowDown, ArrowUp, Trash2, Copy, ExternalLink, FileText, FolderOpen, Upload, X, Check, Image as ImageIcon, List, Link2, RotateCcw, Cloud, CloudRain, CloudLightning, CloudSnow, Scissors, Square, Monitor, AppWindow
} from 'lucide-react'
import './island.css'
import FileTypeIcon from './FileTypeIcon'
import { WeatherArtSvg, WEATHER_ART_THEMES, resolveWeatherArtKind } from '../shared/WeatherArt'

interface MediaInfo {
  title: string; artist: string; album: string
  albumArt: string | null; isPlaying: boolean; duration: number; position: number
}
interface BatteryInfo { percentage: number; isCharging: boolean; timeRemaining?: number }
interface WifiInfo    { connected: boolean; ssid: string; signalStrength: number; enabled?: boolean }

type Tab =
  | 'music' | 'web' | 'notifications' | 'files' | 'clipboard'
  | 'dashboard' | 'controls' | 'calls' | 'screentime' | 'recorder'

const PILL_W = 220; const PILL_H = 36
const EXP_W  = 500; const EXP_H  = 220

export const Island: React.FC = () => {
  const { config, patchConfig } = useAppConfig()
  const [expanded,   setExpanded]   = useState(false)
  const [tab,        setTab]        = useState<Tab>('music')
  const ambientBg = config.notch.titleCardArt
  const [media,      setMedia]      = useState<MediaInfo | null>(null)
  const [restingNow, setRestingNow] = useState(() => new Date())
  const [artColor,   setArtColor]   = useState('#d8b4fe')
  const [recState,   setRecState]   = useState<{
    recording: boolean
    countdown?: number
    paused: boolean
    startedAt: number
    elapsedSec: number
    source: string
  }>({ recording: false, countdown: 0, paused: false, startedAt: 0, elapsedSec: 0, source: 'screen:primary' })
  const [recSources, setRecSources] = useState<{
    screens: { id: string; name: string }[]
    windows: { id: string; hwnd: number; name: string; icon?: string }[]
  }>({ screens: [{ id: 'screen:primary', name: 'Entire Screen' }], windows: [] })
  const [recSourceId, setRecSourceId] = useState('screen:primary')

  // Controls state
  const [volume,     setVolumeVal]  = useState(75)
  const [brightness, setBrightVal]  = useState(85)
  const [battery,    setBattery]    = useState<BatteryInfo>({ percentage: 91, isCharging: false })
  const [wifi,       setWifi]       = useState<WifiInfo>({ connected: true, ssid: 'Wi-Fi', signalStrength: 80, enabled: true })
  const [btOn,       setBtOn]       = useState(false)
  const [nightLight, setNightLight] = useState(false)
  const [focusOn,    setFocusOn]    = useState(true)
  const [muted,      setMuted]      = useState(false)
  const [islandVisible, setIslandVisible] = useState(false)
  const islandVisibleRef = useRef(false)
  const visibleSinceRef = useRef(0)
  const suppressExpandUntilRef = useRef(0)

  // Calls / Audio tab state
  const [micMuted,          setMicMuted]          = useState(false)
  const [speakerTest,       setSpeakerTest]       = useState(false)
  const [micTest,           setMicTest]           = useState(false)
  const [micLevel,          setMicLevel]          = useState(0)
  const [camActive,         setCamActive]         = useState(false)
  const [camLabel,          setCamLabel]          = useState('Camera')
  const [speakers,          setSpeakers]          = useState<{ id: string; name: string; isDefault: boolean; peak: number; isPlaying: boolean }[]>([])
  const [mics,              setMics]              = useState<{ id: string; name: string; isDefault: boolean; peak: number; isPlaying: boolean }[]>([])
  const [selectedSpeakerId, setSelectedSpeakerId] = useState('')
  const [selectedMicId,     setSelectedMicId]     = useState('')
  const [openAudioMenu,     setOpenAudioMenu]     = useState<'speaker' | 'mic' | null>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const camStreamRef = useRef<MediaStream | null>(null)
  const micTestCleanupRef = useRef<(() => void) | null>(null)
  const lastSmtcPosRef = useRef<number>(0)

  // Dashboard state (Focus timer + System stats + Weather)
  const [focusMins,    setFocusMins]    = useState(25)
  const [timerSec,     setTimerSec]     = useState(25 * 60)
  const [timerRunning, setTimerRunning] = useState(false)
  const [cpuHist,      setCpuHist]      = useState<number[]>([4, 6, 3, 5, 4, 2, 3, 2])
  const [gpuHist,      setGpuHist]      = useState<number[]>([1, 2, 1, 3, 2, 1, 0, 1])
  const [ramHist,      setRamHist]      = useState<number[]>([72, 74, 75, 76, 78, 79, 80, 80])
  const [weatherText,  setWeatherText]  = useState('No connection right no...')

  // Screen Time state
  type ScreenTimeApp = { key: string; name: string; icon: string; fgSec: number; bgSec: number }
  type ScreenTimeDay = { date: string; dayLabel: string; fullDateLabel: string; totalFgSec: number; apps: ScreenTimeApp[] }
  type ScreenTimeSnapshot = { todayDate: string; days: ScreenTimeDay[]; weekTotalFgSec: number; weekApps: ScreenTimeApp[] }
  const [screenTimeData, setScreenTimeData] = useState<ScreenTimeSnapshot | null>(null)
  const [screenTimeRange, setScreenTimeRange] = useState<'today' | '7days'>('today')
  const [selectedDayIdx, setSelectedDayIdx] = useState<number>(6)

  // Clipboard, Notifications & Quick Links
  type ClipItem = { key: string; type: 'text' | 'image' | 'link' | 'file'; text?: string; filePath?: string; dataUrl?: string; width?: number; height?: number; time: string; ts: number }
  const [clipItems, setClipItems] = useState<ClipItem[]>([])
  const [copiedClipKey, setCopiedClipKey] = useState<string | null>(null)
  const [clipFilter, setClipFilter] = useState<'all' | 'images' | 'snippets' | 'links' | 'files'>('all')
  const [clipView, setClipView] = useState<'grid' | 'list'>('grid')

  const normalizeClip = (c: any): ClipItem | null => {
    if (!c) return null
    const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    if (c.type === 'image') {
      const key = `img:${c.dataUrl?.slice(0, 80)}:${c.dataUrl?.length}`
      return { key, type: 'image', dataUrl: c.dataUrl, width: c.width, height: c.height, time: now, ts: Date.now() }
    }
    if (c.type === 'file' && c.filePath) {
      const name = c.text || c.filePath.split(/[\\\/]/).pop() || c.filePath
      return { key: `file:${c.filePath}`, type: 'file', filePath: c.filePath, text: name, time: now, ts: Date.now() }
    }
    const raw = String(c.text ?? '')
    const trimmed = raw.trim()
    if (!trimmed) return null
    if (/^https?:\/\/\S+$/i.test(trimmed)) {
      return { key: `link:${trimmed}`, type: 'link', text: trimmed, time: now, ts: Date.now() }
    }
    return { key: `txt:${raw}`, type: 'text', text: raw, time: now, ts: Date.now() }
  }
  const [notifs,    setNotifs]    = useState<{ app?: string; title: string; body: string; time: string }[]>([])
  const [liveNotif, setLiveNotif] = useState<{ app?: string; title: string; body: string } | null>(null)
  const [unreadNotif, setUnreadNotif] = useState(false)
  const liveNotifTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  type ReminderItem = {
    id: string
    text: string
    time: string
    triggerAt: number
    repeat?: 'once' | 'daily' | 'custom'
    days?: number[]
  }
  const [reminders, setReminders] = useState<ReminderItem[]>(() => {
    try {
      const saved = localStorage.getItem('ln_reminders')
      if (saved) return JSON.parse(saved)
    } catch { /* ignore */ }
    return []
  })
  const [showReminderForm, setShowReminderForm] = useState(false)
  const [remText, setRemText] = useState('')
  const [remRepeat, setRemRepeat] = useState<'once' | 'daily' | 'custom'>('once')
  const [remDays, setRemDays] = useState<number[]>(() => [new Date().getDay()])
  const [remDate, setRemDate] = useState(() => {
    const d = new Date()
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  })
  const [remCustomTime, setRemCustomTime] = useState(() => {
    const d = new Date(Date.now() + 15 * 60_000)
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  })
  const nextRecurringTrigger = (timeStr: string, repeat: 'daily' | 'custom', days: number[], afterMs = Date.now()) => {
    const [hh, mm] = timeStr.split(':').map(Number)
    const allowed = repeat === 'custom' && days.length > 0 ? days : [0, 1, 2, 3, 4, 5, 6]
    const base = new Date(afterMs)
    for (let offset = 0; offset <= 7; offset++) {
      const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + offset, hh || 0, mm || 0, 0, 0)
      if (d.getTime() > afterMs && allowed.includes(d.getDay())) {
        return d.getTime()
      }
    }
    return afterMs + 24 * 60 * 60_000
  }
  const applyReminderPreset = (mins: number) => {
    const d = new Date(Date.now() + mins * 60_000)
    setRemDate(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`)
    setRemCustomTime(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`)
  }
  const [activeReminder, setActiveReminder] = useState<ReminderItem | null>(null)
  const [failedFavs, setFailedFavs] = useState<Record<string, boolean>>({})
  const LINK_BRAND_RGB: Record<string, string> = {
    'youtube.com': '255, 40, 40',
    'youtu.be': '255, 40, 40',
    'mail.google.com': '234, 67, 53',
    'gmail.com': '234, 67, 53',
    'google.com': '66, 133, 244',
    'claude.ai': '217, 119, 87',
    'anthropic.com': '217, 119, 87',
    'chatgpt.com': '16, 163, 127',
    'openai.com': '16, 163, 127',
    'miro.com': '255, 208, 47',
    'figma.com': '162, 89, 255',
    'discord.com': '88, 101, 242',
    'spotify.com': '30, 215, 96',
    'reddit.com': '255, 69, 0',
    'linkedin.com': '10, 102, 194',
    'slack.com': '224, 30, 90',
    'linear.app': '94, 106, 210',
    'twitch.tv': '145, 70, 255',
    'netflix.com': '229, 9, 20',
  }
  const getLinkTintRgb = (host: string): string | undefined => {
    const h = host.toLowerCase()
    if (LINK_BRAND_RGB[h]) return LINK_BRAND_RGB[h]
    const matched = Object.keys(LINK_BRAND_RGB).find(k => h.endsWith(`.${k}`))
    return matched ? LINK_BRAND_RGB[matched] : undefined
  }
  const getNotifBadgeColor = (app: string, title: string, activeAccent: string): string => {
    const hay = `${app} ${title}`.toLowerCase()
    if (hay.includes('whatsapp')) return '#25d366'
    if (hay.includes('reminder') || hay.includes('alarm') || hay.includes('calendar') || hay.includes('timer')) {
      return activeAccent
    }
    if (hay.includes('discord') || hay.includes('teams') || hay.includes('slack')) return '#5865f2'
    if (hay.includes('telegram') || hay.includes('mail') || hay.includes('outlook') || hay.includes('edge') || hay.includes('chrome') || hay.includes('zoom')) return '#2563eb'
    if (hay.includes('youtube') || hay.includes('gmail') || hay.includes('netflix')) return '#ef4444'
    if (hay.includes('spotify')) return '#1db954'
    if (hay.includes('instagram')) return '#ec4899'
    if (hay.includes('steam') || hay.includes('github') || hay.includes('code') || hay.includes('terminal')) return '#6366f1'
    const palette = ['#9333ea', '#2563eb', '#ec4899', '#06b6d4', '#f59e0b', '#10b981']
    let hash = 0
    for (let i = 0; i < hay.length; i++) hash = (hash * 31 + hay.charCodeAt(i)) | 0
    return palette[Math.abs(hash) % palette.length]
  }

  const [quickLinks, setQuickLinks] = useState<{ name: string; url: string }[]>(() => {
    try {
      const saved = localStorage.getItem('ln_quick_links')
      if (saved) return JSON.parse(saved)
    } catch { /* ignore */ }
    return [
      { name: 'YouTube', url: 'https://youtube.com' },
      { name: 'GitHub',  url: 'https://github.com' },
      { name: 'Gmail',   url: 'https://mail.google.com' },
      { name: 'Google',  url: 'https://google.com' },
    ]
  })
  const [addingLink, setAddingLink] = useState(false)
  const [newLinkName, setNewLinkName] = useState('')
  const [newLinkUrl,  setNewLinkUrl]  = useState('')
  const [shelfFiles, setShelfFiles] = useState<{ name: string; path: string }[]>(() => {
    try {
      const saved = localStorage.getItem('ln_file_shelf')
      if (saved) return JSON.parse(saved)
    } catch { /* ignore */ }
    return []
  })
  const [dragOverShelf, setDragOverShelf] = useState(false)
  const [copiedFile, setCopiedFile] = useState<string | null>(null)
  const [filePreviews, setFilePreviews] = useState<Record<string, string>>({})

  const api           = (window as any).electronAPI
  const activeFont    = FONT_OPTIONS.find(f => f.id === config.appearance.fontId) ?? FONT_OPTIONS[0]
  const ambientActive = Boolean(ambientBg && media?.albumArt && (!expanded || tab === 'music'))
  const activeSurface = ambientActive
    ? SURFACE_OPTIONS[0]
    : (SURFACE_OPTIONS.find(s => s.id === config.appearance.surface) ?? SURFACE_OPTIONS[0])
  const isLight       = !ambientActive && config.appearance.surface === 'white'
  const isGlass       = !ambientActive && config.appearance.surface === 'glass'
  const isForest      = !ambientActive && config.appearance.surface === 'forest'
  const isNotchMode   = config.notch.mode === 'notch'
  const currentRadius = expanded ? Math.max(14, config.appearance.cornerRadius + 6) : activeReminder ? 24 : (isNotchMode ? 14 : 999)
  const recCountdown  = recState.countdown ?? 0
  const isRecCompact  = !expanded && !activeReminder && (recState.recording || recCountdown > 0)
  const isIdleClock   = !expanded && !activeReminder && !liveNotif && !media && !isRecCompact
  const restPillW     = isRecCompact
    ? 116
    : isIdleClock
      ? 94
      : (!expanded && !activeReminder && !liveNotif && media && !config.notch.showRestingTitle) ? 128 : PILL_W
  const notchEar      = isNotchMode ? 14 : 0
  const targetW       = (expanded ? EXP_W : activeReminder ? 480 : restPillW) + notchEar * 2
  const targetH       = expanded ? (tab === 'dashboard' && showReminderForm ? EXP_H + 50 : EXP_H) : activeReminder ? 74 : PILL_H
  const buildNotchPath = (w: number, h: number, ear: number, r: number) => {
    const cr = Math.min(r, h / 2 - 1)
    return `M 0,0 Q ${ear},0 ${ear},${ear} L ${ear},${h - cr} Q ${ear},${h} ${ear + cr},${h} L ${w - ear - cr},${h} Q ${w - ear},${h} ${w - ear},${h - cr} L ${w - ear},${ear} Q ${w - ear},0 ${w},0 Z`
  }
  const buildNotchClip = (w: number, h: number, ear: number, r: number) => `path('${buildNotchPath(w, h, ear, r)}')`
  const [glassAnimating, setGlassAnimating] = useState(false)
  const glassAnimTimerRef = useRef<number | null>(null)
  const prevGlassTargetRef = useRef<{ w: number; h: number } | null>(null)
  useEffect(() => {
    const prev = prevGlassTargetRef.current
    prevGlassTargetRef.current = { w: targetW, h: targetH }
    if (!isGlass || !prev || (prev.w === targetW && prev.h === targetH)) return
    setGlassAnimating(true)
    if (glassAnimTimerRef.current !== null) window.clearTimeout(glassAnimTimerRef.current)
    glassAnimTimerRef.current = window.setTimeout(() => {
      glassAnimTimerRef.current = null
      setGlassAnimating(false)
    }, targetH > 80 ? 220 : 160)
  }, [isGlass, targetW, targetH])
  useEffect(() => () => {
    if (glassAnimTimerRef.current !== null) window.clearTimeout(glassAnimTimerRef.current)
  }, [])
  const glassLevel    = Math.max(0, Math.min(100, config.appearance.glassLevel ?? 100))
  const isHighGlass   = glassLevel >= 75
  const glassFactor   = glassLevel / 100
  const notchBezel    = expanded ? 42 : 14
  const notchScale    = expanded ? 110 : 88
  const backdropWallpaper = useBackdropWallpaper(isGlass)
  const liquidGlass   = useGlassSurface({
    enabled: isGlass,
    borderRadius: currentRadius,
    clipPath2d: isNotchMode ? buildNotchPath(targetW, targetH, notchEar, currentRadius) : undefined,
    edgeInsetX: notchEar,
    notchShape: isNotchMode,
    animating: glassAnimating,
    refraction: glassLevel >= 20,
    tintColor: '255 255 255',
    backgroundOpacity: isHighGlass ? 0.03 : 0.03 + (1 - glassFactor) * 0.1,
    displace: isHighGlass ? 0.35 : Math.max(0.2, Number((0.35 * glassFactor).toFixed(2))),
    saturation: isHighGlass ? 1.45 : 1.15 + 0.3 * glassFactor,
    distortionScale: isHighGlass ? notchScale : Math.round(notchScale * glassFactor),
    redOffset: 0,
    greenOffset: 0,
    blueOffset: isHighGlass ? 9 : Number((9 * glassFactor).toFixed(1)),
    bezelWidth: isHighGlass ? notchBezel : Math.max(6, Math.round(notchBezel * (0.4 + 0.6 * glassFactor))),
    prewarm: isGlass && glassLevel >= 20 ? {
      w: EXP_W + notchEar * 2,
      h: EXP_H,
      radius: Math.max(14, config.appearance.cornerRadius + 6),
      bezel: isHighGlass ? 42 : Math.max(6, Math.round(42 * (0.4 + 0.6 * glassFactor))),
      scale: isHighGlass ? 110 : Math.round(110 * glassFactor),
      clipPath2d: isNotchMode ? buildNotchPath(EXP_W + notchEar * 2, EXP_H, notchEar, Math.max(14, config.appearance.cornerRadius + 6)) : undefined,
    } : undefined,
  })
  const autoExtracted = media?.albumArt ? artColor : (isLight ? '#111115' : '#ffffff')
  const accent        = config.appearance.autoAccent ? autoExtracted : config.appearance.accentColor
  const expandedRef        = useRef(false)
  const leaveTimer         = useRef<ReturnType<typeof setTimeout> | null>(null)
  const controlCooldownRef = useRef(0)

  // ── Extract dominant vibrant color from album art ──────────────────────
  useEffect(() => {
    if (!media?.albumArt) { setArtColor('#d8b4fe'); return }
    let cancelled = false
    extractArtColor(media.albumArt).then(col => {
      if (!cancelled && col) setArtColor(col)
    })
    return () => { cancelled = true }
  }, [media?.albumArt])

  // ── Hover expand / collapse (single container, no remount loop) ────────
  const doExpand = useCallback(() => {
    if (leaveTimer.current) { clearTimeout(leaveTimer.current); leaveTimer.current = null }
    if (expandedRef.current) return
    expandedRef.current = true
    setExpanded(true)
  }, [])

  const doCollapse = useCallback(() => {
    if (leaveTimer.current) { clearTimeout(leaveTimer.current); leaveTimer.current = null }
    if (!expandedRef.current) return
    expandedRef.current = false
    suppressExpandUntilRef.current = Math.max(suppressExpandUntilRef.current, Date.now() + 350)
    setExpanded(false)
  }, [])

  const handleMouseEnter = useCallback(() => {
    if (leaveTimer.current) { clearTimeout(leaveTimer.current); leaveTimer.current = null }
    if (!islandVisibleRef.current || activeReminder) return
    if (Date.now() < suppressExpandUntilRef.current) return
    if (Date.now() - visibleSinceRef.current < 220) return
    if (!expandedRef.current && config.notch.openAtMusic) setTab('music')
    doExpand()
  }, [doExpand, activeReminder, config.notch.openAtMusic])

  const handleMouseLeave = useCallback(() => {
    const active = document.activeElement as HTMLInputElement | null
    const isTypingText = active?.tagName === 'TEXTAREA' || (active?.tagName === 'INPUT' && active.type !== 'range' && active.type !== 'checkbox' && active.type !== 'radio')
    if (camActive || openAudioMenu || isTypingText) return
    leaveTimer.current = setTimeout(() => { doCollapse() }, 320)
  }, [doCollapse, camActive, openAudioMenu])

  useEffect(() => {
    if (!api) return
    const offCursorOutside = api.onCursorOutside?.(() => {
      if (!expandedRef.current) return
      const active = document.activeElement as HTMLInputElement | null
      const isTypingText = active?.tagName === 'TEXTAREA' || (active?.tagName === 'INPUT' && active.type !== 'range' && active.type !== 'checkbox' && active.type !== 'radio')
      if (camActive || openAudioMenu || isTypingText) return
      doCollapse()
    })
    const onWindowBlur = () => {
      const active = document.activeElement
      if (active instanceof HTMLElement && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) {
        active.blur()
      }
    }
    const offVisibility = api.onVisibilityChange?.((vis: boolean) => {
      if (vis && !islandVisibleRef.current) visibleSinceRef.current = Date.now()
      islandVisibleRef.current = vis
      setIslandVisible(vis)
      if (!vis) doCollapse()
    })
    window.addEventListener('blur', onWindowBlur)
    return () => {
      offCursorOutside?.()
      offVisibility?.()
      window.removeEventListener('blur', onWindowBlur)
    }
  }, [api, camActive, openAudioMenu, doCollapse])

  const addPathsToShelf = useCallback((paths: string[]) => {
    const clean = paths.filter(Boolean)
    if (clean.length === 0) return
    setShelfFiles(prev => {
      const existing = new Set(prev.map(f => f.path))
      const added = clean
        .filter(p => !existing.has(p))
        .map(p => ({ name: p.split(/[\\/]/).pop() || p, path: p }))
      const next = [...added, ...prev].slice(0, 20)
      localStorage.setItem('ln_file_shelf', JSON.stringify(next))
      return next
    })
  }, [])

  // ── Resize BrowserWindow ───────────────────────────────────────────────
  useEffect(() => {
    const w = expanded ? EXP_W : activeReminder ? 480 : restPillW
    const expH = tab === 'dashboard' && showReminderForm ? EXP_H + 50 : EXP_H
    const h = expanded ? expH : activeReminder ? 74 : PILL_H
    api?.resizeIsland?.(w, h)
  }, [expanded, activeReminder, tab, showReminderForm, restPillW, api])

  // ── Load controls data ─────────────────────────────────────────────────
  const loadControls = useCallback(async () => {
    if (!api) return
    const [vol, bri, bat, wif, bt, nl] = await Promise.all([
      api.getVolume?.(), api.getBrightness?.(), api.getBattery?.(),
      api.getWifiStatus?.(), api.getBluetoothStatus?.(), api.getNightLight?.()
    ])
    if (vol != null) { setVolumeVal(vol); setMuted(vol === 0) }
    if (bri != null) setBrightVal(bri)
    if (bat != null) setBattery(bat)
    if (wif != null) setWifi(wif)
    if (bt  != null) setBtOn(!!bt.enabled)
    if (nl  != null) setNightLight(!!nl)
  }, [api])

  useEffect(() => {
    if (expanded && tab === 'controls') loadControls()
  }, [expanded, tab, loadControls])

  // ── Media & Notification IPC listeners (never auto-open) ───────────────
  useEffect(() => {
    if (!api) return
    const offMedia = api.onMediaPush?.((info: MediaInfo | null) => {
      if (!info || !info.title) { setMedia(null); return }
      setMedia(prev => {
        const sameTrack = prev && prev.title === info.title
        if (!sameTrack) {
          lastSmtcPosRef.current = info.position
          return info
        }
        const smtcChanged = info.position !== lastSmtcPosRef.current
        lastSmtcPosRef.current = info.position
        const inCooldown = Date.now() < controlCooldownRef.current
        const finishedReplay = !prev.isPlaying && info.isPlaying && prev.duration > 0 && prev.position >= prev.duration - 2
        const syncedPos = inCooldown
          ? prev.position
          : finishedReplay
            ? info.position
            : (smtcChanged && (Math.abs(info.position - prev.position) >= 2 || !prev.isPlaying))
              ? info.position
              : prev.position
        return {
          ...info,
          isPlaying: inCooldown ? prev.isPlaying : info.isPlaying,
          position:  syncedPos,
        }
      })
    })
    const offVol = api.onVolumeChanged?.((v: number) => setVolumeVal(v))
    const offNotif = api.onNotification?.((n: any) => {
      if (!n) return
      const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      const item = { id: n.id, app: n.app || '', title: n.title || 'Notification', body: n.body || '', time: now }
      setNotifs(prev => {
        if (prev.some(p => (item.id && (p as any).id === item.id) || (p.title === item.title && p.body === item.body && p.time === item.time))) {
          return prev
        }
        return [item, ...prev].slice(0, 15)
      })
      setUnreadNotif(true)
      setLiveNotif({ app: item.app, title: item.title, body: item.body })
      if (liveNotifTimer.current) clearTimeout(liveNotifTimer.current)
      liveNotifTimer.current = setTimeout(() => setLiveNotif(null), 4500)
    })
    const offClip = api.onClipboardChanged?.((c: any) => {
      const item = normalizeClip(c)
      if (!item) return
      setClipItems(prev => [item, ...prev.filter(x => x.key !== item.key)].slice(0, 16))
    })
    const offFocus = api.onFocusSync?.((s: { mins: number; secLeft: number; running: boolean }) => {
      if (s?.mins) setFocusMins(s.mins)
      if (typeof s?.secLeft === 'number') setTimerSec(s.secLeft)
      setTimerRunning(!!s?.running)
    })
    api.getCurrentMedia?.().then((info: MediaInfo | null) => {
      if (info && info.title) setMedia(info)
    })
    return () => {
      offMedia?.()
      offVol?.()
      offNotif?.()
      offClip?.()
      offFocus?.()
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ── Focus timer countdown ──────────────────────────────────────────────
  useEffect(() => {
    if (!timerRunning) return
    const id = setInterval(() => {
      setTimerSec(s => {
        if (s <= 1) { setTimerRunning(false); return focusMins * 60 }
        return s - 1
      })
    }, 1000)
    return () => clearInterval(id)
  }, [timerRunning, focusMins])

  // ── Reminder trigger check ─────────────────────────────────────────────
  useEffect(() => {
    if (reminders.length === 0) return
    const check = () => {
      const now = Date.now()
      const due = reminders.filter(r => r.triggerAt <= now)
      if (due.length === 0) return
      const rescheduled: ReminderItem[] = []
      for (const r of reminders) {
        if (r.triggerAt > now) {
          rescheduled.push(r)
        } else if (r.repeat === 'daily' || r.repeat === 'custom') {
          const hhmm = `${String(new Date(r.triggerAt).getHours()).padStart(2, '0')}:${String(new Date(r.triggerAt).getMinutes()).padStart(2, '0')}`
          rescheduled.push({
            ...r,
            triggerAt: nextRecurringTrigger(hhmm, r.repeat, r.days ?? [], now + 1000),
          })
        }
      }
      setReminders(rescheduled)
      localStorage.setItem('ln_reminders', JSON.stringify(rescheduled))
      const tStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      due.forEach(r => {
        setNotifs(prev => [{ app: 'Reminder', title: r.text, body: `Reminder · ${r.time}`, time: tStr }, ...prev].slice(0, 20))
        setUnreadNotif(true)
      })
      doCollapse()
      setActiveReminder(due[0])
    }
    check()
    const id = setInterval(check, 2000)
    return () => clearInterval(id)
  }, [reminders])

  // ── System stats polling when Dashboard tab is open ────────────────────
  useEffect(() => {
    if (!expanded || tab !== 'dashboard') return
    let alive = true
    const poll = async () => {
      const st = await api?.getSystemStats?.()
      if (!alive || !st) return
      setCpuHist(p => [...p.slice(1), st.cpu])
      setRamHist(p => [...p.slice(1), st.ram])
      setGpuHist(p => [...p.slice(1), Math.max(0, Math.round(st.cpu * 0.4))])
    }
    poll()
    const id = setInterval(poll, 1500)
    return () => { alive = false; clearInterval(id) }
  }, [expanded, tab, api])

  useEffect(() => {
    const off = api?.onWeatherUpdate?.((txt: string) => {
      if (txt) setWeatherText(txt)
    })
    return () => { off?.() }
  }, [api])

  // ── Weather fetch when Dashboard opens ─────────────────────────────────
  useEffect(() => {
    if (!expanded || tab !== 'dashboard') return
    api?.getWeather?.().then((txt: string | null) => {
      if (txt) setWeatherText(txt)
      else setWeatherText('Weather unavailable')
    }).catch(() => setWeatherText('Weather unavailable'))
  }, [expanded, tab, api])

  // ── Screen Time polling when Screen Time tab is open ───────────────────
  useEffect(() => {
    if (!expanded || tab !== 'screentime') return
    let alive = true
    const load = async () => {
      try {
        const snap = await api?.getScreenTime?.()
        if (alive && snap) setScreenTimeData(snap)
      } catch { /* ignore */ }
    }
    load()
    const id = setInterval(load, 5000)
    return () => { alive = false; clearInterval(id) }
  }, [expanded, tab, api])

  // ── Screen Recorder state & sources ─────────────────────────────────────
  useEffect(() => {
    let alive = true
    api?.getRecorderState?.().then((s: any) => {
      if (alive && s) setRecState(s)
    }).catch(() => {})
    const off = api?.onRecorderState?.((s: any) => {
      if (s) setRecState(s)
    })
    return () => { alive = false; off?.() }
  }, [api])

  useEffect(() => {
    if (!expanded || tab !== 'recorder') return
    let alive = true
    api?.getRecorderSources?.().then((src: any) => {
      if (alive && src) setRecSources(src)
    }).catch(() => {})
    return () => { alive = false }
  }, [expanded, tab, api])

  useEffect(() => {
    if (expanded || media) return
    setRestingNow(new Date())
    const id = setInterval(() => setRestingNow(new Date()), 10_000)
    return () => clearInterval(id)
  }, [expanded, media])

  const fmtRestingClock = (d: Date) => {
    const hrs = d.getHours()
    const mins = String(d.getMinutes()).padStart(2, '0')
    if ((config.notch.restingClockFormat ?? '12h') === '24h') {
      return `${String(hrs).padStart(2, '0')}:${mins}`
    }
    const h12 = hrs % 12 || 12
    return `${String(h12).padStart(2, '0')}:${mins}`
  }

  const fmtRecTime = (sec: number) => {
    const m = Math.floor(sec / 60)
    const s = sec % 60
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  }

  // ── Clipboard refresh when Clipboard tab opens ─────────────────────────
  useEffect(() => {
    if (!expanded || tab !== 'clipboard') return
    api?.readClipboard?.().then((c: any) => {
      const item = normalizeClip(c)
      if (!item) return
      setClipItems(prev => {
        const existing = prev.find(x => x.key === item.key)
        if (existing) return prev
        return [item, ...prev].slice(0, 16)
      })
    })
  }, [expanded, tab, api])

  // ── Load file thumbnails/icons for File Shelf & Clipboard files ────────
  useEffect(() => {
    if (!api?.getFilePreview) return
    const paths = [
      ...shelfFiles.map(f => f.path),
      ...clipItems.filter(c => c.type === 'file' && c.filePath).map(c => c.filePath!),
    ]
    paths.forEach(p => {
      if (filePreviews[p]) return
      api.getFilePreview(p).then((url: string) => {
        if (url) setFilePreviews(prev => ({ ...prev, [p]: url }))
      }).catch(() => {})
    })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shelfFiles, clipItems, tab])

  // ── Cleanup camera stream on tab leave / collapse ──────────────────────
  useEffect(() => {
    if ((!expanded || tab !== 'calls') && camStreamRef.current) {
      camStreamRef.current.getTracks().forEach(t => t.stop())
      camStreamRef.current = null
      setCamActive(false)
    }
  }, [expanded, tab])

  // ── Live 1-second progress tick while playing ──────────────────────────
  useEffect(() => {
    if (!media?.isPlaying) return
    const id = setInterval(() => {
      setMedia(prev => {
        if (!prev || !prev.isPlaying) return prev
        const nextPos = prev.duration > 0 ? Math.min(prev.duration, prev.position + 1) : prev.position + 1
        return { ...prev, position: nextPos }
      })
    }, 1000)
    return () => clearInterval(id)
  }, [media?.isPlaying])

  // ── Handlers ───────────────────────────────────────────────────────────
  const handleControl = useCallback((a: string) => {
    if (a === 'play' || a === 'pause') {
      controlCooldownRef.current = Date.now() + 1800
      setMedia(prev => prev ? { ...prev, isPlaying: a === 'play' } : prev)
    } else if (a === 'prev' || a === 'next') {
      lastSmtcPosRef.current = 0
      setMedia(prev => prev ? { ...prev, position: 0 } : prev)
    }
    api?.controlMedia?.(a)
  }, [api])
  const volTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const volPendingRef = useRef<number | null>(null)
  const briTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const briPendingRef = useRef<number | null>(null)

  const handleVolume = useCallback((v: number) => {
    const clamped = Math.min(100, Math.max(0, Math.round(v)))
    setVolumeVal(clamped)
    setMuted(clamped === 0)
    volPendingRef.current = clamped
    if (!volTimerRef.current) {
      api?.setVolume?.(clamped)
      volPendingRef.current = null
      volTimerRef.current = setTimeout(() => {
        volTimerRef.current = null
        if (volPendingRef.current !== null) {
          const next = volPendingRef.current
          volPendingRef.current = null
          api?.setVolume?.(next)
        }
      }, 28)
    }
  }, [api])

  const handleBrightness = useCallback((v: number) => {
    const clamped = Math.min(100, Math.max(0, Math.round(v)))
    setBrightVal(clamped)
    briPendingRef.current = clamped
    if (!briTimerRef.current) {
      api?.setBrightness?.(clamped)
      briPendingRef.current = null
      briTimerRef.current = setTimeout(() => {
        briTimerRef.current = null
        if (briPendingRef.current !== null) {
          const next = briPendingRef.current
          briPendingRef.current = null
          api?.setBrightness?.(next)
        }
      }, 28)
    }
  }, [api])

  const handleToggleWifi = useCallback(() => {
    const curEnabled = wifi.enabled ?? wifi.connected
    const next = !curEnabled
    setWifi(w => ({ ...w, enabled: next, connected: next ? w.connected : false, ssid: next ? w.ssid : '' }))
    api?.setWifiEnabled?.(next)
    setTimeout(() => { void loadControls() }, 1800)
  }, [wifi.enabled, wifi.connected, api, loadControls])

  const handleToggleBt = useCallback(() => {
    const next = !btOn
    setBtOn(next)
    api?.setBluetoothEnabled?.(next)
  }, [btOn, api])

  const handleToggleNightLight = useCallback(() => {
    const next = !nightLight
    setNightLight(next)
    api?.setNightLight?.(next)
  }, [nightLight, api])

  const handleToggleMute = useCallback(() => {
    const next = !muted
    setMuted(next)
    api?.setVolume?.(next ? 0 : (volume || 50))
  }, [muted, volume, api])

  const refreshAudioDevices = useCallback(async () => {
    try {
      const res = await api?.getAudioDevices?.()
      if (res && (Array.isArray(res.speakers) || Array.isArray(res.mics))) {
        const outs = res.speakers ?? []
        const ins  = res.mics ?? []
        setSpeakers(outs)
        setMics(ins)
        setSelectedSpeakerId(prev => (prev && outs.some((d: any) => d.id === prev)) ? prev : (outs[0]?.id ?? ''))
        setSelectedMicId(prev => (prev && ins.some((d: any) => d.id === prev)) ? prev : (ins[0]?.id ?? ''))
        return
      }
    } catch { /* fallback below */ }
    try {
      const list = await navigator.mediaDevices.enumerateDevices()
      const toInfo = (d: MediaDeviceInfo, idx: number, fallback: string) => ({
        id: d.deviceId,
        name: (d.label || `${fallback} ${idx + 1}`).replace(/^(Default|Communications)\s*-\s*/i, '').trim(),
        isDefault: d.deviceId === 'default',
        peak: 0,
        isPlaying: false
      })
      const outs = list.filter(d => d.kind === 'audiooutput').map((d, i) => toInfo(d, i, 'Speaker'))
      const ins  = list.filter(d => d.kind === 'audioinput').map((d, i) => toInfo(d, i, 'Microphone'))
      setSpeakers(outs)
      setMics(ins)
      setSelectedSpeakerId(outs[0]?.id ?? '')
      setSelectedMicId(ins[0]?.id ?? '')
    } catch { /* ignore */ }
  }, [api])

  useEffect(() => {
    if (expanded && tab === 'calls') {
      void refreshAudioDevices()
      void api?.getMicMuted?.().then((m: boolean) => setMicMuted(!!m)).catch(() => {})
    }
  }, [expanded, tab, refreshAudioDevices, api])

  useEffect(() => {
    const md = navigator.mediaDevices
    if (!md?.addEventListener) return
    const onChange = () => { void refreshAudioDevices() }
    md.addEventListener('devicechange', onChange)
    return () => md.removeEventListener('devicechange', onChange)
  }, [refreshAudioDevices])

  const toggleAudioMenu = useCallback((kind: 'speaker' | 'mic', _e: React.MouseEvent<HTMLButtonElement>) => {
    setOpenAudioMenu(prev => prev === kind ? null : kind)
  }, [])

  const handleSelectSpeaker = useCallback((id: string) => {
    setSelectedSpeakerId(id)
    setOpenAudioMenu(null)
    api?.setDefaultAudioDevice?.(id)
    setTimeout(() => { void refreshAudioDevices() }, 250)
  }, [api, refreshAudioDevices])

  const handleSelectMic = useCallback((id: string) => {
    setSelectedMicId(id)
    setOpenAudioMenu(null)
    api?.setDefaultAudioDevice?.(id)
    setTimeout(() => {
      void refreshAudioDevices()
      void api?.getMicMuted?.().then((m: boolean) => setMicMuted(!!m)).catch(() => {})
    }, 250)
  }, [api, refreshAudioDevices])

  const handleToggleMicMute = useCallback(() => {
    const next = !micMuted
    setMicMuted(next)
    api?.setMicMuted?.(next)
  }, [micMuted, api])

  const testSpeaker = useCallback(async () => {
    setSpeakerTest(true)
    try {
      const ctx = new AudioContext()
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(523.25, ctx.currentTime)
      osc.frequency.exponentialRampToValueAtTime(659.25, ctx.currentTime + 0.25)
      gain.gain.setValueAtTime(0.18, ctx.currentTime)
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.6)
      osc.connect(gain); gain.connect(ctx.destination)
      osc.start(); osc.stop(ctx.currentTime + 0.6)
      setTimeout(() => { ctx.close().catch(() => {}); setSpeakerTest(false) }, 900)
    } catch {
      setTimeout(() => setSpeakerTest(false), 900)
    }
  }, [])

  const testMic = useCallback(async () => {
    if (micTestCleanupRef.current) {
      micTestCleanupRef.current()
      micTestCleanupRef.current = null
      return
    }
    setMicTest(true)
    setMicLevel(0)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      void refreshAudioDevices()
      const ctx = new AudioContext()
      const src = ctx.createMediaStreamSource(stream)
      const analyser = ctx.createAnalyser()
      analyser.fftSize = 256
      src.connect(analyser)
      const buf = new Uint8Array(analyser.frequencyBinCount)
      let rafId = 0
      let stopped = false

      const tick = () => {
        if (stopped) return
        analyser.getByteFrequencyData(buf)
        let sum = 0
        for (let i = 0; i < buf.length; i++) sum += buf[i]
        const avg = sum / buf.length
        setMicLevel(Math.min(100, Math.round((avg / 90) * 100)))
        rafId = requestAnimationFrame(tick)
      }
      rafId = requestAnimationFrame(tick)

      const stop = () => {
        if (stopped) return
        stopped = true
        cancelAnimationFrame(rafId)
        stream.getTracks().forEach(t => t.stop())
        ctx.close().catch(() => {})
        setMicTest(false)
        setMicLevel(0)
        micTestCleanupRef.current = null
      }
      micTestCleanupRef.current = stop
      setTimeout(stop, 3000)
    } catch {
      setMicTest(false)
      setMicLevel(0)
    }
  }, [selectedMicId, refreshAudioDevices])

  const toggleCamera = useCallback(async () => {
    if (camActive) {
      camStreamRef.current?.getTracks().forEach(t => t.stop())
      camStreamRef.current = null
      setCamActive(false)
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true })
      camStreamRef.current = stream
      const trackLabel = stream.getVideoTracks()[0]?.label
      if (trackLabel) setCamLabel(trackLabel)
      setCamActive(true)
      setTimeout(() => {
        if (videoRef.current) videoRef.current.srcObject = stream
      }, 50)
    } catch {
      setCamActive(false)
    }
  }, [camActive])

  const recorderEnabled = config.recording?.enabled !== false
  const TAB_ITEMS: { id: Tab; Icon: React.FC<any>; title: string }[] = [
    { id: 'music',         Icon: Music,             title: 'Music'         },
    { id: 'web',           Icon: Globe,             title: 'Quick Links'   },
    { id: 'notifications', Icon: Bell,              title: 'Notifications' },
    { id: 'files',         Icon: Folder,            title: 'Files'         },
    { id: 'clipboard',     Icon: Clipboard,         title: 'Clipboard'     },
    { id: 'dashboard',     Icon: LayoutGrid,        title: 'Dashboard'     },
    { id: 'screentime',    Icon: Clock,             title: 'Screen Time'   },
    ...(recorderEnabled ? [{ id: 'recorder' as Tab, Icon: Scissors, title: 'Screen Recorder' }] : []),
    { id: 'controls',      Icon: SlidersHorizontal, title: 'Controls'      },
    { id: 'calls',         Icon: Headphones,        title: 'Calls & Audio' },
  ]

  return (
    <div className={`island-root${islandVisible ? '' : ' is-hidden'}`}>
      <motion.div
        ref={liquidGlass.ref}
        className={`${expanded ? 'island-panel' : 'island-pill'}${isLight ? ' theme-light' : ''}${isGlass ? ' theme-glass' : ''}${isForest ? ' theme-forest' : ''}${isNotchMode ? ' notch-mode' : ''}`}
        onMouseEnter={handleMouseEnter}
        onMouseMove={() => {
          if (!expandedRef.current) handleMouseEnter()
        }}
        onMouseLeave={handleMouseLeave}
        onDragOver={e => {
          if (e.dataTransfer?.types?.includes('Files')) {
            e.preventDefault()
            setDragOverShelf(true)
            if (!expandedRef.current) doExpand()
            if (tab !== 'files') setTab('files')
          }
        }}
        onDragLeave={() => setDragOverShelf(false)}
        onDrop={e => {
          e.preventDefault()
          setDragOverShelf(false)
          const files = Array.from(e.dataTransfer?.files ?? [])
          const paths = files.map(f => api?.getPathForFile?.(f) || (f as any).path || '').filter(Boolean)
          if (paths.length > 0) {
            addPathsToShelf(paths)
            setTab('files')
          }
        }}
        animate={{
          width:        targetW,
          height:       targetH,
          borderRadius: isNotchMode ? 0 : currentRadius,
        }}
        onUpdate={(latest) => {
          if (!isNotchMode || !liquidGlass.ref.current) return
          const w = Number(latest.width)
          const h = Number(latest.height)
          if (w > 0 && h > 0) {
            liquidGlass.ref.current.style.clipPath = buildNotchClip(w, h, notchEar, currentRadius)
          }
        }}
        onAnimationComplete={() => {
          // Let the fixed duration timer handle clearing glassAnimating so
          // individual property completions don't re-enable refraction mid-spring.
        }}
        transition={expanded
          ? { type: 'spring', stiffness: 420, damping: 38, mass: 0.72 }
          : { type: 'spring', stiffness: 540, damping: 42, mass: 0.62 }
        }
        style={{
          originX: '50%',
          originY: 0,
          '--notch-ear': `${notchEar}px`,
          paddingLeft: notchEar,
          paddingRight: notchEar,
          background: isGlass ? 'transparent' : activeSurface.bg,
          border: isNotchMode ? 'none' : (isGlass ? '1px solid rgba(255, 255, 255, 0.34)' : activeSurface.border),
          color: activeSurface.text,
          fontFamily: activeFont.family,
          ...(isNotchMode ? {
            clipPath: buildNotchClip(targetW, targetH, notchEar, currentRadius),
          } : {}),
          ...(isGlass ? {
            backdropFilter: 'none',
            WebkitBackdropFilter: 'none',
            boxShadow: isNotchMode
              ? 'none'
              : '0 10px 30px rgba(0, 0, 0, 0.35)',
          } : {}),
        } as MotionStyle}
      >
        <GlassSurfaceSvg data={liquidGlass.svgData} />
        {isGlass && (
          <GlassBackdropLayer
            wallpaper={backdropWallpaper}
            backdropFilter={liquidGlass.backdropFilter}
            backgroundColor={liquidGlass.backgroundColor}
            boxShadow={isNotchMode
              ? 'none'
              : [
                  'inset 0 1px 0 0 rgba(255, 255, 255, 0.52)',
                  'inset 0 -1px 0 0 rgba(255, 255, 255, 0.24)',
                  'inset 0 0 10px 1px rgba(255, 255, 255, 0.09)',
                ].join(', ')}
          />
        )}
        {isNotchMode && (
          <svg
            aria-hidden="true"
            viewBox={`0 0 ${targetW} ${targetH}`}
            preserveAspectRatio="none"
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              pointerEvents: 'none',
              zIndex: 5,
            }}
          >
            <path
              d={buildNotchPath(targetW, targetH, notchEar, currentRadius)}
              fill="none"
              stroke={
                isGlass
                  ? 'rgba(255, 255, 255, 0.44)'
                  : isLight
                    ? 'rgba(0, 0, 0, 0.14)'
                    : 'rgba(255, 255, 255, 0.14)'
              }
              strokeWidth={isGlass ? '3' : '2'}
              vectorEffect="non-scaling-stroke"
            />
            {isGlass && (
              <path
                d={buildNotchPath(targetW, targetH, notchEar, currentRadius)}
                fill="none"
                stroke="rgba(255, 255, 255, 0.14)"
                strokeWidth="10"
                vectorEffect="non-scaling-stroke"
              />
            )}
          </svg>
        )}
        {/* ── Dynamic Album-Art Ambient Background (small notch + music tab only) ── */}
        <AnimatePresence>
          {ambientActive && media?.albumArt && (
            <motion.div
              key={`amb-${media.title}`}
              className="ambient-bg"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.55, ease: 'easeOut' }}
            >
              <div
                className="ambient-layer ambient-layer-1"
                style={{ backgroundImage: `url(data:image/jpeg;base64,${media.albumArt})` }}
              />
              <div
                className="ambient-layer ambient-layer-2"
                style={{ backgroundImage: `url(data:image/jpeg;base64,${media.albumArt})` }}
              />
              <div className="ambient-scrim" />
            </motion.div>
          )}
        </AnimatePresence>

        {/* ── Active Reminder Alert Banner ── */}
        <AnimatePresence>
          {!expanded && activeReminder && (
            <motion.div
              key={`rem-alert-${activeReminder.id}`}
              className="rem-alert-banner"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1, transition: { delay: 0.06, duration: 0.14 } }}
              exit={{ opacity: 0, transition: { duration: 0.08 } }}
            >
              <div className="rem-alert-ico">
                <Bell size={19} strokeWidth={1.8} />
              </div>
              <div className="rem-alert-txt">
                <span className="rem-alert-title">{activeReminder.text}</span>
                <span className="rem-alert-sub">Reminder · {activeReminder.time}</span>
              </div>
              <div className="rem-alert-actions">
                <button
                  type="button"
                  className="rem-btn-snooze"
                  onClick={() => {
                    const triggerAt = Date.now() + 10 * 60_000
                    const time = new Date(triggerAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                    const next = [...reminders, { id: String(Date.now()), text: activeReminder.text, time, triggerAt }]
                    setReminders(next)
                    localStorage.setItem('ln_reminders', JSON.stringify(next))
                    setActiveReminder(null)
                  }}
                >
                  Snooze 10 min
                </button>
                <button
                  type="button"
                  className="rem-btn-done"
                  onClick={() => setActiveReminder(null)}
                >
                  Done
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* ── Collapsed pill content ── */}
        {!expanded && !activeReminder && (
          <motion.div
            key="pill-inner"
            className="pill-content"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: { delay: 0.06, duration: 0.14 } }}
          >
              {recCountdown > 0 ? (
                <div className="pill-rec" onClick={() => { setTab('recorder'); doExpand() }}>
                  <span className="pill-rec-dot paused" />
                  <span className="pill-rec-time">In {recCountdown}s</span>
                </div>
              ) : recState.recording ? (
                <div className="pill-rec" onClick={() => { setTab('recorder'); doExpand() }}>
                  <span className={`pill-rec-dot${recState.paused ? ' paused' : ''}`} />
                  <span className="pill-rec-time">{fmtRecTime(recState.elapsedSec)}</span>
                </div>
              ) : liveNotif ? (
                <div className="pill-media" onClick={() => { setTab('notifications'); setUnreadNotif(false); doExpand() }}>
                  <div className="pill-art-placeholder" style={{ background: 'rgba(255, 255, 255, 0.14)', color: '#ffffff' }}>
                    <Bell size={12} strokeWidth={2.2} />
                  </div>
                  <div className="pill-track-wrap">
                    <span className="pill-track">{liveNotif.title}</span>
                    {liveNotif.body && <span className="pill-artist">{liveNotif.body}</span>}
                  </div>
                </div>
              ) : media ? (
                <div className={`pill-media${config.notch.showRestingTitle ? '' : ' compact'}`}>
                  {media.albumArt
                    ? <img className="pill-art" src={`data:image/jpeg;base64,${media.albumArt}`} alt="art" />
                    : <div className="pill-art-placeholder"><Music size={12} strokeWidth={2} /></div>
                  }
                  {config.notch.showRestingTitle && (
                    <div className="pill-track-wrap">
                      <span className="pill-track">{media.title}</span>
                      {media.artist && <span className="pill-artist">{media.artist}</span>}
                    </div>
                  )}
                  <div className="pill-eq">
                    {[1,2,3,4,5,6].map(i => (
                      <div key={i}
                        className={`pill-bar${media.isPlaying ? ' playing' : ''}`}
                        style={{
                          animationDelay: `${i * 0.08}s`,
                          animationDuration: `${0.45 + (i % 3) * 0.14}s`,
                          ...(media.isPlaying ? { background: accent } : {})
                        }}
                      />
                    ))}
                  </div>
                </div>
              ) : (() => {
                const idleColorStyle = isGlass
                  ? { color: '#ffffff', textShadow: '0 1px 4px rgba(0,0,0,0.35)' }
                  : { color: isLight ? 'rgba(0,0,0,0.72)' : 'rgba(255,255,255,0.72)' }
                return (
                  <div className="pill-idle" style={idleColorStyle}>
                    {restingNow.getHours() >= 6 && restingNow.getHours() < 18
                      ? <Sun size={12} strokeWidth={2.2} style={{ flexShrink: 0 }} />
                      : <Moon size={12} strokeWidth={2.2} style={{ flexShrink: 0 }} />
                    }
                    <span className="pill-label" style={{ fontVariantNumeric: 'tabular-nums', color: 'inherit' }}>
                      {fmtRestingClock(restingNow)}
                    </span>
                  </div>
                )
              })()}
            </motion.div>
        )}

        {/* ── Expanded panel content ── */}
        <AnimatePresence>
          {expanded && (
            <motion.div
              key="panel-inner"
              className="panel-inner"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1, transition: { delay: 0.08, duration: 0.16 } }}
              exit={{ opacity: 0, transition: { duration: 0.045 } }}
              style={{ pointerEvents: glassAnimating ? 'none' : 'auto' }}
            >
              {/* Centered top icon tab bar */}
              <div className="panel-tabbar">
                <div className="tabbar-spacer" />
                <div className="tabbar-center">
                  {TAB_ITEMS.map(({ id, Icon, title }) => {
                    const active = tab === id
                    return (
                      <button key={id}
                        className={`tabbar-btn${active ? ' tabbar-active' : ''}`}
                        onClick={() => { setTab(id); if (id === 'notifications') setUnreadNotif(false) }}
                        title={title}
                      >
                        <Icon size={15} strokeWidth={active ? 2.2 : 1.75} />
                        {id === 'notifications' && unreadNotif && !active && (
                          <span className="tabbar-dot" style={{ background: '#ffffff', top: 3, right: 4, bottom: 'auto' }} />
                        )}
                        {active && <span className="tabbar-dot" style={{ background: accent }} />}
                      </button>
                    )
                  })}
                  <div className="tabbar-sep" />
                  <button
                    className="tabbar-btn"
                    title="Settings"
                    onClick={() => {
                      suppressExpandUntilRef.current = Date.now() + 650
                      void Promise.resolve(api?.openSettings?.()).finally(() => {
                        setTimeout(() => doCollapse(), 60)
                      })
                    }}
                  >
                    <Settings size={15} strokeWidth={1.75} />
                  </button>
                </div>
                <div className="tabbar-right">
                  {tab === 'music' && (
                    <button
                      className={`palette-btn${ambientBg ? ' active' : ''}`}
                      style={ambientBg ? {
                        background: `color-mix(in srgb, ${accent} 22%, transparent)`,
                        borderColor: `color-mix(in srgb, ${accent} 55%, transparent)`,
                        color: accent
                      } : undefined}
                      title="Album art ambient background"
                      onClick={() => patchConfig({ notch: { titleCardArt: !ambientBg } })}
                    >
                      <Palette size={14} strokeWidth={1.75} />
                    </button>
                  )}
                </div>
              </div>

              {/* Panel body */}
              <div className="panel-body">
                <AnimatePresence mode="wait">

                  {/* ── 1. MUSIC TAB ── */}
                  {tab === 'music' && (
                    <motion.div key="music" className="music-tab"
                      initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.12 }}
                    >
                      {media ? (
                        <>
                          <div className="music-row">
                            <div className="album-art-wrap">
                              {media.albumArt
                                ? <img src={`data:image/jpeg;base64,${media.albumArt}`} alt="art" className="album-art-img" />
                                : <div className="album-placeholder"><Music size={28} strokeWidth={1.5} /></div>
                              }
                              <div className="album-note-badge" style={{ background: accent }}>
                                <Music
                                  size={12}
                                  strokeWidth={2.2}
                                  color={accent.toLowerCase() === '#111115' ? '#ffffff' : '#121216'}
                                />
                              </div>
                            </div>
                            <div className="music-info">
                              <div className="track-title">{media.title}</div>
                              <div className="track-artist">{media.artist || 'Unknown Artist'}</div>
                            </div>
                            <div className="music-ctrl-col">
                              <button className="ctrl-icon-btn" onClick={() => handleControl('prev')} title="Previous">
                                <SkipBack size={18} strokeWidth={2} fill="currentColor" />
                              </button>
                              <button className="ctrl-icon-btn ctrl-play-icon"
                                onClick={() => handleControl(media.isPlaying ? 'pause' : 'play')} title={media.isPlaying ? 'Pause' : 'Play'}>
                                {media.isPlaying
                                  ? <Pause size={24} strokeWidth={2} fill="currentColor" />
                                  : <Play  size={24} strokeWidth={2} fill="currentColor" />}
                              </button>
                              <button className="ctrl-icon-btn" onClick={() => handleControl('next')} title="Next">
                                <SkipForward size={18} strokeWidth={2} fill="currentColor" />
                              </button>
                            </div>
                          </div>

                          {/* Progress bar */}
                          <WavyProgress
                            progress={media.duration > 0 ? Math.min(1, media.position / media.duration) : Math.min(0.95, media.position / 210)}
                            duration={media.duration}
                            playing={media.isPlaying}
                            accent={accent}
                            progressStyle={config.notch.progressStyle}
                            showVolumeControl={config.notch.showVolumeControl}
                            volume={muted ? 0 : volume}
                            onVolumeChange={handleVolume}
                            isLight={isLight}
                            leftText={media.position > 0 ? fmtTime(media.position) : '0:00'}
                            rightText={media.duration > 0 ? fmtTime(media.duration) : '0:00'}
                            onSeek={async (sec) => {
                              const prevPos = media.position
                              const trackTitle = media.title
                              controlCooldownRef.current = Date.now() + 2000
                              setMedia(prev => prev ? { ...prev, position: sec } : prev)
                              const ok = await api?.seekMedia?.(sec)
                              if (!ok) {
                                controlCooldownRef.current = 0
                                setMedia(prev => prev && prev.title === trackTitle ? { ...prev, position: prevPos } : prev)
                              }
                            }}
                          />
                        </>
                      ) : (
                        <div className="no-media">
                          <div className="no-media-icon"><Music size={24} strokeWidth={1.5} /></div>
                          <span>No media playing</span>
                          <span className="no-media-sub">Start playing music to see it here</span>
                        </div>
                      )}
                    </motion.div>
                  )}

                  {/* ── 2. DASHBOARD TAB (Image 4) ── */}
                  {tab === 'dashboard' && (
                    <motion.div key="dashboard" className="dash-tab"
                      initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.12 }}
                    >
                      {showReminderForm ? (
                        <div className="dash-reminder-panel">
                          <div className="rem-head">
                            <span className="rem-head-left">
                              <Bell size={13} strokeWidth={2} />
                              <span>Set Reminder</span>
                            </span>
                            <div className="rem-repeat-seg">
                              {([
                                { id: 'once', label: 'Once' },
                                { id: 'daily', label: 'Every day' },
                                { id: 'custom', label: 'Custom' },
                              ] as const).map((opt) => (
                                <button
                                  key={opt.id}
                                  type="button"
                                  className={`rem-repeat-btn${remRepeat === opt.id ? ' active' : ''}`}
                                  onClick={() => setRemRepeat(opt.id)}
                                >
                                  {opt.label}
                                </button>
                              ))}
                            </div>
                            <button
                              type="button"
                              className="rem-close"
                              onClick={() => setShowReminderForm(false)}
                              title="Back to Dashboard"
                            >
                              <X size={12} />
                            </button>
                          </div>

                          <form
                            className="rem-form"
                            onSubmit={(e) => {
                              e.preventDefault()
                              const clean = remText.trim()
                              if (!clean) return
                              let triggerAt: number
                              let time: string
                              const [hh, mm] = remCustomTime.split(':').map(Number)
                              if (remRepeat === 'once') {
                                const [yy, mo, dd] = remDate.split('-').map(Number)
                                const target = new Date(yy, (mo || 1) - 1, dd || 1, hh || 0, mm || 0, 0, 0)
                                triggerAt = target.getTime()
                                const today = new Date()
                                const sameDay =
                                  target.getFullYear() === today.getFullYear() &&
                                  target.getMonth() === today.getMonth() &&
                                  target.getDate() === today.getDate()
                                const tFmt = target.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                                time = sameDay
                                  ? tFmt
                                  : `${target.toLocaleDateString([], { month: 'short', day: 'numeric' })} · ${tFmt}`
                              } else {
                                const daysToUse = remRepeat === 'custom'
                                  ? (remDays.length > 0 ? remDays : [new Date().getDay()])
                                  : [0, 1, 2, 3, 4, 5, 6]
                                triggerAt = nextRecurringTrigger(remCustomTime, remRepeat, daysToUse)
                                const tFmt = new Date(triggerAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                                if (remRepeat === 'daily') {
                                  time = `Every day · ${tFmt}`
                                } else {
                                  const dNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
                                  const dStr = [...daysToUse].sort((a, b) => a - b).map(d => dNames[d]).join(', ')
                                  time = `${dStr} · ${tFmt}`
                                }
                              }
                              const next: ReminderItem[] = [
                                ...reminders,
                                {
                                  id: String(Date.now()),
                                  text: clean,
                                  time,
                                  triggerAt,
                                  repeat: remRepeat,
                                  days: remRepeat === 'custom' ? (remDays.length > 0 ? remDays : [new Date().getDay()]) : undefined,
                                },
                              ]
                              setReminders(next)
                              localStorage.setItem('ln_reminders', JSON.stringify(next))
                              setRemText('')
                              setShowReminderForm(false)
                            }}
                          >
                            <input
                              className="rem-input"
                              placeholder="Reminder title (e.g. Stand-up with team)"
                              value={remText}
                              onChange={(e) => setRemText(e.target.value)}
                              autoFocus
                            />
                            {remRepeat === 'custom' && (
                              <div className="rem-days-row">
                                {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((lbl, idx) => {
                                  const active = remDays.includes(idx)
                                  return (
                                    <button
                                      key={idx}
                                      type="button"
                                      className={`rem-day-btn${active ? ' active' : ''}`}
                                      onClick={() =>
                                        setRemDays(prev =>
                                          prev.includes(idx)
                                            ? (prev.length > 1 ? prev.filter(d => d !== idx) : prev)
                                            : [...prev, idx]
                                        )
                                      }
                                    >
                                      {lbl}
                                    </button>
                                  )
                                })}
                              </div>
                            )}
                            <div className="rem-dt-row" style={remRepeat !== 'once' ? { gridTemplateColumns: '1fr' } : undefined}>
                              {remRepeat === 'once' && (
                                <input
                                  type="date"
                                  className="rem-dt-input"
                                  value={remDate}
                                  onChange={(e) => setRemDate(e.target.value)}
                                  aria-label="Reminder date"
                                />
                              )}
                              <input
                                type="time"
                                className="rem-dt-input"
                                value={remCustomTime}
                                onChange={(e) => setRemCustomTime(e.target.value)}
                                aria-label="Reminder time"
                              />
                            </div>
                            <div className="rem-row">
                              {([
                                { label: '+5m', mins: 5 },
                                { label: '+15m', mins: 15 },
                                { label: '+30m', mins: 30 },
                                { label: '+1h', mins: 60 },
                              ]).map((p) => (
                                <button
                                  key={p.label}
                                  type="button"
                                  className="rem-chip"
                                  onClick={() => applyReminderPreset(p.mins)}
                                >
                                  {p.label}
                                </button>
                              ))}
                              <button type="submit" className="rem-save" disabled={!remText.trim()}>
                                Set Reminder
                              </button>
                            </div>
                          </form>

                          {reminders.length > 0 && (
                            <div className="rem-list">
                              {reminders.map((r) => (
                                <span key={r.id} className="rem-pill">
                                  <span>{r.text}</span>
                                  <span className="rem-pill-time">{r.time}</span>
                                  <button
                                    type="button"
                                    className="rem-pill-del"
                                    onClick={() => {
                                      const next = reminders.filter(x => x.id !== r.id)
                                      setReminders(next)
                                      localStorage.setItem('ln_reminders', JSON.stringify(next))
                                    }}
                                    title="Delete reminder"
                                  >
                                    <X size={10} />
                                  </button>
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      ) : (
                        <>
                          <CalendarCard />
                          <FocusTimerCard
                            mins={focusMins}
                            secLeft={timerSec}
                            running={timerRunning}
                            onToggle={() => {
                              doCollapse()
                              api?.openFocus?.(focusMins, timerSec > 0 ? timerSec : focusMins * 60)
                            }}
                            onReset={() => {
                              setTimerRunning(false)
                              setTimerSec(focusMins * 60)
                            }}
                            onDelta={(d) => {
                              const next = Math.max(5, Math.min(90, focusMins + d))
                              setFocusMins(next)
                              if (!timerRunning) setTimerSec(next * 60)
                            }}
                          />
                          {(() => {
                            const m = weatherText.match(/(-?\d+\s*°)[CF]?\s*·\s*(.+)/i)
                            const tempStr = m ? m[1].replace(/\s+/g, '') : '--°'
                            const condStr = m ? m[2] : weatherText
                            const tempNum = m ? parseInt(m[1], 10) : NaN
                            const artKind = resolveWeatherArtKind(condStr)
                            const artTheme = WEATHER_ART_THEMES[artKind]
                            const isDark = Boolean(artTheme.dark)

                            return (
                              <div
                                className={`dash-card weather-card${isDark ? ' is-dark' : ''}`}
                                style={{
                                  background: `linear-gradient(${artTheme.top}, ${artTheme.bottom})`,
                                  borderColor: isDark ? 'rgba(16, 37, 74, 0.18)' : 'rgba(255, 255, 255, 0.22)',
                                }}
                              >
                                <WeatherArtSvg kind={artKind} />
                                <div className="weather-top">
                                  <span className="weather-temp">{tempStr}</span>
                                </div>
                                <div className="weather-bottom">
                                  <span className="weather-sub">{condStr}</span>
                                  {!isNaN(tempNum) && (
                                    <span className="weather-hl">H {tempNum + 2}°  L {tempNum - 3}°</span>
                                  )}
                                </div>
                              </div>
                            )
                          })()}
                          <SystemMonitorCard cpu={cpuHist} gpu={gpuHist} ram={ramHist} />

                          {/* Center floating Bell button -> Reminder creator */}
                          <button
                            className="dash-center-bell"
                            onClick={() => setShowReminderForm(true)}
                            title={reminders.length > 0 ? `Set reminder (${reminders.length} active)` : 'Set reminder'}
                          >
                            <Bell size={16} strokeWidth={1.8} />
                            {reminders.length > 0 && <span className="dash-bell-badge" />}
                          </button>
                        </>
                      )}
                    </motion.div>
                  )}

                  {/* ── 3. CONTROLS TAB (Image 3) ── */}
                  {tab === 'controls' && (
                    <motion.div key="controls" className="controls-tab"
                      initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.12 }}
                    >
                      <div className="controls-top">
                        <div className="sliders-col">
                          <VertSlider icon={<Sun size={18} strokeWidth={2} />} value={brightness} onChange={handleBrightness} />
                          <VertSlider icon={muted ? <VolumeX size={18} strokeWidth={2} /> : <Volume2 size={18} strokeWidth={2} />}
                            value={muted ? 0 : volume} onChange={handleVolume} />
                        </div>

                        <div className="tiles-grid">
                          <ControlTile
                            icon={<Wifi size={14} strokeWidth={2.2} />}
                            label="Wi-Fi"
                            sub={wifi.connected ? (wifi.ssid || 'Connected') : ((wifi.enabled ?? wifi.connected) ? 'On' : 'Off')}
                            active={wifi.enabled ?? wifi.connected}
                            circleColor="#2563eb" tileBg="rgba(37, 99, 235, 0.22)"
                            onToggle={handleToggleWifi}
                          />
                          <ControlTile
                            icon={<Bluetooth size={15} strokeWidth={2} />}
                            label="Bluetooth" sub={btOn ? 'On' : 'Off'}
                            active={btOn} circleColor="#3b82f6" tileBg="rgba(59, 130, 246, 0.2)"
                            onToggle={handleToggleBt}
                          />
                          <ControlTile
                            icon={<Moon size={15} strokeWidth={2} />}
                            label="Night light" sub={nightLight ? 'On' : 'Off'}
                            active={nightLight} circleColor="#f59e0b" tileBg="rgba(245, 158, 11, 0.18)"
                            onToggle={handleToggleNightLight}
                          />
                          <ControlTile
                            icon={<BellOff size={14} strokeWidth={2.2} />}
                            label="Focus" sub={focusOn ? 'On' : 'Off'}
                            active={focusOn} circleColor="#a855f7" tileBg="rgba(147, 51, 234, 0.24)"
                            onToggle={() => setFocusOn(f => !f)}
                          />
                          <ControlTile
                            icon={muted ? <VolumeX size={15} strokeWidth={2} /> : <Volume2 size={15} strokeWidth={2} />}
                            label="Mute" sub={muted ? 'Muted' : 'Sound on'}
                            active={muted} circleColor="#a78bfa" tileBg="rgba(167, 139, 250, 0.2)"
                            onToggle={handleToggleMute}
                          />
                          <ControlTile
                            icon={battery.isCharging ? <BatteryCharging size={15} strokeWidth={2} /> : <Battery size={15} strokeWidth={2} />}
                            label={`${battery.percentage}%`}
                            sub={battery.isCharging ? 'Charging' : 'On battery'}
                            active={false} iconColor="#22c55e"
                          />
                        </div>
                      </div>
                    </motion.div>
                  )}

                  {/* ── 4. CALLS & AUDIO TAB (Image 2) ── */}
                  {tab === 'calls' && (
                    <motion.div key="calls" className="calls-tab"
                      initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.12 }}
                    >
                      <div className="calls-left">
                        <button className={`mic-big-btn${micMuted ? ' muted' : ''}`} onClick={handleToggleMicMute}>
                          {micMuted ? <MicOff size={26} strokeWidth={1.8} /> : <Mic size={26} strokeWidth={1.8} />}
                        </button>
                        <span className="mic-status">{micMuted ? 'Mic muted' : 'Mic on'}</span>
                        <span className="mic-hint">Click to {micMuted ? 'unmute' : 'mute'}</span>
                      </div>

                      <div className={`calls-right${openAudioMenu ? ' picking' : ''}`}>
                        {openAudioMenu ? (
                          <div className="audio-inline-picker">
                            <div className="audio-inline-head">
                              <span className="audio-inline-title">
                                {openAudioMenu === 'speaker' ? 'Play sound on' : 'Use microphone'}
                              </span>
                              <button
                                type="button"
                                className="audio-inline-done"
                                style={{ color: accent }}
                                onClick={() => setOpenAudioMenu(null)}
                              >
                                Done
                              </button>
                            </div>
                            <div className="audio-inline-list">
                              {(openAudioMenu === 'speaker'
                                ? (speakers.length ? speakers : [{ id: '', name: 'Default Speaker', isDefault: true, peak: 0, isPlaying: false }])
                                : (mics.length ? mics : [{ id: '', name: 'Default Microphone', isDefault: true, peak: 0, isPlaying: false }])
                              ).map((d, idx) => {
                                const active = d.id === (openAudioMenu === 'speaker' ? selectedSpeakerId : selectedMicId)
                                return (
                                  <button
                                    key={d.id || idx}
                                    type="button"
                                    className={`audio-inline-item${active ? ' active' : ''}`}
                                    onClick={() => openAudioMenu === 'speaker' ? handleSelectSpeaker(d.id) : handleSelectMic(d.id)}
                                  >
                                    <span className="audio-inline-check" style={active ? { color: accent } : undefined}>
                                      {active && <Check size={13} strokeWidth={2.5} />}
                                    </span>
                                    <span className="audio-inline-lbl">{d.name}</span>
                                    {openAudioMenu === 'speaker' && d.isPlaying && (
                                      <span className="audio-menu-playing">Playing</span>
                                    )}
                                  </button>
                                )
                              })}
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="calls-header">
                              <span className="calls-title">Ready for calls</span>
                              <span className="calls-sub">Test your mic and speaker before you join.</span>
                            </div>

                            <div className="audio-picker">
                              {(() => {
                                const activeSpk = speakers.find(d => d.id === selectedSpeakerId) || speakers[0]
                                const spkLive = speakerTest || !!media?.isPlaying || !!activeSpk?.isPlaying
                                return (
                                  <div className={`audio-row${spkLive ? ' testing' : ''}`}>
                                    {spkLive && <div className={`speaker-level-fill${speakerTest ? '' : ' beating'}`} />}
                                    <button
                                      type="button"
                                      className="audio-select-btn"
                                      onClick={(e) => toggleAudioMenu('speaker', e)}
                                    >
                                      <Headphones size={15} strokeWidth={1.8} className="audio-ico" />
                                      <span className="audio-name">
                                        {activeSpk?.name || 'Default Speaker'}
                                      </span>
                                      {spkLive && (
                                        <span className="beat-bars" aria-hidden="true">
                                          <i /><i /><i /><i />
                                        </span>
                                      )}
                                      <ChevronDown size={13} strokeWidth={2} className="audio-chev" />
                                    </button>
                                    <button className="audio-test-btn" onClick={testSpeaker}>
                                      {speakerTest ? 'Playing' : 'Test'}
                                    </button>
                                  </div>
                                )
                              })()}
                            </div>

                            <div className="audio-picker">
                              <div className={`audio-row${micTest ? ' testing' : ''}`}>
                                {micTest && <div className="mic-level-fill" style={{ width: `${micLevel}%` }} />}
                                <button
                                  type="button"
                                  className="audio-select-btn"
                                  onClick={(e) => toggleAudioMenu('mic', e)}
                                >
                                  <Mic size={15} strokeWidth={1.8} className="audio-ico" />
                                  <span className="audio-name">
                                    {mics.find(d => d.id === selectedMicId)?.name || mics[0]?.name || 'Default Microphone'}
                                  </span>
                                  <ChevronDown size={13} strokeWidth={2} className="audio-chev" />
                                </button>
                                <button className="audio-test-btn" onClick={testMic}>
                                  {micTest ? 'Stop' : 'Test'}
                                </button>
                              </div>
                            </div>

                            <div className="cam-row">
                              <button className="cam-check-btn" onClick={toggleCamera}>
                                <Camera size={15} strokeWidth={1.8} />
                                <span>Check camera</span>
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    </motion.div>
                  )}

                  {/* ── 4b. SCREEN TIME TAB ── */}
                  {tab === 'screentime' && (() => {
                    const fmtDur = (sec: number): string => {
                      const s = Math.max(0, Math.round(sec))
                      if (s === 0) return '0 min'
                      if (s < 60) return `${s} sec`
                      const totalMin = Math.floor(s / 60)
                      const h = Math.floor(totalMin / 60)
                      const m = totalMin % 60
                      if (h === 0) return `${m} min`
                      return m > 0 ? `${h} h ${m} min` : `${h} h`
                    }
                    const days = screenTimeData?.days ?? []
                    const activeDay = days[selectedDayIdx] ?? days[days.length - 1]
                    const isWeek = screenTimeRange === '7days'
                    const totalSec = isWeek
                      ? (screenTimeData?.weekTotalFgSec ?? 0)
                      : (activeDay?.totalFgSec ?? 0)
                    const dateLabel = isWeek
                      ? 'Last 7 days'
                      : (activeDay?.fullDateLabel ?? new Date().toLocaleDateString('en-US', { weekday: 'long', day: 'numeric', month: 'long' }))
                    const apps = isWeek
                      ? (screenTimeData?.weekApps ?? [])
                      : (activeDay?.apps ?? [])
                    const maxDaySec = Math.max(1, ...days.map(d => d.totalFgSec))
                    const maxAppSec = Math.max(1, ...apps.map(a => a.fgSec || a.bgSec))

                    return (
                      <motion.div key="screentime" className="st-tab"
                        style={{ '--st-accent': accent } as MotionStyle}
                        initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                      >
                        <div className="st-left">
                          <div className="st-top-row">
                            <div className="st-range-pills">
                              <button
                                className={`st-pill${!isWeek ? ' active' : ''}`}
                                onClick={() => { setScreenTimeRange('today'); setSelectedDayIdx(Math.max(0, days.length - 1)) }}
                              >
                                Today
                              </button>
                              <button
                                className={`st-pill${isWeek ? ' active' : ''}`}
                                onClick={() => setScreenTimeRange('7days')}
                              >
                                7 days
                              </button>
                            </div>
                            <button
                              className="st-trash-btn"
                              title={isWeek ? 'Clear 7-day history' : 'Clear today'}
                              onClick={async () => {
                                const next = await api?.resetScreenTime?.(isWeek ? 'all' : 'today')
                                if (next) setScreenTimeData(next)
                              }}
                            >
                              <Trash2 size={13} strokeWidth={1.8} />
                            </button>
                          </div>

                          <div className="st-summary">
                            <div className="st-total">{fmtDur(totalSec)}</div>
                            <div className="st-date">{dateLabel}</div>
                          </div>

                          <div className="st-chart">
                            {(days.length > 0 ? days : Array.from({ length: 7 }, (_, i) => ({
                              date: String(i), dayLabel: ['Tue','Wed','Thu','Fri','Sat','Sun','Mon'][i],
                              fullDateLabel: '', totalFgSec: 0, apps: []
                            }))).map((d, idx) => {
                              const pct = d.totalFgSec > 0 ? Math.max(14, Math.round((d.totalFgSec / maxDaySec) * 100)) : 8
                              const highlighted = isWeek || idx === selectedDayIdx
                              return (
                                <button
                                  key={d.date}
                                  className={`st-bar-col${highlighted ? ' active' : ''}`}
                                  title={`${d.dayLabel}: ${fmtDur(d.totalFgSec)}`}
                                  onClick={() => { setScreenTimeRange('today'); setSelectedDayIdx(idx) }}
                                >
                                  <div className="st-bar-track-v">
                                    <div
                                      className={`st-bar-pill${highlighted ? ' active' : ''}`}
                                      style={{ height: `${pct}%` }}
                                    />
                                  </div>
                                  <span className="st-bar-label">{d.dayLabel}</span>
                                </button>
                              )
                            })}
                          </div>
                        </div>

                        <div className="st-right">
                          {apps.length === 0 ? (
                            <div className="st-empty">
                              <Clock size={18} strokeWidth={1.7} />
                              <span>Tracking app usage...</span>
                            </div>
                          ) : (
                            <div className="st-app-list">
                              {apps.map((a) => {
                                const barPct = a.fgSec > 0 ? Math.max(4, Math.round((a.fgSec / maxAppSec) * 100)) : 0
                                const iconSrc = a.icon
                                  ? (a.icon.startsWith('data:') ? a.icon : `data:image/png;base64,${a.icon}`)
                                  : ''
                                return (
                                  <div key={a.key} className="st-app-row">
                                    <div className="st-app-icon">
                                      {iconSrc ? (
                                        <img src={iconSrc} alt="" draggable={false} />
                                      ) : (
                                        <span>{a.name.slice(0, 1).toUpperCase()}</span>
                                      )}
                                    </div>
                                    <div className="st-app-main">
                                      <div className="st-app-top">
                                        <span className="st-app-name" title={a.name}>{a.name}</span>
                                        <span className="st-app-fg">{fmtDur(a.fgSec)}</span>
                                      </div>
                                      <div className="st-app-sub">
                                        <div className="st-bar-track-h">
                                          <div className="st-bar-fill-h" style={{ width: `${barPct}%` }} />
                                        </div>
                                        {a.bgSec >= 60 && (
                                          <span className="st-app-bg">+{fmtDur(a.bgSec)} background</span>
                                        )}
                                      </div>
                                    </div>
                                  </div>
                                )
                              })}
                            </div>
                          )}
                        </div>
                      </motion.div>
                    )
                  })()}

                  {/* ── 4b. SCREEN RECORDER TAB ── */}
                  {tab === 'recorder' && (() => {
                    const recCfg = config.recording ?? {
                      enabled: true,
                      hotkey: 'Ctrl+Shift+F9',
                      fps: 60 as const,
                      quality: '1080p' as const,
                      micEnabled: true,
                      systemAudioEnabled: true,
                      autoZoom: true,
                      zoomLevel: 1.8,
                      cursorSmooth: 0.65,
                      outputDir: '',
                    }
                    const winList = recSources.windows.slice(0, 6)
                    return (
                      <motion.div key="recorder" className="rec-tab"
                        initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                      >
                        <div className="rec-left">
                          <div className="rec-section-title">Capture Source</div>
                          <div className="rec-sources">
                            {recSources.screens.map((s) => (
                              <button
                                key={s.id}
                                type="button"
                                className={`rec-source-btn${recSourceId === s.id ? ' active' : ''}`}
                                onClick={() => setRecSourceId(s.id)}
                              >
                                <Monitor size={12} />
                                <span>{s.name}</span>
                              </button>
                            ))}
                            {winList.map((w) => (
                              <button
                                key={w.id}
                                type="button"
                                className={`rec-source-btn${recSourceId === w.id ? ' active' : ''}`}
                                onClick={() => setRecSourceId(w.id)}
                                title={w.name}
                              >
                                <AppWindow size={12} />
                                <span>{w.name}</span>
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="rec-right">
                          <div className="rec-timer-row">
                            <span className={`rec-live-dot${recCountdown > 0 ? ' paused' : recState.recording ? (recState.paused ? ' paused' : ' active') : ''}`} />
                            <span className="rec-timer">
                              {recCountdown > 0 ? `Starting ${recCountdown}` : fmtRecTime(recState.elapsedSec)}
                            </span>
                            <span className="rec-meta">{recCfg.quality.toUpperCase()} · {recCfg.fps} FPS</span>
                          </div>

                          <div className="rec-audio-row">
                            <button
                              type="button"
                              className={`rec-toggle-pill${recCfg.micEnabled ? ' on' : ''}`}
                              onClick={() => patchConfig({ recording: { micEnabled: !recCfg.micEnabled } })}
                            >
                              {recCfg.micEnabled ? <Mic size={11} /> : <MicOff size={11} />}
                              <span>Mic</span>
                            </button>
                            <button
                              type="button"
                              className={`rec-toggle-pill${recCfg.systemAudioEnabled ? ' on' : ''}`}
                              onClick={() => patchConfig({ recording: { systemAudioEnabled: !recCfg.systemAudioEnabled } })}
                            >
                              {recCfg.systemAudioEnabled ? <Volume2 size={11} /> : <VolumeX size={11} />}
                              <span>System</span>
                            </button>
                          </div>

                          <div className="rec-actions">
                            {recCountdown > 0 ? (
                              <button
                                type="button"
                                className="rec-ctrl-btn"
                                onClick={() => api?.stopRecording?.()}
                              >
                                <X size={12} />
                                <span>Cancel ({recCountdown})</span>
                              </button>
                            ) : !recState.recording ? (
                              <button
                                type="button"
                                className="rec-start-btn"
                                onClick={() => api?.startRecording?.({ source: recSourceId })}
                              >
                                <span className="rec-start-dot" />
                                <span>Start Recording</span>
                              </button>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  className="rec-ctrl-btn"
                                  onClick={() => api?.pauseRecording?.()}
                                >
                                  {recState.paused ? <Play size={12} /> : <Pause size={12} />}
                                  <span>{recState.paused ? 'Resume' : 'Pause'}</span>
                                </button>
                                <button
                                  type="button"
                                  className="rec-stop-btn"
                                  onClick={() => api?.stopRecording?.()}
                                >
                                  <Square size={11} fill="currentColor" />
                                  <span>Stop</span>
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      </motion.div>
                    )
                  })()}

                  {/* ── 5. NOTIFICATIONS TAB ── */}
                  {tab === 'notifications' && (
                    <motion.div key="notifications" className="simple-tab"
                      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                    >
                      {notifs.length === 0 ? (
                        <div className="simple-empty"><Bell size={20} /><span>No new notifications</span></div>
                      ) : (
                        <>
                          <div className="simple-list">
                            {notifs.map((n, i) => {
                              const badgeBg = getNotifBadgeColor(n.app || '', n.title || '', accent)
                              const badgeFg = badgeBg.toLowerCase() === '#ffffff' ? '#111115' : '#ffffff'
                              return (
                                <div key={i} className="notif-item">
                                  <div className="notif-badge" style={{ background: badgeBg, color: badgeFg }}>
                                    <Bell size={17} strokeWidth={2} />
                                  </div>
                                  <div className="notif-content">
                                    <span className="notif-title">{n.title || n.app}</span>
                                    {(n.body || n.app) && (
                                      <span className="notif-body">{n.body || n.app}</span>
                                    )}
                                  </div>
                                  <div className="notif-right">
                                    <span className="notif-time">{n.time}</span>
                                    <button
                                      type="button"
                                      className="notif-dismiss"
                                      title="Dismiss"
                                      onClick={() => setNotifs(prev => prev.filter((_, idx) => idx !== i))}
                                    >
                                      <X size={12} strokeWidth={2.2} />
                                    </button>
                                  </div>
                                </div>
                              )
                            })}
                          </div>
                          <div className="notif-footer">
                            <span>{notifs.length} {notifs.length === 1 ? 'notice' : 'notices'}</span>
                            <button type="button" className="notif-clear-all" onClick={() => setNotifs([])}>
                              Clear all
                            </button>
                          </div>
                        </>
                      )}
                    </motion.div>
                  )}

                  {/* ── 6. CLIPBOARD TAB ── */}
                  {tab === 'clipboard' && (() => {
                    const filteredClips = clipItems.filter(c => {
                      if (clipFilter === 'all') return true
                      if (clipFilter === 'images') return c.type === 'image'
                      if (clipFilter === 'snippets') return c.type === 'text'
                      if (clipFilter === 'links') return c.type === 'link'
                      return c.type === 'file'
                    })
                    const copyClipItem = (c: ClipItem) => {
                      if (c.type === 'image') api?.writeClipboard?.({ type: 'image', dataUrl: c.dataUrl })
                      else if (c.type === 'file') api?.writeClipboard?.({ type: 'file', filePath: c.filePath, text: c.text })
                      else api?.writeClipboard?.(c.text)
                      setCopiedClipKey(c.key)
                      setTimeout(() => setCopiedClipKey(p => p === c.key ? null : p), 1400)
                    }
                    const fmtClipAge = (ts: number) => {
                      const sec = Math.max(0, Math.floor((Date.now() - ts) / 1000))
                      if (sec < 60) return '• Now'
                      const mins = Math.floor(sec / 60)
                      if (mins < 60) return `${mins}m`
                      return `${Math.floor(mins / 60)}h`
                    }
                    const clipHeadMeta = (c: ClipItem) => {
                      if (c.type === 'image') return { cls: 'img', label: 'Image', Icon: ImageIcon }
                      if (c.type === 'link') return { cls: 'lnk', label: 'Link', Icon: Link2 }
                      if (c.type === 'file') return { cls: 'fil', label: 'File', Icon: Folder }
                      return { cls: 'txt', label: 'Snippet', Icon: FileText }
                    }
                    const clipFootText = (c: ClipItem) => {
                      if (c.type === 'image') return c.width && c.height ? `${c.width} × ${c.height}` : 'Screenshot'
                      if (c.type === 'link') {
                        try { return new URL(c.text || '').hostname.replace(/^www\./, '') } catch { return 'URL' }
                      }
                      if (c.type === 'file') {
                        const ext = c.text?.includes('.') ? c.text.split('.').pop()?.toUpperCase() : ''
                        return ext ? `${ext} file` : 'File'
                      }
                      return `${c.text?.length ?? 0} chars`
                    }
                    return (
                      <motion.div key="clipboard" className="clip-tab"
                        initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                      >
                        <div className="clip-topbar">
                          <div className="clip-filters">
                            {([
                              { id: 'all', label: 'All' },
                              { id: 'images', label: 'Images' },
                              { id: 'snippets', label: 'Snippets' },
                              { id: 'links', label: 'Links' },
                              { id: 'files', label: 'Files' },
                            ] as const).map(f => (
                              <button
                                key={f.id}
                                type="button"
                                className={`clip-filter-pill${clipFilter === f.id ? ' active' : ''}`}
                                onClick={() => setClipFilter(f.id)}
                              >
                                {f.label}
                              </button>
                            ))}
                          </div>
                          <div className="clip-top-actions">
                            {clipItems.length > 0 && (
                              <button
                                type="button"
                                className="clip-icon-btn"
                                onClick={() => setClipItems([])}
                                title="Clear clipboard history"
                              >
                                <Trash2 size={13} />
                              </button>
                            )}
                            <button
                              type="button"
                              className="clip-icon-btn"
                              onClick={() => setClipView(v => v === 'grid' ? 'list' : 'grid')}
                              title={clipView === 'grid' ? 'Switch to list view' : 'Switch to card view'}
                            >
                              {clipView === 'grid' ? <LayoutGrid size={14} /> : <List size={14} />}
                            </button>
                          </div>
                        </div>

                        {filteredClips.length === 0 ? (
                          <div className="simple-empty">
                            <Clipboard size={20} />
                            <span>{clipItems.length === 0 ? 'Clipboard is empty' : `No ${clipFilter} in clipboard`}</span>
                          </div>
                        ) : clipView === 'grid' ? (
                          <div
                            className="clip-cards-row"
                            onWheel={(e) => {
                              if (e.deltaY !== 0) {
                                e.currentTarget.scrollLeft += e.deltaY
                              }
                            }}
                          >
                            {filteredClips.map((c, idx) => {
                              const isHighlighted = copiedClipKey === c.key || (copiedClipKey === null && idx === 0)
                              const age = fmtClipAge(c.ts)
                              const head = clipHeadMeta(c)
                              return (
                                <button
                                  key={c.key}
                                  type="button"
                                  className={`clip-card${isHighlighted ? ' active' : ''}`}
                                  onClick={() => copyClipItem(c)}
                                  title="Click to copy to clipboard"
                                >
                                  <div className={`clip-card-head ${head.cls}`}>
                                    <span className="clip-card-type">
                                      <head.Icon size={12} strokeWidth={2.2} />
                                      <span>{head.label}</span>
                                    </span>
                                    <span className={`clip-card-age${age === '• Now' ? ' now' : ''}`}>
                                      {copiedClipKey === c.key ? 'Copied' : age}
                                    </span>
                                  </div>

                                  {c.type === 'image' && c.dataUrl ? (
                                    <div className="clip-card-img-wrap">
                                      <img src={c.dataUrl} alt="" className="clip-card-img" draggable={false} />
                                    </div>
                                  ) : c.type === 'file' ? (
                                    <div className="clip-card-txt-wrap" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 5, textAlign: 'center' }}>
                                      <FileTypeIcon
                                        name={c.text || ''}
                                        preview={c.filePath ? filePreviews[c.filePath] : undefined}
                                        size="sm"
                                      />
                                      <span className="clip-card-txt" style={{ WebkitLineClamp: 2, lineClamp: 2, wordBreak: 'break-all' }}>
                                        {c.text}
                                      </span>
                                    </div>
                                  ) : (
                                    <div className="clip-card-txt-wrap">
                                      <span className="clip-card-txt">{c.text}</span>
                                    </div>
                                  )}

                                  <div className="clip-card-foot">
                                    <span>{clipFootText(c)}</span>
                                  </div>
                                </button>
                              )
                            })}
                          </div>
                        ) : (
                          <div className="simple-list">
                            {filteredClips.map((c) => {
                              const head = clipHeadMeta(c)
                              return (
                                <div key={c.key}
                                  className={`simple-item clickable${c.type === 'image' ? ' clip-img-row' : ''}`}
                                  onClick={() => copyClipItem(c)}
                                  title="Click to copy to clipboard"
                                >
                                  {c.type === 'image' && c.dataUrl ? (
                                    <>
                                      <img src={c.dataUrl} alt="" className="clip-thumb" />
                                      <div className="clip-img-meta">
                                        <span className="si-title">Screenshot / Image</span>
                                        <span className="si-sub">{c.width && c.height ? `${c.width}×${c.height} · ` : ''}{c.time}</span>
                                      </div>
                                    </>
                                  ) : (
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0, flex: 1 }}>
                                      <head.Icon size={13} style={{ flexShrink: 0, opacity: 0.75 }} />
                                      <span className="si-title">{c.text}</span>
                                    </div>
                                  )}
                                  <Copy size={13} style={copiedClipKey === c.key ? { color: '#34d399' } : undefined} />
                                </div>
                              )
                            })}
                          </div>
                        )}
                      </motion.div>
                    )
                  })()}

                  {/* ── 7. OTHER UTILITY TABS (Web, Files) ── */}
                  {(tab === 'web' || tab === 'files') && (
                    <motion.div key={tab} className="simple-tab"
                      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                    >
                      {tab === 'web' && (
                        addingLink ? (
                          <form className="quick-form" onSubmit={e => {
                            e.preventDefault()
                            const name = newLinkName.trim()
                            let url = newLinkUrl.trim()
                            if (!name || !url) return
                            if (!/^https?:\/\//i.test(url)) url = `https://${url}`
                            const next = [...quickLinks, { name, url }]
                            setQuickLinks(next)
                            localStorage.setItem('ln_quick_links', JSON.stringify(next))
                            setNewLinkName(''); setNewLinkUrl(''); setAddingLink(false)
                          }}>
                            <div className="quick-form-head">
                              <span>Add Quick Link</span>
                              <button type="button" className="quick-cancel-btn" onClick={() => setAddingLink(false)}>Cancel</button>
                            </div>
                            <input className="quick-input" placeholder="Name (e.g. Reddit)"
                              value={newLinkName} onChange={e => setNewLinkName(e.target.value)} autoFocus />
                            <input className="quick-input" placeholder="URL (e.g. reddit.com)"
                              value={newLinkUrl} onChange={e => setNewLinkUrl(e.target.value)} />
                            <button type="submit" className="quick-save-btn">Save link</button>
                          </form>
                        ) : (
                          <div className="quick-wrap">
                            <div className="quick-pill-grid">
                              {quickLinks.map((l, idx) => {
                                let host = ''
                                try { host = new URL(l.url).hostname.replace(/^www\./, '') } catch { host = l.url }
                                const fav = host ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=64` : ''
                                const rgb = host ? getLinkTintRgb(host) : undefined
                                const cardStyle: React.CSSProperties = rgb
                                  ? {
                                      background: isLight
                                        ? `linear-gradient(125deg, rgba(${rgb}, 0.18) 0%, rgba(0, 0, 0, 0.05) 75%)`
                                        : `linear-gradient(125deg, rgba(${rgb}, 0.28) 0%, rgba(16, 16, 22, 0.82) 72%)`,
                                      borderColor: `rgba(${rgb}, ${isLight ? 0.28 : 0.24})`,
                                    }
                                  : isLight
                                    ? {
                                        background: 'rgba(0, 0, 0, 0.06)',
                                        borderColor: 'rgba(0, 0, 0, 0.1)',
                                      }
                                    : {
                                        background: 'rgba(16, 16, 22, 0.72)',
                                        borderColor: 'rgba(255, 255, 255, 0.12)',
                                      }
                                return (
                                  <div key={`${l.name}-${idx}`} className="quick-pill-card"
                                    style={cardStyle}
                                    onClick={() => api?.openExternal?.(l.url)}>
                                    <div
                                      className="quick-pill-fav"
                                      style={rgb ? { background: `rgba(${rgb}, 0.2)` } : undefined}
                                    >
                                      {fav && !failedFavs[host]
                                        ? <img
                                            src={fav}
                                            alt=""
                                            className="quick-fav-img"
                                            onError={() => setFailedFavs(prev => ({ ...prev, [host]: true }))}
                                          />
                                        : <Globe size={15} />}
                                    </div>
                                    <div className="quick-pill-txt">
                                      <span className="quick-pill-name">{l.name}</span>
                                      <span className="quick-pill-host">{host}</span>
                                    </div>
                                    <button className="quick-pill-del" title="Remove" onClick={e => {
                                      e.stopPropagation()
                                      const next = quickLinks.filter((_, i) => i !== idx)
                                      setQuickLinks(next)
                                      localStorage.setItem('ln_quick_links', JSON.stringify(next))
                                    }}>
                                      <Trash2 size={11} />
                                    </button>
                                  </div>
                                )
                              })}

                              <button className="quick-pill-add" onClick={() => setAddingLink(true)} title="Add a site">
                                <Plus size={16} strokeWidth={1.8} />
                                <span>Add a site</span>
                              </button>
                            </div>
                            <div className="quick-footer">Add a site: any page, signed in, one click away.</div>
                          </div>
                        )
                      )}
                      {tab === 'files' && (
                        <div className={`shelf-wrap${dragOverShelf ? ' drag-over' : ''}`}>
                          <div className="simple-header">
                            <span>File Shelf</span>
                            <div className="shelf-actions">
                              {shelfFiles.length > 0 && (
                                <button className="simple-clear" onClick={() => {
                                  setShelfFiles([])
                                  localStorage.removeItem('ln_file_shelf')
                                }}>
                                  <Trash2 size={12} /> Clear
                                </button>
                              )}
                              <button className="quick-add-btn" onClick={async () => {
                                const picked: string[] = (await api?.pickFiles?.()) ?? []
                                addPathsToShelf(picked)
                              }}>
                                <Plus size={12} /> Add file
                              </button>
                            </div>
                          </div>

                          {shelfFiles.length === 0 ? (
                            <div className="shelf-dropzone" onClick={async () => {
                              const picked: string[] = (await api?.pickFiles?.()) ?? []
                              addPathsToShelf(picked)
                            }}>
                              <Upload size={20} strokeWidth={1.7} />
                              <span>Drop files here for quick shelf</span>
                              <span className="shelf-hint">or click to browse</span>
                            </div>
                          ) : (
                            <div
                              className="shelf-cards-row"
                              onWheel={e => {
                                if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
                                  e.currentTarget.scrollLeft += e.deltaY
                                }
                              }}
                            >
                              {shelfFiles.map((f, idx) => {
                                const preview = filePreviews[f.path]
                                return (
                                  <div key={f.path} className="shelf-card"
                                    draggable
                                    onDragStart={e => {
                                      e.preventDefault()
                                      api?.startFileDrag?.(f.path)
                                    }}
                                    onClick={() => api?.openFile?.(f.path)}
                                    title={`${f.name}\nClick to open · Drag out to send`}
                                  >
                                    <div className="shelf-card-actions">
                                      <button
                                        className={`shelf-act${copiedFile === f.path ? ' copied' : ''}`}
                                        title="Copy file"
                                        onClick={e => {
                                          e.stopPropagation()
                                          api?.copyFile?.(f.path)
                                          setCopiedFile(f.path)
                                          setTimeout(() => setCopiedFile(p => p === f.path ? null : p), 1400)
                                        }}
                                      >
                                        <Copy size={11} />
                                      </button>
                                      <button className="shelf-act" title="Show in Explorer" onClick={e => {
                                        e.stopPropagation()
                                        api?.revealFile?.(f.path)
                                      }}>
                                        <FolderOpen size={11} />
                                      </button>
                                      <button className="shelf-act del" title="Remove" onClick={e => {
                                        e.stopPropagation()
                                        const next = shelfFiles.filter((_, i) => i !== idx)
                                        setShelfFiles(next)
                                        localStorage.setItem('ln_file_shelf', JSON.stringify(next))
                                      }}>
                                        <Trash2 size={11} />
                                      </button>
                                    </div>

                                    <div className="shelf-card-preview">
                                      <FileTypeIcon name={f.name} preview={preview} />
                                    </div>
                                    <span className="shelf-card-name">{f.name}</span>
                                  </div>
                                )
                              })}
                            </div>
                          )}
                        </div>
                      )}
                    </motion.div>
                  )}

                </AnimatePresence>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        <AnimatePresence>
          {expanded && camActive && (
            <motion.div
              className="cam-card"
              initial={{ opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.97 }}
              transition={{ duration: 0.16 }}
            >
              <video ref={videoRef} autoPlay muted playsInline className="cam-card-video" />
              <div className="cam-card-bar">
                <div className="cam-card-pill">
                  <span className="cam-live-dot" />
                  <span className="cam-card-title">{camLabel}</span>
                </div>
                <button className="cam-card-close" onClick={toggleCamera} title="Stop camera">
                  <X size={14} strokeWidth={2.2} />
                  <span>Close</span>
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </div>
  )
}

// ── Sub-components ──────────────────────────────────────────────────────────

function fmtTime(s: number): string {
  const m = Math.floor(s / 60)
  return `${m}:${Math.floor(s % 60).toString().padStart(2, '0')}`
}

function extractArtColor(base64: string): Promise<string | null> {
  return new Promise(resolve => {
    const img = new Image()
    img.onload = () => {
      try {
        const c = document.createElement('canvas')
        c.width = 16; c.height = 16
        const ctx = c.getContext('2d')
        if (!ctx) { resolve(null); return }
        ctx.drawImage(img, 0, 0, 16, 16)
        const data = ctx.getImageData(0, 0, 16, 16).data
        let bestScore = -1
        let bestR = 216, bestG = 180, bestB = 254
        let sumR = 0, sumG = 0, sumB = 0, count = 0

        for (let i = 0; i < data.length; i += 4) {
          const r = data[i], g = data[i + 1], b = data[i + 2]
          const max = Math.max(r, g, b), min = Math.min(r, g, b)
          const l = (max + min) / 510
          if (l < 0.12 || l > 0.92) continue
          sumR += r; sumG += g; sumB += b; count++
          const sat = max === min ? 0 : (max - min) / (1 - Math.abs(2 * l - 1)) / 255
          const score = sat * 2.2 + (1 - Math.abs(l - 0.58))
          if (score > bestScore) {
            bestScore = score
            bestR = r; bestG = g; bestB = b
          }
        }
        if (bestScore < 0 && count > 0) {
          bestR = Math.round(sumR / count)
          bestG = Math.round(sumG / count)
          bestB = Math.round(sumB / count)
        }
        // Ensure bright enough for dark notch + legible dark note icon on badge
        const lum = (0.299 * bestR + 0.587 * bestG + 0.114 * bestB) / 255
        if (lum < 0.45) {
          const boost = 0.52 / Math.max(0.12, lum)
          bestR = Math.min(245, Math.round(bestR * boost))
          bestG = Math.min(245, Math.round(bestG * boost))
          bestB = Math.min(245, Math.round(bestB * boost))
        }
        resolve(`rgb(${bestR}, ${bestG}, ${bestB})`)
      } catch { resolve(null) }
    }
    img.onerror = () => resolve(null)
    img.src = `data:image/jpeg;base64,${base64}`
  })
}

const WavyProgress: React.FC<{
  progress: number
  duration: number
  playing: boolean
  accent: string
  progressStyle?: ProgressStyleId
  showVolumeControl?: boolean
  volume?: number
  onVolumeChange?: (v: number) => void
  isLight?: boolean
  leftText: string
  rightText: string
  onSeek?: (sec: number) => void
}> = ({
  progress,
  duration,
  playing,
  accent,
  progressStyle = 'wavy',
  showVolumeControl = false,
  volume = 75,
  onVolumeChange,
  isLight = false,
  leftText,
  rightText,
  onSeek,
}) => {
  const barRef = useRef<HTMLDivElement>(null)
  const [dragFrac, setDragFrac] = useState<number | null>(null)

  const calcFrac = (clientX: number) => {
    const rect = barRef.current?.getBoundingClientRect()
    if (!rect || rect.width <= 0) return 0
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
  }

  const effectiveFrac = dragFrac !== null ? dragFrac : progress
  const pct = Math.max(0, Math.min(99, effectiveFrac * 100))
  const shownPos = dragFrac !== null && duration > 0 ? Math.round(dragFrac * duration) : null
  const dispLeft = shownPos !== null ? fmtTime(shownPos) : leftText
  const dispRight = rightText

  // Exact 20px period across 520px (26 cycles) so CSS translateX(-20px) loops seamlessly
  const period = 20
  const waveW = 520
  const pts: string[] = []
  for (let x = 0; x <= waveW; x += 2) {
    const y = 6 + Math.sin((x / period) * Math.PI * 2) * 2.4
    pts.push(`${x === 0 ? 'M' : 'L'}${x},${y.toFixed(1)}`)
  }
  const wavePath = pts.join(' ')
  return (
    <div className="wavy-wrap">
      <div
        ref={barRef}
        className="wavy-bar"
        style={{ cursor: duration > 0 ? 'pointer' : 'default', touchAction: 'none' }}
        onPointerDown={(e) => {
          if (duration <= 0 || !onSeek) return
          e.currentTarget.setPointerCapture(e.pointerId)
          setDragFrac(calcFrac(e.clientX))
        }}
        onPointerMove={(e) => {
          if (dragFrac === null) return
          setDragFrac(calcFrac(e.clientX))
        }}
        onPointerUp={(e) => {
          if (dragFrac === null) return
          const f = calcFrac(e.clientX)
          setDragFrac(null)
          onSeek?.(Math.round(f * duration))
        }}
        onPointerCancel={() => setDragFrac(null)}
      >
        {progressStyle === 'wavy' && (
          <>
            <div className="wavy-played" style={{ width: `${pct}%` }}>
              <svg viewBox={`0 0 ${waveW} 12`} preserveAspectRatio="none" className={`wavy-svg${playing ? ' playing' : ''}`}>
                <path d={wavePath} fill="none" stroke={accent} strokeWidth="2" strokeLinecap="round" />
              </svg>
            </div>
            <div className="wavy-thumb" />
            <div className="wavy-rest" />
          </>
        )}
        {progressStyle === 'line' && (
          <>
            <div className="pstyle-line-fill" style={{ width: `${pct}%`, background: accent }} />
            <div className="wavy-thumb" />
            <div className="wavy-rest" />
          </>
        )}
        {progressStyle === 'comet' && (
          <div
            className="pstyle-comet-track"
            style={{ background: isLight ? 'rgba(0,0,0,0.16)' : 'rgba(255,255,255,0.18)' }}
          >
            <div
              className="pstyle-comet-fill"
              style={{
                width: `${pct}%`,
                transition: dragFrac !== null ? 'none' : undefined,
                background: `linear-gradient(90deg, color-mix(in srgb, ${accent} 12%, transparent), ${accent} 78%, #ffffff 100%)`,
                boxShadow: `0 0 3px color-mix(in srgb, ${accent} 28%, transparent)`,
              }}
            >
              {[
                { dy: -2.5, dx: -14, delay: 0, dur: 1.3 },
                { dy: 1.5, dx: -16, delay: 0.25, dur: 1.2 },
                { dy: 2.5, dx: -10, delay: 0.45, dur: 1.15 },
                { dy: -1.8, dx: -11, delay: 0.65, dur: 1.25 },
                { dy: -0.5, dx: -18, delay: 0.85, dur: 1.45 },
              ].map((sp, i) => (
                <motion.span
                  key={i}
                  className="pstyle-comet-sparkle"
                  animate={playing ? {
                    x: [0, sp.dx],
                    y: [0, sp.dy],
                    opacity: [0, 0.95, 0],
                    scale: [0.4, 1, 0.2],
                  } : { opacity: 0 }}
                  transition={{
                    duration: sp.dur,
                    delay: sp.delay,
                    repeat: Infinity,
                    ease: 'easeOut',
                  }}
                  style={{
                    right: 2,
                    background: i === 1 ? accent : '#ffffff',
                    boxShadow: `0 0 3px ${accent}`,
                  }}
                />
              ))}
              <motion.span
                className="pstyle-comet-head"
                animate={playing ? { scale: [1, 1.08, 1], opacity: [0.92, 1, 0.92] } : { scale: 1, opacity: 1 }}
                transition={{ duration: 1.6, repeat: Infinity, ease: 'easeInOut' }}
                style={{
                  right: 0,
                  background: '#ffffff',
                  boxShadow: `0 0 4px 1px color-mix(in srgb, ${accent} 65%, transparent)`,
                }}
              />
            </div>
          </div>
        )}
        {progressStyle === 'segmented' && (() => {
          const segCount = 68
          const exactIdx = effectiveFrac * (segCount - 1)
          const restBg = isLight ? 'rgba(0,0,0,0.2)' : 'rgba(255,255,255,0.24)'
          return (
            <div className="pstyle-seg-row">
              {Array.from({ length: segCount }).map((_, i) => {
                const played = i <= exactIdx
                const dist = Math.abs(i - exactIdx)
                const nearScale = dist < 1.2 ? 1.32 : dist < 2.4 ? 1.15 : 1
                return (
                  <span
                    key={i}
                    className={`pstyle-seg-dot${played ? ' played' : ''}${playing && played ? ' playing' : ''}`}
                    style={{
                      background: played ? accent : restBg,
                      transform: `scale(${nearScale})`,
                      animationDelay: playing && played ? `${(i % 12) * 0.09}s` : undefined,
                    }}
                  />
                )
              })}
              <span
                className={`pstyle-seg-thumb${playing ? ' playing' : ''}`}
                style={{
                  left: `${pct}%`,
                  transition: dragFrac !== null ? 'none' : undefined,
                  background: isLight ? '#111115' : '#ffffff',
                  boxShadow: playing ? `0 0 6px color-mix(in srgb, ${accent} 65%, transparent)` : undefined,
                }}
              />
            </div>
          )
        })()}
        {progressStyle === 'eq' && (() => {
          const eqBars = [
            1.5, 1.5, 1.5, 2, 2.5, 3.5, 5, 7.5, 6, 9, 10.5, 6.5, 10, 12, 8, 6, 9, 11, 7.5, 10.5, 13, 9, 6.5, 10,
            8, 11, 7.5, 9, 6, 4, 2.5, 2, 1.5, 2, 3.5, 6, 8, 6.5, 10, 12, 9, 11, 13, 10, 7.5, 10.5, 12,
            8, 6, 9, 11, 13, 9.5, 6.5, 9, 10.5, 7.5, 10, 12, 8, 6, 7.5, 10, 6.5, 5, 7.5, 9, 6, 4, 3,
            2, 1.5, 1.5, 1.5, 1.5,
          ]
          const exactIdx = effectiveFrac * (eqBars.length - 1)
          const restBg = isLight ? 'rgba(0,0,0,0.2)' : 'rgba(255,255,255,0.24)'
          return (
            <div className="pstyle-eq-row">
              {eqBars.map((bh, i) => {
                const played = i <= exactIdx
                const isHead = Math.abs(i - exactIdx) < 1.6
                return (
                  <span
                    key={i}
                    className={`pstyle-eq-bar${played ? ' played' : ''}${playing && played ? ' playing' : ''}${isHead ? ' head' : ''}`}
                    style={{
                      height: bh,
                      background: isHead ? (isLight ? '#111115' : '#ffffff') : (played ? accent : restBg),
                      animationDelay: playing && played ? `${(i % 10) * 0.08}s` : undefined,
                      animationDuration: playing && played ? `${0.68 + (i % 4) * 0.1}s` : undefined,
                      boxShadow: isHead && playing ? `0 0 5px color-mix(in srgb, ${accent} 70%, transparent)` : undefined,
                    }}
                  />
                )
              })}
            </div>
          )
        })()}
      </div>
      <div className="wavy-times">
        <span>{dispLeft}</span>
        {showVolumeControl && onVolumeChange && (
          <div className="music-vol-inline" onPointerDown={(e) => e.stopPropagation()}>
            <Volume2 size={11} className="music-vol-ico" />
            <div className="music-vol-track">
              <div className="music-vol-fill" style={{ width: `${volume}%`, background: accent }} />
              <input
                type="range"
                min={0}
                max={100}
                value={volume}
                onChange={(e) => onVolumeChange(Number(e.target.value))}
                className="music-vol-range"
                aria-label="Volume"
              />
            </div>
          </div>
        )}
        <span>{dispRight}</span>
      </div>
    </div>
  )
}

const CalendarCard: React.FC = () => {
  const now = new Date()
  const dayNum = now.getDate()
  const dayNames = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT']
  const monthNames = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
  const startOfYear = new Date(now.getFullYear(), 0, 1)
  const weekNum = Math.ceil(((now.getTime() - startOfYear.getTime()) / 86400000 + startOfYear.getDay() + 1) / 7)

  const dow = now.getDay()
  const weekStart = new Date(now)
  weekStart.setDate(now.getDate() - dow)
  const letters = ['S', 'M', 'T', 'W', 'T', 'F', 'S']
  const days = letters.map((l, i) => {
    const d = new Date(weekStart)
    d.setDate(weekStart.getDate() + i)
    return { letter: l, num: d.getDate(), today: i === dow }
  })

  return (
    <div className="dash-card cal-card">
      <div className="cal-top">
        <div className="cal-date-left">
          <span className="cal-big-day">{dayNum}</span>
          <div className="cal-meta">
            <span className="cal-dow">{dayNames[dow]}</span>
            <span className="cal-mon">{monthNames[now.getMonth()]}</span>
          </div>
        </div>
        <span className="cal-week">Week {weekNum}</span>
      </div>
      <div className="cal-strip">
        {days.map((d, i) => (
          <div key={i} className={`cal-col${d.today ? ' today' : ''}`}>
            <span className="cal-l">{d.letter}</span>
            <span className="cal-n">{d.num}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

const FocusTimerCard: React.FC<{
  mins: number; secLeft: number; running: boolean; onToggle: () => void; onReset: () => void; onDelta: (d: number) => void
}> = ({ mins, secLeft, running, onToggle, onReset, onDelta }) => {
  const total = mins * 60
  const frac = total > 0 ? secLeft / total : 1
  const r = 24; const c = 2 * Math.PI * r
  const angle = -Math.PI / 2 + frac * Math.PI * 2
  const tipX = 29 + r * Math.cos(angle)
  const tipY = 29 + r * Math.sin(angle)
  return (
    <div className="dash-card focus-card">
      <div className="focus-ring-wrap">
        <svg width="58" height="58" viewBox="0 0 58 58">
          <circle cx="29" cy="29" r={r} fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="3.5" />
          <circle cx="29" cy="29" r={r} fill="none" stroke="#ffffff" strokeWidth="3.5"
            strokeDasharray={c} strokeDashoffset={c * (1 - frac)}
            strokeLinecap="round" transform="rotate(-90 29 29)" />
          <circle cx={tipX} cy={tipY} r="2.6" fill="#ffffff" />
        </svg>
        <span className="focus-time">{fmtTime(secLeft)}</span>
      </div>
      <div className="focus-right">
        <span className="focus-title">Focus</span>
        <span className="focus-sub">{mins} + 5 min</span>
        <div className="focus-btns">
          <button className="focus-play" onClick={onToggle} title={running ? 'Pause' : 'Start Focus'}>
            {running ? <Pause size={13} fill="currentColor" /> : <Play size={13} fill="currentColor" />}
          </button>
          <button className="focus-step" onClick={() => onDelta(-5)} title="Subtract 5 min">
            <Minus size={12} />
          </button>
          <button className="focus-step" onClick={() => onDelta(5)} title="Add 5 min">
            <Plus size={12} />
          </button>
          <button className="focus-step" onClick={onReset} title="Reset">
            <RotateCcw size={12} />
          </button>
        </div>
      </div>
    </div>
  )
}

const SparkLine: React.FC<{ data: number[]; color: string }> = ({ data, color }) => {
  const w = 78; const h = 14
  const pts = data.map((v, i) => {
    const x = (i / Math.max(1, data.length - 1)) * (w - 4) + 2
    const y = h - 2 - (Math.min(100, Math.max(0, v)) / 100) * (h - 4)
    return `${x.toFixed(1)},${y.toFixed(1)}`
  })
  const last = pts[pts.length - 1].split(',')
  return (
    <svg width={w} height={h} className="spark-svg">
      <polyline points={pts.join(' ')} fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={last[0]} cy={last[1]} r="2.2" fill={color} />
    </svg>
  )
}

const SystemMonitorCard: React.FC<{ cpu: number[]; gpu: number[]; ram: number[] }> = ({ cpu, gpu, ram }) => (
  <div className="dash-card sys-card">
    <div className="sys-row">
      <span className="sys-lbl">CPU</span>
      <SparkLine data={cpu} color="#ffffff" />
      <span className="sys-val">{cpu[cpu.length - 1]}%</span>
    </div>
    <div className="sys-row">
      <span className="sys-lbl">GPU</span>
      <SparkLine data={gpu} color="#a855f7" />
      <span className="sys-val">{gpu[gpu.length - 1]}%</span>
    </div>
    <div className="sys-row">
      <span className="sys-lbl">RAM</span>
      <SparkLine data={ram} color="#f59e0b" />
      <span className="sys-val">{ram[ram.length - 1]}%</span>
    </div>
    <div className="sys-net">
      <span><ArrowDown size={11} /> 2 KB/s</span>
      <span><ArrowUp size={11} /> 225 B/s</span>
    </div>
  </div>
)

const ControlTile: React.FC<{
  icon: React.ReactNode; label: string; sub: string
  active: boolean; circleColor?: string; tileBg?: string; iconColor?: string; onToggle?: () => void
}> = ({ icon, label, sub, active, circleColor = '#3b82f6', tileBg, iconColor, onToggle }) => (
  <button className={`ctrl-tile${active ? ' active' : ''}`} onClick={onToggle}
    style={active && tileBg ? ({ '--tile-color': circleColor, background: tileBg, borderColor: 'rgba(255,255,255,0.08)' } as React.CSSProperties) : {}}>
    <div className="ctrl-tile-ico"
      style={active ? { background: circleColor, color: '#fff' } : (iconColor ? { color: iconColor } : {})}>
      {icon}
    </div>
    <div className="ctrl-tile-txt">
      <span className="ctrl-tile-lbl">{label}</span>
      <span className="ctrl-tile-sub">{sub}</span>
    </div>
  </button>
)

const VertSlider: React.FC<{ icon: React.ReactNode; value: number; onChange: (v: number) => void }> = ({
  icon, value, onChange
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null)
  const draggingRef = useRef(false)

  const updateFromClientY = (clientY: number) => {
    const el = trackRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    if (rect.height <= 0) return
    const ratio = 1 - (clientY - rect.top) / rect.height
    const pct = Math.min(100, Math.max(0, Math.round(ratio * 100)))
    onChange(pct)
  }

  return (
    <div
      ref={trackRef}
      className="vslider"
      onPointerDown={e => {
        draggingRef.current = true
        e.currentTarget.setPointerCapture(e.pointerId)
        updateFromClientY(e.clientY)
      }}
      onPointerMove={e => {
        if (!draggingRef.current) return
        updateFromClientY(e.clientY)
      }}
      onPointerUp={e => {
        if (!draggingRef.current) return
        draggingRef.current = false
        try { e.currentTarget.releasePointerCapture(e.pointerId) } catch { }
      }}
      onPointerCancel={() => { draggingRef.current = false }}
    >
      <div className="vslider-fill" style={{ height: `${value}%` }} />
      <span className="vslider-pct" style={value > 85 ? { color: '#111' } : undefined}>
        {Math.round(value)}%
      </span>
      <div className="vslider-ico" style={{ color: value > 22 ? '#111' : 'rgba(255,255,255,0.75)' }}>
        {icon}
      </div>
    </div>
  )
}
