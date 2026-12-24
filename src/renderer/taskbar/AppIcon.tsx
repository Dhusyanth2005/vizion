import React, { useState, useRef, useEffect, useCallback } from 'react'
import { motion, AnimatePresence, useSpring, useTransform, type MotionStyle, type MotionValue } from 'framer-motion'
import {
  Pin,
  PinOff,
  AppWindow,
  Globe,
  Code2,
  Folder,
  Music,
  MessageSquare,
  Briefcase,
  Terminal,
  FileText,
  BarChart2,
  Mail,
  Users,
  Video,
  Gamepad2,
  Image as ImageIcon,
  Palette
} from 'lucide-react'
import type { AppInfo } from './Taskbar'

interface Props {
  app: AppInfo
  running: boolean
  mouseX?: MotionValue<number>
  dockEffect?: boolean
  isLight?: boolean
  onClick: () => void
  onPin: () => void
  onUnpin: () => void
}

interface ContextMenuState {
  x: number
  y: number
}

// Map exe names to Lucide icon fallbacks (shown when no Windows icon available)
function FallbackIcon({ exe }: { exe: string }) {
  const n = exe.toLowerCase()
  const props = { size: 20, strokeWidth: 1.8, color: 'rgba(255,255,255,0.85)' }
  if (n.includes('chrome') || n.includes('firefox') || n.includes('msedge') || n.includes('edge') || n.includes('brave')) {
    return <Globe {...props} />
  }
  if (n.includes('code') || n.includes('vscode'))     return <Code2 {...props} />
  if (n.includes('explorer'))                          return <Folder {...props} />
  if (n.includes('spotify'))                           return <Music {...props} />
  if (n.includes('discord'))                           return <MessageSquare {...props} />
  if (n.includes('slack'))                             return <Briefcase {...props} />
  if (n.includes('terminal') || n.includes('wt') || n.includes('powershell') || n.includes('cmd')) {
    return <Terminal {...props} />
  }
  if (n.includes('notepad') || n.includes('winword'))  return <FileText {...props} />
  if (n.includes('excel'))                             return <BarChart2 {...props} />
  if (n.includes('outlook'))                           return <Mail {...props} />
  if (n.includes('teams'))                             return <Users {...props} />
  if (n.includes('zoom') || n.includes('obs'))         return <Video {...props} />
  if (n.includes('steam'))                             return <Gamepad2 {...props} />
  if (n.includes('figma'))                             return <Palette {...props} />
  if (n.includes('photoshop'))                         return <ImageIcon {...props} />
  return <AppWindow {...props} />
}

function exeBase(exe: string): string {
  return (exe.split(/[\\\/]/).pop() ?? exe).replace(/\.exe$/i, '')
}

