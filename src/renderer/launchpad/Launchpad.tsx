import React, { useEffect, useState, useMemo, useRef } from 'react'
import { Pin, PinOff, ExternalLink, ChevronLeft, ChevronRight } from 'lucide-react'
import { useAppConfig } from '../shared/useConfig'
import { ApplicationsLaunchpad, type InstalledApp } from './ApplicationsLaunchpad'

interface CtxMenu {
  app: InstalledApp
  x: number
  y: number
}

const COLS = 7
const MAX_ROWS = 5

export const Launchpad: React.FC = () => {
  const { config } = useAppConfig()
  const isApplicationsLook = (config.launchpad?.look ?? 'classic') === 'applications'
  const [apps, setApps] = useState<InstalledApp[]>([])
  const [loading, setLoading] = useState(true)
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(0)
  const [rowsPerPage, setRowsPerPage] = useState(MAX_ROWS)
  const [pinnedKeys, setPinnedKeys] = useState<string[]>([])
  const [ctx, setCtx] = useState<CtxMenu | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const appsRef = useRef<InstalledApp[]>([])
  const ctxRef = useRef<HTMLDivElement>(null)
  const gridAreaRef = useRef<HTMLDivElement>(null)
  const wheelLockRef = useRef(0)
  const api = (window as any).electronAPI

  const loadApps = () => {
    api?.getInstalledApps?.().then((list: InstalledApp[]) => {
      if (Array.isArray(list)) {
        appsRef.current = list
        setApps(list)
      }
      setLoading(false)
    }).catch(() => setLoading(false))
  }

  useEffect(() => {
    loadApps()
    api?.getPinned?.().then((keys: string[]) => {
      if (Array.isArray(keys)) setPinnedKeys(keys)
    })
    api?.onPinnedUpdate?.((keys: string[]) => {
      if (Array.isArray(keys)) setPinnedKeys(keys)
    })
    api?.onOpened?.(() => {
      if (appsRef.current.length === 0) loadApps()
      api?.getPinned?.().then((keys: string[]) => {
        if (Array.isArray(keys)) setPinnedKeys(keys)
      })
      requestAnimationFrame(() => searchRef.current?.focus())
    })
    api?.onClosed?.(() => {
      setCtx(null)
      setQuery('')
      setPage(0)
    })
  }, [api])

  useEffect(() => {
    if (!ctx) return
    const onDown = (e: MouseEvent) => {
      if (ctxRef.current && !ctxRef.current.contains(e.target as Node)) {
        setCtx(null)
      }
    }
    window.addEventListener('mousedown', onDown)
    return () => window.removeEventListener('mousedown', onDown)
  }, [ctx])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return apps
    return apps.filter(a => a.name.toLowerCase().includes(q))
  }, [apps, query])

  useEffect(() => {
    const el = gridAreaRef.current
    if (!el || isApplicationsLook) return
    const calcRows = () => {
      const h = el.clientHeight
      if (h <= 0) return
      const shortScreen = window.innerHeight <= 820
      const rowGap = shortScreen ? 18 : 30
      const sample = el.querySelector('.lp-app-item') as HTMLElement | null
      const itemH = sample ? sample.offsetHeight : 120
      const avail = Math.max(0, h - 16)
      const next = Math.max(2, Math.min(MAX_ROWS, Math.floor((avail + rowGap) / (itemH + rowGap))))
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
  }, [apps.length, isApplicationsLook])

  const appsPerPage = COLS * rowsPerPage
  const totalPages = Math.max(1, Math.ceil(filtered.length / appsPerPage))
  const safePage = Math.min(page, totalPages - 1)
  const pageApps = filtered.slice(safePage * appsPerPage, (safePage + 1) * appsPerPage)

  useEffect(() => {
    if (isApplicationsLook) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (ctx) setCtx(null)
        else api?.close?.()
      }
      if (e.key === 'ArrowRight') setPage(p => Math.min(totalPages - 1, p + 1))
      if (e.key === 'ArrowLeft') setPage(p => Math.max(0, p - 1))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [api, totalPages, ctx, isApplicationsLook])

  useEffect(() => { setPage(0); setCtx(null) }, [query])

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
    const menuW = 200
    const menuH = 110
    const x = Math.min(e.clientX, window.innerWidth - menuW - 12)
    const y = Math.min(e.clientY, window.innerHeight - menuH - 12)
    setCtx({ app, x, y })
  }

  const handleTogglePin = async (app: InstalledApp) => {
    const key = getAppKey(app)
    const isPinned = pinnedKeys.includes(key)
    setCtx(null)
    if (isPinned) {
      setPinnedKeys(prev => prev.filter(k => k !== key))
      await api?.unpinApp?.(key)
    } else {
      setPinnedKeys(prev => [...new Set([...prev, key])])
      await api?.pinApp?.({ key, name: app.name, appId: app.appId, icon: app.icon })
    }
  }

  if (isApplicationsLook) {
    return (
      <ApplicationsLaunchpad
        apps={apps}
        loading={loading}
        pinnedKeys={pinnedKeys}
        onTogglePin={handleTogglePin}
        onClose={() => api?.close?.()}
        onLaunchApp={(appId) => api?.launchApp?.(appId)}
      />
    )
  }

  return (
    <div
      className="lp-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) api?.close?.()
      }}
      onWheel={handleWheel}
    >
      {/* Top Search Bar */}
      <div className="lp-search-wrap" onClick={e => e.stopPropagation()}>
        <div className="lp-search-box">
          <svg className="lp-search-ic" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="11" cy="11" r="8" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          <input
            ref={searchRef}
            type="text"
            className="lp-search-input"
            placeholder="Search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoFocus
          />
          {query && (
            <button className="lp-clear-btn" onClick={() => setQuery('')}>×</button>
          )}
        </div>
      </div>

      {/* App Grid */}
      <div
        ref={gridAreaRef}
        className="lp-grid-area"
        onClick={(e) => {
          if (e.target === e.currentTarget) api?.close?.()
        }}
      >
        {loading && apps.length === 0 ? (
          <div className="lp-empty">Loading applications...</div>
        ) : pageApps.length === 0 ? (
          <div className="lp-empty">No applications found</div>
        ) : (
          <div
            className="lp-grid"
            onClick={(e) => {
              if (e.target === e.currentTarget) api?.close?.()
            }}
          >
            {pageApps.map((app) => (
              <button
                key={app.appId}
                className="lp-app-item"
                onClick={() => {
                  if (ctx) { setCtx(null); return }
                  api?.launchApp?.(app.appId)
                }}
                onContextMenu={(e) => handleContextMenu(e, app)}
                title={app.name}
              >
                <div className="lp-app-icon-box">
                  {app.icon ? (
                    <img src={`data:image/png;base64,${app.icon}`} alt={app.name} draggable={false} />
                  ) : (
                    <div className="lp-app-fallback">{app.name.charAt(0).toUpperCase()}</div>
                  )}
                </div>
                <span className="lp-app-name">{app.name}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Pagination Dots */}
      {totalPages > 1 && (
        <div className="lp-dots" onClick={e => e.stopPropagation()}>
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

      {/* Right-click Context Menu */}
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
            onClick={() => handleTogglePin(ctx.app)}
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
              api?.launchApp?.(id)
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
