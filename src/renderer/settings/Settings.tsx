import React, { useEffect, useMemo, useRef, useState } from 'react'
import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter/700.css'
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useSpring,
  useTransform,
  type MotionStyle,
  type MotionValue,
} from 'framer-motion'
import {
  SlidersHorizontal,
  Palette,
  PanelTop,
  Dock,
  Rocket,
  Blocks,
  LayoutGrid,
  Image as ImageIcon,
  Info,
  Search,
  X,
  Music,
  Globe,
  Bell,
  Folder,
  Clipboard,
  Pause,
  SkipBack,
  SkipForward,
  Plus,
  Headphones,
  Volume2,
  Wifi,
  Battery,
  Terminal,
  Settings as SettingsIcon,
  ChevronLeft,
  ChevronRight,
  Scissors,
  Trash2,
  FolderOpen,
  type LucideIcon,
} from 'lucide-react'
import previewCover from './preview-cover.jpg'
import appIcon from '../../../resources/icons/icon.png'
import pkg from '../../../package.json'
import GradualBlur from '../shared/GradualBlur'
import { useAppConfig } from '../shared/useConfig'
import {
  ACCENT_PRESETS,
  FONT_OPTIONS,
  PROGRESS_STYLES,
  SURFACE_OPTIONS,
  type NotchMode,
  type ProgressStyleId,
  type SurfaceId,
  type TaskbarMode,
  type LaunchpadLook,
} from '../../shared/configSchema'

type Tab =
  | 'general'
  | 'appearance'
  | 'notch'
  | 'taskbar'
  | 'launchpad'
  | 'widget'
  | 'wallpaper'
  | 'recording'
  | 'about'

/* ---------- Icons (lucide-react) ---------- */
const icons: Record<Tab, LucideIcon> = {
  general: SettingsIcon,
  appearance: Palette,
  notch: PanelTop,
  taskbar: Dock,
  launchpad: Rocket,
  widget: Blocks,
  wallpaper: ImageIcon,
  recording: Scissors,
  about: Info,
}

const tabs: { id: Tab; label: string }[] = [
  { id: 'general', label: 'General' },
  { id: 'appearance', label: 'Appearance' },
  { id: 'notch', label: 'Notch' },
  { id: 'taskbar', label: 'Taskbar' },
  { id: 'launchpad', label: 'Launchpad' },
  { id: 'widget', label: 'Widget' },
  { id: 'wallpaper', label: 'Wallpaper' },
  { id: 'recording', label: 'Recording' },
  { id: 'about', label: 'About' },
]

interface SearchEntry {
  tab: Tab
  label: string
  desc: string
  keywords?: string
}

const SETTINGS_SEARCH_INDEX: SearchEntry[] = [
  // General
  { tab: 'general', label: 'Run at startup', desc: 'Automatically launch VizionDeck when you sign in to Windows.', keywords: 'boot login autostart' },
  { tab: 'general', label: 'Turn off VizionDeck', desc: 'Quit VizionDeck and restore the original Windows taskbar and wallpaper.', keywords: 'reset exit quit close restore' },
  // Appearance
  { tab: 'appearance', label: 'Accent color', desc: 'Highlights active controls, progress bars, and indicators.', keywords: 'auto color theme custom' },
  { tab: 'appearance', label: 'Font style', desc: 'Typography used across the notch and panels.', keywords: 'inter segoe sf font text' },
  { tab: 'appearance', label: 'Corner radius', desc: 'Adjust card and notch roundness.', keywords: 'rounded corners border radius' },
  { tab: 'appearance', label: 'Surface', desc: 'Choose notch and panel material theme (Liquid Glass, Black, White, Forest, etc.).', keywords: 'liquid glass theme dark light material' },
  { tab: 'appearance', label: 'Glass intensity', desc: 'Adjust transparency and refraction strength for Liquid Glass.', keywords: 'blur opacity refraction' },
  // Notch
  { tab: 'notch', label: 'Notch style', desc: 'Switch between floating Island and top-attached Notch.', keywords: 'island notch mode' },
  { tab: 'notch', label: 'Open at Music', desc: 'Always open directly to the Music tab when hovering the notch.', keywords: 'music tab default' },
  { tab: 'notch', label: 'Show resting title', desc: 'Display the active app or playing track title while collapsed.', keywords: 'pill title collapsed' },
  { tab: 'notch', label: 'Resting clock format', desc: 'Choose 12-hour or 24-hour clock format when idle.', keywords: 'clock time 12h 24h resting pill' },
  { tab: 'notch', label: 'Title card art', desc: 'Show album artwork inside the collapsed notch pill.', keywords: 'album cover art' },
  { tab: 'notch', label: 'Show volume control', desc: 'Include the volume slider in the Music view.', keywords: 'audio volume slider' },
  { tab: 'notch', label: 'Show lyrics', desc: 'Display synced lyrics when available in Music.', keywords: 'lyrics song' },
  { tab: 'notch', label: 'Progress bar style', desc: 'Choose Wavy or Straight playback progress bar.', keywords: 'wavy straight progress bar' },
  // Taskbar
  { tab: 'taskbar', label: 'Taskbar style', desc: 'Choose Floating, Docked, or Blurred taskbar mode.', keywords: 'floating docked blurred dock' },
  { tab: 'taskbar', label: 'Auto-hide taskbar', desc: 'Automatically hide the taskbar when not hovering near the bottom edge.', keywords: 'autohide hide' },
  { tab: 'taskbar', label: 'Hide Windows taskbar', desc: 'Replace the native Windows taskbar with VizionDeck.', keywords: 'windows taskbar native' },
  { tab: 'taskbar', label: 'Dock magnification effect', desc: 'Zoom icons smoothly as your cursor moves across the taskbar.', keywords: 'zoom hover magnification dock effect' },
  // Launchpad
  { tab: 'launchpad', label: 'Launchpad style', desc: 'Switch between Classic fullscreen and macOS Applications card.', keywords: 'classic applications card macos' },
  // Widget
  { tab: 'widget', label: 'Weather widget', desc: 'Live temperature, condition, and city on your desktop (Default, Ring, SVG Art).', keywords: 'weather svgart ring temperature' },
  { tab: 'widget', label: 'Calendar widget', desc: 'Week strip, Ring, or Arc style; drag taller to expand into full month.', keywords: 'calendar month arc ring' },
  { tab: 'widget', label: 'To-Do widget', desc: 'Quick interactive task checklist saved across restarts.', keywords: 'todo tasks checklist' },
  { tab: 'widget', label: 'Date & Time widget', desc: 'Minimal transparent desktop clock with custom size and accent color.', keywords: 'clock date time anurati size color' },
  { tab: 'widget', label: 'Focus widget', desc: 'Pomodoro countdown timer matching the notch Dashboard.', keywords: 'pomodoro focus timer' },
  { tab: 'widget', label: 'Task Manager widget', desc: 'Live CPU & RAM mini monitor; drag taller to show running apps and memory.', keywords: 'cpu ram memory apps process' },
  { tab: 'widget', label: 'Screen Timer widget', desc: 'Daily screen time summary; drag to view 7-day chart and top apps.', keywords: 'screen time usage apps' },
  // Wallpaper
  { tab: 'wallpaper', label: 'Wallpaper images', desc: 'Apply static images directly via Windows (0% RAM / GPU).', keywords: 'static image upload' },
  { tab: 'wallpaper', label: 'Show live wallpaper', desc: 'Play animated MP4/WebM/MOV/MKV/GIF behind desktop icons.', keywords: 'video live wallpaper animated' },
  { tab: 'wallpaper', label: 'Playback speed & mute', desc: 'Adjust live wallpaper speed, mute audio, and pause on fullscreen/battery.', keywords: 'speed mute pause fullscreen battery' },
  // Recording
  { tab: 'recording', label: 'Enable Screen Recorder', desc: 'Show the Scissors recorder tab in the Notch and enable global shortcut.', keywords: 'record screen capture video scissors studio' },
  { tab: 'recording', label: 'Frame Rate & Resolution', desc: 'Choose 30/60 FPS and 1080p or 4K capture quality.', keywords: 'fps 60 30 1080p 4k quality' },
  { tab: 'recording', label: 'Auto-Zoom & Cursor Smoothing', desc: 'Configure automatic click zoom level and cursor path smoothing.', keywords: 'zoom cursor smooth click studio' },
  { tab: 'recording', label: 'Recording Output Folder', desc: 'Choose where recordings are saved and manage recent captures.', keywords: 'folder output directory recordings mp4' },
  // About
  { tab: 'about', label: 'Software Update', desc: 'Check GitHub Releases for the latest VizionDeck version.', keywords: 'version update github' },
]

const APP_VERSION = pkg.version

type UpdateStatusState = {
  status: 'idle' | 'checking' | 'available' | 'not-available' | 'downloading' | 'downloaded' | 'error'
  currentVersion: string
  version?: string
  percent?: number
  message?: string
}

const wpThumbMemCache = new Map<string, string>()

const WallpaperThumb: React.FC<{ path: string; type: 'image' | 'video'; name: string }> = ({ path, type, name }) => {
  const key = `${type}|${path}`
  const [src, setSrc] = useState<string>(() => wpThumbMemCache.get(key) ?? '')

  useEffect(() => {
    const cached = wpThumbMemCache.get(key)
    if (cached !== undefined) {
      setSrc(cached)
      return
    }
    let alive = true
    const api = (window as any).electronAPI
    if (api?.getWallpaperThumb) {
      api.getWallpaperThumb(path, type).then((url: string) => {
        if (!alive) return
        const next = url || ''
        if (next) wpThumbMemCache.set(key, next)
        setSrc(next)
      }).catch(() => {
        if (alive) setSrc('')
      })
    }
    return () => { alive = false }
  }, [key, path, type])

  if (!src) {
    return (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'linear-gradient(135deg, rgba(255,255,255,0.06), rgba(255,255,255,0.02))',
          color: 'rgba(255,255,255,0.45)',
        }}
      >
        <ImageIcon size={20} strokeWidth={1.6} />
      </div>
    )
  }

  return (
    <img
      src={src}
      alt={name}
      loading="lazy"
      decoding="async"
      draggable={false}
      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
    />
  )
}

