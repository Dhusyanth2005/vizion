import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Scissors,
  Play,
  Pause,
  Plus,
  Trash2,
  Sparkles,
  FolderOpen,
  Save,
  Download,
  Minus,
  Square,
  X,
  RotateCcw,
} from 'lucide-react'

interface CursorSample {
  tMs: number
  x: number
  y: number
  normX: number
  normY: number
}

interface ClickEvent {
  tMs: number
  x: number
  y: number
  normX: number
  normY: number
  button: 'left' | 'right' | 'middle'
  pressed: boolean
}

interface RecordingEvents {
  version: number
  videoPath: string
  source: string
  width: number
  height: number
  fps: number
  durationMs: number
  cursor: CursorSample[]
  clicks: ClickEvent[]
}

interface ZoomWaypoint {
  tMs: number
  x: number
  y: number
}

interface ZoomBlock {
  id: string
  startMs: number
  endMs: number
  targetX: number
  targetY: number
  scale: number
  waypoints?: ZoomWaypoint[]
}

type AspectPreset = '16:9' | '1:1' | '9:16'
type BgPresetId = 'sunset' | 'ocean' | 'midnight' | 'emerald' | 'obsidian' | 'none'

interface ProjectState {
  aspect: AspectPreset
  bgId: BgPresetId
  padding: number
  cornerRadius: number
  shadow: number
  speed: number
  trimStartMs: number
  trimEndMs: number
  showCursor: boolean
  followCursor: boolean
  cursorSmooth: number
  zooms: ZoomBlock[]
}

const BG_PRESETS: { id: BgPresetId; label: string; css: string; stops: [string, string] }[] = [
  { id: 'sunset', label: 'Sunset', css: 'linear-gradient(135deg, #ff5f6d, #ffc371)', stops: ['#ff5f6d', '#ffc371'] },
  { id: 'ocean', label: 'Ocean', css: 'linear-gradient(135deg, #2193b0, #6dd5ed)', stops: ['#2193b0', '#6dd5ed'] },
  { id: 'midnight', label: 'Midnight', css: 'linear-gradient(135deg, #1e1b4b, #312e81)', stops: ['#1e1b4b', '#312e81'] },
  { id: 'emerald', label: 'Emerald', css: 'linear-gradient(135deg, #134e5e, #71b280)', stops: ['#134e5e', '#71b280'] },
  { id: 'obsidian', label: 'Dark', css: '#111116', stops: ['#111116', '#111116'] },
  { id: 'none', label: 'Black', css: '#000000', stops: ['#000000', '#000000'] },
]

function easeInOutCubic(t: number): number {
  const x = Math.max(0, Math.min(1, t))
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2
}

function generateAutoZooms(events: RecordingEvents | null, durationMs: number, scale = 1.45): ZoomBlock[] {
  if (!events?.clicks?.length || durationMs <= 0) return []
  const pressed = events.clicks.filter((c) => c.pressed && c.button !== 'middle')
  if (!pressed.length) return []

  const cursorSamples = events.cursor ?? []
  const blocks: ZoomBlock[] = []
  let group: ClickEvent[] = [pressed[0]]

  const flush = (g: ClickEvent[]) => {
    const first = g[0]
    const last = g[g.length - 1]
    const startMs = Math.max(0, first.tMs - 260)

    // Hold zoom after last click unless cursor moves far away (> 0.40)
    let endMs = Math.min(durationMs, Math.max(startMs + 850, last.tMs + 950))
    if (cursorSamples.length) {
      let lo = 0
      let hi = cursorSamples.length - 1
      while (lo < hi) {
        const mid = (lo + hi) >> 1
        if (cursorSamples[mid].tMs < last.tMs) lo = mid + 1
        else hi = mid
      }
      for (let k = lo; k < cursorSamples.length; k++) {
        const s = cursorSamples[k]
        if (s.tMs > endMs) break
        const d = Math.hypot(s.normX - last.normX, s.normY - last.normY)
        if (s.tMs - last.tMs >= 250 && d > 0.4) {
          endMs = Math.min(endMs, Math.max(startMs + 600, s.tMs + 180))
          break
        }
      }
    }

    const avgX = g.reduce((s, c) => s + c.normX, 0) / g.length
    const avgY = g.reduce((s, c) => s + c.normY, 0) / g.length
    blocks.push({
      id: `z_${Math.round(startMs)}_${blocks.length}`,
      startMs,
      endMs,
      targetX: Math.max(0, Math.min(1, avgX)),
      targetY: Math.max(0, Math.min(1, avgY)),
      scale,
      waypoints: g.map((c) => ({
        tMs: c.tMs,
        x: Math.max(0, Math.min(1, c.normX)),
        y: Math.max(0, Math.min(1, c.normY)),
      })),
    })
  }

  for (let i = 1; i < pressed.length; i++) {
    const c = pressed[i]
    const prev = group[group.length - 1]
    const dt = c.tMs - prev.tMs
    const dist = Math.hypot(c.normX - prev.normX, c.normY - prev.normY)
    // Stay zoomed in and pan smoothly if next click is close in space or rapid in time
    if ((dt <= 2400 && dist <= 0.42) || dt <= 900) {
      group.push(c)
    } else {
      flush(group)
      group = [c]
    }
  }
  flush(group)
  return blocks
}

