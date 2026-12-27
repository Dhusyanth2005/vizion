import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter/700.css'
import {
  Activity,
  Calendar as CalendarIcon,
  Check,
  CheckSquare,
  Clock,
  Cloud,
  CloudLightning,
  CloudRain,
  CloudSnow,
  GripHorizontal,
  Maximize2,
  Minus,
  Moon,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Sun,
  Timer,
  Trash2,
} from 'lucide-react'
import { useAppConfig } from '../shared/useConfig'
import { FONT_OPTIONS, SURFACE_OPTIONS, type TodoItem } from '../../shared/configSchema'
import { WeatherArtSvg, WEATHER_ART_THEMES, resolveWeatherArtKind } from '../shared/WeatherArt'
import {
  GlassBackdropLayer,
  GlassSurfaceSvg,
  useBackdropWallpaper,
  useGlassSurface,
  type BackdropWallpaperData,
} from '../shared/GlassSurface'

type WidgetKind = 'weather' | 'calendar' | 'todo' | 'datetime' | 'focus' | 'taskmanager' | 'screentime'

interface CardShellProps {
  kind: WidgetKind
  x: number
  y: number
  width: number
  height: number
  minW?: number
  minH?: number
  expandH?: number
  radius: number
  hideHeader?: boolean
  hideResize?: boolean
  transparent?: boolean
  fontFamily: string
  isGlass: boolean
  isLight: boolean
  glassLevel: number
  surfaceBg: string
  surfaceBorder: string
  surfaceText: string
  backdropWallpaper: BackdropWallpaperData | null
  title: string
  icon: React.ReactNode
  onMoveEnd: (kind: WidgetKind, nx: number, ny: number) => void
  onResizeEnd: (kind: WidgetKind, nw: number, nh: number) => void
  onHoverChange: (hovered: boolean) => void
  children:
    | React.ReactNode
    | ((ctx: {
        w: number
        h: number
        dragProps: {
          onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => void
          onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => void
          onPointerUp: (e: React.PointerEvent<HTMLDivElement>) => void
          onPointerCancel: (e: React.PointerEvent<HTMLDivElement>) => void
        }
      }) => React.ReactNode)
}

const DraggableCard: React.FC<CardShellProps> = ({
  kind,
  x,
  y,
  width,
  height,
  minW = 195,
  minH = 104,
  expandH,
  radius,
  hideHeader = false,
  hideResize = false,
  transparent = false,
  fontFamily,
  isGlass,
  isLight,
  glassLevel,
  surfaceBg,
  surfaceBorder,
  surfaceText,
  backdropWallpaper,
  title,
  icon,
  onMoveEnd,
  onResizeEnd,
  onHoverChange,
  children,
}) => {
  const [pos, setPos] = useState({ x, y })
  const [size, setSize] = useState({ w: width, h: height })
  const [dragging, setDragging] = useState(false)
  const [resizing, setResizing] = useState(false)
  const dragRef = useRef<{
    startX: number
    startY: number
    origX: number
    origY: number
    curX: number
    curY: number
  } | null>(null)
  const resizeRef = useRef<{
    startX: number
    startY: number
    origW: number
    origH: number
    curW: number
    curH: number
  } | null>(null)
  const cardRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!dragging) setPos({ x, y })
  }, [x, y, dragging])

  useEffect(() => {
    if (!resizing) setSize({ w: width, h: height })
  }, [width, height, resizing])

  const isHighGlass = glassLevel >= 75
  const glassFactor = Math.max(0, Math.min(1, glassLevel / 100))
  const liquidGlass = useGlassSurface({
    enabled: isGlass && !transparent,
    borderRadius: radius,
    animating: dragging || resizing,
    refraction: glassLevel >= 25,
    tintColor: '255 255 255',
    backgroundOpacity: isHighGlass ? 0.04 : 0.08 + (1 - glassFactor) * 0.12,
    displace: isHighGlass ? 0.4 : Math.max(1.5, Number((6 * glassFactor).toFixed(1))),
    saturation: isHighGlass ? 1.45 : 1.25 + 0.4 * glassFactor,
    distortionScale: isHighGlass ? 96 : Math.round(96 * glassFactor),
    redOffset: 0,
    greenOffset: 0,
    blueOffset: isHighGlass ? 8 : Number((8 * glassFactor).toFixed(1)),
    bezelWidth: isHighGlass ? 36 : Math.max(10, Math.round(36 * (0.4 + 0.6 * glassFactor))),
  })

  const setRefs = useCallback(
    (node: HTMLDivElement | null) => {
      cardRef.current = node
      ;(liquidGlass.ref as React.MutableRefObject<HTMLDivElement | null>).current = node
    },
    [liquidGlass.ref]
  )

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    setDragging(true)
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: pos.x,
      origY: pos.y,
      curX: pos.x,
      curY: pos.y,
    }
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current
    if (!d) return
    const maxX = Math.max(8, window.innerWidth - size.w - 8)
    const maxY = Math.max(8, window.innerHeight - size.h - 8)
    const nx = Math.max(8, Math.min(maxX, Math.round(d.origX + (e.clientX - d.startX))))
    const ny = Math.max(8, Math.min(maxY, Math.round(d.origY + (e.clientY - d.startY))))
    d.curX = nx
    d.curY = ny
    setPos({ x: nx, y: ny })
  }

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current
    if (!d) return
    dragRef.current = null
    try {
      e.currentTarget.releasePointerCapture(e.pointerId)
    } catch { /* ignore */ }
    setDragging(false)
    onMoveEnd(kind, d.curX, d.curY)
  }

  const handleResizeDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    setResizing(true)
    resizeRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origW: size.w,
      origH: size.h,
      curW: size.w,
      curH: size.h,
    }
  }

  const handleResizeMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = resizeRef.current
    if (!r) return
    const maxW = Math.min(460, window.innerWidth - pos.x - 8)
    const maxH = Math.min(480, window.innerHeight - pos.y - 8)
    const nw = Math.max(minW, Math.min(maxW, Math.round(r.origW + (e.clientX - r.startX))))
    let nh = Math.max(minH, Math.min(maxH, Math.round(r.origH + (e.clientY - r.startY))))
    if (kind === 'calendar') {
      const targetExpand = expandH ?? 264
      if (r.origH < 200 && nh > 164) {
        nh = Math.min(maxH, Math.max(nh, targetExpand))
      } else if (r.origH >= 200 && nh < targetExpand - 8) {
        nh = 156
      }
    }
    r.curW = nw
    r.curH = nh
    setSize({ w: nw, h: nh })
  }

  const handleResizeUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = resizeRef.current
    if (!r) return
    resizeRef.current = null
    try {
      e.currentTarget.releasePointerCapture(e.pointerId)
    } catch { /* ignore */ }
    setResizing(false)
    onResizeEnd(kind, r.curW, r.curH)
  }

  return (
    <div
      ref={setRefs}
      className={`desktop-widget${dragging || resizing ? ' is-dragging' : ''}${isGlass && !transparent ? ' is-glass' : ''}${transparent ? ' is-transparent' : ''}${radius >= 999 ? ' is-pill' : ''}`}
      onMouseEnter={() => onHoverChange(true)}
      onMouseLeave={() => { if (!dragging && !resizing) onHoverChange(false) }}
      style={{
        width: size.w,
        height: size.h,
        borderRadius: transparent ? 14 : radius,
        fontFamily,
        color: transparent ? '#ffffff' : isGlass ? '#ffffff' : surfaceText,
        background: transparent ? 'transparent' : isGlass ? 'rgba(10, 12, 18, 0.28)' : surfaceBg,
        border: transparent
          ? 'none'
          : isGlass
            ? '1px solid rgba(255,255,255,0.34)'
            : surfaceBorder,
        transform: `translate3d(${pos.x}px, ${pos.y}px, 0)`,
        ...(isGlass && !transparent ? { backdropFilter: 'none', WebkitBackdropFilter: 'none' } : {}),
      }}
    >
      {!transparent && <GlassSurfaceSvg data={liquidGlass.svgData} />}
      {isGlass && !transparent && (
        <GlassBackdropLayer
          wallpaper={backdropWallpaper}
          offsetX={pos.x}
          offsetY={pos.y}
          backdropFilter={liquidGlass.backdropFilter}
          backgroundColor={liquidGlass.backgroundColor}
        />
      )}
      {!hideHeader && (
        <div
          className="widget-head"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        >
          <div className="widget-title">
            {icon}
            <span>{title}</span>
          </div>
          <div className="widget-grip">
            <GripHorizontal size={14} />
          </div>
        </div>
      )}
      {typeof children === 'function'
        ? children({
            w: size.w,
            h: size.h,
            dragProps: {
              onPointerDown: handlePointerDown,
              onPointerMove: handlePointerMove,
              onPointerUp: handlePointerUp,
              onPointerCancel: handlePointerUp,
            },
          })
        : children}
      {!hideResize && (
      <div
        className="widget-resize-handle"
        title="Drag to resize"
        onPointerDown={handleResizeDown}
        onPointerMove={handleResizeMove}
        onPointerUp={handleResizeUp}
        onPointerCancel={handleResizeUp}
      >
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
          <path d="M9 1L1 9M9 5L5 9" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      </div>
      )}
    </div>
  )
}

