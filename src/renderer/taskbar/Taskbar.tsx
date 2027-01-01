import React, { useEffect, useState, useCallback, useRef, useMemo } from 'react'
import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter/700.css'
import { motion, AnimatePresence, useMotionValue, useSpring, useTransform, type MotionStyle, type MotionValue } from 'framer-motion'
import { Wifi, WifiOff, EthernetPort, Volume2, VolumeX, Battery, BatteryCharging, Bell } from 'lucide-react'
import { AppIcon } from './AppIcon'
import { useAppConfig } from '../shared/useConfig'
import { FONT_OPTIONS, SURFACE_OPTIONS } from '../../shared/configSchema'
import { useGlassSurface, GlassSurfaceSvg, useBackdropWallpaper, GlassBackdropLayer } from '../shared/GlassSurface'
import GradualBlur from '../shared/GradualBlur'

export interface AppInfo {
  pid: number
  hwnd: number
  title: string
  exe: string
  icon: string        // base64 PNG from Win32
  aumid?: string      // Windows AppUserModelID (separates PWAs & browser profiles)
  appId?: string      // Launchpad AppID for launching when not running
  displayName?: string // friendly name (from pinnedAppMeta)
  isPinned?: boolean  // merged in renderer
  pinKey?: string     // exact key stored in pinnedApps / pinnedAppMeta
}

interface PinnedMeta {
  name: string
  appId: string
  icon: string
}