function evalZoomTarget(z: ZoomBlock, tMs: number): { x: number; y: number } {
  const wps = z.waypoints
  if (!wps || wps.length === 0) return { x: z.targetX, y: z.targetY }
  let x = wps[0].x
  let y = wps[0].y
  for (let i = 1; i < wps.length; i++) {
    const p = easeInOutCubic((tMs - wps[i].tMs) / 480)
    x = x + (wps[i].x - x) * p
    y = y + (wps[i].y - y) * p
  }
  return { x, y }
}

function sampleSmoothedCursor(samples: CursorSample[], tMs: number, smooth: number): { x: number; y: number } {
  if (!samples.length) return { x: 0.5, y: 0.5 }
  // Binary search for index at or before tMs
  let lo = 0
  let hi = samples.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (samples[mid].tMs <= tMs) lo = mid
    else hi = mid - 1
  }

  // Base linearly interpolated cursor at tMs
  const a = samples[lo]
  const b = samples[Math.min(samples.length - 1, lo + 1)]
  const dtSeg = b.tMs - a.tMs
  const frac = dtSeg > 0 ? Math.max(0, Math.min(1, (tMs - a.tMs) / dtSeg)) : 0
  const rawX = a.normX + (b.normX - a.normX) * frac
  const rawY = a.normY + (b.normY - a.normY) * frac

  if (smooth <= 0.01) return { x: rawX, y: rawY }

  // Gaussian time-window filter: 0% = raw 1:1, 100% = fluid 180ms sigma (~380ms half-window)
  const sigma = smooth * 180
  const halfWin = sigma * 2.2
  const minT = tMs - halfWin
  const maxT = tMs + halfWin

  // Find first sample >= minT
  let sLo = 0
  let sHi = samples.length - 1
  while (sLo < sHi) {
    const mid = (sLo + sHi) >> 1
    if (samples[mid].tMs < minT) sLo = mid + 1
    else sHi = mid
  }

  let wSum = 1.0
  let xSum = rawX
  let ySum = rawY
  const invTwoSigSq = 1 / (2 * sigma * sigma)

  for (let i = sLo; i < samples.length; i++) {
    const s = samples[i]
    if (s.tMs > maxT) break
    const dt = s.tMs - tMs
    const w = Math.exp(-(dt * dt) * invTwoSigSq)
    wSum += w
    xSum += s.normX * w
    ySum += s.normY * w
  }

  return {
    x: Math.max(0, Math.min(1, xSum / wSum)),
    y: Math.max(0, Math.min(1, ySum / wSum)),
  }
}