export const AppIcon: React.FC<Props> = ({ app, running, mouseX, dockEffect = false, isLight = false, onClick, onPin, onUnpin }) => {
  const [ctx, setCtx] = useState<ContextMenuState | null>(null)
  const [iconError, setIconError] = useState(false)
  const [hovered, setHovered] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const btnRef = useRef<HTMLButtonElement>(null)
  const dockEffectRef = useRef(dockEffect)
  dockEffectRef.current = dockEffect
  const fallbackX = useRef(Infinity)
  const mv = mouseX ?? (fallbackX as unknown as MotionValue<number>)
  const centerXRef = useRef<number>(0)
  const prevMvRef = useRef<number>(Infinity)

  useEffect(() => {
    if (!mouseX) return
    return mouseX.on('change', (v) => {
      if (!Number.isFinite(v)) {
        setHovered(false)
        centerXRef.current = 0
      }
    })
  }, [mouseX])
  const distance = useTransform(mv, (val: number) => {
    const wasInf = !Number.isFinite(prevMvRef.current)
    prevMvRef.current = val
    if (!dockEffectRef.current || !Number.isFinite(val)) return 999
    if (wasInf || centerXRef.current === 0) {
      const b = btnRef.current?.getBoundingClientRect()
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
  const base = exeBase(app.exe)
  const isProxyOrPwa =
    /^(chrome|msedge|brave)_proxy$/i.test(base) ||
    !!app.aumid?.toLowerCase().includes('_crx_')
  const displayName = app.displayName || (isProxyOrPwa ? app.title : base) || app.title

  // Close context menu on outside click
  useEffect(() => {
    if (!ctx) return
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setCtx(null)
      }
    }
    window.addEventListener('mousedown', handler)
    return () => window.removeEventListener('mousedown', handler)
  }, [ctx])

  const handleContextMenu = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    const api = (window as any).electronAPI
    if (api?.showAppContextMenu) {
      api.showAppContextMenu({
        name: displayName || app.title,
        pinKey: app.pinKey || exeBase(app.exe),
        hwnd: app.hwnd,
        exe: app.exe,
        icon: app.icon,
        appId: app.appId,
        running,
        isPinned: !!app.isPinned,
      })
      return
    }
    setCtx({ x: e.clientX, y: e.clientY })
  }, [app.exe, app.hwnd, app.appId, app.isPinned, app.pinKey, app.title, displayName, running])

  const handlePin = useCallback(() => {
    setCtx(null)
    onPin()
  }, [onPin])

  const handleUnpin = useCallback(() => {
    setCtx(null)
    onUnpin()
  }, [onUnpin])

  const hasIcon = !!app.icon && !iconError
  const canClick = running || !!app.appId

  return (
    <>
      <motion.div
        className={`app-icon-wrapper${!running ? ' app-icon-pinned-only' : ''}`}
        style={dockEffect ? { height: 36, justifyContent: 'flex-end' } : undefined}
        initial={{ opacity: 0, scale: 0.5 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.5, width: 0 }}
        transition={{ type: 'spring', stiffness: 400, damping: 20 }}
        layout
        onContextMenu={handleContextMenu}
      >
        <motion.button
          ref={btnRef}
          className="app-icon-btn"
          onClick={canClick ? onClick : undefined}
          onMouseEnter={() => { if (dockEffect) setHovered(true) }}
          onMouseLeave={() => setHovered(false)}
          whileTap={canClick ? { scale: 0.94 } : {}}
          title={dockEffect ? undefined : displayName}
          style={{
            cursor: canClick ? 'pointer' : 'default',
            position: 'relative',
            ...(dockEffect ? { width: size, height: size, transformOrigin: 'bottom center' } : {}),
          } as MotionStyle}
        >
          <AnimatePresence>
            {dockEffect && hovered && (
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
                {displayName}
              </motion.div>
            )}
          </AnimatePresence>
          {hasIcon ? (
            <img
              src={`data:image/png;base64,${app.icon}`}
              alt={displayName}
              onError={() => setIconError(true)}
              draggable={false}
            />
          ) : (
            <div className="app-icon-placeholder"><FallbackIcon exe={app.exe} /></div>
          )}
        </motion.button>
      </motion.div>

      {/* Context menu */}
      <AnimatePresence>
        {ctx && (
          <motion.div
            ref={menuRef}
            className="ctx-menu"
            style={{ left: ctx.x, top: ctx.y }}
            initial={{ opacity: 0, scale: 0.9, y: -4 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.9, y: -4 }}
            transition={{ duration: 0.12 }}
          >
            <div className="ctx-app-name">{displayName}</div>
            <div className="ctx-divider" />

            {running && (
              <button className="ctx-item" onClick={() => { setCtx(null); onClick() }}>
                <AppWindow size={14} strokeWidth={2} /> Bring to Front
              </button>
            )}

            {app.isPinned ? (
              <button className="ctx-item" onClick={handleUnpin}>
                <PinOff size={14} strokeWidth={2} /> Unpin from Taskbar
              </button>
            ) : (
              <button className="ctx-item" onClick={handlePin}>
                <Pin size={14} strokeWidth={2} /> Pin to Taskbar
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </>
  )
}
