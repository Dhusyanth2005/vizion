import React, { useEffect, useState, useMemo, useRef } from 'react'
import { Pin, PinOff, ExternalLink, ChevronLeft, ChevronRight, X } from 'lucide-react'
import { useAppConfig } from '../shared/useConfig'
import { FONT_OPTIONS, SURFACE_OPTIONS } from '../../shared/configSchema'
import { useGlassSurface, GlassSurfaceSvg, useBackdropWallpaper, GlassBackdropLayer } from '../shared/GlassSurface'

export interface InstalledApp {
  name: string
  appId: string
  exe: string
  icon: string
}

interface CtxMenu {
  app: InstalledApp
  x: number
  y: number
}

const COLS = 7

const APP_CATEGORIES = [
  'All',
  'Social',
  'Productivity & Finance',
  'Utilities',
  'Entertainment',
  'Creativity',
  'Information & Reading',
  'Other',
] as const

type AppCategory = (typeof APP_CATEGORIES)[number]

function classifyApp(name: string): Exclude<AppCategory, 'All'> {
  const n = name.toLowerCase()
  if (/whatsapp|telegram|discord|slack|teams|zoom|skype|mail|outlook|thunderbird|signal|messenger|messages/.test(n)) return 'Social'
  if (/word|excel|powerpoint|onenote|notion|obsidian|code|studio|cursor|git|terminal|cmd|powershell|calc|calendar|clock|todo|task|linear|office|docs|sheets/.test(n)) return 'Productivity & Finance'
  if (/settings|control|explorer|files|finder|manager|docker|powertoys|winrar|7-zip|zip|snipping|screen|recorder|device|system|nvidia|amd|intel|bluetooth/.test(n)) return 'Utilities'
  if (/spotify|music|vlc|video|player|netflix|youtube|steam|epic|xbox|game|podcast|feishin|audio|media|tv/.test(n)) return 'Entertainment'
  if (/figma|photoshop|illustrator|blender|gimp|canva|paint|premiere|davinci|obs|camera|photo|draw|krita/.test(n)) return 'Creativity'
  if (/chrome|brave|edge|firefox|safari|browser|arc|reader|books|kindle|news|weather|maps|dictionary|wiki/.test(n)) return 'Information & Reading'
  return 'Other'
}

interface Props {
  apps: InstalledApp[]
  loading: boolean
  pinnedKeys: string[]
  onTogglePin: (app: InstalledApp) => void
  onClose: () => void
  onLaunchApp: (appId: string) => void
}