export const Taskbar: React.FC = () => {
  const { config } = useAppConfig()
  const activeFont = FONT_OPTIONS.find(f => f.id === config.appearance.fontId) ?? FONT_OPTIONS[0]
  const activeSurface = SURFACE_OPTIONS.find(s => s.id === config.appearance.surface) ?? SURFACE_OPTIONS[0]
  const taskbarMode = config.taskbar.mode
  const showDockedEffect = config.taskbar.showDockedEffect
  const autohide = config.taskbar.autohide
  const isDocked = taskbarMode === 'docked'
  const isBlurred = taskbarMode === 'blurred'
  const isLight = !isBlurred && config.appearance.surface === 'white'
  const isGlass = !isBlurred && config.appearance.surface === 'glass'
  const dockMouseX = useMotionValue(Infinity)
  const taskbarRadius = Math.max(10, config.appearance.cornerRadius + 4)
  const glassLevel = Math.max(0, Math.min(100, config.appearance.glassLevel ?? 100))
  const isHighGlass = glassLevel >= 75
  const glassFactor = glassLevel / 100
  const liquidGlass = useGlassSurface({
    enabled: !isDocked && !isBlurred && isGlass,
    borderRadius: taskbarRadius,
    animating: false,
    refraction: glassLevel >= 50,
    tintColor: '255 255 255',
    backgroundOpacity: isHighGlass ? 0.03 : 0.08 + (1 - glassFactor) * 0.14,
    displace: isHighGlass ? 0.35 : Math.max(1.5, Number((8 * glassFactor).toFixed(1))),
    saturation: isHighGlass ? 1.45 : 1.25 + 0.6 * glassFactor,
    distortionScale: isHighGlass ? 60 : Math.round(68 * glassFactor),
    redOffset: 0,
    greenOffset: 0,
    blueOffset: 0,
    bezelWidth: isHighGlass ? 20 : Math.max(10, Math.round(28 * (0.4 + 0.6 * glassFactor))),
    resizeDebounceMs: 600,
    resizeThresholdW: 400,
    stretchToleranceW: 450,
  })

  // Keep main-process auto-hide hitbox synced with actual rendered pill width & backdrop offset
  const pillMeasureRef = useRef<HTMLDivElement>(null)
  const backdropImgRef = useRef<HTMLImageElement>(null)
  const [pillOffset, setPillOffset] = useState({ x: 0, y: 0 })
  const backdropWallpaper = useBackdropWallpaper(isGlass)
  const backdropWallpaperRef = useRef(backdropWallpaper)
  backdropWallpaperRef.current = backdropWallpaper
  const syncBackdropImg = useCallback(() => {
    const el = pillMeasureRef.current
    const img = backdropImgRef.current
    const wp = backdropWallpaperRef.current
    if (!el || !img || !wp) return
    const r = el.getBoundingClientRect()
    img.style.transform = `translate3d(${-(wp.winX + r.left)}px, ${-(wp.winY + r.top)}px, 0)`
  }, [])
  useEffect(() => {
    syncBackdropImg()
  }, [backdropWallpaper, syncBackdropImg])
  const setPillRef = useCallback((node: HTMLDivElement | null) => {
    ;(pillMeasureRef as React.MutableRefObject<HTMLDivElement | null>).current = node
    if (!isDocked && !isBlurred) {
      ;(liquidGlass.ref as React.MutableRefObject<HTMLDivElement | null>).current = node
    }
  }, [isDocked, isBlurred, liquidGlass.ref])
  useEffect(() => {
    const el = pillMeasureRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    let lastW = 0
    let timer: ReturnType<typeof setTimeout> | null = null
    const initialRect = el.getBoundingClientRect()
    setPillOffset((prev) =>
      Math.abs(prev.x - initialRect.left) < 1 && Math.abs(prev.y - initialRect.top) < 1
        ? prev
        : { x: initialRect.left, y: initialRect.top },
    )
    const reportWidth = () => {
      const w = Math.ceil(el.getBoundingClientRect().width)
      if (w > 0 && Math.abs(w - lastW) >= 16) {
        lastW = w
        ;(window as any).electronAPI?.reportPillWidth?.(w)
      }
    }
    reportWidth()
    const ro = new ResizeObserver(() => {
      syncBackdropImg()
      if (timer) clearTimeout(timer)
      timer = setTimeout(reportWidth, 100)
    })
    ro.observe(el)
    return () => {
      if (timer) clearTimeout(timer)
      ro.disconnect()
    }
  }, [isDocked, isBlurred])

  const [runningApps, setRunningApps] = useState<AppInfo[]>([])
  const [pinnedExes, setPinnedExes] = useState<string[]>([])
  const [pinnedMeta, setPinnedMeta] = useState<Record<string, PinnedMeta>>({})
  const [binIcon, setBinIcon] = useState('')
  const [visible, setVisible] = useState(false)
  const [time, setTime] = useState('')
  const [dateStr, setDateStr] = useState('')
  const [wifiConnected, setWifiConnected] = useState(true)
  const [ethernetConnected, setEthernetConnected] = useState(false)
  const [volLevel, setVolLevel] = useState(75)
  const [batInfo, setBatInfo] = useState<{ percentage: number; isCharging: boolean }>({ percentage: 100, isCharging: false })
  const api = (window as any).electronAPI

  useEffect(() => {
    if (!autohide) setVisible(true)
  }, [autohide])

  // ── Clock & Date ──────────────────────────────────────────────────────
  useEffect(() => {
    const update = () => {
      const now = new Date()
      setTime(now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }))
      const dd = String(now.getDate()).padStart(2, '0')
      const mm = String(now.getMonth() + 1).padStart(2, '0')
      const yyyy = now.getFullYear()
      setDateStr(`${dd}-${mm}-${yyyy}`)
    }
    update()
    const id = setInterval(update, 1000)
    return () => clearInterval(id)
  }, [])

  // ── Refresh tray status icons on mount & when taskbar becomes visible ─
  useEffect(() => {
    if (!api) return
    const refreshStatus = () => {
      Promise.all([
        api.getWifiStatus?.(),
        api.getVolume?.(),
        api.getBattery?.()
      ]).then(([w, v, b]) => {
        if (w != null) {
          setWifiConnected(!!w.connected)
          setEthernetConnected(!!w.ethernetConnected)
        }
        if (v != null) setVolLevel(Number(v))
        if (b != null) setBatInfo({ percentage: Number(b.percentage ?? 100), isCharging: !!b.isCharging })
      }).catch(() => {})
    }
    refreshStatus()
    if (!visible) return
    const id = setInterval(refreshStatus, 5000)
    return () => clearInterval(id)
  }, [visible, api])

  // ── Load pinned list, metadata & Recycle Bin icon ──────────────────────
  useEffect(() => {
    api?.getPinned?.().then((p: string[]) => setPinnedExes(p ?? []))
    api?.getPinnedMeta?.().then((m: Record<string, PinnedMeta>) => setPinnedMeta(m ?? {}))
    api?.getRecycleBinIcon?.().then((b64: string) => { if (b64) setBinIcon(b64) })
  }, [api])

  // Refresh empty/full Recycle Bin icon whenever taskbar becomes visible & every 5s while visible
  useEffect(() => {
    if (!visible) return
    const refresh = () => {
      api?.getRecycleBinIcon?.().then((b64: string) => { if (b64) setBinIcon(b64) })
    }
    refresh()
    const id = setInterval(refresh, 5000)
    return () => clearInterval(id)
  }, [visible, api])

  // ── Merge helper (stable ref-based) ──────────────────────────────────
  const mergeApps = useCallback((raw: AppInfo[], pinned: string[], meta: Record<string, PinnedMeta>) => {
    const seen = new Map<string, AppInfo>()
    const matchedPinned = new Set<string>()

    const isProfileAumid = (a: AppInfo) => {
      const al = (a.aumid || '').toLowerCase()
      return !al.includes('_crx_') && (al.includes('profile') || al.includes('user_data') || al.includes('userdata'))
    }
    const ordered = [...raw].sort((a, b) => {
      const pa = isProfileAumid(a) ? 1 : 0
      const pb = isProfileAumid(b) ? 1 : 0
      if (pa !== pb) return pa - pb
      return (a.aumid || '').localeCompare(b.aumid || '')
    })

    for (const app of ordered) {
      const base = exeBase(app.exe)
      const aumidLow = (app.aumid || '').toLowerCase()
      const isSharedBrowser = /^(chrome|chrome_proxy|msedge|msedge_proxy|brave|brave_proxy|firefox|opera|vivaldi|arc|chromium|zen)$/.test(base)
      const isPwa = isSharedBrowser && aumidLow.includes('_crx_')
      const isSeparatePwaOrProfile =
        isSharedBrowser &&
        !!aumidLow &&
        (isPwa || aumidLow.includes('profile') || aumidLow.includes('user_data') || aumidLow.includes('userdata'))

      let key = isSeparatePwaOrProfile
        ? `aumid:${aumidLow}`
        : (base || `hwnd_${app.hwnd}`)

      // If this is a browser profile window (not a PWA) and the browser's base key is pinned
      // and not yet claimed by a primary window, let the first profile occupy the pinned slot
      // so we don't show an extra duplicate closed Chrome icon.
      if (isSeparatePwaOrProfile && !isPwa && pinned.includes(base) && !matchedPinned.has(base)) {
        key = base
      }

      // Match ONLY a running PWA/shortcut window (_crx_) to its pinned Launchpad shortcut by app name.
      // Never match browser profile windows (e.g. Chrome.UserData.Profile3) to "Google Chrome",
      // otherwise all profiles collapse back into the single pinned Chrome icon.
      if (isPwa && !pinned.includes(key)) {
        const tLow = (app.title || '').toLowerCase()
        const found = pinned.find(pk => {
          const m = meta[pk]
          if (!m?.name) return false
          const mLow = m.name.toLowerCase()
          return mLow !== base && (tLow === mLow || tLow.startsWith(mLow + ' ') || tLow.startsWith(mLow + '-') || tLow.includes(' - ' + mLow) || tLow.includes(' ' + mLow))
        })
        if (found) key = found
      }

      // Only match running UWP container windows (ApplicationFrameHost) by title to a pinned app name,
      // so browser tabs containing e.g. "Netflix" never swallow the pinned Netflix icon.
      if (!pinned.includes(key) && key === 'applicationframehost') {
        const tLow = (app.title || '').toLowerCase()
        const found = pinned.find(pk => {
          const m = meta[pk]
          return m?.name && tLow.includes(m.name.toLowerCase())
        })
        if (found) key = found
      }
      if (pinned.includes(key)) matchedPinned.add(key)
      if (!seen.has(key)) {
        seen.set(key, {
          ...app,
          icon: app.icon || meta[key]?.icon || '',
          appId: meta[key]?.appId,
          displayName: meta[key]?.name,
          isPinned: pinned.includes(key),
          pinKey: key,
        })
      }
    }
    for (const exeKey of pinned) {
      if (!seen.has(exeKey) && !matchedPinned.has(exeKey)) {
        const m = meta[exeKey]
        seen.set(exeKey, {
          pid: 0,
          hwnd: 0,
          title: m?.name || exeKey,
          exe: exeKey,
          icon: m?.icon || '',
          appId: m?.appId,
          displayName: m?.name,
          isPinned: true,
          pinKey: exeKey,
        })
      }
    }
    return [...seen.values()].sort((a, b) => {
      if (a.isPinned && !b.isPinned) return -1
      if (!a.isPinned && b.isPinned) return 1
      const nameA = (meta[a.pinKey || '']?.name || exeBase(a.exe) || a.title).toLowerCase()
      const nameB = (meta[b.pinKey || '']?.name || exeBase(b.exe) || b.title).toLowerCase()
      return nameA.localeCompare(nameB)
    })
  }, [])

  // Keep refs so push handler always sees current pinnedExes & pinnedMeta
  const pinnedExesRef = useRef<string[]>(pinnedExes)
  const pinnedMetaRef = useRef<Record<string, PinnedMeta>>(pinnedMeta)
  useEffect(() => { pinnedExesRef.current = pinnedExes }, [pinnedExes])
  useEffect(() => { pinnedMetaRef.current = pinnedMeta }, [pinnedMeta])

  // Initial fetch
  useEffect(() => {
    if (!api?.getApps) return
    api.getApps().then((apps: AppInfo[]) => {
      if (Array.isArray(apps) && apps.length > 0) setRunningApps(apps)
    })
  }, [api])

  // Register push handlers ONCE — refs keep them current
  useEffect(() => {
    if (!api) return
    api.onAppsUpdate?.((apps: AppInfo[]) => {
      setRunningApps(apps)
    })
    api.onPinnedUpdate?.((data: { keys: string[]; meta: Record<string, PinnedMeta> }) => {
      dockMouseX.set(Infinity)
      if (Array.isArray(data?.keys)) setPinnedExes(data.keys)
      if (data?.meta) setPinnedMeta(data.meta)
    })
    api.onVisibilityChange?.((v: boolean) => {
      setVisible(v)
      if (!v) dockMouseX.set(Infinity)
    })
    api.getVisibility?.().then((v: boolean) => {
      if (v) setVisible(true)
    }).catch(() => {})
    const offCursorOutside = api.onCursorOutside?.(() => {
      dockMouseX.set(Infinity)
    })
    return () => {
      offCursorOutside?.()
    }
  }, [api, dockMouseX])

  // ── Pin / Unpin ────────────────────────────────────────────────────────
  const handlePin = useCallback(async (exe: string) => {
    const key = exeBase(exe)
    dockMouseX.set(Infinity)
    await api?.pinApp?.(key)
    setPinnedExes(prev => [...new Set([...prev, key])])
  }, [api, dockMouseX])

  const handleUnpin = useCallback(async (keyOrExe: string) => {
    const key = keyOrExe.includes('\\') || keyOrExe.includes('/') ? exeBase(keyOrExe) : keyOrExe.toLowerCase()
    dockMouseX.set(Infinity)
    await api?.unpinApp?.(key)
    setPinnedExes(prev => prev.filter(p => p !== key))
  }, [api, dockMouseX])

  // ── Launch / focus ─────────────────────────────────────────────────────
  const handleLaunch = useCallback((app: AppInfo) => {
    if (app.hwnd > 0) api?.launchApp?.(app.hwnd)
    else if (app.appId) api?.launchInstalledApp?.(app.appId)
  }, [api])

  // Merge running + pinned for display
  const displayApps = useMemo(
    () => mergeApps(runningApps, pinnedExes, pinnedMeta),
    [runningApps, pinnedExes, pinnedMeta, mergeApps]
  )
  const displayOrderSig = useMemo(
    () => displayApps.map(a => `${a.pinKey || exeBase(a.exe) || a.hwnd}:${a.isPinned ? 'p' : 'r'}`).join('|'),
    [displayApps]
  )
  const prevOrderSigRef = useRef(displayOrderSig)
  useEffect(() => {
    if (prevOrderSigRef.current !== displayOrderSig) {
      prevOrderSigRef.current = displayOrderSig
      dockMouseX.set(Infinity)
    }
  }, [displayOrderSig, dockMouseX])
  const isRunning = (app: AppInfo) => app.pid > 0

  return (
    <div
      className={`taskbar-wrapper mode-${taskbarMode}`}
      style={{ paddingBottom: isDocked ? 0 : isBlurred ? 6 : isGlass ? 24 : 10 }}
      onMouseLeave={() => dockMouseX.set(Infinity)}
    >
      {isBlurred && visible && (
        <GradualBlur
          position="bottom"
          height="88px"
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
      <motion.div
        style={{ position: 'relative', zIndex: 2 }}
        initial={false}
        animate={isDocked
          ? (visible ? { opacity: 1, y: 0 } : { opacity: 0, y: 58 })
          : isGlass
            ? (visible ? { opacity: 1 } : { opacity: 0 })
            : (visible ? { opacity: 1, y: 0 } : { opacity: 0, y: 18 })
        }
        transition={isDocked
          ? (visible
            ? { type: 'spring', stiffness: 420, damping: 34, mass: 0.72 }
            : { duration: 0.18, ease: [0.4, 0, 1, 1] })
          : { duration: 0.18, ease: [0.22, 1, 0.36, 1] }
        }
      >
        {isDocked && (
          <DockedWaveBackdrop
            mouseX={dockMouseX}
            enabled={showDockedEffect}
            isGlass={isGlass}
            glassLevel={glassLevel}
            height={52}
            ear={10}
            radius={Math.min(config.appearance.cornerRadius, 18)}
            fill={activeSurface.bg}
            stroke={isLight ? 'rgba(0,0,0,0.14)' : 'rgba(255,255,255,0.16)'}
          />
        )}
        <div
          ref={setPillRef}
          className={`taskbar-pill${isLight ? ' theme-light' : ''}`}
          onMouseMove={(e) => {
            if (!isBlurred && showDockedEffect) dockMouseX.set(e.clientX)
          }}
          onMouseLeave={() => dockMouseX.set(Infinity)}
          style={{
            position: 'relative',
            zIndex: 1,
            padding: isDocked ? '8px 24px' : '8px 14px',
            background: isDocked || isBlurred || isGlass ? 'transparent' : activeSurface.bg,
            border: isDocked || isBlurred ? 'none' : (isGlass ? '1px solid rgba(255, 255, 255, 0.34)' : activeSurface.border),
            color: isBlurred ? '#ffffff' : activeSurface.text,
            borderRadius: isDocked || isBlurred ? 0 : taskbarRadius,
            fontFamily: activeFont.family,
            ...(isDocked || isBlurred || isGlass ? {
              backdropFilter: 'none',
              WebkitBackdropFilter: 'none',
              boxShadow: !isDocked && !isBlurred && isGlass
                ? '0 4px 10px rgba(0, 0, 0, 0.16)'
                : 'none',
            } : {}),
            ...({
              '--glass-bg': isDocked || isBlurred ? 'transparent' : (isGlass ? 'rgb(0 0 0 / 0.26)' : activeSurface.bg),
              '--glass-border': isLight ? 'rgba(0,0,0,0.12)' : isGlass ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.12)',
              '--indicator': isLight ? 'rgba(0,0,0,0.75)' : 'rgba(255,255,255,0.9)',
            } as React.CSSProperties),
          } as React.CSSProperties}
        >
          {!isDocked && !isBlurred && <GlassSurfaceSvg data={liquidGlass.svgData} />}
          {!isDocked && !isBlurred && isGlass && (
            <GlassBackdropLayer
              wallpaper={backdropWallpaper}
              imgRef={backdropImgRef}
              offsetX={pillOffset.x}
              offsetY={pillOffset.y}
              backdropFilter={liquidGlass.backdropFilter}
              backgroundColor={liquidGlass.backgroundColor}
              boxShadow={[
                'inset 0 1px 0 0 rgba(255, 255, 255, 0.52)',
                'inset 0 -1px 0 0 rgba(255, 255, 255, 0.24)',
                'inset 0 0 10px 1px rgba(255, 255, 255, 0.09)',
              ].join(', ')}
            />
          )}
        {/* App Launcher (2x2 grid icon) */}
        <DockStaticIcon
          mouseX={dockMouseX}
          enabled={!isBlurred && showDockedEffect}
          title="Applications"
          isLight={isLight}
          onClick={() => api?.toggleLaunchpad?.()}
        >
          <svg width="26" height="26" style={{ flexShrink: 0 }} viewBox="0 0 100 100" fill="none">
            {/* Top-left blue */}
            <rect x="6" y="6" width="40" height="40" rx="11" fill="#0B5ED7" />
            <rect x="9" y="6" width="37" height="37" rx="10" fill="#0D8BFF" />
            {/* Top-right blue */}
            <rect x="54" y="6" width="40" height="40" rx="11" fill="#0B5ED7" />
            <rect x="57" y="6" width="37" height="37" rx="10" fill="#0D8BFF" />
            {/* Bottom-left blue */}
            <rect x="6" y="54" width="40" height="40" rx="11" fill="#0B5ED7" />
            <rect x="9" y="54" width="37" height="37" rx="10" fill="#0D8BFF" />
            {/* Bottom-right light gray */}
            <rect x="54" y="54" width="40" height="40" rx="11" fill="#CBD5E1" />
            <rect x="57" y="54" width="37" height="37" rx="10" fill="#E2E8F0" />
          </svg>
        </DockStaticIcon>

        {/* Divider */}
        {displayApps.length > 0 && <div className="taskbar-divider" />}

        {/* Apps: pinned + running */}
        <AnimatePresence>
          {displayApps.map((app) => (
            <AppIcon
              key={`${app.pinKey || exeBase(app.exe) || app.hwnd}:${app.isPinned ? 'p' : 'r'}`}
              app={app}
              running={isRunning(app)}
              mouseX={dockMouseX}
              dockEffect={!isBlurred && showDockedEffect}
              isLight={isLight}
              onClick={() => handleLaunch(app)}
              onPin={() => handlePin(app.pinKey || app.exe)}
              onUnpin={() => handleUnpin(app.pinKey || app.exe)}
            />
          ))}
        </AnimatePresence>

        {/* Divider */}
        <div className="taskbar-divider" />

        {/* Recycle Bin */}
        <DockStaticIcon
          mouseX={dockMouseX}
          enabled={!isBlurred && showDockedEffect}
          title="Recycle Bin"
          isLight={isLight}
          onClick={() => api?.openRecycleBin?.()}
        >
          {binIcon ? (
            <img
              src={`data:image/png;base64,${binIcon}`}
              alt="Recycle Bin"
              draggable={false}
            />
          ) : (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={isLight ? 'rgba(17,17,21,0.75)' : 'rgba(255,255,255,0.75)'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="3 6 5 6 21 6" />
              <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
              <path d="M10 11v6" />
              <path d="M14 11v6" />
              <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
            </svg>
          )}
        </DockStaticIcon>

        {/* Wi-Fi + Speaker + Battery → Windows Quick Settings (Win + A) */}
        <button
          className="tray-status-btn"
          onClick={() => api?.openQuickSettings?.()}
          title="Quick Settings (Win + A)"
        >
          {wifiConnected
            ? <Wifi size={14} strokeWidth={2} />
            : ethernetConnected
              ? <EthernetPort size={14} strokeWidth={2} />
              : <WifiOff size={14} strokeWidth={2} className="tray-icon-warn" />}
          {volLevel <= 0 ? <VolumeX size={14} strokeWidth={2} /> : <Volume2 size={14} strokeWidth={2} />}
          <span className="tray-bat-wrap">
            {batInfo.isCharging
              ? <BatteryCharging size={15} strokeWidth={2} className="tray-icon-charging" />
              : <Battery size={15} strokeWidth={2} />}
            <span className="tray-bat-pct">{Math.round(batInfo.percentage)}%</span>
          </span>
        </button>

        {/* Date, Time & Notification Bell → Windows Notification Center (Win + N) */}
        <button
          className="tray-datetime-btn"
          onClick={() => api?.openNotificationCenter?.()}
          title="Notifications & Calendar (Win + N)"
        >
          <div className="tray-dt-stack">
            <span className="tray-time">{time}</span>
            <span className="tray-date">{dateStr}</span>
          </div>
          <Bell size={14} strokeWidth={2} className="tray-bell" />
        </button>
        </div>
      </motion.div>
    </div>
  )
}

const DockStaticIcon: React.FC<{
  mouseX: MotionValue<number>
  enabled: boolean
  title: string
  isLight: boolean
  onClick: () => void
  children: React.ReactNode
}> = ({ mouseX, enabled, title, isLight, onClick, children }) => {
  const ref = useRef<HTMLButtonElement>(null)
  const enabledRef = useRef(enabled)
  enabledRef.current = enabled
  const centerXRef = useRef<number>(0)
  const prevMvRef = useRef<number>(Infinity)

  useEffect(() => {
    return mouseX.on('change', (v) => {
      if (!Number.isFinite(v)) {
        setHovered(false)
        centerXRef.current = 0
      }
    })
  }, [mouseX])

  const distance = useTransform(mouseX, (val: number) => {
    const wasInf = !Number.isFinite(prevMvRef.current)
    prevMvRef.current = val
    if (!enabledRef.current || !Number.isFinite(val)) return 999
    if (wasInf || centerXRef.current === 0) {
      const b = ref.current?.getBoundingClientRect()
      if (b && b.width > 0) centerXRef.current = b.x + b.width / 2
    }
    return val - centerXRef.current
  })
  const sizeTransform = useTransform(distance, (d: number) => {
    const ad = Math.abs(d)
    if (ad >= 120) return 32
    const t = 0.5 * (1 + Math.cos((Math.PI * ad) / 120))
    return 32 + 14 * t
  })
  const size = useSpring(sizeTransform, { mass: 0.1, stiffness: 200, damping: 18 })
  const scaleTransform = useTransform(distance, (d: number) => {
    const ad = Math.abs(d)
    if (ad >= 120) return 1
    const t = 0.5 * (1 + Math.cos((Math.PI * ad) / 120))
    return 1 + 0.44 * t
  })
  const iconScale = useSpring(scaleTransform, { mass: 0.1, stiffness: 200, damping: 18 })
  const [hovered, setHovered] = useState(false)

  return (
    <div className="app-icon-wrapper" style={enabled ? { height: 36, justifyContent: 'flex-end' } : undefined}>
      <motion.button
        ref={ref}
        className="app-icon-btn"
        onClick={onClick}
        onMouseEnter={() => { if (enabled) setHovered(true) }}
        onMouseLeave={() => setHovered(false)}
        whileTap={{ scale: 0.94 }}
        title={enabled ? undefined : title}
        style={{
          cursor: 'default',
          position: 'relative',
          ...(enabled ? { width: size, height: size, transformOrigin: 'bottom center' } : {}),
        } as MotionStyle}
      >
        <AnimatePresence>
          {enabled && hovered && (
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
        <motion.span
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: 32,
            height: 32,
            flexShrink: 0,
            scale: enabled ? iconScale : 1,
            transformOrigin: 'bottom center',
          }}
        >
          {children}
        </motion.span>
      </motion.button>
    </div>
  )
}

const DockedWaveBackdrop: React.FC<{
  mouseX: MotionValue<number>
  enabled: boolean
  isGlass?: boolean
  glassLevel?: number
  height: number
  ear: number
  radius: number
  fill: string
  stroke: string
}> = ({ mouseX, enabled, isGlass = false, glassLevel = 100, height, ear, radius, fill, stroke }) => {
  const wrapRef = useRef<HTMLDivElement>(null)
  const pathRef = useRef<SVGPathElement>(null)
  const glowPathRef = useRef<SVGPathElement>(null)
  const [boxW, setBoxW] = useState(440)

  const ampTarget = useMotionValue(0)
  const cxTarget = useMotionValue(220)
  const ampSpring = useSpring(ampTarget, { mass: 0.12, stiffness: 210, damping: 18 })
  const cxSpring = useSpring(cxTarget, { mass: 0.1, stiffness: 260, damping: 22 })

  const bulgeMax = 12
  const svgH = height + bulgeMax
  const restTopL = ear + radius
  const restTopR = Math.max(restTopL + 2, boxW - ear - radius)
  const restPath = `M 0,${bulgeMax + height} Q ${ear},${bulgeMax + height} ${ear},${bulgeMax + height - ear} L ${ear},${bulgeMax + radius} Q ${ear},${bulgeMax} ${restTopL},${bulgeMax} L ${restTopR},${bulgeMax} Q ${boxW - ear},${bulgeMax} ${boxW - ear},${bulgeMax + radius} L ${boxW - ear},${bulgeMax + height - ear} Q ${boxW - ear},${bulgeMax + height} ${boxW},${bulgeMax + height} Z`

  const isHighGlass = glassLevel >= 75
  const glassFactor = Math.max(0, Math.min(1, glassLevel / 100))
  const dockedGlass = useGlassSurface({
    enabled: isGlass,
    borderRadius: radius,
    clipPath2d: restPath,
    edgeInsetX: ear,
    refraction: glassLevel >= 20,
    tintColor: '255 255 255',
    backgroundOpacity: isHighGlass ? 0.08 : 0.08 + (1 - glassFactor) * 0.14,
    displace: isHighGlass ? 8 : Math.max(1.5, Number((8 * glassFactor).toFixed(1))),
    saturation: isHighGlass ? 1.85 : 1.25 + 0.6 * glassFactor,
    distortionScale: isHighGlass ? 68 : Math.round(68 * glassFactor),
    redOffset: 0,
    greenOffset: 0,
    blueOffset: isHighGlass ? 8 : Number((8 * glassFactor).toFixed(1)),
    bezelWidth: isHighGlass ? 28 : Math.max(10, Math.round(28 * (0.4 + 0.6 * glassFactor))),
  })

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
    const w = boxW
    const y0 = bulgeMax
    const topL = ear + radius
    const topR = w - ear - radius

    const draw = () => {
      const p = pathRef.current
      if (!p) return
      const amp = ampSpring.get()
      const cx = cxSpring.get()

      if (amp < 0.15) {
        const dRest = `M 0,${y0 + height} Q ${ear},${y0 + height} ${ear},${y0 + height - ear} L ${ear},${y0 + radius} Q ${ear},${y0} ${topL},${y0} L ${topR},${y0} Q ${w - ear},${y0} ${w - ear},${y0 + radius} L ${w - ear},${y0 + height - ear} Q ${w - ear},${y0 + height} ${w},${y0 + height} Z`
        p.setAttribute('d', dRest)
        glowPathRef.current?.setAttribute('d', dRest)
        if (dockedGlass.ref.current) dockedGlass.ref.current.style.clipPath = `path('${dRest}')`
        return
      }

      const sigma = 46
      const waveY = (x: number) => {
        const dx = x - cx
        return y0 - amp * Math.exp(-(dx * dx) / (2 * sigma * sigma))
      }
      const yL = waveY(topL)
      const yR = waveY(topR)

      const parts: string[] = [
        `M 0,${y0 + height}`,
        `Q ${ear},${y0 + height} ${ear},${y0 + height - ear}`,
        `L ${ear},${yL + radius}`,
        `Q ${ear},${yL} ${topL},${yL}`,
      ]

      const segs = 40
      for (let i = 1; i <= segs; i++) {
        const x = topL + ((topR - topL) * i) / segs
        parts.push(`L ${x.toFixed(1)},${waveY(x).toFixed(2)}`)
      }

      parts.push(
        `Q ${w - ear},${yR} ${w - ear},${yR + radius}`,
        `L ${w - ear},${y0 + height - ear}`,
        `Q ${w - ear},${y0 + height} ${w},${y0 + height}`,
        'Z'
      )
      const dWave = parts.join(' ')
      p.setAttribute('d', dWave)
      glowPathRef.current?.setAttribute('d', dWave)
      if (dockedGlass.ref.current) dockedGlass.ref.current.style.clipPath = `path('${dWave}')`
    }

    draw()

    const unsubMouse = mouseX.on('change', (mx) => {
      if (!enabled || !wrapRef.current || !Number.isFinite(mx)) {
        ampTarget.set(0)
        return
      }
      const rect = wrapRef.current.getBoundingClientRect()
      const localX = mx - rect.left
      if (localX < 0 || localX > w) {
        ampTarget.set(0)
        return
      }
      cxTarget.set(Math.max(topL, Math.min(topR, localX)))
      ampTarget.set(bulgeMax)
    })

    const unsubAmp = ampSpring.on('change', draw)
    const unsubCx = cxSpring.on('change', draw)
    return () => {
      unsubMouse()
      unsubAmp()
      unsubCx()
    }
  }, [boxW, ear, enabled, height, radius, mouseX, ampSpring, cxSpring, ampTarget, cxTarget])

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
      {isGlass && (
        <div
          ref={dockedGlass.ref}
          style={{
            position: 'absolute',
            inset: 0,
            background: dockedGlass.backgroundColor,
            backdropFilter: dockedGlass.backdropFilter,
            WebkitBackdropFilter: dockedGlass.backdropFilter,
            clipPath: `path('${restPath}')`,
            pointerEvents: 'none',
          }}
        >
          <GlassSurfaceSvg data={dockedGlass.svgData} />
        </div>
      )}
      <svg width={boxW} height={svgH} viewBox={`0 0 ${boxW} ${svgH}`} style={{ position: 'relative', display: 'block' }}>
        <path
          ref={pathRef}
          fill={isGlass ? 'none' : fill}
          stroke={isGlass ? 'rgba(255, 255, 255, 0.38)' : stroke}
          strokeWidth={isGlass ? 1.5 : 1}
        />
        {isGlass && (
          <path
            ref={glowPathRef}
            fill="none"
            stroke="rgba(255, 255, 255, 0.12)"
            strokeWidth={5}
          />
        )}
      </svg>
    </div>
  )
}

function exeBase(exe: string): string {
  return (exe.split(/[\\\/]/).pop() ?? exe).replace(/\.exe$/i, '').toLowerCase()
}