function fmtMs(ms: number): string {
  const totalSec = Math.max(0, ms / 1000)
  const m = Math.floor(totalSec / 60)
  const s = Math.floor(totalSec % 60)
  const d = Math.floor((totalSec * 10) % 10)
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${d}`
}

export const RecorderEditor: React.FC = () => {
  const api = (window as any).recorderAPI
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const tracksRef = useRef<HTMLDivElement | null>(null)
  const smoothCursorRef = useRef<{ x: number; y: number; init: boolean }>({ x: 0.5, y: 0.5, init: false })

  const [videoPath, setVideoPath] = useState('')
  const [events, setEvents] = useState<RecordingEvents | null>(null)
  const [durationMs, setDurationMs] = useState(0)
  const [currentMs, setCurrentMs] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [selectedZoomId, setSelectedZoomId] = useState<string | null>(null)
  const [statusMsg, setStatusMsg] = useState('')
  const [exporting, setExporting] = useState(false)
  const [exportPct, setExportPct] = useState(0)
  const [exportedPath, setExportedPath] = useState('')

  const [proj, setProj] = useState<ProjectState>({
    aspect: '16:9',
    bgId: 'sunset',
    padding: 24,
    cornerRadius: 16,
    shadow: 24,
    speed: 1,
    trimStartMs: 0,
    trimEndMs: 0,
    showCursor: true,
    followCursor: false,
    cursorSmooth: 0.65,
    zooms: [],
  })

  const loadFromPayload = useCallback((data: any) => {
    if (!data?.videoPath) return
    setVideoPath(data.videoPath)
    const ev: RecordingEvents | null = data.events ?? null
    setEvents(ev)
    const dMs = ev?.durationMs || 0
    if (dMs > 0) setDurationMs(dMs)
    smoothCursorRef.current.init = false

    if (data.savedProject) {
      setProj((prev) => ({ ...prev, ...data.savedProject }))
    } else {
      setProj((prev) => ({
        ...prev,
        trimStartMs: 0,
        trimEndMs: dMs,
        zooms: generateAutoZooms(ev, dMs, 1.45),
      }))
    }
    setCurrentMs(0)
    setPlaying(false)
    setSelectedZoomId(null)
    setExporting(false)
    setExportPct(0)
    setExportedPath('')
    setStatusMsg('')
  }, [])

  useEffect(() => {
    api?.getProject?.().then((data: any) => {
      if (data) loadFromPayload(data)
    })
    const off = api?.onProjectLoaded?.(() => {
      api?.getProject?.().then((data: any) => {
        if (data) loadFromPayload(data)
      })
    })
    const offExp = api?.onExportProgress?.((pct: number) => {
      setExportPct(pct)
    })
    return () => { off?.(); offExp?.() }
  }, [api, loadFromPayload])

  const patchProj = (patch: Partial<ProjectState>) => setProj((p) => ({ ...p, ...patch }))

  const selectedZoom = useMemo(
    () => proj.zooms.find((z) => z.id === selectedZoomId) ?? null,
    [proj.zooms, selectedZoomId]
  )

  // Keyboard spacebar play/pause
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Space' && (e.target as HTMLElement)?.tagName !== 'INPUT') {
        e.preventDefault()
        const v = videoRef.current
        if (!v) return
        if (v.paused) {
          if (v.currentTime * 1000 < proj.trimStartMs || v.currentTime * 1000 >= proj.trimEndMs) {
            v.currentTime = proj.trimStartMs / 1000
          }
          void v.play()
        } else {
          v.pause()
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [proj.trimStartMs, proj.trimEndMs])

  useEffect(() => {
    if (videoPath && videoRef.current) {
      videoRef.current.load()
    }
  }, [videoPath])

  useEffect(() => {
    if (videoRef.current) videoRef.current.playbackRate = proj.speed
  }, [proj.speed])

  // Real-time canvas compositor loop
  useEffect(() => {
    let rafId = 0
    const draw = () => {
      const canvas = canvasRef.current
      const video = videoRef.current
      if (canvas && video && video.readyState >= 2) {
        const ctx = canvas.getContext('2d')
        if (ctx) {
          const tMs = video.currentTime * 1000
          setCurrentMs(tMs)

          if (!video.paused && proj.trimEndMs > 0 && tMs >= proj.trimEndMs) {
            video.pause()
            video.currentTime = proj.trimStartMs / 1000
          }

          const cw = proj.aspect === '16:9' ? 1280 : proj.aspect === '1:1' ? 960 : 720
          const ch = proj.aspect === '16:9' ? 720 : proj.aspect === '1:1' ? 960 : 1280
          if (canvas.width !== cw || canvas.height !== ch) {
            canvas.width = cw
            canvas.height = ch
          }

          // 1. Background
          const bg = BG_PRESETS.find((b) => b.id === proj.bgId) ?? BG_PRESETS[0]
          const grad = ctx.createLinearGradient(0, 0, cw, ch)
          grad.addColorStop(0, bg.stops[0])
          grad.addColorStop(1, bg.stops[1])
          ctx.fillStyle = grad
          ctx.fillRect(0, 0, cw, ch)

          // 2. Compute video frame destination rect inside padded stage
          const pad = proj.padding
          const availW = Math.max(100, cw - pad * 2)
          const availH = Math.max(100, ch - pad * 2)
          const vw = video.videoWidth || 1920
          const vh = video.videoHeight || 1080
          const fit = Math.min(availW / vw, availH / vh)
          const dw = vw * fit
          const dh = vh * fit
          const dx = (cw - dw) / 2
          const dy = (ch - dh) / 2

          // 3. Compute smoothed cursor position at tMs (used for Follow Cursor & cursor drawing)
          let hasCursorPos = false
          let cursorNormX = 0.5
          let cursorNormY = 0.5
          if (events?.cursor?.length) {
            const pt = sampleSmoothedCursor(events.cursor, tMs, proj.cursorSmooth)
            cursorNormX = pt.x
            cursorNormY = pt.y
            smoothCursorRef.current = { x: pt.x, y: pt.y, init: true }
            hasCursorPos = true
          }

          // 4. Compute active zoom factor & center
          let zoomScale = 1
          let focusX = 0.5
          let focusY = 0.5
          const rampMs = 520
          for (const z of proj.zooms) {
            if (tMs >= z.startMs && tMs <= z.endMs) {
              const inT = Math.min(1, (tMs - z.startMs) / rampMs)
              const outT = Math.min(1, (z.endMs - tMs) / rampMs)
              const weight = easeInOutCubic(Math.min(inT, outT))
              const s = 1 + (z.scale - 1) * weight
              if (s > zoomScale) {
                zoomScale = s
                if (proj.followCursor && hasCursorPos) {
                  focusX = cursorNormX
                  focusY = cursorNormY
                } else {
                  const tgt = evalZoomTarget(z, tMs)
                  focusX = tgt.x
                  focusY = tgt.y
                }
              }
            }
          }

          // 5. Draw rounded shadow + clipped video
          ctx.save()
          if (proj.shadow > 0) {
            ctx.shadowColor = 'rgba(0, 0, 0, 0.55)'
            ctx.shadowBlur = proj.shadow * 1.4
            ctx.shadowOffsetY = proj.shadow * 0.35
          }
          const r = Math.min(proj.cornerRadius, dw / 2, dh / 2)
          ctx.beginPath()
          ctx.roundRect(dx, dy, dw, dh, r)
          ctx.fillStyle = '#000'
          ctx.fill()
          ctx.restore()

          ctx.save()
          ctx.beginPath()
          ctx.roundRect(dx, dy, dw, dh, r)
          ctx.clip()

          // Apply camera viewport crop (clamped so edges never clip behind padding)
          const half = 0.5 / zoomScale
          const camX = Math.max(half, Math.min(1 - half, focusX))
          const camY = Math.max(half, Math.min(1 - half, focusY))
          const srcX = (camX - half) * vw
          const srcY = (camY - half) * vh
          const srcW = vw / zoomScale
          const srcH = vh / zoomScale
          ctx.drawImage(video, srcX, srcY, srcW, srcH, dx, dy, dw, dh)

          // 6. Draw smoothed cursor & click ripple
          if (proj.showCursor && hasCursorPos && events) {
            const vx = (cursorNormX - (camX - half)) * zoomScale
            const vy = (cursorNormY - (camY - half)) * zoomScale
            const cx = dx + dw * vx
            const cy = dy + dh * vy

            // Click ripple
            const recentClick = events.clicks?.find(
              (c) => c.pressed && tMs >= c.tMs && tMs - c.tMs <= 280
            )
            if (recentClick) {
              const p = (tMs - recentClick.tMs) / 280
              ctx.beginPath()
              ctx.arc(cx, cy, 8 + p * 22, 0, Math.PI * 2)
              ctx.strokeStyle = `rgba(255, 69, 58, ${1 - p})`
              ctx.lineWidth = 2.5
              ctx.stroke()
            }

            // Crisp pointer arrow
            ctx.save()
            ctx.translate(cx, cy)
            ctx.shadowColor = 'rgba(0,0,0,0.45)'
            ctx.shadowBlur = 4
            ctx.beginPath()
            ctx.moveTo(0, 0)
            ctx.lineTo(0, 18)
            ctx.lineTo(4.5, 13.5)
            ctx.lineTo(8.5, 20)
            ctx.lineTo(11, 18.8)
            ctx.lineTo(7, 12.2)
            ctx.lineTo(13, 12.2)
            ctx.closePath()
            ctx.fillStyle = '#ffffff'
            ctx.fill()
            ctx.strokeStyle = '#111116'
            ctx.lineWidth = 1.4
            ctx.stroke()
            ctx.restore()
          }
          ctx.restore()
        }
      }
      rafId = requestAnimationFrame(draw)
    }
    rafId = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(rafId)
  }, [proj, events])

  const togglePlay = () => {
    const v = videoRef.current
    if (!v) return
    if (v.paused) {
      if (v.currentTime * 1000 < proj.trimStartMs || (proj.trimEndMs > 0 && v.currentTime * 1000 >= proj.trimEndMs)) {
        v.currentTime = proj.trimStartMs / 1000
      }
      void v.play()
    } else {
      v.pause()
    }
  }

  const seekTo = (ms: number) => {
    const clamped = Math.max(0, Math.min(durationMs || 1, ms))
    setCurrentMs(clamped)
    if (videoRef.current) videoRef.current.currentTime = clamped / 1000
  }

  const handleTrackClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!tracksRef.current || durationMs <= 0) return
    const rect = tracksRef.current.getBoundingClientRect()
    const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
    seekTo(pct * durationMs)
  }

  const addZoomAtPlayhead = () => {
    const startMs = Math.max(0, currentMs)
    const endMs = Math.min(durationMs || startMs + 1500, startMs + 1500)
    const z: ZoomBlock = {
      id: `z_${Date.now()}`,
      startMs,
      endMs,
      targetX: smoothCursorRef.current.x || 0.5,
      targetY: smoothCursorRef.current.y || 0.5,
      scale: 1.8,
    }
    patchProj({ zooms: [...proj.zooms, z] })
    setSelectedZoomId(z.id)
  }

  const handleSave = async () => {
    const ok = await api?.saveProject?.(JSON.stringify(proj, null, 2))
    setStatusMsg(ok ? 'Project saved' : 'Save failed')
    setTimeout(() => setStatusMsg(''), 2200)
  }

  const handleExportMp4 = async () => {
    if (exporting) return
    await api?.saveProject?.(JSON.stringify(proj, null, 2))
    setExporting(true)
    setExportPct(0)
    setExportedPath('')
    try {
      const res = await api?.exportMp4?.(proj)
      if (res?.canceled) {
        setStatusMsg('')
      } else if (res?.ok && res?.outPath) {
        setExportedPath(res.outPath)
        setStatusMsg('MP4 exported!')
      } else {
        setStatusMsg(res?.error ? `Export failed: ${res.error}` : 'Export failed')
      }
    } finally {
      setExporting(false)
    }
  }

  const startZoomDrag = (
    e: React.MouseEvent,
    z: ZoomBlock,
    mode: 'left' | 'right' | 'move'
  ) => {
    e.stopPropagation()
    setSelectedZoomId(z.id)
    const trackEl = tracksRef.current
    if (!trackEl || dur <= 0) return
    const rect = trackEl.getBoundingClientRect()
    const startClientX = e.clientX
    const origStart = z.startMs
    const origEnd = z.endMs
    const minDur = 400

    const onMove = (ev: MouseEvent) => {
      const dxPx = ev.clientX - startClientX
      const dMs = (dxPx / Math.max(1, rect.width)) * dur
      setProj((prev) => ({
        ...prev,
        zooms: prev.zooms.map((item) => {
          if (item.id !== z.id) return item
          if (mode === 'left') {
            const nextStart = Math.max(0, Math.min(origEnd - minDur, origStart + dMs))
            return { ...item, startMs: nextStart }
          }
          if (mode === 'right') {
            const nextEnd = Math.min(dur, Math.max(origStart + minDur, origEnd + dMs))
            return { ...item, endMs: nextEnd }
          }
          const span = origEnd - origStart
          const nextStart = Math.max(0, Math.min(dur - span, origStart + dMs))
          return { ...item, startMs: nextStart, endMs: nextStart + span }
        }),
      }))
    }
    const onUp = () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  const fileName = videoPath ? videoPath.split(/[\\/]/).pop() : 'No recording loaded'
  const dur = Math.max(1, durationMs)
  const playPct = (currentMs / dur) * 100
  const trimLeftPct = (proj.trimStartMs / dur) * 100
  const trimWidthPct = Math.max(2, ((proj.trimEndMs || dur) - proj.trimStartMs) / dur * 100)

  return (
    <div className="studio-shell">
      {/* Hidden source video */}
      {videoPath && (
        <video
          ref={videoRef}
          preload="auto"
          playsInline
          src={encodeURI(`file:///${videoPath.replace(/\\/g, '/')}`)}
          style={{ position: 'fixed', width: 2, height: 2, opacity: 0, pointerEvents: 'none', left: -10, top: -10 }}
          onLoadedMetadata={(e) => {
            const v = e.currentTarget
            const ms = Math.round(v.duration * 1000)
            if (ms > 0) {
              setDurationMs(ms)
              if (proj.trimEndMs === 0) patchProj({ trimEndMs: ms })
            }
          }}
          onError={() => {
            setStatusMsg('Video file could not be loaded')
          }}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
        />
      )}

      {/* Titlebar */}
      <header className="studio-titlebar">
        <div className="studio-title-left">
          <div className="studio-badge">
            <Scissors size={15} color="#ff453a" />
            <span>VizionDeck Studio</span>
          </div>
          <div className="studio-file" title={videoPath}>{fileName}</div>
          {statusMsg && <span style={{ fontSize: 11.5, color: '#4ade80' }}>{statusMsg}</span>}
        </div>
        <div className="studio-title-actions">
          <button type="button" className="studio-btn" onClick={() => api?.showInFolder?.(videoPath)}>
            <FolderOpen size={13} />
            <span>Folder</span>
          </button>
          <button type="button" className="studio-btn" onClick={() => void handleSave()}>
            <Save size={13} />
            <span>Save</span>
          </button>
          <button type="button" className="studio-btn primary" disabled={exporting} onClick={() => void handleExportMp4()}>
            <Download size={13} />
            <span>{exporting ? `Exporting ${exportPct}%` : 'Export MP4'}</span>
          </button>
          <button type="button" className="studio-win-btn" onClick={() => api?.windowAction?.('minimize')}>
            <Minus size={14} />
          </button>
          <button type="button" className="studio-win-btn" onClick={() => api?.windowAction?.('maximize')}>
            <Square size={12} />
          </button>
          <button type="button" className="studio-win-btn close" onClick={() => api?.windowAction?.('close')}>
            <X size={14} />
          </button>
        </div>
      </header>

      {/* Main Workspace */}
      <div className="studio-workspace">
        <div className="studio-stage">
          <canvas ref={canvasRef} className="studio-canvas" />
        </div>

        <aside className="studio-sidebar">
          <div className="side-group">
            <div className="side-label">Aspect Ratio</div>
            <div className="chip-row">
              {(['16:9', '1:1', '9:16'] as const).map((a) => (
                <button
                  key={a}
                  type="button"
                  className={`chip-btn${proj.aspect === a ? ' active' : ''}`}
                  onClick={() => patchProj({ aspect: a })}
                >
                  {a}
                </button>
              ))}
            </div>
          </div>

          <div className="side-group">
            <div className="side-label">Background</div>
            <div className="bg-grid">
              {BG_PRESETS.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  title={b.label}
                  className={`bg-swatch${proj.bgId === b.id ? ' active' : ''}`}
                  style={{ background: b.css }}
                  onClick={() => patchProj({ bgId: b.id })}
                />
              ))}
            </div>
          </div>

          <div className="side-group">
            <div className="side-label">Frame Style</div>
            <div className="slider-row">
              <div className="slider-head"><span>Padding</span><span>{proj.padding}px</span></div>
              <input type="range" min={0} max={96} value={proj.padding} onChange={(e) => patchProj({ padding: Number(e.target.value) })} />
            </div>
            <div className="slider-row">
              <div className="slider-head"><span>Corner Radius</span><span>{proj.cornerRadius}px</span></div>
              <input type="range" min={0} max={36} value={proj.cornerRadius} onChange={(e) => patchProj({ cornerRadius: Number(e.target.value) })} />
            </div>
            <div className="slider-row">
              <div className="slider-head"><span>Drop Shadow</span><span>{proj.shadow}px</span></div>
              <input type="range" min={0} max={48} value={proj.shadow} onChange={(e) => patchProj({ shadow: Number(e.target.value) })} />
            </div>
          </div>

          <div className="side-group">
            <div className="side-label">Cursor & Zoom</div>
            <div className="chip-row">
              <button
                type="button"
                className={`chip-btn${proj.showCursor ? ' active' : ''}`}
                onClick={() => patchProj({ showCursor: !proj.showCursor })}
              >
                {proj.showCursor ? 'Cursor On' : 'Cursor Off'}
              </button>
              <button
                type="button"
                className={`chip-btn${proj.followCursor ? ' active' : ''}`}
                onClick={() => patchProj({ followCursor: !proj.followCursor })}
                title="Continuously pan zoomed camera to follow cursor"
              >
                {proj.followCursor ? 'Follow: On' : 'Follow: Off'}
              </button>
            </div>
            <div className="slider-row">
              <div className="slider-head"><span>Smoothing</span><span>{Math.round(proj.cursorSmooth * 100)}%</span></div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={proj.cursorSmooth}
                onChange={(e) => patchProj({ cursorSmooth: Number(e.target.value) })}
              />
            </div>
          </div>

          {selectedZoom && (() => {
            const zDurSec = Math.max(0.4, (selectedZoom.endMs - selectedZoom.startMs) / 1000)
            const maxDurSec = Math.max(0.5, (dur - selectedZoom.startMs) / 1000)
            const setZoomDur = (nextSec: number) => {
              const clampedMs = Math.max(400, Math.min(dur - selectedZoom.startMs, nextSec * 1000))
              patchProj({
                zooms: proj.zooms.map((z) =>
                  z.id === selectedZoom.id ? { ...z, endMs: selectedZoom.startMs + clampedMs } : z
                ),
              })
            }
            return (
              <div className="side-group">
                <div className="side-label">Selected Zoom</div>
                <div className="slider-row">
                  <div className="slider-head"><span>Scale</span><span>{selectedZoom.scale.toFixed(1)}x</span></div>
                  <input
                    type="range"
                    min={1.2}
                    max={2.6}
                    step={0.1}
                    value={selectedZoom.scale}
                    onChange={(e) => {
                      const scale = Number(e.target.value)
                      patchProj({
                        zooms: proj.zooms.map((z) => (z.id === selectedZoom.id ? { ...z, scale } : z)),
                      })
                    }}
                  />
                </div>
                <div className="slider-row">
                  <div className="slider-head"><span>Duration</span><span>{zDurSec.toFixed(1)}s</span></div>
                  <input
                    type="range"
                    min={0.4}
                    max={maxDurSec}
                    step={0.1}
                    value={Math.min(maxDurSec, zDurSec)}
                    onChange={(e) => setZoomDur(Number(e.target.value))}
                  />
                </div>
                <div className="chip-row">
                  <button type="button" className="chip-btn" onClick={() => setZoomDur(zDurSec - 0.5)}>
                    -0.5s
                  </button>
                  <button type="button" className="chip-btn" onClick={() => setZoomDur(zDurSec + 0.5)}>
                    +0.5s
                  </button>
                </div>
                <button
                  type="button"
                  className="studio-btn"
                  style={{ color: '#ff6b6b', justifyContent: 'center' }}
                  onClick={() => {
                    patchProj({ zooms: proj.zooms.filter((z) => z.id !== selectedZoom.id) })
                    setSelectedZoomId(null)
                  }}
                >
                  <Trash2 size={13} />
                  <span>Delete Zoom</span>
                </button>
              </div>
            )
          })()}

          {(exporting || exportedPath) && (
            <div className="side-group" style={{ marginTop: 'auto', padding: 10, borderRadius: 10, background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)' }}>
              {exporting ? (
                <>
                  <div className="slider-head"><span>Exporting MP4</span><span>{exportPct}%</span></div>
                  <div style={{ height: 5, borderRadius: 99, background: 'rgba(255,255,255,0.1)', overflow: 'hidden' }}>
                    <div style={{ width: `${exportPct}%`, height: '100%', background: '#ff453a', transition: 'width 0.15s ease' }} />
                  </div>
                </>
              ) : (
                <>
                  <div className="side-label" style={{ color: '#4ade80' }}>Export Complete</div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button type="button" className="studio-btn primary" style={{ flex: 1, justifyContent: 'center' }} onClick={() => api?.openFile?.(exportedPath)}>
                      Open MP4
                    </button>
                    <button type="button" className="studio-btn" style={{ flex: 1, justifyContent: 'center' }} onClick={() => api?.showInFolder?.(exportedPath)}>
                      Folder
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </aside>
      </div>

      {/* Timeline */}
      <footer className="studio-timeline">
        <div className="tl-toolbar">
          <div className="tl-left">
            <button type="button" className="studio-btn primary" onClick={togglePlay}>
              {playing ? <Pause size={13} /> : <Play size={13} />}
              <span>{playing ? 'Pause' : 'Play'}</span>
            </button>
            <span className="tl-time">{fmtMs(currentMs)} / {fmtMs(durationMs)}</span>
            <div className="chip-row" style={{ width: 170 }}>
              {[1, 1.25, 1.5, 2].map((s) => (
                <button
                  key={s}
                  type="button"
                  className={`chip-btn${proj.speed === s ? ' active' : ''}`}
                  onClick={() => patchProj({ speed: s })}
                >
                  {s}x
                </button>
              ))}
            </div>
          </div>

          <div className="tl-right">
            <button type="button" className="studio-btn" onClick={() => patchProj({ trimStartMs: Math.min(currentMs, (proj.trimEndMs || dur) - 200) })}>
              Set In
            </button>
            <button type="button" className="studio-btn" onClick={() => patchProj({ trimEndMs: Math.max(currentMs, proj.trimStartMs + 200) })}>
              Set Out
            </button>
            <button type="button" className="studio-btn" onClick={() => patchProj({ trimStartMs: 0, trimEndMs: dur })} title="Reset Trim">
              <RotateCcw size={12} />
            </button>
            <button type="button" className="studio-btn" onClick={addZoomAtPlayhead}>
              <Plus size={13} />
              <span>Add Zoom</span>
            </button>
            <button
              type="button"
              className="studio-btn"
              onClick={() => patchProj({ zooms: generateAutoZooms(events, dur, 1.45) })}
            >
              <Sparkles size={13} />
              <span>Auto-Zoom</span>
            </button>
          </div>
        </div>

        <div className="tl-tracks" ref={tracksRef}>
          <div className="tl-track" onClick={handleTrackClick}>
            <div
              className="tl-trim-region"
              style={{ left: `${trimLeftPct}%`, width: `${trimWidthPct}%` }}
            />
          </div>

          <div className="tl-track" onClick={handleTrackClick}>
            {proj.zooms.map((z) => {
              const left = (z.startMs / dur) * 100
              const width = Math.max(1.5, ((z.endMs - z.startMs) / dur) * 100)
              return (
                <div
                  key={z.id}
                  className={`tl-zoom-block${selectedZoomId === z.id ? ' selected' : ''}`}
                  style={{ left: `${left}%`, width: `${width}%` }}
                  onMouseDown={(e) => startZoomDrag(e, z, 'move')}
                  onClick={(e) => {
                    e.stopPropagation()
                    setSelectedZoomId(z.id)
                    seekTo(z.startMs)
                  }}
                >
                  <div
                    className="tl-zoom-handle left"
                    title="Drag to adjust zoom start"
                    onMouseDown={(e) => startZoomDrag(e, z, 'left')}
                  />
                  <span>{z.scale.toFixed(1)}x · {((z.endMs - z.startMs) / 1000).toFixed(1)}s</span>
                  <div
                    className="tl-zoom-handle right"
                    title="Drag to increase or decrease zoom duration"
                    onMouseDown={(e) => startZoomDrag(e, z, 'right')}
                  />
                </div>
              )
            })}
          </div>

          <div className="tl-playhead" style={{ left: `${Math.min(100, Math.max(0, playPct))}%` }} />
        </div>
      </footer>
    </div>
  )
}
