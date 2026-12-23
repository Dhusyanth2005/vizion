import React, { useEffect, useRef, useState } from 'react'

interface WallpaperState {
  path: string
  fit: 'cover' | 'contain' | 'fill'
  muted: boolean
  volume: number
  speed: number
  paused: boolean
}

function toFileUrl(filePath: string): string {
  if (!filePath) return ''
  const norm = filePath.replace(/\\/g, '/')
  return norm.startsWith('/') ? `file://${encodeURI(norm)}` : `file:///${encodeURI(norm)}`
}

export const Wallpaper: React.FC = () => {
  const api = (window as any).wallpaperAPI
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const [state, setState] = useState<WallpaperState>({
    path: '',
    fit: 'cover',
    muted: true,
    volume: 0,
    speed: 1,
    paused: false,
  })

  useEffect(() => {
    if (!api) return
    void api.getState?.().then((s: WallpaperState | null) => {
      if (s) setState(s)
    })
    const offUpdate = api.onUpdate?.((s: WallpaperState) => setState(s))
    const offPause = api.onPause?.((paused: boolean) => {
      setState((prev) => ({ ...prev, paused }))
    })
    return () => {
      offUpdate?.()
      offPause?.()
    }
  }, [api])

  useEffect(() => {
    const v = videoRef.current
    if (!v) return
    v.muted = state.muted
    v.volume = Math.max(0, Math.min(1, state.volume / 100))
    v.playbackRate = Math.max(0.25, Math.min(2, state.speed || 1))
    if (state.paused) {
      v.pause()
    } else {
      void v.play().catch(() => { /* ignore autoplay race */ })
    }
  }, [state.muted, state.volume, state.speed, state.paused, state.path])

  if (!state.path) return null
  const isGif = /\.gif$/i.test(state.path)
  const src = toFileUrl(state.path)
  const mediaStyle: React.CSSProperties = {
    width: '100vw',
    height: '100vh',
    objectFit: 'cover',
    display: 'block',
    backgroundColor: '#000',
    pointerEvents: 'none',
    userSelect: 'none',
  }

  return isGif ? (
    <img src={src} alt="" style={mediaStyle} draggable={false} />
  ) : (
    <video
      ref={videoRef}
      src={src}
      style={mediaStyle}
      autoPlay
      loop
      playsInline
      muted={state.muted}
    />
  )
}