export const ApplicationsLaunchpad: React.FC<Props> = ({
  apps,
  loading,
  pinnedKeys,
  onTogglePin,
  onClose,
  onLaunchApp,
}) => {
  const { config } = useAppConfig()
  const activeSurface = SURFACE_OPTIONS.find(s => s.id === config.appearance.surface) ?? SURFACE_OPTIONS[0]
  const activeFont = FONT_OPTIONS.find(f => f.id === config.appearance.fontId) ?? FONT_OPTIONS[0]
  const isLight = config.appearance.surface === 'white'
  const isGlass = config.appearance.surface === 'glass'
  const cardRadius = Math.max(16, config.appearance.cornerRadius + 8)
  const glassLevel = Math.max(0, Math.min(100, config.appearance.glassLevel ?? 100))
  const isHighGlass = glassLevel >= 75
  const glassFactor = glassLevel / 100
  const [dragging, setDragging] = useState(false)
  const [settledPos, setSettledPos] = useState<{ x: number; y: number } | null>(null)
  const backdropImgRef = useRef<HTMLImageElement>(null)
  const backdropWallpaper = useBackdropWallpaper(isGlass)
  useEffect(() => {
    setSettledPos(null)
  }, [backdropWallpaper])
  const liquidGlass = useGlassSurface({
    enabled: isGlass,
    borderRadius: cardRadius,
    animating: dragging,
    refraction: glassLevel >= 20,
    tintColor: '255 255 255',
    backgroundOpacity: isHighGlass ? 0.03 : 0.03 + (1 - glassFactor) * 0.1,
    displace: isHighGlass ? 0.35 : Math.max(0.2, Number((0.35 * glassFactor).toFixed(2))),
    saturation: isHighGlass ? 1.45 : 1.15 + 0.3 * glassFactor,
    distortionScale: isHighGlass ? 76 : Math.round(76 * glassFactor),
    redOffset: 0,
    greenOffset: 0,
    blueOffset: isHighGlass ? 9 : Number((9 * glassFactor).toFixed(1)),
    bezelWidth: isHighGlass ? 28 : Math.max(10, Math.round(28 * (0.4 + 0.6 * glassFactor))),
  })
  const [query, setQuery] = useState('')
  const [activeCategory, setActiveCategory] = useState<AppCategory>('All')
  const [page, setPage] = useState(0)
  const [rowsPerPage, setRowsPerPage] = useState(3)
  const [ctx, setCtx] = useState<CtxMenu | null>(null)
  const dragRef = useRef<{ sx: number; sy: number; wx: number; wy: number } | null>(null)
  const hasMovedRef = useRef(false)
  const searchRef = useRef<HTMLInputElement>(null)
  const ctxRef = useRef<HTMLDivElement>(null)
  const gridAreaRef = useRef<HTMLDivElement>(null)
  const wheelLockRef = useRef(0)

  useEffect(() => {
    requestAnimationFrame(() => searchRef.current?.focus())
  }, [])

  useEffect(() => {
    if (!ctx) return
    const onDown = (e: MouseEvent) => {
      if (ctxRef.current && !ctxRef.current.contains(e.target as Node)) setCtx(null)
    }
    window.addEventListener('mousedown', onDown)
    return () => window.removeEventListener('mousedown', onDown)
  }, [ctx])

  useEffect(() => {
    const el = gridAreaRef.current
    if (!el) return
    const calcRows = () => {
      const h = el.clientHeight
      if (h <= 0) return
      const next = Math.max(2, Math.min(4, Math.floor((h + 18) / (94 + 18))))
      setRowsPerPage(prev => (prev === next ? prev : next))
    }
    calcRows()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(calcRows) : null
    ro?.observe(el)
    window.addEventListener('resize', calcRows)
    return () => {
      ro?.disconnect()
      window.removeEventListener('resize', calcRows)
    }
  }, [apps.length])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return apps.filter((a) => {
      if (activeCategory !== 'All' && classifyApp(a.name) !== activeCategory) return false
      if (q && !a.name.toLowerCase().includes(q)) return false
      return true
    })
  }, [apps, query, activeCategory])

  const appsPerPage = COLS * rowsPerPage
  const totalPages = Math.max(1, Math.ceil(filtered.length / appsPerPage))
  const safePage = Math.min(page, totalPages - 1)
  const pageApps = filtered.slice(safePage * appsPerPage, (safePage + 1) * appsPerPage)

  useEffect(() => { setPage(0); setCtx(null) }, [query, activeCategory])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (ctx) setCtx(null)
        else onClose()
      }
      if (e.key === 'ArrowRight') setPage(p => Math.min(totalPages - 1, p + 1))
      if (e.key === 'ArrowLeft') setPage(p => Math.max(0, p - 1))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [totalPages, ctx, onClose])

  const handleWheel = (e: React.WheelEvent) => {
    setCtx(null)
    if (totalPages <= 1) return
    const now = Date.now()
    if (now < wheelLockRef.current) return
    const delta = Math.abs(e.deltaX) >= Math.abs(e.deltaY) ? e.deltaX : e.deltaY
    if (delta > 28) {
      wheelLockRef.current = now + 420
      setPage(p => Math.min(totalPages - 1, p + 1))
    } else if (delta < -28) {
      wheelLockRef.current = now + 420
      setPage(p => Math.max(0, p - 1))
    }
  }

  const getAppKey = (app: InstalledApp) => {
    const raw = (app.exe || '').trim()
    const base = raw ? raw.split(/[\\/]/).pop()!.replace(/\.exe$/i, '').toLowerCase() : ''
    const isSharedHost =
      !base ||
      base === 'applicationframehost' ||
      base === 'msedge' ||
      base === 'msedge_proxy' ||
      base === 'chrome' ||
      base === 'chrome_proxy' ||
      base === 'brave' ||
      base === 'brave_proxy' ||
      base === 'firefox' ||
      base === 'opera' ||
      base === 'vivaldi' ||
      base === 'arc' ||
      base === 'chromium' ||
      base === 'zen'
    if (isSharedHost) {
      return app.name.toLowerCase().replace(/[^a-z0-9]/g, '') || base || app.appId.toLowerCase()
    }
    return base
  }

  const handleContextMenu = (e: React.MouseEvent, app: InstalledApp) => {
    e.preventDefault()
    e.stopPropagation()
    const x = Math.min(e.clientX, window.innerWidth - 212)
    const y = Math.min(e.clientY, window.innerHeight - 122)
    setCtx({ app, x, y })
  }

  useEffect(() => {
    if (!dragging) return
    const api = (window as any).electronAPI
    let rafId: number | null = null
    let pendingX = 0
    let pendingY = 0
    const flush = () => {
      rafId = null
      api?.moveWin?.(pendingX, pendingY)
      if (backdropImgRef.current) {
        backdropImgRef.current.style.transform = `translate3d(${-pendingX}px, ${-pendingY}px, 0)`
      }
    }
    const onMove = (e: MouseEvent) => {
      const d = dragRef.current
      if (!d) return
      hasMovedRef.current = true
      pendingX = d.wx + (e.screenX - d.sx)
      pendingY = d.wy + (e.screenY - d.sy)
      if (rafId === null) rafId = requestAnimationFrame(flush)
    }
    const onUp = () => {
      let finalX = dragRef.current?.wx ?? 0
      let finalY = dragRef.current?.wy ?? 0
      if (rafId !== null) {
        cancelAnimationFrame(rafId)
        finalX = pendingX
        finalY = pendingY
        flush()
      } else if (hasMovedRef.current) {
        finalX = pendingX
        finalY = pendingY
      }
      if (hasMovedRef.current) {
        setSettledPos({ x: finalX, y: finalY })
      }
      hasMovedRef.current = false
      dragRef.current = null
      setDragging(false)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId)
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
  }, [dragging, isGlass])

  const startDrag = async (e: React.MouseEvent) => {
    if (e.button !== 0) return
    const target = e.target as HTMLElement | null
    if (target?.closest('input, button')) return
    e.preventDefault()
    const sx = e.screenX
    const sy = e.screenY
    let released = false
    const cancelEarly = () => { released = true }
    window.addEventListener('mouseup', cancelEarly, { once: true })
    const pos = await (window as any).electronAPI?.getWinPos?.()
    window.removeEventListener('mouseup', cancelEarly)
    if (released || !pos) return
    dragRef.current = { sx, sy, wx: pos.x, wy: pos.y }
    setDragging(true)
  }

  return (
    <div
      className="lp-backdrop lp-look-applications"
      onWheel={handleWheel}
    >
      <div
        ref={liquidGlass.ref}
        className={`lp-apps-card${dragging ? ' is-dragging' : ''}${isLight ? ' theme-light' : ''}${isGlass ? ' theme-glass' : ''}`}
        style={{
          background: isGlass ? 'transparent' : activeSurface.bg,
          border: isGlass ? '1px solid rgba(255, 255, 255, 0.34)' : activeSurface.border,
          color: activeSurface.text,
          borderRadius: cardRadius,
          fontFamily: activeFont.family,
          ...(isGlass ? {
            backdropFilter: 'none',
            WebkitBackdropFilter: 'none',
            boxShadow: '0 10px 30px rgba(0, 0, 0, 0.35)',
          } : {}),
        }}
      >
        <GlassSurfaceSvg data={liquidGlass.svgData} />
        {isGlass && (
          <GlassBackdropLayer
            wallpaper={backdropWallpaper}
            imgRef={backdropImgRef}
            offsetX={settledPos && backdropWallpaper ? settledPos.x - backdropWallpaper.winX : 0}
            offsetY={settledPos && backdropWallpaper ? settledPos.y - backdropWallpaper.winY : 0}
            backdropFilter={liquidGlass.backdropFilter}
            backgroundColor={liquidGlass.backgroundColor}
            boxShadow={[
              'inset 0 1px 0 0 rgba(255, 255, 255, 0.52)',
              'inset 0 -1px 0 0 rgba(255, 255, 255, 0.24)',
              'inset 0 0 10px 1px rgba(255, 255, 255, 0.09)',
            ].join(', ')}
          />
        )}
        <div className="lp-card-header" onMouseDown={startDrag}>
          <div className="lp-card-title-wrap">
            <svg width="32" height="30" style={{ flexShrink: 0 }} viewBox="3 4 18 16.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <path d="M8.1 14.7 13.5 5" />
              <path d="M5.6 19.1 6.5 17.6" />
              <path d="M10.5 5 11.0 5.9" />
              <path d="M13.1 9.6 18.4 19.1" />
              <path d="M4.2 15.2h10.1" />
              <path d="M18.3 15.2h1.5" />
            </svg>
            <span>Applications</span>
          </div>
          <div className="lp-card-actions">
            <div className="lp-card-search">
              <svg className="lp-search-ic" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="11" cy="11" r="8" />
                <line x1="21" y1="21" x2="16.65" y2="16.65" />
              </svg>
              <input
                ref={searchRef}
                type="text"
                placeholder="Search apps"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                autoFocus
              />
              {query && (
                <button className="lp-clear-btn" onClick={() => setQuery('')}>×</button>
              )}
            </div>
            <button
              type="button"
              className="lp-card-more-btn"
              onClick={onClose}
              title="Close"
              aria-label="Close Applications"
            >
              <X size={15} />
            </button>
          </div>
        </div>

        <div className="lp-cat-bar">
          {APP_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              className={`lp-cat-pill${activeCategory === cat ? ' active' : ''}`}
              onClick={() => setActiveCategory(cat)}
            >
              {cat}
            </button>
          ))}
        </div>

        <div ref={gridAreaRef} className="lp-card-grid-area">
          {loading && apps.length === 0 ? (
            <div className="lp-empty">Loading applications...</div>
          ) : pageApps.length === 0 ? (
            <div className="lp-empty">No applications found</div>
          ) : (
            <div className="lp-card-grid">
              {pageApps.map((app) => (
                <button
                  key={app.appId}
                  className="lp-card-item"
                  onClick={() => {
                    if (ctx) { setCtx(null); return }
                    onLaunchApp(app.appId)
                  }}
                  onContextMenu={(e) => handleContextMenu(e, app)}
                  title={app.name}
                >
                  <div className="lp-card-tile">
                    {app.icon ? (
                      <img src={`data:image/png;base64,${app.icon}`} alt={app.name} draggable={false} />
                    ) : (
                      <div className="lp-app-fallback">{app.name.charAt(0).toUpperCase()}</div>
                    )}
                  </div>
                  <span className="lp-card-name">{app.name}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {totalPages > 1 && (
          <div className="lp-dots" style={{ marginTop: 12 }}>
            <button
              className="lp-page-arrow"
              onClick={() => setPage(p => Math.max(0, p - 1))}
              disabled={safePage === 0}
              aria-label="Previous page"
            >
              <ChevronLeft size={14} strokeWidth={2.2} />
            </button>
            {Array.from({ length: totalPages }).map((_, i) => (
              <button
                key={i}
                className={`lp-dot${i === safePage ? ' active' : ''}`}
                onClick={() => setPage(i)}
                aria-label={`Page ${i + 1}`}
              />
            ))}
            <button
              className="lp-page-arrow"
              onClick={() => setPage(p => Math.min(totalPages - 1, p + 1))}
              disabled={safePage === totalPages - 1}
              aria-label="Next page"
            >
              <ChevronRight size={14} strokeWidth={2.2} />
            </button>
          </div>
        )}
      </div>

      {ctx && (
        <div
          ref={ctxRef}
          className="lp-ctx-menu"
          style={{ left: ctx.x, top: ctx.y }}
          onClick={e => e.stopPropagation()}
        >
          <div className="lp-ctx-title">{ctx.app.name}</div>
          <div className="lp-ctx-divider" />
          <button
            className="lp-ctx-item"
            onClick={() => { const a = ctx.app; setCtx(null); onTogglePin(a) }}
          >
            {pinnedKeys.includes(getAppKey(ctx.app))
              ? <PinOff size={14} strokeWidth={2} />
              : <Pin size={14} strokeWidth={2} />}
            {pinnedKeys.includes(getAppKey(ctx.app)) ? 'Unpin from Taskbar' : 'Pin to Taskbar'}
          </button>
          <button
            className="lp-ctx-item"
            onClick={() => {
              const id = ctx.app.appId
              setCtx(null)
              onLaunchApp(id)
            }}
          >
            <ExternalLink size={14} strokeWidth={2} />
            Open
          </button>
        </div>
      )}
    </div>
  )
}