export const Settings: React.FC = () => {
  const { config, patchConfig } = useAppConfig()
  const [tab, setTab] = useState<Tab>('general')
  const [query, setQuery] = useState('')
  const [lpPreviewPage, setLpPreviewPage] = useState(0)
  const [lpPreviewQuery, setLpPreviewQuery] = useState('')
  const [lpPreviewCat, setLpPreviewCat] = useState('All')
  const [showGlassConfirm, setShowGlassConfirm] = useState(false)
  const [previewState, setPreviewState] = useState<'resting' | 'open'>('resting')
  const [previewVol, setPreviewVol] = useState(72)
  const dockMouseX = useMotionValue(Infinity)
  const [updateStatus, setUpdateStatus] = useState<UpdateStatusState>({
    status: 'idle',
    currentVersion: APP_VERSION,
  })
  const [updateDismissed, setUpdateDismissed] = useState(false)
  const [wpStatus, setWpStatus] = useState<{ mode: string; paused: boolean; reason: string }>({
    mode: 'system',
    paused: false,
    reason: '',
  })

  useEffect(() => {
    const api = (window as any).electronAPI
    api?.getWallpaperStatus?.().then((s: { mode: string; paused: boolean; reason: string }) => {
      if (s) setWpStatus(s)
    }).catch(() => {})
    const offWp = api?.onWallpaperStatus?.((s: { mode: string; paused: boolean; reason: string }) => {
      if (s) setWpStatus(s)
    })
    return () => { offWp?.() }
  }, [])

  useEffect(() => {
    const api = (window as any).electronAPI
    api?.getUpdateStatus?.().then((s: UpdateStatusState) => {
      if (s) setUpdateStatus(s)
    }).catch(() => {})
    const off = api?.onUpdateStatus?.((s: UpdateStatusState) => {
      if (s) {
        setUpdateStatus(s)
        if (s.status === 'available' || s.status === 'downloaded') {
          setUpdateDismissed(false)
        }
      }
    })
    return () => { off?.() }
  }, [])

  const notchMode = config.notch.mode
  const setNotchMode = (mode: NotchMode) => patchConfig({ notch: { mode } })
  const taskbarMode = config.taskbar.mode
  const setTaskbarMode = (mode: TaskbarMode) => patchConfig({ taskbar: { mode } })
  const launchpadLook = config.launchpad?.look ?? 'classic'
  const setLaunchpadLook = (look: LaunchpadLook) => patchConfig({ launchpad: { look } })

  const [recFiles, setRecFiles] = useState<{ name: string; path: string; size: number; mtimeMs: number }[]>([])
  const refreshRecordings = () => {
    ;(window as any).electronAPI?.listRecordings?.().then((list: any) => {
      if (Array.isArray(list)) setRecFiles(list)
    }).catch(() => {})
  }
  useEffect(() => {
    if (tab === 'recording') refreshRecordings()
  }, [tab])
  const showDockedEffect = config.taskbar.showDockedEffect
  const setShowDockedEffect = (showDockedEffect: boolean) => patchConfig({ taskbar: { showDockedEffect } })
  const taskbarAutoHide = config.taskbar.autohide
  const setTaskbarAutoHide = (autohide: boolean) => patchConfig({ taskbar: { autohide } })
  const showRestingTitle = config.notch.showRestingTitle
  const setShowRestingTitle = (showRestingTitle: boolean) => patchConfig({ notch: { showRestingTitle } })
  const previewAmbient = config.notch.titleCardArt
  const setPreviewAmbient = (v: boolean | ((prev: boolean) => boolean)) => {
    const next = typeof v === 'function' ? v(config.notch.titleCardArt) : v
    patchConfig({ notch: { titleCardArt: next } })
  }
  const showVolumeControl = config.notch.showVolumeControl
  const setShowVolumeControl = (showVolumeControl: boolean) => patchConfig({ notch: { showVolumeControl } })
  const openAtMusic = config.notch.openAtMusic
  const setOpenAtMusic = (openAtMusic: boolean) => patchConfig({ notch: { openAtMusic } })
  const progressStyle = config.notch.progressStyle
  const setProgressStyle = (progressStyle: ProgressStyleId) => patchConfig({ notch: { progressStyle } })
  const runAtStartup = config.launchAtStartup
  const setRunAtStartup = (launchAtStartup: boolean) => patchConfig({ launchAtStartup })

  const autoAccent = config.appearance.autoAccent
  const setAutoAccent = (autoAccent: boolean) => patchConfig({ appearance: { autoAccent } })
  const accentColor = config.appearance.accentColor
  const setAccentColor = (accentColor: string) => patchConfig({ appearance: { accentColor } })
  const fontId = config.appearance.fontId
  const setFontId = (fontId: string) => patchConfig({ appearance: { fontId } })
  const cornerRadius = config.appearance.cornerRadius
  const setCornerRadius = (cornerRadius: number) => patchConfig({ appearance: { cornerRadius } })
  const surface = config.appearance.surface
  const setSurface = (surface: SurfaceId) => patchConfig({ appearance: { surface } })
  const glassLevel = Math.max(0, Math.min(100, config.appearance.glassLevel ?? 100))
  const setGlassLevel = (glassLevel: number) => patchConfig({ appearance: { glassLevel } })

  const effectiveAccent = autoAccent ? '#e89b6c' : accentColor
  const activeFont = FONT_OPTIONS.find((f) => f.id === fontId) ?? FONT_OPTIONS[0]
  const activeSurface = SURFACE_OPTIONS.find((s) => s.id === surface) ?? SURFACE_OPTIONS[0]
  const isLight = surface === 'white'
  const isGlass = surface === 'glass'
  const settingsSurface = isGlass ? SURFACE_OPTIONS[0] : activeSurface

  const normalizedQuery = query.trim().toLowerCase()
  const isSearching = normalizedQuery.length > 0

  const searchResults = useMemo(() => {
    if (!normalizedQuery) return []
    return SETTINGS_SEARCH_INDEX.filter((item) => {
      const tabLabel = tabs.find((t) => t.id === item.tab)?.label ?? ''
      return (
        item.label.toLowerCase().includes(normalizedQuery) ||
        item.desc.toLowerCase().includes(normalizedQuery) ||
        tabLabel.toLowerCase().includes(normalizedQuery) ||
        (item.keywords?.toLowerCase().includes(normalizedQuery) ?? false)
      )
    })
  }, [normalizedQuery])

  const visibleTabs = useMemo(() => {
    if (!normalizedQuery) return tabs
    const matchedTabIds = new Set(searchResults.map((r) => r.tab))
    return tabs.filter((t) => t.label.toLowerCase().includes(normalizedQuery) || matchedTabIds.has(t.id))
  }, [normalizedQuery, searchResults])

  const activeLabel = tabs.find((t) => t.id === tab)?.label ?? ''

  return (
    <div
      style={{
        ...styles.root,
        position: 'relative',
        background: settingsSurface.bg,
        border: settingsSurface.border,
        color: settingsSurface.text,
        fontFamily: activeFont.family,
        ...({
          '--ln-text': settingsSurface.text,
          '--ln-sub': settingsSurface.subText,
          '--ln-hair': isLight ? 'rgba(0,0,0,0.09)' : 'rgba(255,255,255,0.08)',
          '--ln-border-md': isLight ? 'rgba(0,0,0,0.14)' : 'rgba(255,255,255,0.14)',
          '--ln-card': isLight ? 'rgba(0,0,0,0.035)' : 'rgba(255,255,255,0.035)',
          '--ln-chip': isLight ? 'rgba(0,0,0,0.05)' : 'rgba(255,255,255,0.04)',
          '--ln-chip-active': isLight ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.16)',
          '--ln-chip-border-active': isLight ? 'rgba(0,0,0,0.35)' : 'rgba(255,255,255,0.42)',
          '--ln-seg-active-bg': isLight ? '#111115' : '#ffffff',
          '--ln-seg-active-fg': isLight ? '#ffffff' : '#000000',
          '--ln-toggle-off': isLight ? 'rgba(0,0,0,0.16)' : 'rgba(255,255,255,0.14)',
          '--ln-toggle-on': isLight ? 'rgba(0,0,0,0.42)' : 'rgba(255,255,255,0.42)',
        } as React.CSSProperties),
      }}
    >
      {/* Title bar (drag region) */}
      <header style={styles.titlebar}>
        <div style={styles.brand}>
          <img src={appIcon} alt="VizionDeck" style={styles.logoImg} />
          <span style={styles.brandName}>VizionDeck</span>
          <span style={styles.version}>v{APP_VERSION}</span>
        </div>
        <button
          style={styles.closeBtn}
          aria-label="Close settings"
          onClick={() => window.close()}
        >
          <X size={18} strokeWidth={2} />
        </button>
      </header>

      <div style={styles.body}>
        {/* Sidebar */}
        <aside style={styles.sidebar}>
          <label style={styles.search}>
            <Search size={17} strokeWidth={2} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search settings"
              style={styles.searchInput}
            />
            {query && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setQuery('')}
                style={{
                  border: 'none',
                  background: 'transparent',
                  color: activeSurface.subText,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  padding: 2,
                }}
              >
                <X size={14} strokeWidth={2} />
              </button>
            )}
          </label>

          <nav style={styles.nav}>
            {visibleTabs.map((t) => {
              const active = !isSearching && tab === t.id
              const TabIcon = icons[t.id]
              return (
                <motion.button
                  key={t.id}
                  onClick={() => {
                    setTab(t.id)
                    if (isSearching) setQuery('')
                  }}
                  whileTap={{ scale: 0.98 }}
                  style={{ ...styles.tabBtn, color: active ? activeSurface.text : activeSurface.subText } as MotionStyle}
                >
                  {active && (
                    <motion.span
                      layoutId="tab-highlight"
                      transition={{ type: 'spring', stiffness: 500, damping: 40 }}
                      style={{
                        ...styles.tabHighlight,
                        background: isLight ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.1)',
                      } as MotionStyle}
                    />
                  )}
                  <span style={styles.tabIcon}>
                    <TabIcon size={21} strokeWidth={1.8} />
                  </span>
                  <span style={styles.tabLabel}>{t.label}</span>
                </motion.button>
              )
            })}
            {visibleTabs.length === 0 && <div style={styles.noResults}>No matching settings</div>}
          </nav>
        </aside>

        {/* Content */}
        <main style={styles.content}>
          {/* Live preview slot (hidden on General and while searching) */}
          {!isSearching && (tab !== 'general' && tab === 'taskbar' ? (() => {
            const isDocked = taskbarMode === 'docked'
            const isBlurred = taskbarMode === 'blurred'
            const tbLight = !isBlurred && isLight
            const tbText = isBlurred ? '#ffffff' : activeSurface.text
            const tbSubText = isBlurred ? 'rgba(255,255,255,0.6)' : activeSurface.subText
            const tbEar = 10
            const tbH = 52
            const tbR = Math.min(cornerRadius, 18)

            return (
            <div style={styles.preview}>
              <div
                style={{
                  ...styles.previewStage,
                  position: 'relative',
                  overflow: 'hidden',
                  display: 'flex',
                  alignItems: 'flex-end',
                  justifyContent: 'center',
                  paddingTop: 0,
                  paddingBottom: isDocked ? 0 : isBlurred ? 8 : 18,
                  paddingLeft: 14,
                  paddingRight: 14,
                }}
              >
                {isBlurred && (
                  <GradualBlur
                    position="bottom"
                    height="6rem"
                    strength={2}
                    layers={8}
                    curve="linear"
                    exponential
                    tint="rgba(18, 15, 23, 0.6)"
                    target="parent"
                    opacity={1}
                    saturation={1}
                    hoverIntensity={1}
                    zIndex={1}
                  />
                )}
                <div
                  style={{
                    position: 'relative',
                    zIndex: 2,
                    width: 'auto',
                    height: tbH,
                    maxWidth: '100%',
                  }}
                >
                  {isDocked && (
                    <DockedWaveBackdrop
                      mouseX={dockMouseX}
                      enabled={showDockedEffect}
                      height={tbH}
                      ear={tbEar}
                      radius={tbR}
                      fill={activeSurface.bg}
                      stroke={isLight ? 'rgba(0,0,0,0.14)' : 'rgba(255,255,255,0.14)'}
                    />
                  )}
                  {/* Exact VizionDeck Taskbar pill / docked notch / blurred edge */}
                  <div
                    onMouseMove={(e) => {
                      if ((taskbarMode === 'floating' || taskbarMode === 'docked') && showDockedEffect) {
                        dockMouseX.set(e.clientX)
                      }
                    }}
                    onMouseLeave={() => dockMouseX.set(Infinity)}
                    style={{
                      ...styles.tbPill,
                      position: 'relative',
                      zIndex: 1,
                      width: '100%',
                      background: isDocked || isBlurred ? 'transparent' : (isGlass ? 'rgba(0, 0, 0, 0.34)' : activeSurface.bg),
                      border: isDocked || isBlurred ? 'none' : (isGlass ? '1px solid rgba(255, 255, 255, 0.24)' : `1px solid ${activeSurface.border}`),
                      borderRadius: isDocked || isBlurred ? 0 : 22,
                      backdropFilter: isDocked || isBlurred ? 'none' : 'blur(12px) saturate(140%)',
                      WebkitBackdropFilter: isDocked || isBlurred ? 'none' : 'blur(12px) saturate(140%)',
                      padding: isDocked ? `8px ${tbEar + 14}px` : '8px 14px',
                      boxShadow: isDocked || isBlurred ? 'none' : (isGlass ? 'inset 0 1px 0 rgba(255, 255, 255, 0.28), 0 10px 30px rgba(0,0,0,0.3)' : '0 10px 30px rgba(0,0,0,0.4)'),
                      fontFamily: activeFont.family,
                      color: tbText,
                    }}
                  >
                    {/* App Launcher (2x2 grid icon) */}
                    <DockIcon
                      mouseX={dockMouseX}
                      enabled={!isBlurred && showDockedEffect}
                      title="Applications"
                      isLight={tbLight}
                    >
                      <svg width="24" height="24" viewBox="0 0 100 100" fill="none">
                        <rect x="6" y="6" width="40" height="40" rx="11" fill="#0B5ED7" />
                        <rect x="9" y="6" width="37" height="37" rx="10" fill="#0D8BFF" />
                        <rect x="54" y="6" width="40" height="40" rx="11" fill="#0B5ED7" />
                        <rect x="57" y="6" width="37" height="37" rx="10" fill="#0D8BFF" />
                        <rect x="6" y="54" width="40" height="40" rx="11" fill="#0B5ED7" />
                        <rect x="9" y="54" width="37" height="37" rx="10" fill="#0D8BFF" />
                        <rect x="54" y="54" width="40" height="40" rx="11" fill="#CBD5E1" />
                        <rect x="57" y="54" width="37" height="37" rx="10" fill="#E2E8F0" />
                      </svg>
                    </DockIcon>

                    <div style={{ ...styles.tbDivider, background: tbLight ? 'rgba(0,0,0,0.14)' : 'rgba(255,255,255,0.14)' }} />

                    {/* Sample pinned + running apps */}
                    {[
                      { name: 'Explorer', bg: 'linear-gradient(135deg, #f59e0b, #d97706)', Icon: Folder },
                      { name: 'Browser', bg: 'linear-gradient(135deg, #38bdf8, #2563eb)', Icon: Globe },
                      { name: 'Terminal', bg: 'linear-gradient(135deg, #334155, #0f172a)', Icon: Terminal },
                      { name: 'Music', bg: 'linear-gradient(135deg, #ec4899, #be185d)', Icon: Music },
                    ].map((app) => (
                      <DockIcon
                        key={app.name}
                        mouseX={dockMouseX}
                        enabled={!isBlurred && showDockedEffect}
                        title={app.name}
                        bg={app.bg}
                        isLight={tbLight}
                      >
                        <app.Icon size={16} color="#fff" strokeWidth={2} />
                      </DockIcon>
                    ))}

                    <div style={{ ...styles.tbDivider, background: tbLight ? 'rgba(0,0,0,0.14)' : 'rgba(255,255,255,0.14)' }} />

                    {/* Recycle Bin */}
                    <DockIcon
                      mouseX={dockMouseX}
                      enabled={!isBlurred && showDockedEffect}
                      title="Recycle Bin"
                      isLight={tbLight}
                    >
                      <svg
                        width="17"
                        height="17"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke={tbSubText}
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <polyline points="3 6 5 6 21 6" />
                        <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                        <path d="M10 11v6" />
                        <path d="M14 11v6" />
                        <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
                      </svg>
                    </DockIcon>

                    {/* Wi-Fi + Speaker + Battery */}
                    <div style={{ ...styles.tbTrayStatus, color: tbText }}>
                      <Wifi size={13} strokeWidth={2} />
                      <Volume2 size={13} strokeWidth={2} />
                      <span style={styles.tbBatWrap}>
                        <Battery size={14} strokeWidth={2} />
                        <span style={styles.tbBatPct}>94%</span>
                      </span>
                    </div>

                    {/* Date, Time & Notification Bell */}
                    <div style={{ ...styles.tbTrayDt, color: tbText }}>
                      <div style={styles.tbDtStack}>
                        <span style={styles.tbTime}>12:42</span>
                        <span style={{ ...styles.tbDate, color: tbSubText }}>05-12-2026</span>
                      </div>
                      <Bell size={13} strokeWidth={2} style={{ color: tbSubText }} />
                    </div>
                  </div>
                </div>
              </div>
              <div style={styles.previewBar}>
                <span style={styles.previewCaption}>Live preview</span>
              </div>
            </div>
            )
          })() : tab === 'launchpad' ? (() => {
            const previewApps = [
              { name: 'Explorer', color: '#f59e0b', glyph: '📁', cat: 'Utilities' },
              { name: 'Browser', color: '#38bdf8', glyph: '🌐', cat: 'Information & Reading' },
              { name: 'Terminal', color: '#334155', glyph: '>_', mono: true, cat: 'Productivity & Finance' },
              { name: 'Music', color: '#ec4899', glyph: '🎵', cat: 'Entertainment' },
              { name: 'Photos', color: '#60a5fa', glyph: '🖼', cat: 'Creativity' },
              { name: 'Notes', color: '#facc15', glyph: '📝', cat: 'Productivity & Finance' },
              { name: 'Mail', color: '#3b82f6', glyph: '✉️', cat: 'Social' },
              { name: 'Calendar', color: '#ef4444', glyph: '📅', cat: 'Productivity & Finance' },
              { name: 'Settings', color: '#64748b', glyph: '⚙️', cat: 'Utilities' },
              { name: 'Store', color: '#0ea5e9', glyph: '🛍️', cat: 'Other' },
              { name: 'Clock', color: '#1e293b', glyph: '⏰', cat: 'Productivity & Finance' },
              { name: 'Camera', color: '#475569', glyph: '📷', cat: 'Creativity' },
              { name: 'Weather', color: '#0284c7', glyph: '⛅', cat: 'Information & Reading' },
              { name: 'Maps', color: '#22c55e', glyph: '🗺️', cat: 'Information & Reading' },
              { name: 'Code', color: '#2563eb', glyph: '</>', mono: true, cat: 'Productivity & Finance' },
              { name: 'Files', color: '#8b5cf6', glyph: '🗂️', cat: 'Utilities' },
              { name: 'Calculator', color: '#f97316', glyph: '÷', cat: 'Productivity & Finance' },
              { name: 'Video', color: '#e11d48', glyph: '🎬', cat: 'Entertainment' },
              { name: 'Spotify', color: '#16a34a', glyph: '🎧', cat: 'Entertainment' },
              { name: 'Discord', color: '#6366f1', glyph: '💬', cat: 'Social' },
              { name: 'Steam', color: '#1d4ed8', glyph: '🎮', cat: 'Entertainment' },
              { name: 'Figma', color: '#a855f7', glyph: '🎨', cat: 'Creativity' },
              { name: 'Notion', color: '#3f3f46', glyph: 'N', mono: true, cat: 'Productivity & Finance' },
              { name: 'Podcasts', color: '#9333ea', glyph: '🎙️', cat: 'Entertainment' },
              { name: 'Recorder', color: '#dc2626', glyph: '⏺️', cat: 'Utilities' },
              { name: 'Books', color: '#ea580c', glyph: '📚', cat: 'Information & Reading' },
              { name: 'Tasks', color: '#10b981', glyph: '✓', mono: true, cat: 'Productivity & Finance' },
              { name: 'Compass', color: '#0891b2', glyph: '🧭', cat: 'Information & Reading' },
            ]
            const lpCats = ['All', 'Social', 'Productivity & Finance', 'Utilities', 'Entertainment', 'Creativity', 'Information & Reading', 'Other']
            const isAppsLook = launchpadLook === 'applications'
            const q = lpPreviewQuery.trim().toLowerCase()
            const filteredLp = previewApps.filter((a) => {
              if (isAppsLook && lpPreviewCat !== 'All' && a.cat !== lpPreviewCat) return false
              if (q && !a.name.toLowerCase().includes(q)) return false
              return true
            })
            const perPage = isAppsLook ? 14 : 21
            const totalLpPages = Math.max(1, Math.ceil(filteredLp.length / perPage))
            const safeLpPage = Math.min(lpPreviewPage, totalLpPages - 1)
            const visibleLp = filteredLp.slice(safeLpPage * perPage, (safeLpPage + 1) * perPage)

            return (
              <div style={styles.preview}>
                <div
                  style={{
                    ...styles.previewStage,
                    height: 368,
                    padding: isAppsLook ? '16px 26px' : 0,
                    display: isAppsLook ? 'flex' : 'block',
                    alignItems: isAppsLook ? 'center' : undefined,
                    justifyContent: isAppsLook ? 'center' : undefined,
                  }}
                >
                  <div
                    style={isAppsLook ? {
                      width: '100%',
                      maxWidth: 572,
                      height: '100%',
                      padding: '14px 18px 10px',
                      borderRadius: 18,
                      background: isGlass ? 'rgba(18, 22, 34, 0.54)' : activeSurface.bg,
                      border: activeSurface.border,
                      color: activeSurface.text,
                      boxShadow: '0 20px 44px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.2)',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      fontFamily: activeFont.family,
                    } : {
                      width: '100%',
                      height: '100%',
                      padding: '20px 28px 14px',
                      background: 'rgba(0, 0, 0, 0.72)',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      fontFamily: activeFont.family,
                    }}
                  >
                    {isAppsLook ? (
                      <>
                        {/* Applications Card Header */}
                        <div style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: activeSurface.text, fontSize: 13, fontWeight: 500 }}>
                            <svg width="20" height="19" style={{ flexShrink: 0 }} viewBox="3 4 18 16.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M8.1 14.7 13.5 5" />
                              <path d="M5.6 19.1 6.5 17.6" />
                              <path d="M10.5 5 11.0 5.9" />
                              <path d="M13.1 9.6 18.4 19.1" />
                              <path d="M4.2 15.2h10.1" />
                              <path d="M18.3 15.2h1.5" />
                            </svg>
                            <span>Applications</span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 5, width: 132, height: 22, padding: '0 8px', borderRadius: 999, background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.14)' }}>
                              <Search size={10} color="rgba(255,255,255,0.55)" />
                              <input
                                type="text"
                                value={lpPreviewQuery}
                                onChange={(e) => { setLpPreviewQuery(e.target.value); setLpPreviewPage(0) }}
                                placeholder="Search"
                                style={{ flex: 1, minWidth: 0, background: 'transparent', border: 'none', outline: 'none', color: '#fff', fontSize: 10, fontFamily: 'inherit' }}
                              />
                            </div>
                            <div style={{ width: 20, height: 20, borderRadius: '50%', border: '1px solid rgba(255,255,255,0.22)', background: 'rgba(255,255,255,0.08)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, color: 'rgba(255,255,255,0.8)' }}>⋯</div>
                          </div>
                        </div>

                        {/* Category Pills */}
                        <div style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 4, padding: '3px 5px', borderRadius: 999, background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.08)', overflowX: 'auto' }}>
                          {lpCats.map((cat) => (
                            <button
                              key={cat}
                              type="button"
                              onClick={() => { setLpPreviewCat(cat); setLpPreviewPage(0) }}
                              style={{
                                border: 'none',
                                borderRadius: 999,
                                padding: '3px 7px',
                                fontSize: 9,
                                fontWeight: 500,
                                whiteSpace: 'nowrap',
                                cursor: 'pointer',
                                fontFamily: 'inherit',
                                background: lpPreviewCat === cat ? 'rgba(255,255,255,0.18)' : 'transparent',
                                color: lpPreviewCat === cat ? '#fff' : 'rgba(255,255,255,0.68)',
                              }}
                            >
                              {cat}
                            </button>
                          ))}
                        </div>
                      </>
                    ) : (
                      /* Mini Launchpad Search */
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                          width: 170,
                          height: 26,
                          padding: '0 10px',
                          borderRadius: 999,
                          background: 'rgba(255, 255, 255, 0.1)',
                          border: '1px solid rgba(255, 255, 255, 0.16)',
                        }}
                      >
                        <Search size={11} color="rgba(255,255,255,0.55)" />
                        <input
                          type="text"
                          value={lpPreviewQuery}
                          onChange={(e) => { setLpPreviewQuery(e.target.value); setLpPreviewPage(0) }}
                          placeholder="Search"
                          style={{
                            flex: 1,
                            minWidth: 0,
                            background: 'transparent',
                            border: 'none',
                            outline: 'none',
                            color: '#fff',
                            fontSize: 11,
                            fontFamily: 'inherit',
                          }}
                        />
                        {lpPreviewQuery && (
                          <button
                            type="button"
                            onClick={() => { setLpPreviewQuery(''); setLpPreviewPage(0) }}
                            style={{
                              background: 'rgba(255,255,255,0.22)',
                              border: 'none',
                              color: '#fff',
                              width: 13,
                              height: 13,
                              borderRadius: '50%',
                              fontSize: 10,
                              lineHeight: 1,
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                          >
                            ×
                          </button>
                        )}
                      </div>
                    )}

                    {/* Mini 7x2 App Grid */}
                    <div
                      style={{
                        width: '100%',
                        maxWidth: 540,
                        display: 'grid',
                        gridTemplateColumns: 'repeat(7, minmax(0, 1fr))',
                        rowGap: 12,
                        columnGap: 10,
                        alignContent: 'start',
                        minHeight: 222,
                      }}
                    >
                      {visibleLp.length === 0 ? (
                        <div style={{ gridColumn: '1 / -1', textAlign: 'center', paddingTop: 48, fontSize: 12, color: 'rgba(255,255,255,0.45)' }}>
                          No applications found
                        </div>
                      ) : visibleLp.map((app) => (
                        <motion.div
                          key={app.name}
                          whileHover={{ y: -2, scale: 1.06 }}
                          transition={{ duration: 0.14 }}
                          style={{
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            gap: 4,
                            padding: '5px 2px',
                            borderRadius: 10,
                            cursor: 'default',
                          }}
                        >
                          <div
                            style={{
                              width: 38,
                              height: 38,
                              borderRadius: 10,
                              background: `linear-gradient(145deg, ${app.color}, rgba(0,0,0,0.28))`,
                              border: '1px solid rgba(255,255,255,0.18)',
                              boxShadow: '0 6px 14px rgba(0,0,0,0.35)',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              fontSize: app.mono ? 13 : 17,
                              fontWeight: 700,
                              color: '#fff',
                            }}
                          >
                            {app.glyph}
                          </div>
                          <span
                            style={{
                              fontSize: 10,
                              color: 'rgba(255,255,255,0.88)',
                              maxWidth: 64,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {app.name}
                          </span>
                        </motion.div>
                      ))}
                    </div>

                    {/* Mini Pagination Bar with Left / Dots / Right */}
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        padding: '4px 10px',
                        borderRadius: 999,
                        background: 'rgba(255, 255, 255, 0.08)',
                        border: '1px solid rgba(255, 255, 255, 0.1)',
                      }}
                    >
                      <button
                        type="button"
                        disabled={safeLpPage === 0}
                        onClick={() => setLpPreviewPage(p => Math.max(0, p - 1))}
                        aria-label="Previous preview page"
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          width: 16,
                          height: 16,
                          border: 'none',
                          background: 'transparent',
                          color: '#fff',
                          opacity: safeLpPage === 0 ? 0.25 : 0.75,
                          cursor: safeLpPage === 0 ? 'default' : 'pointer',
                        }}
                      >
                        <ChevronLeft size={12} />
                      </button>
                      {Array.from({ length: totalLpPages }).map((_, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => setLpPreviewPage(i)}
                          aria-label={`Preview page ${i + 1}`}
                          style={{
                            width: i === safeLpPage ? 16 : 6,
                            height: 6,
                            borderRadius: 999,
                            border: 'none',
                            background: i === safeLpPage ? '#fff' : 'rgba(255,255,255,0.3)',
                            cursor: 'pointer',
                            transition: 'width 0.2s ease, background 0.2s ease',
                          }}
                        />
                      ))}
                      <button
                        type="button"
                        disabled={safeLpPage >= totalLpPages - 1}
                        onClick={() => setLpPreviewPage(p => Math.min(totalLpPages - 1, p + 1))}
                        aria-label="Next preview page"
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          width: 16,
                          height: 16,
                          border: 'none',
                          background: 'transparent',
                          color: '#fff',
                          opacity: safeLpPage >= totalLpPages - 1 ? 0.25 : 0.75,
                          cursor: safeLpPage >= totalLpPages - 1 ? 'default' : 'pointer',
                        }}
                      >
                        <ChevronRight size={12} />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )
          })() : tab !== 'general' && tab !== 'wallpaper' && tab !== 'widget' && tab !== 'recording' && (() => {
            const isNotch = notchMode === 'notch'
            const ear = 14
            const restW = showRestingTitle ? (isNotch ? 240 : 220) : (isNotch ? 148 : 128)
            const w = previewState === 'resting' ? restW : (isNotch ? 510 : 490)
            const h = previewState === 'resting' ? 36 : 214
            const r = Math.min(cornerRadius, h / 2 - 1)
            const notchPath = `M 0,0 Q ${ear},0 ${ear},${ear} L ${ear},${h - r} Q ${ear},${h} ${ear + r},${h} L ${w - ear - r},${h} Q ${w - ear},${h} ${w - ear},${h - r} L ${w - ear},${ear} Q ${w - ear},0 ${w},0 Z`
            const clipPathCss = isNotch ? `path('${notchPath}')` : undefined

            return (
              <div style={styles.preview}>
                <div
                  style={{
                    ...styles.previewStage,
                    paddingTop: isNotch ? 0 : 22,
                  }}
                >
                  <div
                    style={{
                      position: 'relative',
                      width: w,
                      height: h,
                    }}
                  >
                    {previewState === 'resting' ? (
                      <div
                        style={{
                          ...styles.previewNotchPill,
                          width: '100%',
                          height: '100%',
                          padding: isNotch ? `0 ${ear + 10}px` : '0 10px',
                          background: isGlass ? `rgba(0, 0, 0, ${(0.12 + (1 - glassLevel / 100) * 0.26).toFixed(2)})` : activeSurface.bg,
                          border: isNotch ? 'none' : (isGlass ? `1px solid rgba(255, 255, 255, ${(0.18 + (glassLevel / 100) * 0.2).toFixed(2)})` : activeSurface.border),
                          boxShadow: isNotch ? 'none' : (isGlass ? 'inset 0 1px 0 rgba(255, 255, 255, 0.28), 0 10px 30px rgba(0,0,0,0.3)' : '0 10px 30px rgba(0,0,0,0.45)'),
                          backdropFilter: 'none',
                          WebkitBackdropFilter: 'none',
                          clipPath: clipPathCss,
                          color: activeSurface.text,
                          borderRadius: isNotch ? 0 : cornerRadius,
                          fontFamily: activeFont.family,
                        }}
                      >
                        <img src={previewCover} alt="Album cover" style={styles.previewArtMiniImg} />
                        {showRestingTitle && (
                          <div style={styles.previewTrackCol}>
                            <span style={{ ...styles.previewTrackTitle, color: activeSurface.text }}>
                              Blinding Lights
                            </span>
                            <span style={{ ...styles.previewTrackArtist, color: activeSurface.subText }}>
                              The Weeknd
                            </span>
                          </div>
                        )}
                        <div style={styles.previewEq}>
                          {[7, 13, 9, 12].map((barH, i) => (
                            <span
                              key={i}
                              style={{ ...styles.previewEqBar, height: barH, background: effectiveAccent }}
                            />
                          ))}
                        </div>
                      </div>
                    ) : (
                      <div
                        style={{
                          ...styles.previewNotchOpen,
                          width: '100%',
                          height: '100%',
                          padding: isNotch ? `8px ${ear + 14}px 12px` : '8px 14px 12px',
                          background: isGlass && !previewAmbient ? `rgba(0, 0, 0, ${(0.12 + (1 - glassLevel / 100) * 0.26).toFixed(2)})` : activeSurface.bg,
                          border: isNotch ? 'none' : (isGlass && !previewAmbient ? `1px solid rgba(255, 255, 255, ${(0.18 + (glassLevel / 100) * 0.2).toFixed(2)})` : activeSurface.border),
                          boxShadow: isNotch ? 'none' : (isGlass && !previewAmbient ? 'inset 0 1px 0 rgba(255, 255, 255, 0.28), 0 14px 36px rgba(0,0,0,0.32)' : '0 14px 36px rgba(0,0,0,0.5)'),
                          backdropFilter: 'none',
                          WebkitBackdropFilter: 'none',
                          clipPath: clipPathCss,
                          color: activeSurface.text,
                          borderRadius: isNotch ? 0 : cornerRadius,
                          fontFamily: activeFont.family,
                          position: 'relative',
                          overflow: 'hidden',
                        }}
                      >
                        {previewAmbient && (
                          <div style={styles.previewAmbientBg} aria-hidden>
                            <motion.div
                              animate={{
                                transform: [
                                  'translate(-15%, -10%) scale(1.1) rotate(0deg)',
                                  'translate(20%, 10%) scale(1.25) rotate(120deg)',
                                  'translate(-5%, 20%) scale(1) rotate(240deg)',
                                  'translate(-15%, -10%) scale(1.1) rotate(360deg)',
                                ],
                              }}
                              transition={{ duration: 14, repeat: Infinity, ease: 'easeInOut' }}
                              style={{
                                ...styles.previewAmbientBlob,
                                backgroundImage: `url(${previewCover})`,
                              } as MotionStyle}
                            />
                            <motion.div
                              animate={{
                                transform: [
                                  'translate(20%, 15%) scale(1.2) rotate(0deg)',
                                  'translate(-15%, -5%) scale(1) rotate(-140deg)',
                                  'translate(10%, -15%) scale(1.15) rotate(-260deg)',
                                  'translate(20%, 15%) scale(1.2) rotate(-360deg)',
                                ],
                              }}
                              transition={{ duration: 11, repeat: Infinity, ease: 'easeInOut' }}
                              style={{
                                ...styles.previewAmbientBlob,
                                opacity: 0.72,
                                backgroundImage: `url(${previewCover})`,
                              } as MotionStyle}
                            />
                            <div style={styles.previewAmbientScrim} />
                          </div>
                        )}

                        {/* Exact Island panel-tabbar */}
                        <div style={{ ...styles.previewTabBar, position: 'relative', zIndex: 1 }}>
                          <div style={styles.previewTabSpacer} />
                          <div style={styles.previewTabCenter}>
                            {[Music, Globe, Bell, Folder, Clipboard, LayoutGrid, SlidersHorizontal, Headphones].map((Ico, idx) => (
                              <span
                                key={idx}
                                style={{
                                  ...styles.previewTabBtn,
                                  color: idx === 0 ? activeSurface.text : activeSurface.subText,
                                }}
                              >
                                <Ico size={13} strokeWidth={2} />
                                {idx === 0 && (
                                  <span style={{ ...styles.previewTabActiveDot, background: effectiveAccent }} />
                                )}
                              </span>
                            ))}
                            <span style={styles.previewTabSep} />
                            <span style={{ ...styles.previewTabBtn, color: activeSurface.subText }}>
                              <SettingsIcon size={13} strokeWidth={2} />
                            </span>
                          </div>
                          <div style={styles.previewTabRight}>
                            <button
                              type="button"
                              onClick={() => setPreviewAmbient((v) => !v)}
                              title="Toggle album-art ambient background"
                              style={{
                                ...styles.previewPaletteBtn,
                                ...(previewAmbient ? {
                                  background: `color-mix(in srgb, ${effectiveAccent} 22%, transparent)`,
                                  borderColor: `color-mix(in srgb, ${effectiveAccent} 55%, transparent)`,
                                  color: effectiveAccent,
                                } : {}),
                              }}
                            >
                              <Palette size={12} strokeWidth={2} />
                            </button>
                          </div>
                        </div>

                        {/* Exact Island music-tab */}
                        <div style={{ ...styles.previewMusicTab, position: 'relative', zIndex: 1 }}>
                          <div style={styles.previewOpenRow}>
                            <div style={styles.previewArtWrap}>
                              <img src={previewCover} alt="Album cover" style={styles.previewArtImg} />
                              <span style={{ ...styles.previewArtBadge, background: effectiveAccent }}>
                                <Music size={11} color="#09090d" strokeWidth={2.4} />
                              </span>
                            </div>

                            <div style={styles.previewTrackInfo}>
                              <div style={{ fontSize: 15, fontWeight: 700, color: activeSurface.text }}>
                                Blinding Lights
                              </div>
                              <div style={{ fontSize: 12, color: activeSurface.subText }}>
                                The Weeknd
                              </div>
                            </div>

                            <div style={styles.previewMediaBtns}>
                              <SkipBack size={15} fill={activeSurface.text} color={activeSurface.text} />
                              <Pause size={20} fill={activeSurface.text} color={activeSurface.text} />
                              <SkipForward size={15} fill={activeSurface.text} color={activeSurface.text} />
                            </div>
                          </div>

                          {/* Full-width progress bar + timestamps */}
                          <div style={styles.previewWaveBlock}>
                            <div style={styles.previewWaveBar}>
                              {progressStyle === 'wavy' && (
                                <svg width="100%" height="14" viewBox="0 0 440 14" preserveAspectRatio="none">
                                  <path
                                    d="M0 7 Q7 2 14 7 T28 7 T42 7 T56 7 T70 7 T84 7 T98 7 T112 7 T126 7 T140 7 T154 7 T168 7 T182 7 T196 7 T210 7 T224 7 T238 7 T252 7 T266 7 T280 7 T294 7 T308 7 T322 7 T336 7 T350 7 T364 7"
                                    fill="none"
                                    stroke={effectiveAccent}
                                    strokeWidth="2.2"
                                    strokeLinecap="round"
                                  />
                                  <line
                                    x1="364"
                                    y1="7"
                                    x2="440"
                                    y2="7"
                                    stroke={surface === 'white' ? 'rgba(0,0,0,0.2)' : 'rgba(255,255,255,0.22)'}
                                    strokeWidth="2"
                                    strokeLinecap="round"
                                  />
                                  <rect x="362" y="1.5" width="3" height="11" rx="1.5" fill={activeSurface.text} />
                                </svg>
                              )}

                              {progressStyle === 'line' && (
                                <div style={{ ...styles.pLineTrack, background: surface === 'white' ? 'rgba(0,0,0,0.16)' : 'rgba(255,255,255,0.18)' }}>
                                  <div style={{ ...styles.pLineFill, width: '82%', background: effectiveAccent }}>
                                    <span style={{ ...styles.pLineThumb, background: activeSurface.text }} />
                                  </div>
                                </div>
                              )}

                              {progressStyle === 'comet' && (
                                <div style={{ ...styles.pLineTrack, background: surface === 'white' ? 'rgba(0,0,0,0.16)' : 'rgba(255,255,255,0.18)', overflow: 'visible' }}>
                                  <div
                                    style={{
                                      ...styles.pLineFill,
                                      width: '82%',
                                      background: `linear-gradient(90deg, color-mix(in srgb, ${effectiveAccent} 12%, transparent), ${effectiveAccent} 78%, #ffffff 100%)`,
                                      boxShadow: `0 0 3px color-mix(in srgb, ${effectiveAccent} 28%, transparent)`,
                                    }}
                                  />
                                  {[
                                    { dy: -2.5, dx: -14, delay: 0, dur: 1.3 },
                                    { dy: 1.5, dx: -16, delay: 0.25, dur: 1.2 },
                                    { dy: 2.5, dx: -10, delay: 0.45, dur: 1.15 },
                                    { dy: -1.8, dx: -11, delay: 0.65, dur: 1.25 },
                                    { dy: -0.5, dx: -18, delay: 0.85, dur: 1.45 },
                                  ].map((sp, i) => (
                                    <motion.span
                                      key={i}
                                      animate={{
                                        x: [0, sp.dx],
                                        y: [0, sp.dy],
                                        opacity: [0, 0.95, 0],
                                        scale: [0.4, 1, 0.2],
                                      }}
                                      transition={{
                                        duration: sp.dur,
                                        delay: sp.delay,
                                        repeat: Infinity,
                                        ease: 'easeOut',
                                      }}
                                      style={{
                                        ...styles.pCometSparkle,
                                        left: '81.5%',
                                        background: i === 1 ? effectiveAccent : '#ffffff',
                                        boxShadow: `0 0 3px ${effectiveAccent}`,
                                      } as MotionStyle}
                                    />
                                  ))}
                                  <motion.span
                                    animate={{ scale: [1, 1.08, 1], opacity: [0.92, 1, 0.92] }}
                                    transition={{ duration: 1.6, repeat: Infinity, ease: 'easeInOut' }}
                                    style={{
                                      ...styles.pCometHead,
                                      left: '82%',
                                      background: '#fff',
                                      boxShadow: `0 0 4px 1px color-mix(in srgb, ${effectiveAccent} 65%, transparent)`,
                                    } as MotionStyle}
                                  />
                                </div>
                              )}

                              {progressStyle === 'segmented' && (() => {
                                const segCount = 70
                                const thumbIdx = Math.round(segCount * 0.82)
                                return (
                                  <div style={styles.pSegRow}>
                                    {Array.from({ length: segCount }).map((_, i) => (
                                      <span
                                        key={i}
                                        style={
                                          i === thumbIdx
                                            ? {
                                                width: 3,
                                                height: 8,
                                                borderRadius: 99,
                                                flexShrink: 0,
                                                background: surface === 'white' ? '#111115' : '#ffffff',
                                              }
                                            : {
                                                ...styles.pSegItem,
                                                background: i < thumbIdx
                                                  ? effectiveAccent
                                                  : (surface === 'white' ? 'rgba(0,0,0,0.2)' : 'rgba(255,255,255,0.24)'),
                                              }
                                        }
                                      />
                                    ))}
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
                                const playedCount = Math.round(eqBars.length * 0.82)
                                return (
                                  <div style={styles.pEqRow}>
                                    {eqBars.map((bh, i) => (
                                      <span
                                        key={i}
                                        style={{
                                          ...styles.pEqTick,
                                          height: bh,
                                          background: i < playedCount
                                            ? effectiveAccent
                                            : (surface === 'white' ? 'rgba(0,0,0,0.2)' : 'rgba(255,255,255,0.24)'),
                                        }}
                                      />
                                    ))}
                                  </div>
                                )
                              })()}
                            </div>
                            <div style={styles.previewTimeRow}>
                              <span style={{ fontSize: 10.5, color: activeSurface.subText }}>3:39</span>
                              {showVolumeControl && (
                                <div style={styles.previewBottomMid}>
                                  <div style={styles.previewVolWrap}>
                                      <Volume2 size={12} color={activeSurface.subText} />
                                      <div style={styles.previewVolTrack}>
                                        <div
                                          style={{
                                            ...styles.previewVolFill,
                                            width: `${previewVol}%`,
                                            background: effectiveAccent,
                                          }}
                                        />
                                        <input
                                          type="range"
                                          min={0}
                                          max={100}
                                          value={previewVol}
                                          onChange={(e) => setPreviewVol(Number(e.target.value))}
                                          style={styles.progressRangeInput}
                                          aria-label="Preview volume"
                                        />
                                      </div>
                                    </div>
                                </div>
                              )}
                              <span style={{ fontSize: 10.5, color: activeSurface.subText }}>-0:23</span>
                            </div>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Subtle 1px silhouette outline for Notch mode */}
                    {isNotch && (
                      <svg
                        width={w}
                        height={h}
                        viewBox={`0 0 ${w} ${h}`}
                        style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 5 }}
                      >
                        <path
                          d={notchPath}
                          fill="none"
                          stroke={surface === 'white' ? 'rgba(0,0,0,0.18)' : 'rgba(255,255,255,0.16)'}
                          strokeWidth="1.2"
                        />
                      </svg>
                    )}
                  </div>
                </div>
                <div style={styles.previewBar}>
                  <span style={styles.previewCaption}>Live preview</span>
                  <div style={styles.segment}>
                    {(['resting', 'open'] as const).map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setPreviewState(s)}
                        style={{
                          ...styles.segmentBtn,
                          ...(previewState === s ? styles.segmentBtnActive : {}),
                        }}
                      >
                        {s === 'resting' ? 'Resting' : 'Open'}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )
          })())}

          {/* Page body */}
          {isSearching ? (
            <section key="search-results" style={styles.page}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
                <h2 style={{ ...styles.pageTitle, marginBottom: 0 }}>
                  Search results ({searchResults.length})
                </h2>
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  style={styles.updateActionBtn}
                >
                  Clear search
                </button>
              </div>
              {searchResults.length === 0 ? (
                <div style={styles.card}>
                  <div style={{ ...styles.rowLast, justifyContent: 'center', padding: '28px 18px', color: activeSurface.subText, fontSize: 13 }}>
                    No settings found matching “{query.trim()}”.
                  </div>
                </div>
              ) : (
                <div style={styles.card}>
                  {searchResults.map((item, idx) => {
                    const TabIcon = icons[item.tab]
                    const sectionLabel = tabs.find((t) => t.id === item.tab)?.label ?? item.tab
                    const isLast = idx === searchResults.length - 1
                    return (
                      <button
                        key={`${item.tab}-${item.label}`}
                        type="button"
                        onClick={() => {
                          setTab(item.tab)
                          setQuery('')
                        }}
                        style={{
                          ...(isLast ? styles.rowLast : styles.row),
                          width: '100%',
                          background: 'transparent',
                          borderLeft: 'none',
                          borderRight: 'none',
                          borderTop: 'none',
                          textAlign: 'left',
                          cursor: 'pointer',
                          fontFamily: 'inherit',
                          color: activeSurface.text,
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, flex: 1 }}>
                          <div
                            style={{
                              width: 32,
                              height: 32,
                              borderRadius: 8,
                              background: isLight ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.08)',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              color: effectiveAccent,
                              flexShrink: 0,
                            }}
                          >
                            <TabIcon size={16} strokeWidth={1.9} />
                          </div>
                          <div style={styles.rowText}>
                            <div style={styles.rowLabel}>{item.label}</div>
                            <div style={styles.rowDesc}>{item.desc}</div>
                          </div>
                        </div>
                        <span
                          style={{
                            fontSize: 11,
                            fontWeight: 600,
                            padding: '3px 9px',
                            borderRadius: 999,
                            background: isLight ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.08)',
                            color: activeSurface.subText,
                            flexShrink: 0,
                          }}
                        >
                          {sectionLabel}
                        </span>
                      </button>
                    )
                  })}
                </div>
              )}
            </section>
          ) : (
          <section key={tab} style={styles.page}>
            <h2 style={styles.pageTitle}>{activeLabel}</h2>
            {tab === 'general' ? (
              <>
                <div style={styles.card}>
                  <div style={styles.row}>
                    <div style={styles.rowText}>
                      <div style={styles.rowLabel}>Run at startup</div>
                      <div style={styles.rowDesc}>
                        Automatically launch VizionDeck when you sign in to Windows so your notch and taskbar are ready right away.
                      </div>
                    </div>
                    <Toggle checked={runAtStartup} onChange={setRunAtStartup} label="Run at startup" />
                  </div>
                  <div style={styles.rowLast}>
                    <div style={styles.rowText}>
                      <div style={styles.rowLabel}>Turn off VizionDeck</div>
                      <div style={styles.rowDesc}>
                        Quit VizionDeck and restore the original Windows taskbar and wallpaper.
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void (window as any).electronAPI?.quitApp?.()}
                      style={{
                        height: 32,
                        padding: '0 14px',
                        borderRadius: 8,
                        border: '1px solid rgba(239, 68, 68, 0.35)',
                        background: 'rgba(239, 68, 68, 0.16)',
                        color: '#f87171',
                        fontSize: 12.5,
                        fontWeight: 600,
                        cursor: 'pointer',
                        flexShrink: 0,
                        fontFamily: 'inherit',
                      }}
                    >
                      Turn Off
                    </button>
                  </div>
                </div>

                <div style={{
                  ...styles.card,
                  padding: '16px 18px',
                  background: `linear-gradient(135deg, ${config.appearance.accentColor}1c, rgba(255,255,255,0.025))`,
                  border: '1px solid rgba(255,255,255,0.10)',
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
                    <div style={{
                      width: 30,
                      height: 30,
                      borderRadius: 8,
                      background: `${config.appearance.accentColor}28`,
                      color: config.appearance.accentColor,
                      display: 'grid',
                      placeItems: 'center',
                      flexShrink: 0,
                    }}>
                      <LayoutGrid size={15} />
                    </div>
                    <div>
                      <div style={{ fontSize: 14, fontWeight: 650, color: '#fff', marginBottom: 4 }}>
                        Everything in VizionDeck
                      </div>
                      <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.62)' }}>
                        A lightweight Windows 11 desktop suite — click any feature below to customize it.
                      </div>
                    </div>
                  </div>

                  <div style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
                    gap: 10,
                  }}>
                    {[
                      {
                        id: 'notch' as Tab,
                        Icon: PanelTop,
                        title: 'Dynamic Notch & Island',
                        desc: 'Hover-activated top pill with live music, lyrics, notifications, clipboard, file shelf, focus timer, and screen time.',
                      },
                      {
                        id: 'taskbar' as Tab,
                        Icon: Dock,
                        title: 'macOS-Style Taskbar',
                        desc: 'Floating, docked, or blurred bottom dock with smooth icon magnification, auto-hide, and native taskbar replacement.',
                      },
                      {
                        id: 'launchpad' as Tab,
                        Icon: Rocket,
                        title: 'App Launchpad',
                        desc: 'Instant categorized app launcher with Classic fullscreen or compact macOS Applications card layouts.',
                      },
                      {
                        id: 'widget' as Tab,
                        Icon: Blocks,
                        title: 'Desktop Widgets',
                        desc: 'Draggable, resizable Weather, Calendar, To-Do, Date & Time, Focus, Task Manager, and Screen Timer widgets.',
                      },
                      {
                        id: 'wallpaper' as Tab,
                        Icon: ImageIcon,
                        title: 'Static & Live Wallpapers',
                        desc: 'Zero-RAM static Windows wallpapers or animated MP4/WebM/GIF loops that pause automatically on fullscreen or battery.',
                      },
                      {
                        id: 'recording' as Tab,
                        Icon: Scissors,
                        title: 'Studio Screen Recorder',
                        desc: 'Notch-integrated 60 FPS screen & audio recorder with auto-zoom on clicks, smooth cursor, and 0 MB idle RAM.',
                      },
                      {
                        id: 'appearance' as Tab,
                        Icon: Palette,
                        title: 'Liquid Glass & Themes',
                        desc: 'Refractive Liquid Glass, Black, White, Forest, and custom accent colors synced dynamically with your music or wallpaper.',
                      },
                    ].map(({ id, Icon, title, desc }) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setTab(id)}
                        style={{
                          textAlign: 'left',
                          padding: '11px 12px',
                          borderRadius: 11,
                          background: 'rgba(255,255,255,0.04)',
                          border: '1px solid rgba(255,255,255,0.07)',
                          cursor: 'pointer',
                          fontFamily: 'inherit',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 5,
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                          <Icon size={14} color={config.appearance.accentColor} />
                          <span style={{ fontSize: 12.5, fontWeight: 600, color: '#fff' }}>{title}</span>
                        </div>
                        <div style={{ fontSize: 11.5, color: 'rgba(255,255,255,0.58)', lineHeight: 1.45 }}>
                          {desc}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              </>
            ) : tab === 'appearance' ? (
              <div style={styles.card}>
                {/* Accent color */}
                <div style={{ ...styles.row, flexDirection: 'column', alignItems: 'stretch', gap: 12 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16 }}>
                    <div style={styles.rowText}>
                      <div style={styles.rowLabel}>Accent color</div>
                      <div style={styles.rowDesc}>
                        {autoAccent
                          ? 'Automatically matches the current album art'
                          : 'Highlight color for active controls and media progress'}
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
                      <span style={{ fontSize: 12, color: activeSurface.subText }}>Auto</span>
                      <Toggle checked={autoAccent} onChange={setAutoAccent} label="Auto accent color" />
                    </div>
                  </div>
                  {!autoAccent && (
                    <div style={{ ...styles.swatchRow, justifyContent: 'flex-end' }}>
                      {ACCENT_PRESETS.map((c) => {
                        const active = accentColor.toLowerCase() === c.hex.toLowerCase()
                        return (
                          <button
                            key={c.hex}
                            type="button"
                            title={c.name}
                            onClick={() => setAccentColor(c.hex)}
                            style={{
                              ...styles.swatchBtn,
                              background: c.hex,
                              boxShadow: active ? `0 0 0 2px #0b0b10, 0 0 0 3.5px ${c.hex}` : 'none',
                            }}
                          />
                        )
                      })}
                      <label style={styles.customColorWrap} title="Custom color">
                        <input
                          type="color"
                          value={accentColor}
                          onChange={(e) => setAccentColor(e.target.value)}
                          style={styles.customColorInput}
                        />
                        <Plus size={13} strokeWidth={2.4} color="#fff" />
                      </label>
                    </div>
                  )}
                </div>

                {/* Font style */}
                <div style={styles.row}>
                  <div style={styles.rowText}>
                    <div style={styles.rowLabel}>Font style</div>
                    <div style={styles.rowDesc}>Typography used across the notch and panels</div>
                  </div>
                  <div style={styles.chipGrid}>
                    {FONT_OPTIONS.map((f) => {
                      const active = fontId === f.id
                      return (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setFontId(f.id)}
                          style={{
                            ...styles.chipBtn,
                            fontFamily: f.family,
                            ...(active ? styles.chipBtnActive : {}),
                          }}
                        >
                          {f.label}
                        </button>
                      )
                    })}
                  </div>
                </div>

                {/* Corners */}
                <div style={styles.row}>
                  <div style={styles.rowText}>
                    <div style={styles.rowLabel}>Corners</div>
                    <div style={styles.rowDesc}>Adjust corner roundness ({cornerRadius} px)</div>
                  </div>
                  <div style={styles.progressSliderWrap}>
                    <div style={styles.progressTrack}>
                      <div
                        style={{
                          ...styles.progressFill,
                          width: `${(cornerRadius / 28) * 100}%`,
                          background: effectiveAccent,
                        }}
                      />
                      <input
                        type="range"
                        min={0}
                        max={28}
                        value={cornerRadius}
                        onChange={(e) => setCornerRadius(Number(e.target.value))}
                        style={styles.progressRangeInput}
                        aria-label="Corner radius"
                      />
                    </div>
                    <span style={styles.progressVal}>{cornerRadius}px</span>
                  </div>
                </div>

                {/* Surface */}
                <div style={isGlass ? styles.row : styles.rowLast}>
                  <div style={styles.rowText}>
                    <div style={styles.rowLabel}>Surface</div>
                    <div style={styles.rowDesc}>Choose notch and panel material theme</div>
                  </div>
                  <div style={styles.surfaceGrid}>
                    {SURFACE_OPTIONS.map((s) => {
                      const active = surface === s.id
                      return (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => {
                            if (s.id === 'glass' && surface !== 'glass') {
                              setShowGlassConfirm(true)
                            } else {
                              setSurface(s.id)
                            }
                          }}
                          style={{
                            ...styles.surfaceBtn,
                            ...(active ? styles.surfaceBtnActive : {}),
                          }}
                        >
                          <span style={{ ...styles.surfaceDot, background: s.swatch }} />
                          <span>{s.label}</span>
                        </button>
                      )
                    })}
                  </div>
                </div>

                {/* Glass Level (shown when Glass surface is active) */}
                {isGlass && (
                  <div style={styles.rowLast}>
                    <div style={styles.rowText}>
                      <div style={styles.rowLabel}>Glass level</div>
                      <div style={styles.rowDesc}>
                        {glassLevel >= 75
                          ? 'High — full edge-bending refraction'
                          : glassLevel >= 20
                            ? 'Balanced — moderate refraction & lighter GPU load'
                            : 'Lightweight — smooth CSS blur only (lowest GPU/RAM)'}
                      </div>
                    </div>
                    <div style={styles.progressSliderWrap}>
                      <div style={styles.progressTrack}>
                        <div
                          style={{
                            ...styles.progressFill,
                            width: `${glassLevel}%`,
                            background: effectiveAccent,
                          }}
                        />
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={glassLevel}
                          onChange={(e) => setGlassLevel(Number(e.target.value))}
                          style={styles.progressRangeInput}
                          aria-label="Glass level"
                        />
                      </div>
                      <span style={styles.progressVal}>{glassLevel}%</span>
                    </div>
                  </div>
                )}
              </div>
            ) : tab === 'notch' ? (
              <div style={styles.card}>
                <div style={styles.row}>
                  <div style={styles.rowText}>
                    <div style={styles.rowLabel}>Look</div>
                    <div style={styles.rowDesc}>
                      Choose whether the bar sits flush at the top edge (Notch) or floats below it (Island)
                    </div>
                  </div>
                  <div style={styles.segment}>
                    {(['notch', 'island'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setNotchMode(m)}
                        style={{
                          ...styles.segmentBtn,
                          ...(notchMode === m ? styles.segmentBtnActive : {}),
                        }}
                      >
                        {m === 'notch' ? 'Notch' : 'Island'}
                      </button>
                    ))}
                  </div>
                </div>
                <div style={styles.row}>
                  <div style={styles.rowText}>
                    <div style={styles.rowLabel}>Show title in resting</div>
                    <div style={styles.rowDesc}>
                      Display the track title and artist inside the collapsed resting pill
                    </div>
                  </div>
                  <Toggle
                    checked={showRestingTitle}
                    onChange={setShowRestingTitle}
                    label="Show title in resting"
                  />
                </div>
                <div style={styles.row}>
                  <div style={styles.rowText}>
                    <div style={styles.rowLabel}>Resting clock format</div>
                    <div style={styles.rowDesc}>
                      Time format shown inside the collapsed notch when no music is playing
                    </div>
                  </div>
                  <div style={styles.chipGrid}>
                    {(['12h', '24h'] as const).map((fmt) => {
                      const active = (config.notch.restingClockFormat ?? '12h') === fmt
                      return (
                        <button
                          key={fmt}
                          type="button"
                          onClick={() => patchConfig({ notch: { restingClockFormat: fmt } })}
                          style={{
                            ...styles.chipBtn,
                            ...(active ? { background: config.appearance.accentColor, color: '#fff', borderColor: 'transparent' } : {}),
                          }}
                        >
                          {fmt === '12h' ? '12-Hour' : '24-Hour'}
                        </button>
                      )
                    })}
                  </div>
                </div>
                <div style={styles.row}>
                  <div style={styles.rowText}>
                    <div style={styles.rowLabel}>Show title card art</div>
                    <div style={styles.rowDesc}>
                      Show the blurred album-art ambient background animation behind the notch
                    </div>
                  </div>
                  <Toggle
                    checked={previewAmbient}
                    onChange={setPreviewAmbient}
                    label="Show title card art"
                  />
                </div>
                <div style={styles.row}>
                  <div style={styles.rowText}>
                    <div style={styles.rowLabel}>Show volume control</div>
                    <div style={styles.rowDesc}>
                      Show a volume slider between the elapsed and remaining time in the expanded notch
                    </div>
                  </div>
                  <Toggle
                    checked={showVolumeControl}
                    onChange={setShowVolumeControl}
                    label="Show volume control"
                  />
                </div>
                <div style={styles.row}>
                  <div style={styles.rowText}>
                    <div style={styles.rowLabel}>Start at Music on open</div>
                    <div style={styles.rowDesc}>
                      Always open the notch on the Music tab instead of the last opened tab
                    </div>
                  </div>
                  <Toggle
                    checked={openAtMusic}
                    onChange={setOpenAtMusic}
                    label="Start at Music on open"
                  />
                </div>
                <div style={styles.rowLast}>
                  <div style={styles.rowText}>
                    <div style={styles.rowLabel}>Music progress style</div>
                    <div style={styles.rowDesc}>
                      Choose the progress bar style for the expanded music player
                    </div>
                  </div>
                  <div style={styles.chipGrid}>
                    {PROGRESS_STYLES.map((p) => {
                      const active = progressStyle === p.id
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setProgressStyle(p.id)}
                          style={{
                            ...styles.chipBtn,
                            ...(active ? styles.chipBtnActive : {}),
                          }}
                        >
                          {p.label}
                        </button>
                      )
                    })}
                  </div>
                </div>
              </div>
            ) : tab === 'launchpad' ? (
              <div style={styles.card}>
                <div style={styles.rowLast}>
                  <div style={styles.rowText}>
                    <div style={styles.rowLabel}>Look</div>
                    <div style={styles.rowDesc}>
                      Choose between the full-screen Classic grid or the floating Applications card with categories
                    </div>
                  </div>
                  <div style={styles.segment}>
                    {(['classic', 'applications'] as const).map((look) => (
                      <button
                        key={look}
                        type="button"
                        onClick={() => { setLaunchpadLook(look); setLpPreviewPage(0); setLpPreviewCat('All') }}
                        style={{
                          ...styles.segmentBtn,
                          ...(launchpadLook === look ? styles.segmentBtnActive : {}),
                        }}
                      >
                        {look === 'classic' ? 'Classic' : 'Applications'}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : tab === 'taskbar' ? (
              <div style={styles.card}>
                <div style={styles.row}>
                  <div style={styles.rowText}>
                    <div style={styles.rowLabel}>Look</div>
                    <div style={styles.rowDesc}>
                      Choose whether the taskbar floats, sits docked with curved ears, or blends into a gradual bottom blur
                    </div>
                  </div>
                  <div style={styles.segment}>
                    {(['floating', 'docked', 'blurred'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setTaskbarMode(m)}
                        style={{
                          ...styles.segmentBtn,
                          ...(taskbarMode === m ? styles.segmentBtnActive : {}),
                        }}
                      >
                        {m === 'floating' ? 'Floating' : m === 'docked' ? 'Docked' : 'Blurred'}
                      </button>
                    ))}
                  </div>
                </div>
                {(taskbarMode === 'floating' || taskbarMode === 'docked') && (
                  <div style={styles.row}>
                    <div style={styles.rowText}>
                      <div style={styles.rowLabel}>Show docked effect</div>
                      <div style={styles.rowDesc}>
                        Magnify taskbar icons smoothly with a floating label on hover
                      </div>
                    </div>
                    <Toggle
                      checked={showDockedEffect}
                      onChange={setShowDockedEffect}
                      label="Show docked effect"
                    />
                  </div>
                )}
                <div style={styles.rowLast}>
                  <div style={styles.rowText}>
                    <div style={styles.rowLabel}>Auto-hide</div>
                    <div style={styles.rowDesc}>
                      Automatically hide the taskbar when not in use and reveal it when your cursor moves to the bottom edge
                    </div>
                  </div>
                  <Toggle
                    checked={taskbarAutoHide}
                    onChange={setTaskbarAutoHide}
                    label="Auto-hide taskbar"
                  />
                </div>
              </div>
            ) : tab === 'widget' ? (() => {
              const wcfg = config.widgets
              const widgetList: {
                key: 'weather' | 'calendar' | 'todo' | 'datetime' | 'focus' | 'taskmanager' | 'screentime'
                label: string
                desc: string
                defaultX: number
                defaultY: number
                preview: React.ReactNode
                ringPreview?: React.ReactNode
                arcPreview?: React.ReactNode
                svgartPreview?: React.ReactNode
              }[] = [
                {
                  key: 'weather',
                  label: 'Weather widget',
                  desc: 'Live temperature, condition, and city on your desktop.',
                  defaultX: 36,
                  defaultY: 76,
                  preview: (
                    <div
                      style={{
                        width: '100%',
                        height: 62,
                        borderRadius: 9,
                        background: 'linear-gradient(135deg, #2563eb 0%, #38bdf8 60%, #0ea5e9 100%)',
                        border: '1px solid rgba(125,211,252,0.35)',
                        padding: '7px 10px',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between',
                        color: '#fff',
                      }}
                    >
                      <div style={{ fontSize: 8.5, fontWeight: 700, letterSpacing: '0.06em', opacity: 0.85 }}>
                        WEATHER
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <div>
                          <div style={{ fontSize: 16, fontWeight: 700, lineHeight: 1 }}>26°</div>
                          <div style={{ fontSize: 8.5, opacity: 0.88, marginTop: 2 }}>Clear</div>
                        </div>
                        <div style={{ width: 16, height: 16, borderRadius: '50%', background: '#fde047' }} />
                      </div>
                    </div>
                  ),
                  ringPreview: (
                    <div
                      style={{
                        width: '100%',
                        height: 62,
                        borderRadius: 9,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <div
                        style={{
                          width: '100%',
                          height: 44,
                          borderRadius: 999,
                          background: 'linear-gradient(135deg, #1e1b4b 0%, #0f172a 100%)',
                          border: '1px solid rgba(165,180,252,0.28)',
                          padding: '0 10px 0 6px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          color: '#fff',
                        }}
                      >
                        <div style={{ width: 28, height: 28, borderRadius: '50%', background: 'rgba(255,255,255,0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          <div style={{ width: 12, height: 12, borderRadius: '50%', border: '2px solid #e0e7ff' }} />
                        </div>
                        <div style={{ textAlign: 'right', lineHeight: 1.1 }}>
                          <div style={{ fontSize: 14, fontWeight: 700 }}>25°</div>
                          <div style={{ fontSize: 7.5, opacity: 0.78 }}>Clear</div>
                        </div>
                      </div>
                    </div>
                  ),
                  svgartPreview: (
                    <div
                      style={{
                        position: 'relative',
                        width: '100%',
                        height: 62,
                        borderRadius: 9,
                        overflow: 'hidden',
                        background: 'linear-gradient(#1565c0, #4aa8e8)',
                        padding: '8px 10px',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'center',
                        color: '#fff',
                      }}
                    >
                      <svg
                        viewBox="0 0 320 160"
                        preserveAspectRatio="xMidYMid slice"
                        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
                        aria-hidden="true"
                      >
                        <circle cx="252" cy="56" r="46" fill="#fff3b0" opacity="0.24" />
                        <circle cx="252" cy="56" r="28" fill="#ffd43b" />
                        <path d="M0 132Q80 100 170 134T320 118V160H0Z" fill="#2f8f6b" />
                        <path d="M0 148Q110 122 210 150T320 140V160H0Z" fill="#1d6b50" />
                      </svg>
                      <div style={{ position: 'relative', zIndex: 1, lineHeight: 1.1 }}>
                        <div style={{ fontSize: 7.5, opacity: 0.9 }}>Thanjavur</div>
                        <div style={{ fontSize: 17, fontWeight: 700, marginTop: 1 }}>25°</div>
                        <div style={{ fontSize: 7.5, fontWeight: 600 }}>Sunny</div>
                      </div>
                    </div>
                  ),
                },
                {
                  key: 'calendar',
                  label: 'Calendar widget',
                  desc: 'Week strip by default; drag the bottom-right corner taller to expand into the full month.',
                  defaultX: 36,
                  defaultY: 210,
                  preview: (
                    <div
                      style={{
                        width: '100%',
                        height: 62,
                        borderRadius: 9,
                        background: activeSurface.bg,
                        border: activeSurface.border,
                        padding: '7px 10px',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between',
                        color: activeSurface.text,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <div style={{ display: 'flex', alignItems: 'baseline', gap: 4 }}>
                          <span style={{ fontSize: 15, fontWeight: 700, lineHeight: 1 }}>{new Date().getDate()}</span>
                          <span style={{ fontSize: 8, opacity: 0.65 }}>WEEK</span>
                        </div>
                        <span style={{ fontSize: 8, padding: '1px 5px', borderRadius: 99, background: isLight ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.1)' }}>
                          Strip
                        </span>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 2 }}>
                        {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, idx) => (
                          <div
                            key={idx}
                            style={{
                              height: 18,
                              borderRadius: 4,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              fontSize: 8,
                              fontWeight: 700,
                              background: idx === new Date().getDay() ? effectiveAccent : 'transparent',
                              color: idx === new Date().getDay() ? '#111115' : activeSurface.subText,
                            }}
                          >
                            {d}
                          </div>
                        ))}
                      </div>
                    </div>
                  ),
                  ringPreview: (
                    <div
                      style={{
                        width: '100%',
                        height: 62,
                        borderRadius: 9,
                        background: activeSurface.bg,
                        border: activeSurface.border,
                        padding: '6px 9px',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between',
                        color: activeSurface.text,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <div style={{ width: 30, height: 30, borderRadius: '50%', border: `2.5px solid ${effectiveAccent}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, fontWeight: 700 }}>
                          {new Date().getDate()}
                        </div>
                        <div style={{ textAlign: 'right', lineHeight: 1.1 }}>
                          <div style={{ fontSize: 11, fontWeight: 700, color: effectiveAccent }}>5</div>
                          <div style={{ fontSize: 7, opacity: 0.65 }}>days left</div>
                        </div>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 2 }}>
                        {Array.from({ length: 7 }).map((_, idx) => (
                          <div
                            key={idx}
                            style={{
                              height: 11,
                              borderRadius: 999,
                              background: idx === 6 ? effectiveAccent : 'transparent',
                              border: idx === 6 ? 'none' : `1px solid ${isLight ? 'rgba(0,0,0,0.16)' : 'rgba(255,255,255,0.2)'}`,
                            }}
                          />
                        ))}
                      </div>
                    </div>
                  ),
                  arcPreview: (
                    <div
                      style={{
                        width: '100%',
                        height: 62,
                        borderRadius: 9,
                        background: activeSurface.bg,
                        border: activeSurface.border,
                        padding: '7px 9px',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between',
                        color: activeSurface.text,
                      }}
                    >
                      <div style={{ fontSize: 7.5, fontWeight: 700, opacity: 0.9 }}>Saturday, 26 December</div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 2, alignItems: 'start', height: 34 }}>
                        {[10, 5, 2, 0, 2, 5, 10].map((dy, idx) => (
                          <div
                            key={idx}
                            style={{
                              height: 20,
                              borderRadius: 999,
                              transform: `translateY(${dy}px)`,
                              background: idx === 6 ? effectiveAccent : (isLight ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.12)'),
                            }}
                          />
                        ))}
                      </div>
                    </div>
                  ),
                },
                {
                  key: 'todo',
                  label: 'To-Do widget',
                  desc: 'Quick interactive task checklist saved across restarts.',
                  defaultX: 36,
                  defaultY: 448,
                  preview: (
                    <div
                      style={{
                        width: '100%',
                        height: 62,
                        borderRadius: 9,
                        background: activeSurface.bg,
                        border: activeSurface.border,
                        padding: '7px 10px',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between',
                        color: activeSurface.text,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <div style={{ flex: 1, height: 13, borderRadius: 4, background: isLight ? 'rgba(0,0,0,0.07)' : 'rgba(255,255,255,0.09)' }} />
                        <div style={{ width: 13, height: 13, borderRadius: 4, background: effectiveAccent }} />
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                        {[true, false].map((done, idx) => (
                          <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                            <div
                              style={{
                                width: 8,
                                height: 8,
                                borderRadius: 2.5,
                                background: done ? effectiveAccent : 'transparent',
                                border: `1.2px solid ${done ? effectiveAccent : activeSurface.subText}`,
                              }}
                            />
                            <div
                              style={{
                                flex: 1,
                                height: 5,
                                borderRadius: 99,
                                background: activeSurface.text,
                                opacity: done ? 0.28 : 0.65,
                              }}
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  ),
                  ringPreview: (
                    <div
                      style={{
                        width: '100%',
                        height: 62,
                        borderRadius: 9,
                        background: activeSurface.bg,
                        border: activeSurface.border,
                        padding: '7px 10px',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between',
                        color: activeSurface.text,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <div style={{ fontSize: 9.5, fontWeight: 700 }}>To-do</div>
                        <div style={{ width: 20, height: 20, borderRadius: '50%', border: `2px solid ${isLight ? 'rgba(0,0,0,0.16)' : 'rgba(255,255,255,0.2)'}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 6.5, fontWeight: 700 }}>
                          0/0
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <div style={{ flex: 1, height: 14, borderRadius: 999, background: isLight ? 'rgba(0,0,0,0.07)' : 'rgba(255,255,255,0.09)' }} />
                        <div style={{ width: 14, height: 14, borderRadius: '50%', background: effectiveAccent }} />
                      </div>
                    </div>
                  ),
                },
                {
                  key: 'datetime',
                  label: 'Date & Time widget',
                  desc: 'Minimal transparent desktop clock and date display.',
                  defaultX: 520,
                  defaultY: 90,
                  preview: (
                    <div
                      style={{
                        width: '100%',
                        height: 62,
                        borderRadius: 9,
                        background: 'linear-gradient(135deg, #1e293b 0%, #0f172a 100%)',
                        border: '1px solid rgba(255,255,255,0.12)',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: wcfg.datetime?.textColor || effectiveAccent,
                        textShadow: '0 1px 3px rgba(0,0,0,0.7)',
                        lineHeight: 1.15,
                      }}
                    >
                      <div style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: '0.16em' }}>SATURDAY</div>
                      <div style={{ fontSize: 6.5, fontWeight: 600, letterSpacing: '0.08em', opacity: 0.9, marginTop: 3 }}>DECEMBER 26, 2026</div>
                      <div style={{ fontSize: 6, fontWeight: 600, opacity: 0.82, marginTop: 2 }}>- 10:25 PM -</div>
                    </div>
                  ),
                },
                {
                  key: 'focus',
                  label: 'Focus widget',
                  desc: 'Pomodoro countdown timer matching the notch Dashboard.',
                  defaultX: 310,
                  defaultY: 76,
                  preview: (
                    <div
                      style={{
                        width: '100%',
                        height: 62,
                        borderRadius: 9,
                        background: activeSurface.bg,
                        border: activeSurface.border,
                        padding: '8px 10px',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        color: activeSurface.text,
                      }}
                    >
                      <div
                        style={{
                          width: 30,
                          height: 30,
                          borderRadius: '50%',
                          border: `3px solid ${effectiveAccent}`,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontSize: 7.5,
                          fontWeight: 700,
                        }}
                      >
                        25:00
                      </div>
                      <div style={{ lineHeight: 1.2 }}>
                        <div style={{ fontSize: 9.5, fontWeight: 700 }}>Focus</div>
                        <div style={{ fontSize: 7, opacity: 0.65 }}>25 + 5 min</div>
                      </div>
                    </div>
                  ),
                },
                {
                  key: 'taskmanager',
                  label: 'Task Manager widget',
                  desc: 'Live CPU & RAM mini monitor; drag taller to show all running apps.',
                  defaultX: 310,
                  defaultY: 210,
                  preview: (
                    <div
                      style={{
                        width: '100%',
                        height: 62,
                        borderRadius: 9,
                        background: activeSurface.bg,
                        border: activeSurface.border,
                        padding: '8px 10px',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between',
                        color: activeSurface.text,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 8 }}>
                        <span style={{ opacity: 0.65 }}>CPU</span>
                        <div style={{ flex: 1, height: 4, margin: '0 6px', borderRadius: 99, background: isLight ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.1)', overflow: 'hidden' }}>
                          <div style={{ width: '42%', height: '100%', background: effectiveAccent }} />
                        </div>
                        <span style={{ fontWeight: 700 }}>42%</span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 8 }}>
                        <span style={{ opacity: 0.65 }}>RAM</span>
                        <div style={{ flex: 1, height: 4, margin: '0 6px', borderRadius: 99, background: isLight ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.1)', overflow: 'hidden' }}>
                          <div style={{ width: '64%', height: '100%', background: '#f59e0b' }} />
                        </div>
                        <span style={{ fontWeight: 700 }}>64%</span>
                      </div>
                      <div style={{ fontSize: 7, opacity: 0.55 }}>Expand for running apps</div>
                    </div>
                  ),
                },
                {
                  key: 'screentime',
                  label: 'Screen Timer widget',
                  desc: 'Daily screen time summary; drag taller to show 7-day chart and top apps.',
                  defaultX: 310,
                  defaultY: 360,
                  preview: (
                    <div
                      style={{
                        width: '100%',
                        height: 62,
                        borderRadius: 9,
                        background: activeSurface.bg,
                        border: activeSurface.border,
                        padding: '8px 10px',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between',
                        color: activeSurface.text,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
                        <span style={{ fontSize: 13, fontWeight: 700 }}>2 h 14 min</span>
                        <span style={{ fontSize: 7, opacity: 0.6 }}>Today</span>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 3, alignItems: 'end', height: 20 }}>
                        {[35, 60, 45, 80, 50, 70, 95].map((h, i) => (
                          <div
                            key={i}
                            style={{
                              height: `${h}%`,
                              borderRadius: 99,
                              background: i === 6 ? effectiveAccent : (isLight ? 'rgba(0,0,0,0.14)' : 'rgba(255,255,255,0.2)'),
                            }}
                          />
                        ))}
                      </div>
                    </div>
                  ),
                },
              ]
              return (
                <>
                  {widgetList.map((item, idx) => {
                    const cur = wcfg[item.key]
                    const selectedStyle = cur.style ?? 'default'
                    const isLastCard = idx === widgetList.length - 1
                    return (
                      <div key={item.key} style={{ ...styles.card, marginBottom: isLastCard ? 0 : 14 }}>
                        <div style={cur.enabled ? styles.row : styles.rowLast}>
                          <div style={styles.rowText}>
                            <div style={styles.rowLabel}>{item.label}</div>
                            <div style={styles.rowDesc}>{item.desc}</div>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
                            {cur.enabled && (
                              <button
                                type="button"
                                onClick={() =>
                                  patchConfig({
                                    widgets: {
                                      [item.key]: { ...cur, x: item.defaultX, y: item.defaultY, w: 0, h: 0, scale: 1 },
                                    },
                                  })
                                }
                                style={{
                                  height: 28,
                                  padding: '0 10px',
                                  borderRadius: 7,
                                  border: isLight ? '1px solid rgba(0,0,0,0.14)' : '1px solid rgba(255,255,255,0.14)',
                                  background: isLight ? 'rgba(0,0,0,0.04)' : 'rgba(255,255,255,0.06)',
                                  color: activeSurface.text,
                                  fontSize: 11.5,
                                  fontWeight: 600,
                                  cursor: 'pointer',
                                  fontFamily: 'inherit',
                                }}
                                title="Reset widget position and size"
                              >
                                Reset
                              </button>
                            )}
                            <Toggle
                              checked={cur.enabled}
                              onChange={(enabled) =>
                                patchConfig({
                                  widgets: { [item.key]: { ...cur, enabled } },
                                })
                              }
                              label={item.label}
                            />
                          </div>
                        </div>
                        {cur.enabled && (
                        <>
                        <div style={{ ...(item.key === 'datetime' ? styles.row : styles.rowLast), flexDirection: 'column', alignItems: 'stretch', gap: 10 }}>
                          <div style={{ fontSize: 12, fontWeight: 600, color: activeSurface.subText }}>
                            Style
                          </div>
                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10 }}>
                            {([
                              { id: 'default' as const, label: 'Default', preview: item.preview },
                              ...(item.ringPreview ? [{ id: 'ring' as const, label: 'Ring', preview: item.ringPreview }] : []),
                              ...(item.arcPreview ? [{ id: 'arc' as const, label: 'Arc', preview: item.arcPreview }] : []),
                              ...(item.svgartPreview ? [{ id: 'svgart' as const, label: 'SVG Art', preview: item.svgartPreview }] : []),
                            ]).map((opt) => {
                              const isSel = selectedStyle === opt.id
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() =>
                                    patchConfig({
                                      widgets: { [item.key]: { ...cur, style: opt.id, w: 0, h: 0 } },
                                    })
                                  }
                                  style={{
                                    display: 'flex',
                                    flexDirection: 'column',
                                    alignItems: 'flex-start',
                                    gap: 8,
                                    padding: 10,
                                    borderRadius: 12,
                                    border: isSel
                                      ? `1.5px solid ${effectiveAccent}`
                                      : (isLight ? '1px solid rgba(0,0,0,0.12)' : '1px solid rgba(255,255,255,0.12)'),
                                    background: isLight ? 'rgba(0,0,0,0.04)' : 'rgba(255,255,255,0.06)',
                                    color: activeSurface.text,
                                    cursor: 'pointer',
                                    fontFamily: 'inherit',
                                    textAlign: 'left',
                                  }}
                                >
                                  {opt.preview}
                                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', fontSize: 12, fontWeight: 600 }}>
                                    <span>{opt.label}</span>
                                    {isSel && (
                                      <span style={{ fontSize: 10.5, color: effectiveAccent }}>Selected</span>
                                    )}
                                  </div>
                                </button>
                              )
                            })}
                          </div>
                        </div>
                        {item.key === 'datetime' && (
                          <>
                          <div style={styles.row}>
                            <div style={styles.rowText}>
                              <div style={styles.rowLabel}>Size</div>
                              <div style={styles.rowDesc}>Scale the Date &amp; Time display on desktop</div>
                            </div>
                            <div style={styles.progressRow}>
                              <div style={styles.progressTrack}>
                                <div
                                  style={{
                                    ...styles.progressFill,
                                    width: `${((Math.round((cur.scale ?? 1) * 100) - 60) / 140) * 100}%`,
                                    background: effectiveAccent,
                                  }}
                                />
                                <input
                                  type="range"
                                  min={60}
                                  max={200}
                                  step={5}
                                  value={Math.round((cur.scale ?? 1) * 100)}
                                  onChange={(e) =>
                                    patchConfig({
                                      widgets: { datetime: { ...cur, scale: Number(e.target.value) / 100 } },
                                    })
                                  }
                                  style={styles.progressRangeInput}
                                  aria-label="Date and Time size"
                                />
                              </div>
                              <span style={styles.progressVal}>{Math.round((cur.scale ?? 1) * 100)}%</span>
                            </div>
                          </div>
                          <div style={{ ...styles.rowLast, flexDirection: 'column', alignItems: 'stretch', gap: 10 }}>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                              <div style={{ fontSize: 12, fontWeight: 600, color: activeSurface.subText }}>
                                Accent color
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  patchConfig({ widgets: { datetime: { ...cur, textColor: '' } } })
                                }
                                style={{
                                  height: 24,
                                  padding: '0 9px',
                                  borderRadius: 6,
                                  border: !cur.textColor
                                    ? `1.5px solid ${effectiveAccent}`
                                    : isLight
                                      ? '1px solid rgba(0,0,0,0.14)'
                                      : '1px solid rgba(255,255,255,0.14)',
                                  background: !cur.textColor
                                    ? isLight ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.1)'
                                    : 'transparent',
                                  color: activeSurface.text,
                                  fontSize: 11,
                                  fontWeight: 600,
                                  cursor: 'pointer',
                                  fontFamily: 'inherit',
                                }}
                              >
                                Match app
                              </button>
                            </div>
                            <div style={styles.swatchRow}>
                              {ACCENT_PRESETS.map((c) => {
                                const active = (cur.textColor ?? '').toLowerCase() === c.hex.toLowerCase()
                                return (
                                  <button
                                    key={c.hex}
                                    type="button"
                                    title={c.name}
                                    onClick={() =>
                                      patchConfig({ widgets: { datetime: { ...cur, textColor: c.hex } } })
                                    }
                                    style={{
                                      ...styles.swatchBtn,
                                      background: c.hex,
                                      boxShadow: active ? `0 0 0 2px #0b0b10, 0 0 0 3.5px ${c.hex}` : 'none',
                                    }}
                                  />
                                )
                              })}
                              <label style={styles.customColorWrap} title="Custom color">
                                <input
                                  type="color"
                                  value={cur.textColor || effectiveAccent}
                                  onChange={(e) =>
                                    patchConfig({ widgets: { datetime: { ...cur, textColor: e.target.value } } })
                                  }
                                  style={styles.customColorInput}
                                />
                                <Plus size={13} strokeWidth={2.4} color="#fff" />
                              </label>
                            </div>
                          </div>
                          </>
                        )}
                        </>
                        )}
                      </div>
                    )
                  })}
                  <div style={{ fontSize: 12, color: activeSurface.subText, marginTop: 10, paddingLeft: 4, lineHeight: 1.5 }}>
                    Enabled widgets share a single lightweight desktop overlay (0 MB RAM when all are off) and inherit your Appearance theme. Drag any widget by its header to place it anywhere on the desktop.
                  </div>
                </>
              )
            })() : tab === 'wallpaper' ? (() => {
              const wp = config.wallpaper
              const api = (window as any).electronAPI
              const toFileUrl = (p: string) => {
                if (!p) return ''
                const n = p.replace(/\\/g, '/')
                return n.startsWith('/') ? `file://${encodeURI(n)}` : `file:///${encodeURI(n)}`
              }
              const imageLibrary = wp.library.filter((item) => item.type === 'image')
              const liveLibrary = wp.library.filter((item) => item.type === 'video')
              const liveEnabled = wp.mode === 'video'

              const patchWp = async (partial: Partial<typeof wp>) => {
                patchConfig({ wallpaper: partial })
                setTimeout(() => { void api?.syncWallpaper?.() }, 40)
              }
              const addWallpaper = async (kind: 'image' | 'video') => {
                const picked = await api?.pickWallpaper?.(kind)
                if (!picked) return
                const exists = wp.library.some((item) => item.path === picked.path)
                const nextLib = exists ? wp.library : [picked, ...wp.library]
                patchConfig({ wallpaper: { library: nextLib, mode: kind, path: picked.path } })
                await api?.applyWallpaper?.({ mode: kind, path: picked.path })
              }
              const applyItem = async (mode: 'system' | 'image' | 'video', path?: string) => {
                patchConfig({ wallpaper: { mode, path: path ?? '' } })
                await api?.applyWallpaper?.({ mode, path })
              }
              const toggleLive = async (checked: boolean) => {
                if (checked) {
                  const target = liveLibrary.find((i) => i.path === wp.path)?.path ?? liveLibrary[0]?.path ?? ''
                  if (target) {
                    await applyItem('video', target)
                  } else {
                    // Switch to video mode so upload section opens cleanly
                    patchConfig({ wallpaper: { mode: 'video', path: '' } })
                  }
                } else {
                  const fallbackImg = imageLibrary[0]?.path ?? ''
                  if (fallbackImg) {
                    await applyItem('image', fallbackImg)
                  } else {
                    await applyItem('system', '')
                  }
                }
              }
              const removeItem = (path: string) => {
                const nextLib = wp.library.filter((item) => item.path !== path)
                patchConfig({ wallpaper: { library: nextLib } })
                if (wp.path === path) {
                  void applyItem('system', '')
                }
              }
              const renderLibraryGrid = (items: typeof wp.library, emptyText: string) => {
                if (items.length === 0) {
                  return (
                    <div style={{ fontSize: 12, color: 'var(--ln-sub, rgba(255,255,255,0.48))', padding: '6px 2px 2px' }}>
                      {emptyText}
                    </div>
                  )
                }
                return (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(145px, 1fr))', gap: 10 }}>
                    {items.map((item) => {
                      const active = wp.mode === item.type && wp.path === item.path
                      return (
                        <div
                          key={item.path}
                          onClick={() => void applyItem(item.type, item.path)}
                          style={{
                            position: 'relative',
                            borderRadius: 10,
                            overflow: 'hidden',
                            height: 88,
                            cursor: 'pointer',
                            border: active ? `2px solid ${effectiveAccent}` : '1px solid rgba(255,255,255,0.12)',
                            background: '#09090d',
                          }}
                          title={item.name}
                        >
                          <WallpaperThumb path={item.path} type={item.type} name={item.name} />
                          <div
                            style={{
                              position: 'absolute',
                              inset: 'auto 0 0 0',
                              padding: '3px 6px',
                              fontSize: 10.5,
                              color: '#fff',
                              background: 'linear-gradient(transparent, rgba(0,0,0,0.8))',
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {item.type === 'video' ? 'LIVE · ' : ''}{item.name}
                          </div>
                          <button
                            type="button"
                            aria-label={`Remove ${item.name}`}
                            onClick={(e) => { e.stopPropagation(); removeItem(item.path) }}
                            style={{
                              position: 'absolute',
                              top: 4,
                              right: 4,
                              width: 20,
                              height: 20,
                              borderRadius: 999,
                              border: 'none',
                              background: 'rgba(0,0,0,0.65)',
                              color: '#fff',
                              display: 'grid',
                              placeItems: 'center',
                              cursor: 'pointer',
                            }}
                          >
                            <X size={11} />
                          </button>
                        </div>
                      )
                    })}
                  </div>
                )
              }

              const liveStatusText = !liveEnabled
                ? 'Off · 0% RAM / GPU'
                : !wp.path
                  ? 'Upload a video or GIF below to start.'
                  : wpStatus.paused
                    ? `Paused (${wpStatus.reason || 'auto'}) · 0% GPU`
                    : 'Playing behind desktop icons'

              return (
                <>
                  {/* Section 1: Wallpaper Images */}
                  <div style={{ ...styles.card, marginBottom: 14 }}>
                    <div style={imageLibrary.length > 0 ? styles.row : styles.rowLast}>
                      <div style={styles.rowText}>
                        <div style={styles.rowLabel}>Wallpaper images</div>
                        <div style={styles.rowDesc}>Static images apply directly via Windows (0% RAM / GPU).</div>
                      </div>
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                        <button type="button" style={styles.updateActionBtn} onClick={() => void addWallpaper('image')}>
                          Upload Image
                        </button>
                        {wp.mode === 'image' && (
                          <button type="button" style={styles.updateActionBtn} onClick={() => void applyItem('system', '')}>
                            Reset
                          </button>
                        )}
                      </div>
                    </div>
                    <div style={{ padding: '12px 16px 14px', borderTop: '1px solid var(--ln-border, rgba(255,255,255,0.07))' }}>
                      <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 8, opacity: 0.78 }}>Image Library</div>
                      {renderLibraryGrid(imageLibrary, 'No wallpaper images uploaded yet.')}
                    </div>
                  </div>

                  {/* Section 2: Live Wallpaper Toggle + Separate Library */}
                  <div style={{ ...styles.card, marginBottom: 14 }}>
                    <div style={liveEnabled ? styles.row : styles.rowLast}>
                      <div style={styles.rowText}>
                        <div style={styles.rowLabel}>Show live wallpaper</div>
                        <div style={styles.rowDesc}>{liveStatusText}</div>
                      </div>
                      <Toggle
                        checked={liveEnabled}
                        onChange={(checked) => void toggleLive(checked)}
                        label="Show live wallpaper"
                      />
                    </div>
                    {liveEnabled && (
                      <>
                        <div style={styles.row}>
                          <div style={styles.rowText}>
                            <div style={styles.rowLabel}>Live wallpaper</div>
                            <div style={styles.rowDesc}>Supports MP4, WebM, MOV, MKV, and GIF.</div>
                          </div>
                          <button
                            type="button"
                            style={{ ...styles.updateActionBtn, background: effectiveAccent, color: '#111115', borderColor: effectiveAccent }}
                            onClick={() => void addWallpaper('video')}
                          >
                            Upload Live Wallpaper
                          </button>
                        </div>
                        <div style={{ padding: '12px 16px 14px' }}>
                          <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 8, opacity: 0.78 }}>Live Wallpaper Library</div>
                          {renderLibraryGrid(liveLibrary, 'No live wallpapers uploaded yet.')}
                        </div>
                      </>
                    )}
                  </div>

                  {/* Playback & Auto-Pause (shown when live wallpaper is on) */}
                  {liveEnabled && (
                    <>
                      <div style={{ ...styles.card, marginBottom: 14 }}>
                        <div style={styles.row}>
                      <div style={styles.rowText}>
                        <div style={styles.rowLabel}>Playback speed ({wp.speed.toFixed(2)}×)</div>
                        <div style={styles.rowDesc}>Lower speed reduces video decode work.</div>
                      </div>
                      <input
                        type="range"
                        min={0.25}
                        max={2}
                        step={0.25}
                        value={wp.speed}
                        onChange={(e) => void patchWp({ speed: Number(e.target.value) })}
                        style={{ width: 150, accentColor: effectiveAccent }}
                      />
                    </div>
                    <div style={styles.rowLast}>
                      <div style={styles.rowText}>
                        <div style={styles.rowLabel}>Mute live wallpaper</div>
                        <div style={styles.rowDesc}>Recommended to keep audio silent behind desktop icons.</div>
                      </div>
                      <Toggle
                        checked={wp.muted}
                        onChange={(checked) => void patchWp({ muted: checked })}
                        label="Mute live wallpaper"
                      />
                    </div>
                  </div>

                  {/* Smart Auto-Pause (0% GPU) */}
                  <div style={styles.card}>
                    <div style={styles.row}>
                      <div style={styles.rowText}>
                        <div style={styles.rowLabel}>Pause on fullscreen apps</div>
                        <div style={styles.rowDesc}>Drops live wallpaper GPU usage to 0% while gaming or watching video.</div>
                      </div>
                      <Toggle
                        checked={wp.pauseOnFullscreen}
                        onChange={(checked) => void patchWp({ pauseOnFullscreen: checked })}
                        label="Pause on fullscreen"
                      />
                    </div>
                    <div style={styles.row}>
                      <div style={styles.rowText}>
                        <div style={styles.rowLabel}>Pause on maximized windows</div>
                        <div style={styles.rowDesc}>Automatically pauses when any normal app window is maximized.</div>
                      </div>
                      <Toggle
                        checked={wp.pauseOnMaximized}
                        onChange={(checked) => void patchWp({ pauseOnMaximized: checked })}
                        label="Pause on maximized"
                      />
                    </div>
                    <div style={styles.rowLast}>
                      <div style={styles.rowText}>
                        <div style={styles.rowLabel}>Pause on battery / saver</div>
                        <div style={styles.rowDesc}>Saves laptop battery when unplugged or in Battery Saver mode.</div>
                      </div>
                      <Toggle
                        checked={wp.pauseOnBattery}
                        onChange={(checked) => void patchWp({ pauseOnBattery: checked })}
                        label="Pause on battery"
                      />
                    </div>
                  </div>
                    </>
                  )}
                </>
              )
            })() : tab === 'recording' ? (() => {
              const rec = config.recording
              const patchRec = (patch: Partial<typeof rec>) => patchConfig({ recording: patch })
              return (
                <>
                  <div style={{
                    ...styles.card,
                    padding: '16px 18px',
                    background: 'linear-gradient(135deg, rgba(255,69,58,0.12), rgba(255,255,255,0.03))',
                    border: '1px solid rgba(255,255,255,0.10)',
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
                      <div style={{
                        width: 28,
                        height: 28,
                        borderRadius: 8,
                        background: 'rgba(255,69,58,0.18)',
                        color: '#ff6b63',
                        display: 'grid',
                        placeItems: 'center',
                        flexShrink: 0,
                      }}>
                        <Scissors size={15} />
                      </div>
                      <div>
                        <div style={{ fontSize: 14, fontWeight: 650, color: '#fff', marginBottom: 4 }}>
                          VizionDeck Studio Recorder
                        </div>
                        <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.62)' }}>
                          Cinematic screen recording built into the Notch with zero idle overhead.
                        </div>
                      </div>
                    </div>
                    <div style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                      gap: 10,
                      marginTop: 10,
                    }}>
                      <div style={{ padding: '9px 11px', borderRadius: 10, background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.06)' }}>
                        <div style={{ fontSize: 12, fontWeight: 600, color: '#fff', marginBottom: 2 }}>Auto-Zoom & Smooth Cursor</div>
                        <div style={{ fontSize: 11.5, color: 'rgba(255,255,255,0.58)', lineHeight: 1.4 }}>
                          Tracks mouse clicks & keystrokes to generate smooth cinematic zoom keyframes and stabilized cursor motion.
                        </div>
                      </div>
                      <div style={{ padding: '9px 11px', borderRadius: 10, background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.06)' }}>
                        <div style={{ fontSize: 12, fontWeight: 600, color: '#fff', marginBottom: 2 }}>0 MB Idle RAM</div>
                        <div style={{ fontSize: 11.5, color: 'rgba(255,255,255,0.58)', lineHeight: 1.4 }}>
                          Capture engine stays completely unloaded until you start recording from the Notch Scissors tab or hotkey.
                        </div>
                      </div>
                      <div style={{ padding: '9px 11px', borderRadius: 10, background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.06)' }}>
                        <div style={{ fontSize: 12, fontWeight: 600, color: '#fff', marginBottom: 2 }}>Notch Live Pill & Dual Audio</div>
                        <div style={{ fontSize: 11.5, color: 'rgba(255,255,255,0.58)', lineHeight: 1.4 }}>
                          Captures 60 FPS screen/window video with Microphone + System Audio while showing a live REC timer in the Notch.
                        </div>
                      </div>
                    </div>
                  </div>

                  <div style={styles.card}>
                    <div style={styles.row}>
                      <div style={styles.rowText}>
                        <div style={styles.rowLabel}>Enable Screen Recorder</div>
                        <div style={styles.rowDesc}>
                          Show the Scissors recorder tab in the Notch. Uses 0 MB idle RAM when disabled.
                        </div>
                      </div>
                      <Toggle
                        checked={rec.enabled}
                        onChange={(checked) => patchRec({ enabled: checked })}
                        label="Enable Screen Recorder"
                      />
                    </div>
                    <div style={styles.row}>
                      <div style={styles.rowText}>
                        <div style={styles.rowLabel}>Global Hotkey</div>
                        <div style={styles.rowDesc}>
                          Start or stop screen recording from anywhere
                        </div>
                      </div>
                      <span style={{
                        padding: '5px 10px',
                        borderRadius: 8,
                        background: 'rgba(255,255,255,0.08)',
                        border: '1px solid rgba(255,255,255,0.12)',
                        fontSize: 12,
                        fontWeight: 600,
                        color: 'rgba(255,255,255,0.9)',
                      }}>
                        {rec.hotkey}
                      </span>
                    </div>
                    <div style={styles.row}>
                      <div style={styles.rowText}>
                        <div style={styles.rowLabel}>Frame Rate</div>
                        <div style={styles.rowDesc}>Capture smoothness (60 FPS recommended)</div>
                      </div>
                      <div style={styles.chipGrid}>
                        {([30, 60] as const).map((fps) => (
                          <button
                            key={fps}
                            type="button"
                            onClick={() => patchRec({ fps })}
                            style={{
                              ...styles.chipBtn,
                              ...(rec.fps === fps ? { background: config.appearance.accentColor, color: '#fff', borderColor: 'transparent' } : {}),
                            }}
                          >
                            {fps} FPS
                          </button>
                        ))}
                      </div>
                    </div>
                    <div style={styles.rowLast}>
                      <div style={styles.rowText}>
                        <div style={styles.rowLabel}>Resolution</div>
                        <div style={styles.rowDesc}>Maximum output capture quality</div>
                      </div>
                      <div style={styles.chipGrid}>
                        {(['1080p', '4k'] as const).map((q) => (
                          <button
                            key={q}
                            type="button"
                            onClick={() => patchRec({ quality: q })}
                            style={{
                              ...styles.chipBtn,
                              ...(rec.quality === q ? { background: config.appearance.accentColor, color: '#fff', borderColor: 'transparent' } : {}),
                            }}
                          >
                            {q.toUpperCase()}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div style={styles.card}>
                    <div style={styles.row}>
                      <div style={styles.rowText}>
                        <div style={styles.rowLabel}>Record Microphone</div>
                        <div style={styles.rowDesc}>Capture default microphone input during recording</div>
                      </div>
                      <Toggle
                        checked={rec.micEnabled}
                        onChange={(checked) => patchRec({ micEnabled: checked })}
                        label="Record Microphone"
                      />
                    </div>
                    <div style={styles.row}>
                      <div style={styles.rowText}>
                        <div style={styles.rowLabel}>Record System Audio</div>
                        <div style={styles.rowDesc}>Capture desktop loopback audio during recording</div>
                      </div>
                      <Toggle
                        checked={rec.systemAudioEnabled}
                        onChange={(checked) => patchRec({ systemAudioEnabled: checked })}
                        label="Record System Audio"
                      />
                    </div>
                    <div style={styles.row}>
                      <div style={styles.rowText}>
                        <div style={styles.rowLabel}>Auto-Zoom on Clicks</div>
                        <div style={styles.rowDesc}>Automatically generate smooth zoom keyframes around mouse clicks</div>
                      </div>
                      <Toggle
                        checked={rec.autoZoom}
                        onChange={(checked) => patchRec({ autoZoom: checked })}
                        label="Auto-Zoom on Clicks"
                      />
                    </div>
                    <div style={styles.row}>
                      <div style={styles.rowText}>
                        <div style={styles.rowLabel}>Zoom Level ({rec.zoomLevel.toFixed(1)}x)</div>
                        <div style={styles.rowDesc}>Default magnification for click-based auto-zoom</div>
                      </div>
                      <input
                        type="range"
                        min={1.2}
                        max={2.5}
                        step={0.1}
                        value={rec.zoomLevel}
                        onChange={(e) => patchRec({ zoomLevel: parseFloat(e.target.value) })}
                        style={{ width: 140, accentColor: config.appearance.accentColor }}
                      />
                    </div>
                    <div style={styles.rowLast}>
                      <div style={styles.rowText}>
                        <div style={styles.rowLabel}>Cursor Smoothing ({Math.round(rec.cursorSmooth * 100)}%)</div>
                        <div style={styles.rowDesc}>Smooth out jittery mouse movements in exported videos</div>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={rec.cursorSmooth}
                        onChange={(e) => patchRec({ cursorSmooth: parseFloat(e.target.value) })}
                        style={{ width: 140, accentColor: config.appearance.accentColor }}
                      />
                    </div>
                  </div>

                  <div style={styles.card}>
                    <div style={recFiles.length > 0 ? styles.row : styles.rowLast}>
                      <div style={styles.rowText}>
                        <div style={styles.rowLabel}>Output Folder</div>
                        <div style={styles.rowDesc}>
                          {rec.outputDir || 'Videos\\VizionDeck Recordings'}
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 8 }}>
                        <button
                          type="button"
                          style={styles.updateActionBtn}
                          onClick={() => {
                            ;(window as any).electronAPI?.pickRecorderDir?.().then((dir: string | null) => {
                              if (dir) {
                                patchRec({ outputDir: dir })
                                refreshRecordings()
                              }
                            })
                          }}
                        >
                          Change
                        </button>
                        <button
                          type="button"
                          style={styles.updateActionBtn}
                          onClick={() => (window as any).electronAPI?.openRecorderFolder?.()}
                        >
                          <FolderOpen size={13} style={{ marginRight: 5, verticalAlign: '-2px' }} />
                          Open
                        </button>
                      </div>
                    </div>
                    {recFiles.map((f, idx) => (
                      <div key={f.path} style={idx === recFiles.length - 1 ? styles.rowLast : styles.row}>
                        <div style={styles.rowText}>
                          <div style={styles.rowLabel}>{f.name}</div>
                          <div style={styles.rowDesc}>
                            {(f.size / (1024 * 1024)).toFixed(1)} MB · {new Date(f.mtimeMs).toLocaleString()}
                          </div>
                        </div>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button
                            type="button"
                            title="Open in Studio Editor"
                            style={styles.updateActionBtn}
                            onClick={() => (window as any).electronAPI?.openRecordingEditor?.(f.path)}
                          >
                            <Scissors size={13} style={{ marginRight: 5, verticalAlign: '-2px' }} />
                            Edit
                          </button>
                          <button
                            type="button"
                            title="Delete recording"
                            style={{
                              ...styles.updateActionBtn,
                              padding: '6px 9px',
                              color: '#ff6b6b',
                            }}
                            onClick={() => {
                              ;(window as any).electronAPI?.deleteRecording?.(f.path).then(() => refreshRecordings())
                            }}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )
            })() : tab === 'about' ? (
              <div style={styles.card}>
                <div style={styles.row}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                    <img src={appIcon} alt="VizionDeck" style={{ width: 34, height: 34, borderRadius: 8, objectFit: 'contain', flexShrink: 0 }} />
                    <div style={styles.rowText}>
                      <div style={styles.rowLabel}>VizionDeck</div>
                      <div style={styles.rowDesc}>
                        Version {updateStatus.currentVersion || APP_VERSION} · Windows 11 Dynamic Island & Taskbar
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    style={styles.updateActionBtn}
                    onClick={() => (window as any).electronAPI?.openExternal?.('https://github.com/Dhusyanth2005/vizion')}
                  >
                    GitHub
                  </button>
                </div>
                <div style={styles.rowLast}>
                  <div style={styles.rowText}>
                    <div style={styles.rowLabel}>Software Update</div>
                    <div style={styles.rowDesc}>
                      {updateStatus.message || 'Check GitHub Releases for the latest version.'}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={updateStatus.status === 'checking' || updateStatus.status === 'downloading'}
                    style={{
                      ...styles.updateActionBtn,
                      ...(updateStatus.status === 'available' || updateStatus.status === 'downloaded'
                        ? { background: effectiveAccent, color: '#111115', borderColor: effectiveAccent }
                        : {}),
                      opacity: updateStatus.status === 'checking' || updateStatus.status === 'downloading' ? 0.65 : 1,
                    }}
                    onClick={() => {
                      const api = (window as any).electronAPI
                      if (updateStatus.status === 'available') api?.downloadUpdate?.()
                      else if (updateStatus.status === 'downloaded') api?.installUpdate?.()
                      else api?.checkForUpdates?.()
                    }}
                  >
                    {updateStatus.status === 'checking'
                      ? 'Checking…'
                      : updateStatus.status === 'available'
                        ? `Download v${updateStatus.version}`
                        : updateStatus.status === 'downloading'
                          ? `Downloading ${updateStatus.percent ?? 0}%`
                          : updateStatus.status === 'downloaded'
                            ? 'Restart & Install'
                            : 'Check for updates'}
                  </button>
                </div>
              </div>
            ) : (
              <div style={styles.placeholder}>Settings for “{activeLabel}” will go here.</div>
            )}
          </section>
          )}
        </main>
      </div>

      {/* Glass Surface GPU/RAM Notice Modal */}
      <AnimatePresence>
        {showGlassConfirm && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            onClick={() => setShowGlassConfirm(false)}
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 60,
              background: 'rgba(0, 0, 0, 0.56)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 20,
            }}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 6 }}
              transition={{ duration: 0.16 }}
              onClick={(e) => e.stopPropagation()}
              style={{
                width: '100%',
                maxWidth: 400,
                borderRadius: 16,
                padding: '20px 22px',
                background: isLight ? 'rgba(250, 250, 254, 0.98)' : 'rgba(22, 23, 30, 0.98)',
                border: isLight ? '1px solid rgba(0, 0, 0, 0.12)' : '1px solid rgba(255, 255, 255, 0.16)',
                boxShadow: '0 22px 54px rgba(0, 0, 0, 0.48)',
                color: activeSurface.text,
                display: 'flex',
                flexDirection: 'column',
                gap: 12,
              } as MotionStyle}
            >
              <div style={{ fontSize: 15.5, fontWeight: 700 }}>
                Enable Liquid Glass Surface?
              </div>
              <div style={{ fontSize: 13, lineHeight: 1.5, color: activeSurface.subText }}>
                Liquid Glass uses real-time edge-bending refraction and layered Windows DWM transparency, which consumes more <strong style={{ color: activeSurface.text }}>GPU &amp; RAM</strong> — especially on laptops during video calls or heavy multi-tab browsing. You can adjust the <strong style={{ color: activeSurface.text }}>Glass level</strong> slider anytime to reduce load.
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 6 }}>
                <button
                  type="button"
                  onClick={() => setShowGlassConfirm(false)}
                  style={{
                    height: 32,
                    padding: '0 14px',
                    borderRadius: 8,
                    border: isLight ? '1px solid rgba(0,0,0,0.14)' : '1px solid rgba(255,255,255,0.16)',
                    background: 'transparent',
                    color: activeSurface.text,
                    fontSize: 12.5,
                    fontWeight: 600,
                    cursor: 'pointer',
                    fontFamily: 'inherit',
                  }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    setShowGlassConfirm(false)
                    await setSurface('glass')
                    setTimeout(() => {
                      void (window as any).electronAPI?.restartApp?.()
                    }, 150)
                  }}
                  style={{
                    height: 32,
                    padding: '0 16px',
                    borderRadius: 8,
                    border: 'none',
                    background: effectiveAccent,
                    color: '#111115',
                    fontSize: 12.5,
                    fontWeight: 700,
                    cursor: 'pointer',
                    fontFamily: 'inherit',
                  }}
                >
                  Use &amp; Restart
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Bottom auto-update popup */}
      <AnimatePresence>
        {!updateDismissed && (updateStatus.status === 'available' || updateStatus.status === 'downloading' || updateStatus.status === 'downloaded') && (
          <motion.div
            initial={{ opacity: 0, y: 18, x: '-50%' }}
            animate={{ opacity: 1, y: 0, x: '-50%' }}
            exit={{ opacity: 0, y: 14, x: '-50%' }}
            transition={{ duration: 0.18 }}
            style={{
              ...styles.updateToast,
              background: isLight ? 'rgba(248, 248, 252, 0.96)' : 'rgba(20, 20, 28, 0.94)',
              border: isLight ? '1px solid rgba(0, 0, 0, 0.12)' : '1px solid rgba(255, 255, 255, 0.16)',
              color: activeSurface.text,
            } as MotionStyle}
          >
            <div style={styles.updateToastInfo}>
              <span style={{ fontSize: 13, fontWeight: 600 }}>
                {updateStatus.status === 'available'
                  ? `Update v${updateStatus.version} available`
                  : updateStatus.status === 'downloading'
                    ? `Downloading v${updateStatus.version || ''}… ${updateStatus.percent ?? 0}%`
                    : `Update v${updateStatus.version} ready to install`}
              </span>
              {updateStatus.status === 'downloading' && (
                <div style={styles.updateProgressTrack}>
                  <div
                    style={{
                      ...styles.updateProgressFill,
                      width: `${updateStatus.percent ?? 0}%`,
                      background: effectiveAccent,
                    }}
                  />
                </div>
              )}
            </div>
            <div style={styles.updateToastActions}>
              {updateStatus.status === 'available' && (
                <button
                  type="button"
                  style={{ ...styles.updateToastBtn, background: effectiveAccent, color: '#111115' }}
                  onClick={() => (window as any).electronAPI?.downloadUpdate?.()}
                >
                  Download
                </button>
              )}
              {updateStatus.status === 'downloaded' && (
                <button
                  type="button"
                  style={{ ...styles.updateToastBtn, background: effectiveAccent, color: '#111115' }}
                  onClick={() => (window as any).electronAPI?.installUpdate?.()}
                >
                  Restart & Update
                </button>
              )}
              <button
                type="button"
                aria-label="Dismiss update notification"
                style={{ ...styles.updateToastClose, color: activeSurface.subText }}
                onClick={() => setUpdateDismissed(true)}
              >
                <X size={14} strokeWidth={2.2} />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

const DockedWaveBackdrop: React.FC<{
  mouseX: MotionValue<number>
  enabled: boolean
  height: number
  ear: number
  radius: number
  fill: string
  stroke: string
}> = ({ mouseX, enabled, height, ear, radius, fill, stroke }) => {
  const wrapRef = useRef<HTMLDivElement>(null)
  const pathRef = useRef<SVGPathElement>(null)
  const [boxW, setBoxW] = useState(440)

  const ampTarget = useMotionValue(0)
  const cxTarget = useMotionValue(220)
  const ampSpring = useSpring(ampTarget, { mass: 0.12, stiffness: 210, damping: 18 })
  const cxSpring = useSpring(cxTarget, { mass: 0.1, stiffness: 260, damping: 22 })

  const bulgeMax = 12
  const svgH = height + bulgeMax

  useEffect(() => {
    const el = wrapRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => {
      const w = Math.round(el.getBoundingClientRect().width)
      if (w > 0) setBoxW(w)
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    const draw = () => {
      const path = pathRef.current
      const el = wrapRef.current
      if (!path || !el) return
      const w = boxW
      const y0 = bulgeMax
      const H = svgH
      const r = Math.min(radius, height / 2 - 2)
      const amp = enabled ? ampSpring.get() : 0
      const cx = cxSpring.get()
      const sigma = 46
      const xStart = ear + r
      const xEnd = w - ear - r
      const waveAt = (x: number) =>
        amp > 0.004
          ? y0 - amp * 9.5 * Math.exp(-((x - cx) * (x - cx)) / (2 * sigma * sigma))
          : y0
      const yLeft = waveAt(xStart)
      const yRight = waveAt(xEnd)

      const parts: string[] = [
        `M 0,${H}`,
        `Q ${ear},${H} ${ear},${H - ear}`,
        `L ${ear},${(yLeft + r).toFixed(2)}`,
        `Q ${ear},${yLeft.toFixed(2)} ${xStart},${yLeft.toFixed(2)}`,
      ]

      if (amp > 0.004 && xEnd > xStart) {
        const step = 2
        for (let x = xStart + step; x < xEnd; x += step) {
          parts.push(`L ${x.toFixed(1)},${waveAt(x).toFixed(2)}`)
        }
      }
      parts.push(`L ${xEnd},${yRight.toFixed(2)}`)

      parts.push(
        `Q ${w - ear},${yRight.toFixed(2)} ${w - ear},${(yRight + r).toFixed(2)}`,
        `L ${w - ear},${H - ear}`,
        `Q ${w - ear},${H} ${w},${H}`,
        'Z'
      )
      path.setAttribute('d', parts.join(' '))
    }

    draw()
    const unsubMouse = mouseX.on('change', (val) => {
      const el = wrapRef.current
      if (!el || !enabled || !Number.isFinite(val)) {
        ampTarget.set(0)
        return
      }
      const rect = el.getBoundingClientRect()
      const localX = val - rect.left
      if (localX < ear || localX > rect.width - ear) {
        ampTarget.set(0)
        return
      }
      cxTarget.set(localX)
      ampTarget.set(1)
    })
    const unsubAmp = ampSpring.on('change', draw)
    const unsubCx = cxSpring.on('change', draw)
    return () => {
      unsubMouse()
      unsubAmp()
      unsubCx()
    }
  }, [boxW, ear, enabled, height, radius, svgH, mouseX, ampSpring, cxSpring, ampTarget, cxTarget])

  return (
    <div
      ref={wrapRef}
      style={{
        position: 'absolute',
        left: -ear,
        right: -ear,
        bottom: 0,
        height: svgH,
        pointerEvents: 'none',
      }}
    >
      <svg width={boxW} height={svgH} viewBox={`0 0 ${boxW} ${svgH}`} style={{ display: 'block' }}>
        <path ref={pathRef} fill={fill} stroke={stroke} strokeWidth="1" />
      </svg>
    </div>
  )
}

const DockIcon: React.FC<{
  mouseX: MotionValue<number>
  enabled: boolean
  title: string
  bg?: string
  isLight: boolean
  children: React.ReactNode
}> = ({ mouseX, enabled, title, bg, isLight, children }) => {
  const ref = useRef<HTMLDivElement>(null)
  const distance = useTransform(mouseX, (val) => {
    const bounds = ref.current?.getBoundingClientRect() ?? { x: 0, width: 0 }
    return val - bounds.x - bounds.width / 2
  })
  const sizeTransform = useTransform(distance, [-90, 0, 90], [30, 44, 30])
  const scaleTransform = useTransform(distance, [-90, 0, 90], [1, 1.35, 1])
  const size = useSpring(sizeTransform, { mass: 0.1, stiffness: 180, damping: 14 })
  const scale = useSpring(scaleTransform, { mass: 0.1, stiffness: 180, damping: 14 })
  const [hovered, setHovered] = useState(false)

  if (!enabled) {
    return (
      <div style={styles.tbIconWrap} title={title}>
        <div style={{ ...styles.tbIconBtn, background: bg }}>{children}</div>
      </div>
    )
  }

  return (
    <div style={{ ...styles.tbIconWrap, height: 30, justifyContent: 'flex-end' }}>
      <motion.div
        ref={ref}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        style={{
          ...styles.tbIconBtn,
          width: size,
          height: size,
          background: bg,
          flexShrink: 0,
          position: 'relative',
          transformOrigin: 'bottom center',
        } as MotionStyle}
      >
        <AnimatePresence>
          {hovered && (
            <motion.div
              initial={{ opacity: 0, y: 6, x: '-50%' }}
              animate={{ opacity: 1, y: 0, x: '-50%' }}
              exit={{ opacity: 0, y: 2, x: '-50%' }}
              style={{
                position: 'absolute',
                top: -28,
                left: '50%',
                padding: '2px 8px',
                borderRadius: 6,
                fontSize: 11,
                fontWeight: 500,
                whiteSpace: 'nowrap',
                pointerEvents: 'none',
                background: isLight ? 'rgba(255,255,255,0.95)' : 'rgba(24,24,30,0.95)',
                border: isLight ? '1px solid rgba(0,0,0,0.12)' : '1px solid rgba(255,255,255,0.14)',
                color: isLight ? '#111115' : '#ffffff',
                boxShadow: '0 4px 12px rgba(0,0,0,0.28)',
              } as MotionStyle}
            >
              {title}
            </motion.div>
          )}
        </AnimatePresence>
        <motion.div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            scale,
          } as MotionStyle}
        >
          {children}
        </motion.div>
      </motion.div>
    </div>
  )
}

const Toggle: React.FC<{ checked: boolean; onChange: (v: boolean) => void; label: string }> = ({
  checked,
  onChange,
  label,
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    onClick={() => onChange(!checked)}
    style={{
      ...styles.toggle,
      background: checked ? 'var(--ln-toggle-on, rgba(255,255,255,0.42))' : 'var(--ln-toggle-off, rgba(255,255,255,0.14))',
    }}
  >
    <span
      style={{
        ...styles.toggleKnob,
        transform: checked ? 'translateX(18px)' : 'translateX(0px)',
      }}
    />
  </button>
)

/* ---------- Styles ---------- */
const HAIRLINE = '1px solid rgba(255,255,255,0.08)'

const styles: Record<string, React.CSSProperties> = {
  // Black mixed with transparency. Needs a transparent native window to see through
  // (Electron: transparent: true, backgroundMaterial / vibrancy optional).
  root: {
    display: 'flex',
    flexDirection: 'column',
    height: '100vh',
    background: 'rgba(0,0,0,0.78)',
    border: '1px solid rgba(255,255,255,0.1)',
    borderRadius: 14,
    overflow: 'hidden',
    color: '#fff',
    fontFamily: "'Segoe UI Variable', 'Segoe UI', system-ui, sans-serif",
  },

  titlebar: {
    height: 52,
    flexShrink: 0,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '0 12px 0 16px',
    ...({ WebkitAppRegion: 'drag' } as React.CSSProperties),
  },
  brand: { display: 'flex', alignItems: 'center', gap: 10 },
  logoImg: {
    width: 24,
    height: 24,
    borderRadius: 6,
    objectFit: 'contain',
    display: 'block',
    flexShrink: 0,
  },
  brandName: { fontSize: 16, fontWeight: 700, letterSpacing: 0.2 },
  version: { fontSize: 12, color: 'var(--ln-sub, rgba(255,255,255,0.4))' },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 8,
    border: 'none',
    background: 'transparent',
    color: 'var(--ln-sub, rgba(255,255,255,0.7))',
    display: 'grid',
    placeItems: 'center',
    cursor: 'pointer',
    ...({ WebkitAppRegion: 'no-drag' } as React.CSSProperties),
  },

  body: { flex: 1, display: 'flex', minHeight: 0 },

  sidebar: {
    width: 256,
    flexShrink: 0,
    padding: '6px 12px 14px',
    borderRight: '1px solid var(--ln-hair, rgba(255,255,255,0.08))',
    display: 'flex',
    flexDirection: 'column',
    gap: 12,
    overflowY: 'auto',
  },
  search: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    height: 40,
    padding: '0 14px',
    borderRadius: 999,
    border: '1px solid var(--ln-border-md, rgba(255,255,255,0.14))',
    color: 'var(--ln-sub, rgba(255,255,255,0.5))',
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    background: 'transparent',
    border: 'none',
    outline: 'none',
    color: 'var(--ln-text, #fff)',
    fontSize: 14.5,
    fontFamily: 'inherit',
  },
  nav: { display: 'flex', flexDirection: 'column', gap: 2 },
  tabBtn: {
    position: 'relative',
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    height: 44,
    padding: '0 12px',
    borderRadius: 10,
    border: 'none',
    background: 'transparent',
    fontSize: 15,
    fontWeight: 500,
    fontFamily: 'inherit',
    textAlign: 'left',
    cursor: 'pointer',
  },
  tabHighlight: {
    position: 'absolute',
    inset: 0,
    borderRadius: 10,
    background: 'rgba(255,255,255,0.1)',
  },
  tabIcon: { position: 'relative', display: 'grid', placeItems: 'center' },
  tabLabel: { position: 'relative' },
  noResults: { padding: '10px 12px', fontSize: 14, color: 'rgba(255,255,255,0.4)' },

  content: {
    flex: 1,
    minWidth: 0,
    padding: '6px 24px 24px',
    overflowY: 'auto',
    display: 'flex',
    flexDirection: 'column',
    gap: 20,
  },

  preview: {
    borderRadius: 16,
    overflow: 'hidden',
    border: HAIRLINE,
    background: 'rgba(255,255,255,0.03)',
    flexShrink: 0,
  },
  previewStage: {
    height: 268,
    display: 'grid',
    placeItems: 'start center',
    paddingTop: 22,
    background: 'linear-gradient(135deg, rgba(56,189,248,0.22), rgba(168,85,247,0.22))',
  },
  previewNotchPill: {
    width: 220,
    height: 36,
    padding: '0 10px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    backdropFilter: 'blur(28px) saturate(140%)',
    boxShadow: '0 10px 30px rgba(0,0,0,0.45)',
  },
  previewArtMiniImg: {
    width: 24,
    height: 24,
    borderRadius: 6,
    objectFit: 'cover',
    flexShrink: 0,
  },
  previewTrackCol: {
    flex: 1,
    minWidth: 0,
    display: 'flex',
    flexDirection: 'column',
    gap: 1,
  },
  previewTrackTitle: {
    fontSize: 12,
    fontWeight: 600,
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
  previewTrackArtist: {
    fontSize: 10.5,
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
  previewEq: { display: 'flex', alignItems: 'flex-end', gap: 2, height: 16, flexShrink: 0 },
  previewEqBar: { width: 2.5, borderRadius: 2 },
  previewNotchOpen: {
    width: 490,
    height: 214,
    padding: '8px 14px 8px',
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
    backdropFilter: 'blur(28px) saturate(140%)',
    boxShadow: '0 14px 36px rgba(0,0,0,0.5)',
  },
  previewTabBar: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexShrink: 0,
  },
  previewTabSpacer: { width: 28 },
  previewTabCenter: { display: 'flex', alignItems: 'center', gap: 2 },
  previewTabBtn: {
    position: 'relative',
    width: 26,
    height: 24,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewTabActiveDot: {
    position: 'absolute',
    bottom: 0,
    width: 3.5,
    height: 3.5,
    borderRadius: '50%',
  },
  previewTabSep: {
    width: 1,
    height: 14,
    background: 'rgba(255,255,255,0.12)',
    margin: '0 4px',
  },
  previewTabRight: { width: 28, display: 'flex', justifyContent: 'flex-end' },
  previewPaletteBtn: {
    width: 24,
    height: 24,
    borderRadius: 8,
    background: 'rgba(255,255,255,0.06)',
    border: '1px solid rgba(255,255,255,0.12)',
    color: 'rgba(255,255,255,0.68)',
    display: 'grid',
    placeItems: 'center',
    cursor: 'pointer',
    transition: 'background 0.14s, color 0.14s, border-color 0.14s',
  },
  previewPaletteBtnActive: {
    background: 'rgba(216, 180, 254, 0.22)',
    borderColor: 'rgba(216, 180, 254, 0.55)',
    color: '#e9d5ff',
  },
  previewAmbientBg: {
    position: 'absolute',
    inset: 0,
    zIndex: 0,
    overflow: 'hidden',
    pointerEvents: 'none',
    borderRadius: 'inherit',
    background: '#0c0c10',
  },
  previewAmbientBlob: {
    position: 'absolute',
    inset: '-25%',
    backgroundSize: 'cover',
    backgroundPosition: 'center',
    filter: 'blur(34px) saturate(2.1) brightness(0.85)',
  },
  previewAmbientScrim: {
    position: 'absolute',
    inset: 0,
    background:
      'radial-gradient(circle at 22% 50%, rgba(12, 12, 16, 0.12), rgba(10, 10, 14, 0.48))',
  },
  previewMusicTab: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'center',
    gap: 10,
    padding: '6px 4px 0',
  },
  previewOpenRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 14,
  },
  previewArtWrap: { position: 'relative', width: 78, height: 78, flexShrink: 0 },
  previewArtImg: {
    width: 78,
    height: 78,
    borderRadius: 12,
    objectFit: 'cover',
    display: 'block',
    boxShadow: '0 6px 22px rgba(0,0,0,0.45)',
  },
  previewArtBadge: {
    position: 'absolute',
    bottom: -4,
    right: -5,
    width: 24,
    height: 24,
    borderRadius: 8,
    border: '2px solid #0c0c10',
    display: 'grid',
    placeItems: 'center',
  },
  previewTrackInfo: {
    flex: 1,
    minWidth: 0,
    display: 'flex',
    flexDirection: 'column',
    gap: 2,
  },
  previewMediaBtns: {
    display: 'flex',
    alignItems: 'center',
    gap: 14,
    flexShrink: 0,
  },
  previewWaveBlock: {
    display: 'flex',
    flexDirection: 'column',
    gap: 6,
  },
  previewWaveBar: {
    width: '100%',
    height: 14,
    display: 'flex',
    alignItems: 'center',
  },
  pLineTrack: {
    width: '100%',
    height: 3,
    borderRadius: 99,
    position: 'relative',
  },
  pLineFill: {
    height: '100%',
    borderRadius: 99,
    position: 'relative',
  },
  pLineThumb: {
    position: 'absolute',
    right: -4,
    top: '50%',
    transform: 'translateY(-50%)',
    width: 9,
    height: 9,
    borderRadius: '50%',
    boxShadow: '0 0 6px rgba(0,0,0,0.4)',
  },
  pCometHead: {
    position: 'absolute',
    top: '50%',
    width: 5.5,
    height: 5.5,
    marginTop: -2.75,
    marginLeft: -2.75,
    borderRadius: '50%',
    pointerEvents: 'none',
  },
  pCometSparkle: {
    position: 'absolute',
    top: '50%',
    width: 2,
    height: 2,
    marginTop: -1,
    marginLeft: -1,
    borderRadius: '50%',
    pointerEvents: 'none',
  },
  pSegRow: {
    width: '100%',
    height: 12,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 2,
  },
  pSegItem: {
    width: 3,
    height: 3,
    flexShrink: 0,
    borderRadius: 0,
  },
  pEqRow: {
    width: '100%',
    height: 13,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 2,
  },
  pEqTick: {
    width: 1.8,
    flexShrink: 0,
    borderRadius: 99,
  },
  previewTimeRow: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    marginTop: 4,
  },
  previewBottomMid: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    flex: 1,
    minWidth: 0,
  },
  previewVolWrap: {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    flex: 1,
    maxWidth: 160,
  },
  previewVolTrack: {
    position: 'relative',
    flex: 1,
    height: 4,
    borderRadius: 99,
    background: 'rgba(255,255,255,0.16)',
    overflow: 'hidden',
  },
  previewVolFill: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    borderRadius: 99,
    pointerEvents: 'none',
  },
  previewBar: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '10px 14px',
  },
  tbPill: {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    padding: '8px 14px',
    backdropFilter: 'blur(28px) saturate(140%)',
    WebkitBackdropFilter: 'blur(28px) saturate(140%)',
    borderRadius: 22,
    height: 52,
    boxShadow: '0 10px 30px rgba(0,0,0,0.4)',
    maxWidth: '100%',
  },
  tbIconWrap: {
    position: 'relative',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: 3,
    flexShrink: 0,
  },
  tbIconBtn: {
    width: 30,
    height: 30,
    borderRadius: 9,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tbDivider: {
    width: 1,
    height: 26,
    margin: '0 3px',
    flexShrink: 0,
  },
  tbTrayStatus: {
    display: 'flex',
    alignItems: 'center',
    gap: 7,
    padding: '0 7px',
    height: 34,
    flexShrink: 0,
  },
  tbBatWrap: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 3,
  },
  tbBatPct: {
    fontSize: 10.5,
    fontWeight: 600,
  },
  tbTrayDt: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    padding: '0 6px',
    height: 34,
    flexShrink: 0,
  },
  tbDtStack: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-end',
    lineHeight: 1.15,
  },
  tbTime: {
    fontSize: 11,
    fontWeight: 600,
  },
  tbDate: {
    fontSize: 10,
    fontWeight: 500,
  },
  previewControls: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
  },
  previewCaption: { fontSize: 13.5, color: 'var(--ln-sub, rgba(255,255,255,0.55))' },
  segment: {
    display: 'flex',
    padding: 3,
    gap: 2,
    borderRadius: 999,
    border: '1px solid var(--ln-border-md, rgba(255,255,255,0.14))',
  },
  segmentBtn: {
    padding: '5px 14px',
    borderRadius: 999,
    border: 'none',
    background: 'transparent',
    color: 'var(--ln-sub, rgba(255,255,255,0.65))',
    fontSize: 13.5,
    fontFamily: 'inherit',
    cursor: 'pointer',
  },
  segmentBtnActive: {
    background: 'var(--ln-seg-active-bg, #fff)',
    color: 'var(--ln-seg-active-fg, #000)',
    fontWeight: 600,
  },

  page: { display: 'flex', flexDirection: 'column', gap: 12, width: '100%' },
  pageTitle: { margin: 0, fontSize: 20, fontWeight: 700, color: 'var(--ln-text, #fff)' },
  card: {
    background: 'var(--ln-card, rgba(255,255,255,0.035))',
    border: '1px solid var(--ln-hair, rgba(255,255,255,0.08))',
    borderRadius: 14,
    padding: '0 16px',
  },
  row: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 18,
    padding: '14px 0',
    borderBottom: '1px solid var(--ln-hair, rgba(255,255,255,0.08))',
  },
  rowLast: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 18,
    padding: '14px 0',
  },
  swatchRow: { display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 },
  swatchBtn: {
    width: 20,
    height: 20,
    borderRadius: '50%',
    border: 'none',
    cursor: 'pointer',
    transition: 'transform 0.12s ease',
  },
  customColorWrap: {
    position: 'relative',
    width: 22,
    height: 22,
    borderRadius: '50%',
    border: '1px dashed rgba(255,255,255,0.45)',
    display: 'grid',
    placeItems: 'center',
    cursor: 'pointer',
    overflow: 'hidden',
  },
  customColorInput: {
    position: 'absolute',
    inset: 0,
    opacity: 0,
    width: '100%',
    height: '100%',
    cursor: 'pointer',
  },
  chipGrid: {
    display: 'flex',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: 6,
    maxWidth: 300,
  },
  chipBtn: {
    padding: '5px 10px',
    borderRadius: 8,
    border: '1px solid var(--ln-border-md, rgba(255,255,255,0.12))',
    background: 'var(--ln-chip, rgba(255,255,255,0.04))',
    color: 'var(--ln-sub, rgba(255,255,255,0.72))',
    fontSize: 12,
    cursor: 'pointer',
  },
  chipBtnActive: {
    background: 'var(--ln-chip-active, rgba(255,255,255,0.16))',
    borderColor: 'var(--ln-chip-border-active, rgba(255,255,255,0.4))',
    color: 'var(--ln-text, #fff)',
    fontWeight: 600,
  },
  progressSliderWrap: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    flexShrink: 0,
  },
  progressTrack: {
    position: 'relative',
    width: 150,
    height: 8,
    borderRadius: 999,
    background: 'var(--ln-border-md, rgba(255,255,255,0.12))',
    overflow: 'hidden',
  },
  progressFill: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    borderRadius: 999,
    pointerEvents: 'none',
  },
  progressRangeInput: {
    position: 'absolute',
    inset: 0,
    width: '100%',
    height: '100%',
    opacity: 0,
    cursor: 'pointer',
  },
  progressVal: {
    width: 34,
    textAlign: 'right',
    fontSize: 12,
    fontWeight: 600,
    color: 'var(--ln-sub, rgba(255,255,255,0.75))',
  },
  surfaceGrid: {
    display: 'flex',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: 6,
    maxWidth: 310,
  },
  surfaceBtn: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 6,
    padding: '5px 10px',
    borderRadius: 8,
    border: '1px solid var(--ln-border-md, rgba(255,255,255,0.12))',
    background: 'var(--ln-chip, rgba(255,255,255,0.04))',
    color: 'var(--ln-sub, rgba(255,255,255,0.75))',
    fontSize: 12,
    fontFamily: 'inherit',
    cursor: 'pointer',
  },
  surfaceBtnActive: {
    background: 'var(--ln-chip-active, rgba(255,255,255,0.16))',
    borderColor: 'var(--ln-chip-border-active, rgba(255,255,255,0.45))',
    color: 'var(--ln-text, #fff)',
    fontWeight: 600,
  },
  surfaceDot: {
    width: 12,
    height: 12,
    borderRadius: '50%',
    border: '1px solid var(--ln-border-md, rgba(255,255,255,0.28))',
    flexShrink: 0,
  },
  rowText: { display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 },
  rowLabel: { fontSize: 14, fontWeight: 600, color: 'var(--ln-text, #fff)' },
  rowDesc: { fontSize: 12.5, lineHeight: 1.45, color: 'var(--ln-sub, rgba(255,255,255,0.52))' },
  toggle: {
    width: 42,
    height: 24,
    borderRadius: 999,
    border: 'none',
    padding: 3,
    cursor: 'pointer',
    flexShrink: 0,
    display: 'flex',
    alignItems: 'center',
    transition: 'background 0.16s ease',
  },
  toggleKnob: {
    width: 18,
    height: 18,
    borderRadius: '50%',
    background: '#fff',
    boxShadow: '0 1px 3px rgba(0,0,0,0.35)',
    transition: 'transform 0.16s ease',
  },
  placeholder: {
    padding: '28px 16px',
    borderRadius: 14,
    border: '1px dashed rgba(255,255,255,0.14)',
    fontSize: 14.5,
    color: 'rgba(255,255,255,0.45)',
  },
  updateActionBtn: {
    padding: '7px 14px',
    borderRadius: 9,
    border: '1px solid var(--ln-border-md, rgba(255,255,255,0.18))',
    background: 'var(--ln-chip, rgba(255,255,255,0.06))',
    color: 'var(--ln-text, #fff)',
    fontSize: 12.5,
    fontWeight: 600,
    fontFamily: 'inherit',
    cursor: 'pointer',
    flexShrink: 0,
  },
  updateToast: {
    position: 'absolute',
    bottom: 16,
    left: '50%',
    zIndex: 50,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 14,
    minWidth: 340,
    maxWidth: 480,
    padding: '10px 14px',
    borderRadius: 14,
    backdropFilter: 'blur(20px)',
    boxShadow: '0 12px 32px rgba(0,0,0,0.42)',
  },
  updateToastInfo: {
    display: 'flex',
    flexDirection: 'column',
    gap: 6,
    flex: 1,
    minWidth: 0,
  },
  updateProgressTrack: {
    width: '100%',
    height: 4,
    borderRadius: 99,
    background: 'rgba(255,255,255,0.16)',
    overflow: 'hidden',
  },
  updateProgressFill: {
    height: '100%',
    borderRadius: 99,
    transition: 'width 0.2s ease',
  },
  updateToastActions: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    flexShrink: 0,
  },
  updateToastBtn: {
    padding: '6px 12px',
    borderRadius: 8,
    border: 'none',
    fontSize: 12,
    fontWeight: 600,
    fontFamily: 'inherit',
    cursor: 'pointer',
  },
  updateToastClose: {
    background: 'transparent',
    border: 'none',
    padding: 4,
    display: 'grid',
    placeItems: 'center',
    cursor: 'pointer',
  },
}