export const Widgets: React.FC = () => {
  const { config, patchConfig } = useAppConfig()
  const api = (window as any).electronAPI
  const activeFont = FONT_OPTIONS.find((f) => f.id === config.appearance.fontId) ?? FONT_OPTIONS[0]
  const activeSurface = SURFACE_OPTIONS.find((s) => s.id === config.appearance.surface) ?? SURFACE_OPTIONS[0]
  const isLight = config.appearance.surface === 'white'
  const isGlass = config.appearance.surface === 'glass'
  const glassLevel = Math.max(0, Math.min(100, config.appearance.glassLevel ?? 100))
  const accent = config.appearance.accentColor || '#38bdf8'
  const radius = Math.max(12, Math.min(26, config.appearance.cornerRadius || 18))
  const backdropWallpaper = useBackdropWallpaper(isGlass)

  const wcfg = config.widgets
  const [weatherText, setWeatherText] = useState<string>('Fetching...')
  const [now, setNow] = useState(() => new Date())
  const [todoDraft, setTodoDraft] = useState('')
  const hoverCountRef = useRef(0)

  const handleHoverChange = useCallback(
    (hovered: boolean) => {
      hoverCountRef.current = Math.max(0, hoverCountRef.current + (hovered ? 1 : -1))
      api?.setMouseIgnore?.(hoverCountRef.current === 0)
    },
    [api]
  )

  useEffect(() => {
    if (!wcfg?.weather?.enabled) return
    let alive = true
    let retryTimer: ReturnType<typeof setTimeout> | null = null
    const fetchWeather = () => {
      api?.getWeather?.().then((txt: string | null) => {
        if (!alive) return
        if (txt) {
          setWeatherText(txt)
        } else {
          setWeatherText('Unavailable')
          retryTimer = setTimeout(fetchWeather, 4000)
        }
      }).catch(() => {
        if (alive) retryTimer = setTimeout(fetchWeather, 4000)
      })
    }
    fetchWeather()
    const offPush = api?.onWeatherUpdate?.((txt: string) => {
      if (alive && txt) setWeatherText(txt)
    })
    const id = setInterval(fetchWeather, 10 * 60_000)
    return () => {
      alive = false
      offPush?.()
      clearInterval(id)
      if (retryTimer) clearTimeout(retryTimer)
    }
  }, [wcfg?.weather?.enabled, api])

  useEffect(() => {
    if (!wcfg?.calendar?.enabled && !wcfg?.datetime?.enabled) return
    setNow(new Date())
    const id = setInterval(() => setNow(new Date()), 15_000)
    return () => clearInterval(id)
  }, [wcfg?.calendar?.enabled, wcfg?.datetime?.enabled])

  // Focus timer state (synced with Focus window / Notch)
  const [focusMins, setFocusMins] = useState(25)
  const [timerSec, setTimerSec] = useState(25 * 60)
  const [timerRunning, setTimerRunning] = useState(false)

  useEffect(() => {
    if (!wcfg?.focus?.enabled) return
    const off = api?.onFocusSync?.((s: { mins: number; secLeft: number; running: boolean }) => {
      if (s?.mins) setFocusMins(s.mins)
      if (typeof s?.secLeft === 'number') setTimerSec(s.secLeft)
      setTimerRunning(Boolean(s?.running))
    })
    return () => { off?.() }
  }, [wcfg?.focus?.enabled, api])

  useEffect(() => {
    if (!timerRunning) return
    const id = setInterval(() => {
      setTimerSec((s) => {
        if (s <= 1) {
          setTimerRunning(false)
          return focusMins * 60
        }
        return s - 1
      })
    }, 1000)
    return () => clearInterval(id)
  }, [timerRunning, focusMins])

  // Task Manager state (CPU, RAM, Running Apps)
  const [cpuHist, setCpuHist] = useState<number[]>(() => Array(14).fill(8))
  const [ramHist, setRamHist] = useState<number[]>(() => Array(14).fill(45))
  const [memInfo, setMemInfo] = useState<{ usedGb: number; totalGb: number }>({ usedGb: 0, totalGb: 0 })
  const [runningApps, setRunningApps] = useState<{ hwnd: number; title?: string; name?: string; exe: string; icon?: string }[]>([])
  const [appMem, setAppMem] = useState<Record<string, number>>({})

  useEffect(() => {
    if (!wcfg?.taskmanager?.enabled) return
    let alive = true
    const poll = async () => {
      try {
        const st = await api?.getStats?.()
        if (alive && st) {
          setCpuHist((h) => [...h.slice(1), Number(st.cpu ?? 0)])
          setRamHist((h) => [...h.slice(1), Number(st.ram ?? 0)])
          setMemInfo({ usedGb: Number(st.usedGb ?? 0), totalGb: Number(st.totalGb ?? 0) })
        }
        const apps = await api?.getRunningApps?.()
        if (alive && Array.isArray(apps)) setRunningApps(apps)
        const mem = await api?.getAppMemory?.()
        if (alive && mem) setAppMem(mem)
      } catch { /* ignore */ }
    }
    void poll()
    const id = setInterval(poll, 2500)
    return () => {
      alive = false
      clearInterval(id)
    }
  }, [wcfg?.taskmanager?.enabled, api])

  // Screen Timer state
  type StApp = { key: string; name: string; icon: string; fgSec: number; bgSec: number }
  type StDay = { date: string; dayLabel: string; fullDateLabel: string; totalFgSec: number; apps: StApp[] }
  type StSnap = { todayDate: string; days: StDay[]; weekTotalFgSec: number; weekApps: StApp[] }
  const [stData, setStData] = useState<StSnap | null>(null)
  const [stRange, setStRange] = useState<'today' | '7days'>('today')
  const [stDayIdx, setStDayIdx] = useState(6)

  useEffect(() => {
    if (!wcfg?.screentime?.enabled) return
    let alive = true
    const poll = async () => {
      try {
        const snap = await api?.getScreenTime?.()
        if (alive && snap) {
          setStData(snap)
          if (Array.isArray(snap.days) && snap.days.length > 0) {
            setStDayIdx((idx) => (idx >= snap.days.length ? snap.days.length - 1 : idx))
          }
        }
      } catch { /* ignore */ }
    }
    void poll()
    const id = setInterval(poll, 15_000)
    return () => {
      alive = false
      clearInterval(id)
    }
  }, [wcfg?.screentime?.enabled, api])

  // Notch-Dashboard matched Weather theme & icon
  const weatherView = useMemo(() => {
    const m = weatherText.match(/(-?\d+\s*°)[CF]?\s*·\s*(.+)/i)
    const tempStr = m ? m[1].replace(/\s+/g, '') : '--°'
    const condStr = m ? m[2] : weatherText
    const low = condStr.toLowerCase()
    const hr = new Date().getHours()
    const isNight = hr < 6 || hr >= 18
    const isStorm = /storm|thunder/.test(low)
    const isRain = /rain|drizzle|shower/.test(low)
    const isSnow = /snow|sleet|ice/.test(low)
    const isCloud = /cloud|fog|mist|overcast/.test(low)

    let bg = 'linear-gradient(135deg, #2563eb 0%, #38bdf8 60%, #0ea5e9 100%)'
    let border = '1px solid rgba(125, 211, 252, 0.32)'
    let WeatherIco = Sun
    let icoColor = '#fde047'

    if (isNight) {
      if (isStorm) {
        bg = 'linear-gradient(135deg, #1e1b4b 0%, #0f172a 60%, #05070c 100%)'
        border = '1px solid rgba(129, 140, 248, 0.25)'
        WeatherIco = CloudLightning
        icoColor = '#fde047'
      } else if (isRain) {
        bg = 'linear-gradient(135deg, #0c192c 0%, #111827 60%, #05070c 100%)'
        border = '1px solid rgba(96, 165, 250, 0.22)'
        WeatherIco = CloudRain
        icoColor = '#93c5fd'
      } else if (isSnow) {
        bg = 'linear-gradient(135deg, #1e293b 0%, #0f172a 60%, #09090b 100%)'
        border = '1px solid rgba(226, 232, 240, 0.22)'
        WeatherIco = CloudSnow
        icoColor = '#e2e8f0'
      } else if (isCloud) {
        bg = 'linear-gradient(135deg, #1e293b 0%, #18181b 60%, #09090b 100%)'
        border = '1px solid rgba(255, 255, 255, 0.14)'
        WeatherIco = Cloud
        icoColor = '#cbd5e1'
      } else {
        bg = 'linear-gradient(135deg, #0f172a 0%, #1e1b4b 60%, #05070c 100%)'
        border = '1px solid rgba(165, 180, 252, 0.25)'
        WeatherIco = Moon
        icoColor = '#e0e7ff'
      }
    } else if (isStorm) {
      bg = 'linear-gradient(135deg, #312e81 0%, #1e293b 65%, #0f172a 100%)'
      border = '1px solid rgba(129, 140, 248, 0.3)'
      WeatherIco = CloudLightning
      icoColor = '#fde047'
    } else if (isRain) {
      bg = 'linear-gradient(135deg, #0284c7 0%, #0369a1 60%, #1e3a8a 100%)'
      border = '1px solid rgba(56, 189, 248, 0.3)'
      WeatherIco = CloudRain
      icoColor = '#e0f2fe'
    } else if (isSnow) {
      bg = 'linear-gradient(135deg, #475569 0%, #334155 60%, #1e293b 100%)'
      border = '1px solid rgba(226, 232, 240, 0.3)'
      WeatherIco = CloudSnow
      icoColor = '#ffffff'
    } else if (isCloud) {
      bg = 'linear-gradient(135deg, #334155 0%, #1e293b 60%, #0f172a 100%)'
      border = '1px solid rgba(148, 163, 184, 0.25)'
      WeatherIco = Cloud
      icoColor = '#e2e8f0'
    }

    const artKind = resolveWeatherArtKind(condStr, hr)
    const artTheme = WEATHER_ART_THEMES[artKind]
    const parts = condStr.split('·').map((s) => s.trim()).filter(Boolean)
    const cityStr = parts.length > 1 ? parts[parts.length - 1] : condStr

    return { tempStr, condStr, cityStr, artKind, artTheme, bg, border, WeatherIco, icoColor }
  }, [weatherText])

  // Notch-Dashboard matched Calendar card (big day + week strip)
  const calView = useMemo(() => {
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
    const year = now.getFullYear()
    const month = now.getMonth()
    const firstDow = new Date(year, month, 1).getDay()
    const daysInMonth = new Date(year, month + 1, 0).getDate()
    const monthCells: (number | null)[] = []
    for (let i = 0; i < firstDow; i++) monthCells.push(null)
    for (let d = 1; d <= daysInMonth; d++) monthCells.push(d)
    const monthYearLabel = now.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
    const endOfYear = new Date(year, 11, 31)
    const dayOfYear = Math.max(1, Math.round((new Date(year, month, dayNum).getTime() - startOfYear.getTime()) / 86400000) + 1)
    const totalDaysInYear = Math.max(365, Math.round((endOfYear.getTime() - startOfYear.getTime()) / 86400000) + 1)
    const daysLeft = Math.max(0, totalDaysInYear - dayOfYear)
    const yearPct = Math.max(0, Math.min(1, dayOfYear / totalDaysInYear))
    const fullDateLabel = `${now.toLocaleDateString('en-US', { weekday: 'long' })}, ${dayNum} ${now.toLocaleDateString('en-US', { month: 'long' })}`
    return {
      dayNum,
      dowLabel: dayNames[dow],
      monLabel: monthNames[now.getMonth()],
      fullDateLabel,
      weekNum,
      days,
      monthCells,
      monthYearLabel,
      year,
      daysLeft,
      yearPct,
    }
  }, [now])

  const handleMoveEnd = useCallback(
    (kind: WidgetKind, nx: number, ny: number) => {
      const current = wcfg?.[kind]
      if (!current) return
      patchConfig({ widgets: { [kind]: { ...current, x: nx, y: ny } } })
    },
    [wcfg, patchConfig]
  )

  const handleResizeEnd = useCallback(
    (kind: WidgetKind, nw: number, nh: number) => {
      const current = wcfg?.[kind]
      if (!current) return
      patchConfig({ widgets: { [kind]: { ...current, w: nw, h: nh } } })
    },
    [wcfg, patchConfig]
  )

  const todos: TodoItem[] = wcfg?.todos ?? []

  const addTodo = (e: React.FormEvent) => {
    e.preventDefault()
    const text = todoDraft.trim()
    if (!text) return
    const next: TodoItem[] = [...todos, { id: String(Date.now()), text, done: false }]
    patchConfig({ widgets: { todos: next } })
    setTodoDraft('')
  }

  const toggleTodo = (id: string) => {
    const next = todos.map((t) => (t.id === id ? { ...t, done: !t.done } : t))
    patchConfig({ widgets: { todos: next } })
  }

  const deleteTodo = (id: string) => {
    const next = todos.filter((t) => t.id !== id)
    patchConfig({ widgets: { todos: next } })
  }

  const WeatherIcon = weatherView.WeatherIco

  const weatherStyle = wcfg?.weather?.style ?? 'default'
  const calendarStyle = wcfg?.calendar?.style ?? 'default'
  const todoStyle = wcfg?.todo?.style ?? 'default'
  const doneCount = todos.filter((t) => t.done).length
  const totalCount = todos.length

  return (
    <div className="widgets-stage">
      {wcfg?.weather?.enabled && (
        <DraggableCard
          kind="weather"
          x={wcfg.weather.x}
          y={wcfg.weather.y}
          width={wcfg.weather.w || (weatherStyle === 'svgart' ? 280 : weatherStyle === 'ring' ? 312 : 232)}
          height={wcfg.weather.h || (weatherStyle === 'svgart' ? 140 : weatherStyle === 'ring' ? 76 : 106)}
          minW={185}
          minH={weatherStyle === 'svgart' ? 120 : weatherStyle === 'ring' ? 76 : 100}
          radius={weatherStyle === 'ring' ? 999 : radius}
          hideHeader={weatherStyle === 'ring' || weatherStyle === 'svgart'}
          fontFamily={activeFont.family}
          isGlass={weatherStyle === 'svgart' ? false : isGlass}
          isLight={isLight}
          glassLevel={glassLevel}
          surfaceBg={
            weatherStyle === 'svgart'
              ? `linear-gradient(${weatherView.artTheme.top}, ${weatherView.artTheme.bottom})`
              : weatherView.bg
          }
          surfaceBorder={
            weatherStyle === 'svgart'
              ? (weatherView.artTheme.dark ? '1px solid rgba(16,37,74,0.18)' : '1px solid rgba(255,255,255,0.22)')
              : weatherView.border
          }
          surfaceText={weatherStyle === 'svgart' && weatherView.artTheme.dark ? '#10254a' : '#ffffff'}
          backdropWallpaper={backdropWallpaper}
          title="Weather"
          icon={<WeatherIcon size={13} color={weatherView.icoColor} />}
          onMoveEnd={handleMoveEnd}
          onResizeEnd={handleResizeEnd}
          onHoverChange={handleHoverChange}
        >
          {({ dragProps }) =>
            weatherStyle === 'svgart' ? (
              <div className={`w-svgart-weather${weatherView.artTheme.dark ? ' is-dark' : ''}`} {...dragProps}>
                <WeatherArtSvg kind={weatherView.artKind} />
                <div className="w-svgart-info">
                  <span className="w-svgart-city" title={weatherView.cityStr}>{weatherView.cityStr}</span>
                  <b className="w-svgart-temp">{weatherView.tempStr}</b>
                  <span className="w-svgart-lbl">{weatherView.artTheme.label}</span>
                </div>
              </div>
            ) : weatherStyle === 'ring' ? (
              <div className="w-pill-weather" {...dragProps}>
                <div className="w-pill-ico-circle">
                  <WeatherIcon size={24} strokeWidth={1.8} color={weatherView.icoColor} />
                </div>
                <div className="w-pill-right">
                  <div className="w-pill-temp">{weatherView.tempStr}</div>
                  <div className="w-pill-cond" title={weatherView.condStr}>{weatherView.condStr}</div>
                </div>
              </div>
            ) : (
              <div className="w-weather-wrap">
                <div style={{ minWidth: 0 }}>
                  <div className="w-weather-temp">{weatherView.tempStr}</div>
                  <div className="w-weather-cond" title={weatherView.condStr}>{weatherView.condStr}</div>
                </div>
                <WeatherIcon size={34} strokeWidth={1.8} color={weatherView.icoColor} />
              </div>
            )
          }
        </DraggableCard>
      )}

      {wcfg?.calendar?.enabled && (
        <DraggableCard
          kind="calendar"
          x={wcfg.calendar.x}
          y={wcfg.calendar.y}
          width={wcfg.calendar.w || (calendarStyle === 'arc' ? 268 : calendarStyle === 'ring' ? 256 : 248)}
          height={wcfg.calendar.h || (calendarStyle === 'arc' ? 144 : 156)}
          minW={215}
          minH={calendarStyle === 'arc' ? 136 : 140}
          expandH={calendarStyle === 'ring' ? (calView.monthCells.length > 35 ? 296 : 274) : (calView.monthCells.length > 35 ? 254 : 232)}
          radius={radius}
          hideHeader={calendarStyle === 'ring' || calendarStyle === 'arc'}
          fontFamily={activeFont.family}
          isGlass={isGlass}
          isLight={isLight}
          glassLevel={glassLevel}
          surfaceBg={activeSurface.bg}
          surfaceBorder={activeSurface.border}
          surfaceText={activeSurface.text}
          backdropWallpaper={backdropWallpaper}
          title="Calendar"
          icon={<CalendarIcon size={13} color={accent} />}
          onMoveEnd={handleMoveEnd}
          onResizeEnd={handleResizeEnd}
          onHoverChange={handleHoverChange}
        >
          {({ h: curH, dragProps }) => {
            const showFullMonth = curH >= 180
            if (calendarStyle === 'arc') {
              const arcOffsets = [20, 10, 3, 0, 3, 10, 20]
              return (
                <>
                  <div className="w-arc-cal-title" {...dragProps}>
                    {calView.fullDateLabel}
                  </div>
                  {showFullMonth ? (
                    <div className="w-cal-month-grid">
                      {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => (
                        <div key={i} className="w-cal-mdow">{d}</div>
                      ))}
                      {calView.monthCells.map((day, i) => (
                        <div
                          key={i}
                          className={`w-cal-mday${day === null ? ' is-empty' : ''}${day === calView.dayNum ? ' is-today' : ''}`}
                          style={day === calView.dayNum ? { background: accent } : undefined}
                        >
                          {day ?? ''}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="w-arc-week-row">
                      {calView.days.map((d, i) => (
                        <div
                          key={i}
                          className={`w-arc-day-pill${d.today ? ' is-today' : ''}`}
                          style={{
                            transform: `translateY(${arcOffsets[i]}px)`,
                            ...(d.today
                              ? { background: accent }
                              : isLight
                                ? { background: 'rgba(0,0,0,0.06)', borderColor: 'rgba(0,0,0,0.08)' }
                                : {}),
                          }}
                        >
                          <span className="w-arc-day-l">{d.letter}</span>
                          <span className="w-arc-day-n">{d.num}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )
            }
            if (calendarStyle === 'ring') {
              const r = 34
              const circ = 2 * Math.PI * r
              const dashOffset = circ * (1 - calView.yearPct)
              return (
                <>
                  <div className="w-ring-cal-top" {...dragProps}>
                    <div className="w-ring-wrap" style={{ width: 82, height: 82 }}>
                      <svg width="82" height="82" viewBox="0 0 82 82" style={{ transform: 'rotate(-90deg)' }}>
                        <circle
                          cx="41"
                          cy="41"
                          r={r}
                          fill="none"
                          stroke={isLight ? 'rgba(0,0,0,0.1)' : 'rgba(255,255,255,0.12)'}
                          strokeWidth="6"
                        />
                        <circle
                          cx="41"
                          cy="41"
                          r={r}
                          fill="none"
                          stroke={accent}
                          strokeWidth="6"
                          strokeLinecap="round"
                          strokeDasharray={circ}
                          strokeDashoffset={dashOffset}
                        />
                      </svg>
                      <div className="w-ring-center">
                        <span className="w-ring-day">{calView.dayNum}</span>
                        <span className="w-ring-sub">{calView.dowLabel} · {calView.monLabel}</span>
                      </div>
                    </div>
                    <div className="w-ring-left-info">
                      <span className="w-ring-days-num" style={{ color: accent }}>{calView.daysLeft}</span>
                      <span className="w-ring-days-lbl">days left<br />in {calView.year}</span>
                    </div>
                  </div>
                  {showFullMonth ? (
                    <div className="w-cal-month-grid">
                      {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => (
                        <div key={i} className="w-cal-mdow">{d}</div>
                      ))}
                      {calView.monthCells.map((day, i) => (
                        <div
                          key={i}
                          className={`w-cal-mday${day === null ? ' is-empty' : ''}${day === calView.dayNum ? ' is-today' : ''}`}
                          style={day === calView.dayNum ? { background: accent } : undefined}
                        >
                          {day ?? ''}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="w-ring-week-row">
                      {calView.days.map((d, i) => (
                        <div
                          key={i}
                          className={`w-ring-day-pill${d.today ? ' is-today' : ''}`}
                          style={
                            d.today
                              ? { background: accent }
                              : isLight
                                ? { borderColor: 'rgba(0,0,0,0.14)' }
                                : undefined
                          }
                        >
                          {d.num}
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )
            }
            return (
              <>
                <div className="w-cal-top">
                  <div className="w-cal-left">
                    <span className="w-cal-big-day">{calView.dayNum}</span>
                    <div className="w-cal-meta">
                      <span className="w-cal-dow">{calView.dowLabel}</span>
                      <span className="w-cal-mon">{showFullMonth ? calView.monthYearLabel : calView.monLabel}</span>
                    </div>
                  </div>
                  <span
                    className="w-cal-week"
                    style={isLight ? { background: 'rgba(0,0,0,0.07)' } : undefined}
                  >
                    Week {calView.weekNum}
                  </span>
                </div>
                {showFullMonth ? (
                  <div className="w-cal-month-grid">
                    {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => (
                      <div key={i} className="w-cal-mdow">{d}</div>
                    ))}
                    {calView.monthCells.map((day, i) => (
                      <div
                        key={i}
                        className={`w-cal-mday${day === null ? ' is-empty' : ''}${day === calView.dayNum ? ' is-today' : ''}`}
                        style={day === calView.dayNum ? { background: accent } : undefined}
                      >
                        {day ?? ''}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="w-cal-strip">
                    {calView.days.map((d, i) => (
                      <div
                        key={i}
                        className={`w-cal-col${d.today ? ' is-today' : ''}`}
                        style={d.today ? { background: accent } : undefined}
                      >
                        <span className="w-cal-l">{d.letter}</span>
                        <span className="w-cal-n">{d.num}</span>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )
          }}
        </DraggableCard>
      )}

      {wcfg?.todo?.enabled && (
        <DraggableCard
          kind="todo"
          x={wcfg.todo.x}
          y={wcfg.todo.y}
          width={wcfg.todo.w || 256}
          height={wcfg.todo.h || (todoStyle === 'ring' ? 190 : 210)}
          minW={210}
          minH={145}
          radius={radius}
          hideHeader={todoStyle === 'ring'}
          fontFamily={activeFont.family}
          isGlass={isGlass}
          isLight={isLight}
          glassLevel={glassLevel}
          surfaceBg={activeSurface.bg}
          surfaceBorder={activeSurface.border}
          surfaceText={activeSurface.text}
          backdropWallpaper={backdropWallpaper}
          title="To-Do"
          icon={<CheckSquare size={13} color={accent} />}
          onMoveEnd={handleMoveEnd}
          onResizeEnd={handleResizeEnd}
          onHoverChange={handleHoverChange}
        >
          {({ dragProps }) =>
            todoStyle === 'ring' ? (
              <>
                <div className="w-ring-todo-head" {...dragProps}>
                  <div>
                    <div className="w-ring-todo-title">To-do</div>
                    <div className="w-ring-todo-sub">
                      {totalCount === 0
                        ? 'No tasks yet.'
                        : `${totalCount - doneCount} remaining`}
                    </div>
                  </div>
                  {(() => {
                    const r = 19
                    const circ = 2 * Math.PI * r
                    const pct = totalCount > 0 ? doneCount / totalCount : 0
                    return (
                      <div className="w-ring-wrap" style={{ width: 46, height: 46 }}>
                        <svg width="46" height="46" viewBox="0 0 46 46" style={{ transform: 'rotate(-90deg)' }}>
                          <circle
                            cx="23"
                            cy="23"
                            r={r}
                            fill="none"
                            stroke={isLight ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.14)'}
                            strokeWidth="4.5"
                          />
                          <circle
                            cx="23"
                            cy="23"
                            r={r}
                            fill="none"
                            stroke={accent}
                            strokeWidth="4.5"
                            strokeLinecap="round"
                            strokeDasharray={circ}
                            strokeDashoffset={circ * (1 - pct)}
                          />
                        </svg>
                        <div className="w-ring-center" style={{ fontSize: 10.5, fontWeight: 700 }}>
                          {doneCount}/{totalCount}
                        </div>
                      </div>
                    )
                  })()}
                </div>
                {todos.length > 0 && (
                  <div className="todo-list" style={{ flex: 1, maxHeight: 'none' }}>
                    {todos.map((item) => (
                      <div
                        key={item.id}
                        className="todo-item"
                        style={{ background: isLight ? 'rgba(0,0,0,0.04)' : 'rgba(255,255,255,0.05)' }}
                      >
                        <button
                          type="button"
                          className="todo-check"
                          onClick={() => toggleTodo(item.id)}
                          style={{
                            border: `1.5px solid ${item.done ? accent : (isLight ? 'rgba(0,0,0,0.35)' : 'rgba(255,255,255,0.4)')}`,
                            background: item.done ? accent : 'transparent',
                            color: '#111115',
                          }}
                        >
                          {item.done && <Check size={10} strokeWidth={3} />}
                        </button>
                        <span
                          className={`todo-text${item.done ? ' is-done' : ''}`}
                          onClick={() => toggleTodo(item.id)}
                          title={item.text}
                        >
                          {item.text}
                        </span>
                        <button
                          type="button"
                          className="todo-del"
                          aria-label="Delete task"
                          onClick={() => deleteTodo(item.id)}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                <form className="w-ring-todo-form" onSubmit={addTodo}>
                  <input
                    className="w-ring-todo-input todo-input"
                    type="text"
                    placeholder="Add task..."
                    value={todoDraft}
                    onChange={(e) => setTodoDraft(e.target.value)}
                    style={{
                      background: isLight ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.08)',
                      border: isLight ? '1px solid rgba(0,0,0,0.1)' : '1px solid rgba(255,255,255,0.12)',
                      color: activeSurface.text,
                    }}
                  />
                  <button
                    type="submit"
                    className="w-ring-todo-btn"
                    aria-label="Add task"
                    style={{ background: accent }}
                  >
                    <Plus size={15} strokeWidth={2.5} />
                  </button>
                </form>
              </>
            ) : (
              <>
                <form className="todo-form" onSubmit={addTodo}>
                  <input
                    className="todo-input"
                    type="text"
                    placeholder="Add task..."
                    value={todoDraft}
                    onChange={(e) => setTodoDraft(e.target.value)}
                    style={{
                      background: isLight ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.08)',
                      border: isLight ? '1px solid rgba(0,0,0,0.1)' : '1px solid rgba(255,255,255,0.12)',
                      color: activeSurface.text,
                    }}
                  />
                  <button
                    type="submit"
                    className="todo-add-btn"
                    aria-label="Add task"
                    style={{ background: accent }}
                  >
                    <Plus size={14} strokeWidth={2.4} />
                  </button>
                </form>
                <div className="todo-list" style={{ flex: 1, maxHeight: 'none' }}>
                  {todos.length === 0 ? (
                    <div style={{ fontSize: 11.5, opacity: 0.55, padding: '4px 2px' }}>
                      No tasks yet.
                    </div>
                  ) : (
                    todos.map((item) => (
                      <div
                        key={item.id}
                        className="todo-item"
                        style={{ background: isLight ? 'rgba(0,0,0,0.04)' : 'rgba(255,255,255,0.05)' }}
                      >
                        <button
                          type="button"
                          className="todo-check"
                          onClick={() => toggleTodo(item.id)}
                          style={{
                            border: `1.5px solid ${item.done ? accent : (isLight ? 'rgba(0,0,0,0.35)' : 'rgba(255,255,255,0.4)')}`,
                            background: item.done ? accent : 'transparent',
                            color: '#111115',
                          }}
                        >
                          {item.done && <Check size={10} strokeWidth={3} />}
                        </button>
                        <span
                          className={`todo-text${item.done ? ' is-done' : ''}`}
                          onClick={() => toggleTodo(item.id)}
                          title={item.text}
                        >
                          {item.text}
                        </span>
                        <button
                          type="button"
                          className="todo-del"
                          aria-label="Delete task"
                          onClick={() => deleteTodo(item.id)}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </>
            )
          }
        </DraggableCard>
      )}

      {wcfg?.datetime?.enabled && (() => {
        const dtColor = wcfg.datetime.textColor || accent
        const scale = Math.max(0.6, Math.min(2, wcfg.datetime.scale ?? 1))
        return (
        <DraggableCard
          kind="datetime"
          x={wcfg.datetime.x}
          y={wcfg.datetime.y}
          width={Math.round(460 * scale)}
          height={Math.round(175 * scale)}
          minW={260}
          minH={100}
          radius={14}
          hideHeader={true}
          hideResize={true}
          transparent={true}
          fontFamily={activeFont.family}
          isGlass={false}
          isLight={false}
          glassLevel={0}
          surfaceBg="transparent"
          surfaceBorder="none"
          surfaceText={dtColor}
          backdropWallpaper={null}
          title="Date & Time"
          icon={null}
          onMoveEnd={handleMoveEnd}
          onResizeEnd={handleResizeEnd}
          onHoverChange={handleHoverChange}
        >
          {({ dragProps }) => {
            const dayStr = now.toLocaleDateString('en-US', { weekday: 'long' }).toUpperCase()
            const dateStr = now
              .toLocaleDateString('en-US', {
                day: 'numeric',
                month: 'long',
                year: 'numeric',
              })
              .toUpperCase()
            const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
            return (
              <div className="w-datetime-wrap" style={{ color: dtColor }} {...dragProps}>
                <div className="w-datetime-day" style={{ fontSize: Math.round(48 * scale) }}>
                  {dayStr}
                </div>
                <div className="w-datetime-date" style={{ fontSize: Math.round(20 * scale) }}>
                  {dateStr}
                </div>
                <div className="w-datetime-time" style={{ fontSize: Math.round(15 * scale) }}>
                  - {timeStr} -
                </div>
              </div>
            )
          }}
        </DraggableCard>
        )
      })()}

      {wcfg?.focus?.enabled && (() => {
        const total = focusMins * 60
        const frac = total > 0 ? timerSec / total : 1
        const r = 24
        const circ = 2 * Math.PI * r
        const angle = -Math.PI / 2 + frac * Math.PI * 2
        const tipX = 29 + r * Math.cos(angle)
        const tipY = 29 + r * Math.sin(angle)
        const mm = String(Math.floor(timerSec / 60)).padStart(2, '0')
        const ss = String(timerSec % 60).padStart(2, '0')
        return (
          <DraggableCard
            kind="focus"
            x={wcfg.focus.x}
            y={wcfg.focus.y}
            width={wcfg.focus.w || 248}
            height={wcfg.focus.h || 116}
            minW={220}
            minH={108}
            radius={radius}
            fontFamily={activeFont.family}
            isGlass={isGlass}
            isLight={isLight}
            glassLevel={glassLevel}
            surfaceBg={activeSurface.bg}
            surfaceBorder={activeSurface.border}
            surfaceText={activeSurface.text}
            backdropWallpaper={backdropWallpaper}
            title="Focus"
            icon={<Timer size={13} color={accent} />}
            onMoveEnd={handleMoveEnd}
            onResizeEnd={handleResizeEnd}
            onHoverChange={handleHoverChange}
          >
            <div className="w-focus-body">
              <div className="w-focus-ring">
                <svg width="58" height="58" viewBox="0 0 58 58">
                  <circle
                    cx="29"
                    cy="29"
                    r={r}
                    fill="none"
                    stroke={isLight ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.14)'}
                    strokeWidth="3.5"
                  />
                  <circle
                    cx="29"
                    cy="29"
                    r={r}
                    fill="none"
                    stroke={accent}
                    strokeWidth="3.5"
                    strokeDasharray={circ}
                    strokeDashoffset={circ * (1 - frac)}
                    strokeLinecap="round"
                    transform="rotate(-90 29 29)"
                  />
                  <circle cx={tipX} cy={tipY} r="2.6" fill={accent} />
                </svg>
                <span className="w-focus-time">{mm}:{ss}</span>
              </div>
              <div className="w-focus-right">
                <span className="w-focus-sub">{focusMins} + 5 min</span>
                <div className="w-focus-btns">
                  <button
                    type="button"
                    className="w-focus-play"
                    style={{ background: accent }}
                    onClick={() => setTimerRunning((v) => !v)}
                    title={timerRunning ? 'Pause' : 'Start Focus'}
                  >
                    {timerRunning ? <Pause size={12} fill="currentColor" /> : <Play size={12} fill="currentColor" />}
                  </button>
                  <button
                    type="button"
                    className="w-focus-step"
                    onClick={() => {
                      const next = Math.max(5, Math.min(90, focusMins - 5))
                      setFocusMins(next)
                      if (!timerRunning) setTimerSec(next * 60)
                    }}
                    title="Subtract 5 min"
                  >
                    <Minus size={11} />
                  </button>
                  <button
                    type="button"
                    className="w-focus-step"
                    onClick={() => {
                      const next = Math.max(5, Math.min(90, focusMins + 5))
                      setFocusMins(next)
                      if (!timerRunning) setTimerSec(next * 60)
                    }}
                    title="Add 5 min"
                  >
                    <Plus size={11} />
                  </button>
                  <button
                    type="button"
                    className="w-focus-step"
                    onClick={() => {
                      setTimerRunning(false)
                      setTimerSec(focusMins * 60)
                    }}
                    title="Reset"
                  >
                    <RotateCcw size={11} />
                  </button>
                  <button
                    type="button"
                    className="w-focus-step"
                    onClick={() => api?.openFocus?.(focusMins, timerSec > 0 ? timerSec : focusMins * 60)}
                    title="Open Focus mode"
                  >
                    <Maximize2 size={10} />
                  </button>
                </div>
              </div>
            </div>
          </DraggableCard>
        )
      })()}

      {wcfg?.taskmanager?.enabled && (
        <DraggableCard
          kind="taskmanager"
          x={wcfg.taskmanager.x}
          y={wcfg.taskmanager.y}
          width={wcfg.taskmanager.w || 256}
          height={wcfg.taskmanager.h || 122}
          minW={220}
          minH={116}
          radius={radius}
          fontFamily={activeFont.family}
          isGlass={isGlass}
          isLight={isLight}
          glassLevel={glassLevel}
          surfaceBg={activeSurface.bg}
          surfaceBorder={activeSurface.border}
          surfaceText={activeSurface.text}
          backdropWallpaper={backdropWallpaper}
          title={`Task Manager (${runningApps.length})`}
          icon={<Activity size={13} color={accent} />}
          onMoveEnd={handleMoveEnd}
          onResizeEnd={handleResizeEnd}
          onHoverChange={handleHoverChange}
        >
          {({ h: curH }) => {
            const showApps = curH >= 150
            const spark = (data: number[], color: string) => {
              const w = 110
              const h = 14
              const pts = data.map((v, i) => {
                const px = (i / Math.max(1, data.length - 1)) * (w - 4) + 2
                const py = h - 2 - (Math.min(100, Math.max(0, v)) / 100) * (h - 4)
                return `${px.toFixed(1)},${py.toFixed(1)}`
              })
              const last = pts[pts.length - 1].split(',')
              return (
                <svg width={w} height={h} style={{ flex: 1 }}>
                  <polyline points={pts.join(' ')} fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                  <circle cx={last[0]} cy={last[1]} r="2.2" fill={color} />
                </svg>
              )
            }
            return (
              <>
                <div className="w-tm-stats">
                  <div className="w-tm-row">
                    <span className="w-tm-lbl">CPU</span>
                    {spark(cpuHist, accent)}
                    <span className="w-tm-val">{cpuHist[cpuHist.length - 1]}%</span>
                  </div>
                  <div className="w-tm-row">
                    <span className="w-tm-lbl">RAM</span>
                    {spark(ramHist, '#f59e0b')}
                    <span className="w-tm-val">{ramHist[ramHist.length - 1]}%</span>
                  </div>
                  {memInfo.totalGb > 0 && (
                    <div className="w-tm-sub">
                      Memory: {memInfo.usedGb} / {memInfo.totalGb} GB
                    </div>
                  )}
                </div>
                {showApps && (
                  <div className="w-tm-apps">
                    {runningApps.length === 0 ? (
                      <div className="todo-empty">No open apps</div>
                    ) : (
                      runningApps.map((app) => {
                        const appLabel = app.title || app.name || app.exe.replace(/\.exe$/i, '')
                        const exeName = (app.exe || '').split(/[\\/]/).pop()?.toLowerCase() ?? ''
                        const mb = appMem[exeName]
                        const memText =
                          typeof mb === 'number' && mb > 0
                            ? (mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb} MB`)
                            : ''
                        const iconSrc = app.icon
                          ? (app.icon.startsWith('data:') || app.icon.startsWith('file:') ? app.icon : `data:image/png;base64,${app.icon}`)
                          : ''
                        return (
                        <button
                          key={`${app.hwnd}-${app.exe}`}
                          type="button"
                          className="w-tm-app-row"
                          onClick={() => api?.focusWindow?.(app.hwnd)}
                          title={`Focus ${appLabel}`}
                        >
                          {iconSrc && (
                            <img
                              src={iconSrc}
                              alt=""
                              className="w-tm-app-ico"
                            />
                          )}
                          <span className="w-tm-app-name">{appLabel}</span>
                          {memText && (
                            <span style={{ fontSize: 10.5, opacity: 0.72, fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>
                              {memText}
                            </span>
                          )}
                        </button>
                        )
                      })
                    )}
                  </div>
                )}
              </>
            )
          }}
        </DraggableCard>
      )}

      {wcfg?.screentime?.enabled && (
        <DraggableCard
          kind="screentime"
          x={wcfg.screentime.x}
          y={wcfg.screentime.y}
          width={wcfg.screentime.w || 256}
          height={wcfg.screentime.h || 122}
          minW={220}
          minH={116}
          radius={radius}
          fontFamily={activeFont.family}
          isGlass={isGlass}
          isLight={isLight}
          glassLevel={glassLevel}
          surfaceBg={activeSurface.bg}
          surfaceBorder={activeSurface.border}
          surfaceText={activeSurface.text}
          backdropWallpaper={backdropWallpaper}
          title="Screen Timer"
          icon={<Clock size={13} color={accent} />}
          onMoveEnd={handleMoveEnd}
          onResizeEnd={handleResizeEnd}
          onHoverChange={handleHoverChange}
        >
          {({ h: curH }) => {
            const showApps = curH >= 155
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
            const days = stData?.days ?? []
            const activeDay = days[stDayIdx] ?? days[days.length - 1]
            const isWeek = stRange === '7days'
            const totalSec = isWeek ? (stData?.weekTotalFgSec ?? 0) : (activeDay?.totalFgSec ?? 0)
            const dateLabel = isWeek
              ? 'Last 7 days'
              : (activeDay?.dayLabel ?? 'Today')
            const apps = isWeek ? (stData?.weekApps ?? []) : (activeDay?.apps ?? [])
            const maxDaySec = Math.max(1, ...days.map((d) => d.totalFgSec))
            return (
              <>
                <div className="w-st-top">
                  <div className="w-st-total">{fmtDur(totalSec)}</div>
                  <div className="w-st-date">{dateLabel}</div>
                </div>
                <div className="w-st-bars">
                  {(days.length > 0
                    ? days
                    : Array.from({ length: 7 }, (_, i) => ({
                        date: String(i),
                        dayLabel: ['M', 'T', 'W', 'T', 'F', 'S', 'S'][i],
                        fullDateLabel: '',
                        totalFgSec: 0,
                        apps: [],
                      }))
                  ).map((d, idx) => {
                    const pct = d.totalFgSec > 0 ? Math.max(18, Math.round((d.totalFgSec / maxDaySec) * 100)) : 12
                    const active = isWeek || idx === stDayIdx
                    return (
                      <button
                        key={d.date}
                        type="button"
                        className="w-st-bar-col"
                        onClick={() => {
                          setStRange('today')
                          setStDayIdx(idx)
                        }}
                        title={`${d.dayLabel}: ${fmtDur(d.totalFgSec)}`}
                      >
                        <div className="w-st-bar-track">
                          <div
                            className="w-st-bar-fill"
                            style={{
                              height: `${pct}%`,
                              background: active ? accent : (isLight ? 'rgba(0,0,0,0.16)' : 'rgba(255,255,255,0.22)'),
                            }}
                          />
                        </div>
                        <span className="w-st-bar-lbl">{d.dayLabel.slice(0, 1)}</span>
                      </button>
                    )
                  })}
                </div>
                {showApps && (
                  <>
                    <div className="w-st-pills">
                      <button
                        type="button"
                        className={`w-st-pill${!isWeek ? ' is-active' : ''}`}
                        style={!isWeek ? { background: accent } : undefined}
                        onClick={() => setStRange('today')}
                      >
                        Today
                      </button>
                      <button
                        type="button"
                        className={`w-st-pill${isWeek ? ' is-active' : ''}`}
                        style={isWeek ? { background: accent } : undefined}
                        onClick={() => setStRange('7days')}
                      >
                        7 days
                      </button>
                    </div>
                    <div className="w-st-apps">
                      {apps.length === 0 ? (
                        <div className="todo-empty">No app activity yet</div>
                      ) : (
                        apps.slice(0, 12).map((app) => {
                          const iconSrc = app.icon
                            ? (app.icon.startsWith('data:') || app.icon.startsWith('file:') ? app.icon : `data:image/png;base64,${app.icon}`)
                            : ''
                          return (
                          <div key={app.key} className="w-st-app-row">
                            {iconSrc && (
                              <img
                                src={iconSrc}
                                alt=""
                                className="w-tm-app-ico"
                              />
                            )}
                            <span className="w-tm-app-name">{app.name}</span>
                            <span style={{ fontSize: 10.5, opacity: 0.72, fontVariantNumeric: 'tabular-nums' }}>
                              {fmtDur(app.fgSec || app.bgSec)}
                            </span>
                          </div>
                          )
                        })
                      )}
                    </div>
                  </>
                )}
              </>
            )
          }}
        </DraggableCard>
      )}
    </div>
  )
}
