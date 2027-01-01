export type SurfaceId = 'forest' | 'black' | 'glass' | 'white' | 'lavender' | 'acrylic'
export type ProgressStyleId = 'wavy' | 'line' | 'comet' | 'segmented' | 'eq'
export type NotchMode = 'notch' | 'island'
export type TaskbarMode = 'floating' | 'docked' | 'blurred'
export type LaunchpadLook = 'classic' | 'applications'

export const PROGRESS_STYLES: { id: ProgressStyleId; label: string }[] = [
  { id: 'wavy', label: 'Wavy' },
  { id: 'line', label: 'Line' },
  { id: 'comet', label: 'Comet' },
  { id: 'segmented', label: 'Segmented' },
  { id: 'eq', label: 'Waveform' },
]

export const ACCENT_PRESETS = [
  { name: 'Sky', hex: '#38bdf8' },
  { name: 'Purple', hex: '#a855f7' },
  { name: 'Pink', hex: '#f472b6' },
  { name: 'Mint', hex: '#34d399' },
  { name: 'Amber', hex: '#f59e0b' },
  { name: 'Coral', hex: '#fb7185' },
  { name: 'Snow', hex: '#f4f4f5' },
]

export const FONT_OPTIONS = [
  { id: 'inter', label: 'Inter', family: "'Inter', 'Segoe UI', sans-serif" },
  { id: 'segoe', label: 'Segoe UI', family: "'Segoe UI', system-ui, sans-serif" },
  { id: 'google-sans', label: 'Google Sans', family: "'Google Sans', 'Inter', 'Segoe UI', sans-serif" },
  { id: 'raleway', label: 'Raleway', family: "'Raleway', 'Inter', 'Segoe UI', sans-serif" },
  { id: 'playfair', label: 'Playfair Display', family: "'Playfair Display', Georgia, serif" },
  { id: 'ubuntu', label: 'Ubuntu', family: "'Ubuntu', 'Inter', 'Segoe UI', sans-serif" },
]

export const SURFACE_OPTIONS: {
  id: SurfaceId
  label: string
  bg: string
  border: string
  text: string
  subText: string
  swatch: string
}[] = [
  {
    id: 'forest',
    label: 'Forest',
    bg: 'rgba(12, 18, 15, 0.88)',
    border: '1px solid rgba(255,255,255,0.16)',
    text: '#ffffff',
    subText: 'rgba(255,255,255,0.72)',
    swatch: 'linear-gradient(135deg, rgba(164,210,184,0.22), rgba(10,16,13,0.94))',
  },
  {
    id: 'black',
    label: 'Black',
    bg: '#08080c',
    border: '1px solid rgba(255,255,255,0.12)',
    text: '#ffffff',
    subText: 'rgba(255,255,255,0.52)',
    swatch: '#08080c',
  },
  {
    id: 'glass',
    label: 'Glass',
    bg: 'rgba(18, 18, 26, 0.56)',
    border: '1px solid rgba(255,255,255,0.2)',
    text: '#ffffff',
    subText: 'rgba(255,255,255,0.6)',
    swatch: 'linear-gradient(135deg, rgba(255,255,255,0.28), rgba(18,18,26,0.6))',
  },
  {
    id: 'white',
    label: 'White',
    bg: 'rgba(244, 244, 248, 0.92)',
    border: '1px solid rgba(0,0,0,0.12)',
    text: '#111115',
    subText: 'rgba(17,17,21,0.58)',
    swatch: '#f4f4f8',
  },
  {
    id: 'lavender',
    label: 'Lavender',
    bg: 'rgba(34, 22, 56, 0.86)',
    border: '1px solid rgba(192, 132, 252, 0.28)',
    text: '#faf5ff',
    subText: 'rgba(233, 213, 255, 0.65)',
    swatch: 'linear-gradient(135deg, #6b21a8, #2e1065)',
  },
  {
    id: 'acrylic',
    label: 'Acrylic',
    bg: 'rgba(28, 30, 38, 0.76)',
    border: '1px solid rgba(255,255,255,0.16)',
    text: '#ffffff',
    subText: 'rgba(255,255,255,0.58)',
    swatch: 'linear-gradient(135deg, rgba(148,163,184,0.35), rgba(30,41,59,0.85))',
  },
]

export interface PinnedAppMeta {
  name: string
  appId: string
  icon: string
}

export interface TaskbarConfig {
  position: 'bottom' | 'top' | 'left' | 'right'
  height: number
  width: number
  opacity: number
  blur: number
  autohide: boolean
  iconSize: number
  mode: TaskbarMode
  showDockedEffect: boolean
}

export interface IslandConfig {
  width: number
  height: number
  expandedWidth: number
  expandedHeight: number
  showMusicWidget: boolean
  showNotifications: boolean
  animationSpeed: 'slow' | 'normal' | 'fast'
}

export interface AppearanceConfig {
  autoAccent: boolean
  accentColor: string
  fontId: string
  cornerRadius: number
  surface: SurfaceId
  glassLevel: number
}

export interface NotchConfig {
  mode: NotchMode
  showRestingTitle: boolean
  restingClockFormat?: '12h' | '24h'
  titleCardArt: boolean
  showVolumeControl: boolean
  showLyrics: boolean
  openAtMusic: boolean
  progressStyle: ProgressStyleId
}

export interface LaunchpadConfig {
  look: LaunchpadLook
}

export type WallpaperMode = 'system' | 'image' | 'video'
export type WallpaperFit = 'cover' | 'contain' | 'fill'

export interface WallpaperLibraryItem {
  path: string
  name: string
  type: 'image' | 'video'
}

export interface WallpaperConfig {
  mode: WallpaperMode
  path: string
  library: WallpaperLibraryItem[]
  fit: WallpaperFit
  muted: boolean
  volume: number
  speed: number
  pauseOnFullscreen: boolean
  pauseOnMaximized: boolean
  pauseOnBattery: boolean
}

export type WidgetStyleId = 'default' | 'ring' | 'arc' | 'svgart'

export interface WidgetPlacement {
  enabled: boolean
  x: number
  y: number
  w?: number
  h?: number
  style?: WidgetStyleId
  textColor?: string
  scale?: number
}

export interface TodoItem {
  id: string
  text: string
  done: boolean
}

export interface WidgetsConfig {
  weather: WidgetPlacement
  calendar: WidgetPlacement
  todo: WidgetPlacement
  datetime: WidgetPlacement
  focus: WidgetPlacement
  taskmanager: WidgetPlacement
  screentime: WidgetPlacement
  todos: TodoItem[]
}

export interface RecordingConfig {
  enabled: boolean
  hotkey: string
  fps: 30 | 60
  quality: '1080p' | '4k'
  micEnabled: boolean
  systemAudioEnabled: boolean
  autoZoom: boolean
  zoomLevel: number
  cursorSmooth: number
  outputDir: string
}

export interface AppConfig {
  taskbar: TaskbarConfig
  island: IslandConfig
  appearance: AppearanceConfig
  notch: NotchConfig
  launchpad: LaunchpadConfig
  wallpaper: WallpaperConfig
  widgets: WidgetsConfig
  recording: RecordingConfig
  hideWindowsTaskbar: boolean
  launchAtStartup: boolean
  theme: 'dark' | 'light' | 'auto'
  pinnedApps: string[]
  pinnedAppMeta: Record<string, PinnedAppMeta>
}

export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends (infer U)[]
    ? U[]
    : T[K] extends Record<string, any>
      ? DeepPartial<T[K]>
      : T[K]
}

export const DEFAULT_APP_CONFIG: AppConfig = {
  taskbar: {
    position: 'bottom',
    height: 64,
    width: 600,
    opacity: 0.85,
    blur: 32,
    autohide: true,
    iconSize: 36,
    mode: 'floating',
    showDockedEffect: true,
  },
  island: {
    width: 200,
    height: 36,
    expandedWidth: 420,
    expandedHeight: 160,
    showMusicWidget: true,
    showNotifications: true,
    animationSpeed: 'normal',
  },
  appearance: {
    autoAccent: true,
    accentColor: '#38bdf8',
    fontId: 'segoe',
    cornerRadius: 18,
    surface: 'forest',
    glassLevel: 100,
  },
  notch: {
    mode: 'island',
    showRestingTitle: true,
    restingClockFormat: '12h',
    titleCardArt: false,
    showVolumeControl: true,
    showLyrics: true,
    openAtMusic: true,
    progressStyle: 'wavy',
  },
  launchpad: {
    look: 'classic',
  },
  wallpaper: {
    mode: 'system',
    path: '',
    library: [],
    fit: 'cover',
    muted: true,
    volume: 0,
    speed: 1,
    pauseOnFullscreen: true,
    pauseOnMaximized: true,
    pauseOnBattery: false,
  },
  widgets: {
    weather: { enabled: false, x: 36, y: 76 },
    calendar: { enabled: false, x: 36, y: 210 },
    todo: { enabled: false, x: 36, y: 448 },
    datetime: { enabled: false, x: 520, y: 90 },
    focus: { enabled: false, x: 310, y: 76 },
    taskmanager: { enabled: false, x: 310, y: 210 },
    screentime: { enabled: false, x: 310, y: 360 },
    todos: [],
  },
  recording: {
    enabled: true,
    hotkey: 'Ctrl+Shift+F9',
    fps: 60,
    quality: '1080p',
    micEnabled: true,
    systemAudioEnabled: true,
    autoZoom: true,
    zoomLevel: 1.8,
    cursorSmooth: 0.65,
    outputDir: '',
  },
  hideWindowsTaskbar: true,
  launchAtStartup: false,
  theme: 'dark',
  pinnedApps: [],
  pinnedAppMeta: {},
}

function isPlainObject(v: unknown): v is Record<string, any> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

export function deepMerge<T extends Record<string, any>>(base: T, patch: DeepPartial<T>): T {
  const out: Record<string, any> = { ...base }
  for (const key of Object.keys(patch)) {
    const pv = (patch as Record<string, any>)[key]
    if (pv === undefined) continue
    const bv = out[key]
    out[key] = isPlainObject(bv) && isPlainObject(pv) ? deepMerge(bv, pv) : pv
  }
  return out as T
}
