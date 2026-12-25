import React, {
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type HTMLAttributes,
} from 'react'

export type GlassShape = 'pill' | 'rounded' | 'circle'

export const SHAPE_RADIUS: Record<GlassShape, number> = {
  pill: 999,
  rounded: 28,
  circle: 9999,
}

export const GLASS_DEFAULTS = {
  shape: 'pill' as GlassShape,
  scale: 32,
  aberration: 3,
  bevelDepth: 22,
  frost: 0.35,
  tint: 0.04,
}

function cn(...inputs: Array<string | false | null | undefined>) {
  return inputs.filter(Boolean).join(' ')
}

export type GlassSurfaceProps = HTMLAttributes<HTMLDivElement> & {
  /** Preset corner shape. Ignored if `radius` is set. Default "pill". */
  shape?: GlassShape
  /** Explicit corner radius in px (overrides `shape`). */
  radius?: number
  /** Displacement strength in px. */
  scale?: number
  /** Chromatic aberration spread in px. */
  aberration?: number
  /** Rim band that bends light, in px. */
  bevelDepth?: number
  /** Extra blur after refraction, in px. */
  frost?: number
  /** White body tint 0–1. */
  tint?: number
  /** Optional fixed size. Numbers are px. */
  width?: number | string
  height?: number | string
  contentClassName?: string
}

export type GlassSurfaceOptions = {
  enabled?: boolean
  width?: number | string
  height?: number | string
  borderRadius?: number
  borderWidth?: number
  brightness?: number
  opacity?: number
  blur?: number
  displace?: number
  backgroundOpacity?: number
  saturation?: number
  distortionScale?: number
  redOffset?: number
  greenOffset?: number
  blueOffset?: number
  xChannel?: 'R' | 'G' | 'B'
  yChannel?: 'R' | 'G' | 'B'
  mixBlendMode?: CSSProperties['mixBlendMode']
  refraction?: boolean
  clipPath2d?: string
  edgeInsetX?: number
  bezelWidth?: number
  animating?: boolean
  tintColor?: string
  bottomBoost?: number
  resizeDebounceMs?: number
  resizeThresholdW?: number
  stretchToleranceW?: number
  notchShape?: boolean
  keepFilterWhileAnimating?: boolean
  prewarm?: {
    w: number
    h: number
    radius: number
    bezel: number
    scale: number
    clipPath2d?: string
  }
}

export type GlassSurfaceSvgData = {
  filterId: string
  filterSvg: string
}

export type BackdropWallpaperData = {
  dataUrl: string
  screenW: number
  screenH: number
  winX: number
  winY: number
}

export function useBackdropWallpaper(enabled = true): BackdropWallpaperData | null {
  const [wallpaper, setWallpaper] = useState<BackdropWallpaperData | null>(null)

  useEffect(() => {
    if (!enabled) {
      setWallpaper(null)
      return
    }
    const api = (window as any).electronAPI
    let cancelled = false

    api?.getBackdropWallpaper?.()?.then((data: BackdropWallpaperData | null) => {
      if (!cancelled && data?.dataUrl) setWallpaper(data)
    }).catch(() => {})

    const unsub = api?.onBackdropWallpaper?.((data: BackdropWallpaperData | null) => {
      if (!cancelled) setWallpaper(data?.dataUrl ? data : null)
    })

    return () => {
      cancelled = true
      if (typeof unsub === 'function') unsub()
    }
  }, [enabled])

  return wallpaper
}

export const GlassBackdropLayer: React.FC<{
  wallpaper: BackdropWallpaperData | null
  offsetX?: number
  offsetY?: number
  imgRef?: React.Ref<HTMLImageElement>
  backdropFilter?: string
  backgroundColor?: string
  boxShadow?: string
}> = ({ wallpaper, offsetX, offsetY, imgRef, backdropFilter, backgroundColor, boxShadow }) => (
  <>
    {wallpaper?.dataUrl && (
      offsetX !== undefined && offsetY !== undefined ? (
        <div
          data-glass-layer="true"
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: 0,
            borderRadius: 'inherit',
            overflow: 'hidden',
            pointerEvents: 'none',
            zIndex: -2,
          }}
        >
          <img
            ref={imgRef}
            src={wallpaper.dataUrl}
            alt=""
            draggable={false}
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              transform: `translate3d(${-(wallpaper.winX + offsetX)}px, ${-(wallpaper.winY + offsetY)}px, 0)`,
              width: wallpaper.screenW,
              height: wallpaper.screenH,
              maxWidth: 'none',
              pointerEvents: 'none',
              userSelect: 'none',
            }}
          />
        </div>
      ) : (
        <div
          data-glass-layer="true"
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: 0,
            borderRadius: 'inherit',
            pointerEvents: 'none',
            zIndex: -2,
            backgroundImage: `url("${wallpaper.dataUrl}")`,
            backgroundAttachment: 'fixed',
            backgroundPosition: `${-wallpaper.winX}px ${-wallpaper.winY}px`,
            backgroundSize: `${wallpaper.screenW}px ${wallpaper.screenH}px`,
            backgroundRepeat: 'no-repeat',
          }}
        />
      )
    )}
    <div
      data-glass-layer="true"
      aria-hidden="true"
      style={{
        position: 'absolute',
        inset: 0,
        borderRadius: 'inherit',
        pointerEvents: 'none',
        zIndex: -1,
        backdropFilter,
        WebkitBackdropFilter: backdropFilter,
        background: backgroundColor,
        boxShadow,
      }}
    />
  </>
)

/**
 * Liquid glass surface. A Snell's-law displacement map bends whatever sits
 * behind the element through an SVG filter used as `backdrop-filter`.
 * Chromium refracts; Safari, Firefox and reduced-transparency fall back to
 * frosted glass.
 */
export default function GlassSurface({
  children,
  className,
  contentClassName,
  shape = GLASS_DEFAULTS.shape,
  radius,
  scale = GLASS_DEFAULTS.scale,
  aberration = GLASS_DEFAULTS.aberration,
  bevelDepth = GLASS_DEFAULTS.bevelDepth,
  frost = GLASS_DEFAULTS.frost,
  tint = GLASS_DEFAULTS.tint,
  width,
  height,
  style,
  ...rest
}: GlassSurfaceProps) {
  const corner = radius ?? SHAPE_RADIUS[shape]
  const reactId = useId().replace(/:/g, '')
  const rootRef = useRef<HTMLDivElement>(null)
  const blobRef = useRef<string | null>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [filter, setFilter] = useState<{ id: string; svg: string; w: number; h: number } | null>(null)
  const filterIdRef = useRef<string | null>(null)
  filterIdRef.current = filter?.id ?? null
  const [mode, setMode] = useState<'pending' | 'simple' | 'opaque'>('pending')

  useEffect(() => {
    if (prefersReducedTransparency()) setMode('opaque')
    else if (isSafariLike() || !supportsUrlBackdropFilter()) setMode('simple')
  }, [])

  useEffect(() => {
    const el = rootRef.current
    if (!el || mode !== 'pending') return
    const ro = new ResizeObserver(([entry]) => {
      if (!entry) return
      const box = entry.borderBoxSize?.[0]
      const w = box?.inlineSize ?? entry.contentRect.width
      const h = box?.blockSize ?? entry.contentRect.height
      setSize({
        w: Math.max(1, Math.round(w)),
        h: Math.max(1, Math.round(h)),
      })
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [mode])

  useEffect(() => {
    if (mode !== 'pending' || size.w <= 1 || size.h <= 1) return
    let cancelled = false

    // Debounce so resizing/animating doesn't rebuild the map every frame.
    const timer = window.setTimeout(async () => {
      const mapUrl = await generateDisplacementBlobUrl({
        width: size.w,
        height: size.h,
        radius: Math.min(corner, size.w / 2, size.h / 2),
        bevelDepth: Math.min(bevelDepth, Math.min(size.w, size.h) / 2),
        dpr: Math.min(window.devicePixelRatio || 1, 2),
      })
      await new Promise<void>((resolve) => {
        const img = new Image()
        img.onload = img.onerror = () => resolve()
        img.src = mapUrl
      })
      if (cancelled) return
      blobRef.current = mapUrl

      // Fresh id each rebuild: browsers cache filter output by id.
      const id = `lg-${reactId}-${size.w}x${size.h}-${Date.now().toString(36)}`
      setFilter({
        id,
        w: size.w,
        h: size.h,
        svg: buildFilterSvg({
          id,
          mapUrl,
          width: size.w,
          height: size.h,
          scale,
          aberration,
          frost,
        }),
      })
    }, 60)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [mode, size.w, size.h, corner, bevelDepth, scale, aberration, frost, reactId])

  useEffect(
    () => () => {
      blobRef.current = null
    },
    [],
  )

  const backdrop =
    mode === 'opaque'
      ? 'none'
      : mode === 'simple'
        ? 'blur(20px) saturate(1.4)'
        : filter
          ? `url(#${filter.id}) blur(0.5px) saturate(1.85) brightness(1.02)`
          : 'blur(10px) saturate(1.6) brightness(1.04)'

  const sizeStyle: CSSProperties = {
    width: typeof width === 'number' ? `${width}px` : width,
    height: typeof height === 'number' ? `${height}px` : height,
  }

  return (
    <div
      ref={rootRef}
      data-refract={mode === 'pending' && filter ? 'true' : 'false'}
      className={cn(
        'relative overflow-hidden',
        mode === 'simple' && 'bg-white/70 dark:bg-neutral-900/60',
        mode === 'opaque' && 'bg-white dark:bg-neutral-900',
        className,
      )}
      style={{
        position: 'relative',
        overflow: 'hidden',
        borderRadius: corner,
        backgroundColor:
          mode === 'pending' ? `rgb(255 255 255 / ${tint})` : undefined,
        backdropFilter: backdrop,
        WebkitBackdropFilter: backdrop,
        ...sizeStyle,
        ...style,
      }}
      {...rest}
    >
      {filter ? (
        <span
          key={filter.id}
          aria-hidden
          className="pointer-events-none absolute size-0 overflow-hidden"
          style={{
            pointerEvents: 'none',
            position: 'absolute',
            width: 0,
            height: 0,
            overflow: 'hidden',
          }}
          dangerouslySetInnerHTML={{ __html: filter.svg }}
        />
      ) : null}
      {contentClassName ? (
        <div className={contentClassName}>{children}</div>
      ) : (
        children
      )}
    </div>
  )
}

export { GlassSurface }

/**
 * Liquid glass refraction hook for existing containers (Taskbar, Island, Settings).
 */
export function useGlassSurface({
  enabled = true,
  borderRadius = 999,
  displace = GLASS_DEFAULTS.frost,
  backgroundOpacity = GLASS_DEFAULTS.tint,
  saturation = 1.85,
  distortionScale = GLASS_DEFAULTS.scale,
  redOffset = 0,
  greenOffset = 0,
  blueOffset = GLASS_DEFAULTS.aberration,
  refraction = true,
  clipPath2d,
  edgeInsetX = 0,
  bezelWidth = GLASS_DEFAULTS.bevelDepth,
  animating = false,
  tintColor = '255 255 255',
  bottomBoost = 1,
  resizeDebounceMs = 120,
  resizeThresholdW = 6,
  stretchToleranceW = 60,
  notchShape = false,
  keepFilterWhileAnimating = false,
  prewarm,
}: GlassSurfaceOptions) {
  const reactId = useId().replace(/:/g, '')
  const ref = useRef<HTMLDivElement>(null)
  const blobRef = useRef<string | null>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [filter, setFilter] = useState<{ id: string; svg: string; w: number; h: number } | null>(null)
  const filterIdRef = useRef<string | null>(null)
  filterIdRef.current = filter?.id ?? null
  const [mode, setMode] = useState<'pending' | 'simple' | 'opaque'>('pending')

  useEffect(() => {
    if (prefersReducedTransparency()) setMode('opaque')
    else if (isSafariLike() || !supportsUrlBackdropFilter()) setMode('simple')
  }, [])

  useEffect(() => {
    if (animating && !keepFilterWhileAnimating) {
      setFilter(null)
    }
  }, [animating, keepFilterWhileAnimating])

  useEffect(() => {
    if (!enabled || animating || mode !== 'pending') return
    const el = ref.current
    if (!el) return

    let timer: number | null = null
    const update = (w: number, h: number) => {
      const nw = Math.max(1, Math.round(w))
      const nh = Math.max(1, Math.round(h))
      if (nw <= 1 || nh <= 1) return
      if (size.w === 0 && size.h === 0) {
        setSize({ w: nw, h: nh })
        return
      }
      if (timer !== null) window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        timer = null
        setSize((prev) =>
          Math.abs(prev.w - nw) < resizeThresholdW && Math.abs(prev.h - nh) < 4 ? prev : { w: nw, h: nh },
        )
      }, resizeDebounceMs)
    }

    const rect = el.getBoundingClientRect()
    if (rect.width > 1 && rect.height > 1) {
      const rw = Math.max(1, Math.round(rect.width))
      const rh = Math.max(1, Math.round(rect.height))
      setSize((prev) =>
        Math.abs(prev.w - rw) < 6 && Math.abs(prev.h - rh) < 4 ? prev : { w: rw, h: rh },
      )
    }

    const ro = new ResizeObserver(([entry]) => {
      if (!entry) return
      const box = entry.borderBoxSize?.[0]
      const rw = box?.inlineSize ?? entry.contentRect.width
      const rh = box?.blockSize ?? entry.contentRect.height
      if (filterIdRef.current && rw > 1 && rh > 1) {
        const feImg = document.getElementById(`${filterIdRef.current}-img`)
        if (feImg) {
          feImg.setAttribute('width', rw.toFixed(2))
          feImg.setAttribute('height', rh.toFixed(2))
        }
      }
      update(rw, rh)
    })
    ro.observe(el)
    return () => {
      ro.disconnect()
      if (timer !== null) window.clearTimeout(timer)
    }
  }, [enabled, animating, mode])

  const refractive = enabled && refraction && !animating && mode === 'pending'
  const scale = Math.max(0, Math.abs(distortionScale))
  const aberration = Math.max(0, Math.abs(blueOffset - redOffset), Math.abs(greenOffset))
  const frost = Math.max(0, displace)

  const filterCacheRef = useRef<Map<string, { id: string; w: number; h: number; svg: string }>>(new Map())

  const prewarmKey = prewarm
    ? `${prewarm.w}x${prewarm.h}|${Math.round(prewarm.radius)}|${Math.round(prewarm.bezel)}|${edgeInsetX}|${bottomBoost}|${notchShape ? 1 : 0}|${Math.round(Math.abs(prewarm.scale))}|${Math.round(aberration)}|${frost.toFixed(2)}`
    : ''

  useEffect(() => {
    if (!enabled || !refraction || mode !== 'pending' || !prewarm || !prewarmKey) return
    if (filterCacheRef.current.has(prewarmKey)) return
    let cancelled = false
    const timer = window.setTimeout(async () => {
      if (cancelled || filterCacheRef.current.has(prewarmKey)) return
      try {
        const innerW = Math.max(2, prewarm.w - Math.max(0, edgeInsetX) * 2)
        const mapUrl = await generateDisplacementBlobUrl({
          width: prewarm.w,
          height: prewarm.h,
          radius: Math.min(prewarm.radius, innerW / 2, prewarm.h / 2),
          bevelDepth: Math.min(prewarm.bezel, Math.min(innerW, prewarm.h) / 2),
          edgeInsetX,
          clipPath2d: prewarm.clipPath2d,
          bottomBoost,
          notchShape,
          dpr: 1,
        })
        await new Promise<void>((resolve) => {
          const img = new Image()
          img.onload = img.onerror = () => resolve()
          img.src = mapUrl
        })
        if (cancelled || filterCacheRef.current.has(prewarmKey)) return
        const id = `lg-${reactId}-${prewarm.w}x${prewarm.h}-pw`
        const entry = {
          id,
          w: prewarm.w,
          h: prewarm.h,
          svg: buildFilterSvg({
            id,
            mapUrl,
            width: prewarm.w,
            height: prewarm.h,
            scale: Math.max(0, Math.abs(prewarm.scale)),
            aberration,
            frost,
          }),
        }
        if (filterCacheRef.current.size >= 6) {
          const firstKey = filterCacheRef.current.keys().next().value
          if (firstKey) filterCacheRef.current.delete(firstKey)
        }
        filterCacheRef.current.set(prewarmKey, entry)

        // One-shot GPU shader warmup: mount the SVG filter & paint a 1x1 invisible
        // element for ~2 frames so Skia uploads the texture & compiles feDisplacementMap
        // BEFORE the user's first hover, then remove it immediately (zero ongoing cost).
        const host = document.createElement('div')
        host.setAttribute('aria-hidden', 'true')
        host.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0.01;pointer-events:none;overflow:hidden;z-index:-9999;'
        host.innerHTML = `<svg width="0" height="0" style="position:absolute">${entry.svg}</svg><div style="width:1px;height:1px;backdrop-filter:url(#${entry.id});-webkit-backdrop-filter:url(#${entry.id});"></div>`
        document.body.appendChild(host)
        window.setTimeout(() => {
          host.remove()
        }, 120)
      } catch { /* ignore prewarm errors */ }
    }, 700)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [enabled, refraction, mode, prewarmKey, edgeInsetX, bottomBoost, notchShape, aberration, frost, reactId])

  useEffect(() => {
    if (!refractive || size.w <= 1 || size.h <= 1) return
    const cacheKey = `${size.w}x${size.h}|${Math.round(borderRadius)}|${Math.round(bezelWidth)}|${edgeInsetX}|${bottomBoost}|${notchShape ? 1 : 0}|${Math.round(scale)}|${Math.round(aberration)}|${frost.toFixed(2)}`
    const cached = filterCacheRef.current.get(cacheKey)
    if (cached) {
      setFilter(cached)
      return
    }
    let cancelled = false

    const build = async () => {
      const innerW = Math.max(2, size.w - Math.max(0, edgeInsetX) * 2)
      const mapUrl = await generateDisplacementBlobUrl({
        width: size.w,
        height: size.h,
        radius: Math.min(borderRadius, innerW / 2, size.h / 2),
        bevelDepth: Math.min(bezelWidth, Math.min(innerW, size.h) / 2),
        edgeInsetX,
        clipPath2d,
        bottomBoost,
        notchShape,
        dpr: 1,
      })
      await new Promise<void>((resolve) => {
        const img = new Image()
        img.onload = img.onerror = () => resolve()
        img.src = mapUrl
      })
      if (cancelled) return
      blobRef.current = mapUrl

      const id = `lg-${reactId}-${size.w}x${size.h}-${Date.now().toString(36)}`
      const entry = {
        id,
        w: size.w,
        h: size.h,
        svg: buildFilterSvg({
          id,
          mapUrl,
          width: size.w,
          height: size.h,
          scale,
          aberration,
          frost,
        }),
      }
      if (filterCacheRef.current.size >= 6) {
        const firstKey = filterCacheRef.current.keys().next().value
        if (firstKey) filterCacheRef.current.delete(firstKey)
      }
      filterCacheRef.current.set(cacheKey, entry)
      setFilter(entry)
    }
    void build()

    return () => {
      cancelled = true
    }
  }, [refractive, size.w, size.h, borderRadius, bezelWidth, edgeInsetX, clipPath2d, bottomBoost, notchShape, scale, aberration, frost, reactId])

  useEffect(
    () => () => {
      blobRef.current = null
    },
    [],
  )

  if (!enabled) {
    return {
      ref,
      svgData: null as GlassSurfaceSvgData | null,
      backgroundColor: undefined,
      backdropFilter: undefined,
      boxShadow: undefined,
    }
  }

  const liveRect = ref.current?.getBoundingClientRect()
  const liveW = liveRect ? Math.round(liveRect.width) : size.w
  const liveH = liveRect ? Math.round(liveRect.height) : size.h
  const filterMatchesSize = Boolean(
    filter &&
      Math.abs(filter.w - liveW) < stretchToleranceW &&
      Math.abs(filter.h - liveH) < 12,
  )

  const useCachedWhileAnim = Boolean(keepFilterWhileAnimating && animating && filter)
  const backdropFilter =
    mode === 'opaque'
      ? 'none'
      : mode === 'simple' || !refraction
        ? 'blur(20px) saturate(1.4)'
        : (refractive && filter && filterMatchesSize) || useCachedWhileAnim
          ? `url(#${filter!.id}) saturate(${Math.max(1.35, saturation)}) brightness(1.03)`
          : `saturate(${Math.max(1.35, saturation)}) brightness(1.03)`

  const backgroundColor =
    mode === 'pending' ? `rgb(${tintColor} / ${backgroundOpacity})` : undefined

  const boxShadow = [
    'inset 0 1px 0 0 rgba(255, 255, 255, 0.28)',
    'inset 0 -1px 0 0 rgba(255, 255, 255, 0.12)',
    '0 12px 32px rgba(0, 0, 0, 0.35)',
  ].join(', ')

  return {
    ref,
    svgData: filter ? { filterId: filter.id, filterSvg: filter.svg } : null,
    backgroundColor,
    backdropFilter,
    boxShadow,
  }
}

export const GlassSurfaceSvg: React.FC<{ data: GlassSurfaceSvgData | null }> = ({ data }) => {
  if (!data?.filterSvg) return null
  return (
    <span
      key={data.filterId}
      aria-hidden="true"
      style={{
        pointerEvents: 'none',
        position: 'absolute',
        width: 0,
        height: 0,
        overflow: 'hidden',
      }}
      dangerouslySetInnerHTML={{ __html: data.filterSvg }}
    />
  )
}

function supportsUrlBackdropFilter() {
  if (typeof CSS === 'undefined' || !CSS.supports) return false
  return (
    CSS.supports('backdrop-filter', 'url(#x)') ||
    CSS.supports('-webkit-backdrop-filter', 'url(#x)')
  )
}

function prefersReducedTransparency() {
  if (typeof window === 'undefined' || !window.matchMedia) return false
  return window.matchMedia('(prefers-reduced-transparency: reduce)').matches
}

function isSafariLike() {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent
  return /Safari/.test(ua) && !/Chrome|Chromium|Edg|OPR/.test(ua)
}

/* ---------------------------------------------------------------------------
 * Displacement map
 * R = horizontal bend, G = vertical bend, B = rim specular, A = shape mask.
 * Neutral grey (128) means zero displacement.
 * ------------------------------------------------------------------------- */

type DisplacementOptions = {
  width: number
  height: number
  radius: number
  bevelDepth: number
  edgeInsetX?: number
  clipPath2d?: string
  gain?: number
  light?: { x: number; y: number }
  dpr?: number
  bottomBoost?: number
  notchShape?: boolean
  keepFilterWhileAnimating?: boolean
  prewarm?: {
    w: number
    h: number
    radius: number
    bezel: number
    scale: number
    clipPath2d?: string
  }
}

/** Signed distance to a rounded box centred at the origin. <0 inside. */
function sdRoundedBox(px: number, py: number, halfW: number, halfH: number, r: number) {
  const qx = Math.abs(px) - halfW + r
  const qy = Math.abs(py) - halfH + r
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0))
  const inside = Math.min(Math.max(qx, qy), 0)
  return inside + outside - r
}

/** Signed distance to a top-attached notch silhouette (concave top ears, open top, rounded bottom). <0 inside. */
function sdNotchBox(x: number, y: number, w: number, h: number, ear: number, r: number) {
  const ax = x < w / 2 ? x : w - x
  if (y < ear) {
    const t = Math.sqrt(Math.max(0, y) / ear)
    const xEdge = (2 * t - t * t) * ear
    const normalScale = t / (Math.hypot(t, 1 - t) || 1)
    return (xEdge - ax) * normalScale
  }
  const qx = ear + r - ax
  const qy = y - (h - r)
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0))
  const inside = Math.min(Math.max(qx, qy), 0)
  return inside + outside - r
}

/** Squircle-dome slope -> Snell's-law bend. `x` = 0 at the rim, 1 at centre. */
function bendFromDepth(x: number) {
  const u = 1 - Math.min(1, Math.max(0, x))
  const denom = (1 - u ** 4) ** 0.75
  if (denom < 1e-6) return 0
  const thetaI = Math.atan(Math.min(u ** 3 / denom, 8))
  const sinT = Math.sin(thetaI) / 1.5
  if (sinT >= 1) return Math.sin(thetaI)
  return Math.sin(thetaI - Math.asin(sinT))
}

/** phi(d) = integral of bend along the distance from the rim. */
function buildPhiTable(bevelPx: number) {
  const n = Math.max(1, Math.ceil(bevelPx))
  const phi = new Float32Array(n + 1)
  for (let d = 1; d <= n; d++) phi[d] = phi[d - 1] + bendFromDepth(d / n)
  return phi
}

function samplePhi(phi: Float32Array, depth: number) {
  const max = phi.length - 1
  if (depth <= 0) return phi[0]
  if (depth >= max) return phi[max]
  const i = Math.floor(depth)
  const f = depth - i
  return phi[i] * (1 - f) + phi[i + 1] * f
}

function computeDisplacementData(opts: DisplacementOptions) {
  const dpr = opts.dpr ?? 1
  const gain = opts.gain ?? 1.25
  const bottomBoost = opts.bottomBoost ?? 1
  const light = opts.light ?? { x: -0.55, y: -0.85 }
  const lightLen = Math.hypot(light.x, light.y) || 1
  const lx = light.x / lightLen
  const ly = light.y / lightLen

  const W = Math.max(1, Math.round(opts.width * dpr))
  const H = Math.max(1, Math.round(opts.height * dpr))
  const insetX = Math.max(0, (opts.edgeInsetX ?? 0) * dpr)
  const isNotch = Boolean(opts.notchShape && insetX > 0)
  const halfW = Math.max(1, W / 2 - insetX)
  const halfH = H / 2
  const centerX = W / 2
  const r = Math.min(opts.radius * dpr, halfW, halfH)
  const bevel = Math.max(1, opts.bevelDepth * dpr)
  const phi = buildPhiTable(bevel)
  const sdf = (x: number, y: number) =>
    isNotch
      ? sdNotchBox(x + 0.5, y + 0.5, W, H, insetX, r)
      : sdRoundedBox(x - centerX + 0.5, y - halfH + 0.5, halfW, halfH, r)

  const field = new Float32Array(W * H)
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const d = sdf(x, y)
      field[y * W + x] = d > 0 ? 0 : samplePhi(phi, Math.min(bevel, -d))
    }
  }

  const data = new Uint8ClampedArray(W * H * 4)
  for (let y = 0; y < H; y++) {
    const py = y - halfH + 0.5
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) << 2
      const d = sdf(x, y)

      if (d > 0) {
        data[i] = 128
        data[i + 1] = 128
        data[i + 2] = 0
        data[i + 3] = 255
        continue
      }

      const x0 = Math.max(0, x - 1)
      const x1 = Math.min(W - 1, x + 1)
      const y0 = Math.max(0, y - 1)
      const y1 = Math.min(H - 1, y + 1)
      const dPhiX = (field[y * W + x1] - field[y * W + x0]) / (x1 - x0 || 1)
      const dPhiY = (field[y1 * W + x] - field[y0 * W + x]) / (y1 - y0 || 1)

      const bottomFactor = bottomBoost > 1 && py > 0
        ? 1 + (bottomBoost - 1) * Math.min(1, py / Math.max(1, halfH))
        : 1
      const dx = Math.max(-1, Math.min(1, dPhiX * gain * bottomFactor))
      const dy = Math.max(-1, Math.min(1, dPhiY * gain * bottomFactor))

      let specular = 0
      if (d >= -bevel) {
        const gx = sdf(Math.min(W - 1, x + 1), y) - sdf(Math.max(0, x - 1), y)
        const gy = sdf(x, Math.min(H - 1, y + 1)) - sdf(x, Math.max(0, y - 1))
        const len = Math.hypot(gx, gy) || 1
        const dot = (gx / len) * lx + (gy / len) * ly
        const rim = 1 - Math.min(1, -d / bevel)
        specular = (Math.max(0, dot) + Math.max(0, -dot) * 0.35) * rim
      }

      data[i] = 128 + dx * 127
      data[i + 1] = 128 + dy * 127
      data[i + 2] = Math.round(specular * 255)
      data[i + 3] = 255
    }
  }

  return { data, width: W, height: H }
}

/** Bounded LRU cache for displacement PNG blob URLs keyed by rounded geometry. */
const _sdfBlobCache = new Map<string, string>()
const MAX_SDF_CACHE = 32

/** PNG blob URL for feImage (WebKit rejects data: URIs inside feImage). */
async function generateDisplacementBlobUrl(opts: DisplacementOptions) {
  const key = `${Math.round(opts.width)}x${Math.round(opts.height)}r${Math.round(opts.radius)}b${Math.round(opts.bevelDepth)}x${Math.round(opts.edgeInsetX ?? 0)}n${opts.notchShape ? 1 : 0}bb${opts.bottomBoost ?? 1}d${opts.dpr ?? 1}${opts.clipPath2d ? `:${opts.clipPath2d.length}` : ''}`
  const cached = _sdfBlobCache.get(key)
  if (cached) {
    _sdfBlobCache.delete(key)
    _sdfBlobCache.set(key, cached)
    return cached
  }
  const { data, width, height } = computeDisplacementData(opts)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2d context unavailable')
  ctx.putImageData(new ImageData(data, width, height), 0, 0)
  if (opts.clipPath2d && typeof Path2D !== 'undefined') {
    const dpr = opts.dpr ?? 1
    ctx.save()
    ctx.globalCompositeOperation = 'destination-in'
    ctx.scale(dpr, dpr)
    ctx.fillStyle = '#ffffff'
    ctx.fill(new Path2D(opts.clipPath2d))
    ctx.globalCompositeOperation = 'destination-over'
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.fillStyle = '#808000'
    ctx.fillRect(0, 0, width, height)
    ctx.restore()
  }
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/png'),
  )
  if (!blob) throw new Error('Failed to encode displacement map')
  const url = URL.createObjectURL(blob)
  if (_sdfBlobCache.size >= MAX_SDF_CACHE) {
    const oldest = _sdfBlobCache.keys().next().value
    if (oldest) {
      const oldUrl = _sdfBlobCache.get(oldest)
      _sdfBlobCache.delete(oldest)
      if (oldUrl) URL.revokeObjectURL(oldUrl)
    }
  }
  _sdfBlobCache.set(key, url)
  return url
}

/* ---------------------------------------------------------------------------
 * SVG filter
 * ------------------------------------------------------------------------- */

type FilterOptions = {
  id: string
  mapUrl: string
  width: number
  height: number
  scale: number
  aberration: number
  frost: number
}

function buildFilterSvg({ id, mapUrl, width, height, scale, aberration, frost }: FilterOptions) {
  const pad = Math.ceil(scale + aberration + 4)
  const px = (pad / Math.max(1, width)) * 100
  const py = (pad / Math.max(1, height)) * 100
  const region = `x="-${px.toFixed(3)}%" y="-${py.toFixed(3)}%" width="${(100 + 2 * px).toFixed(3)}%" height="${(100 + 2 * py).toFixed(3)}%"`

  const map = `<feFlood flood-color="rgb(128,128,0)" result="neutral"/><feImage id="${id}-img" href="${mapUrl}" xlink:href="${mapUrl}" x="0" y="0" width="${width}" height="${height}" result="rawMap" preserveAspectRatio="none"/><feMerge result="map"><feMergeNode in="neutral"/><feMergeNode in="rawMap"/></feMerge>`
  const displace = (s: number, result: string) =>
    `<feDisplacementMap in="SourceGraphic" in2="map" scale="${s}" xChannelSelector="R" yChannelSelector="G" result="${result}"/>`

  const body =
    aberration <= 0
      ? `${displace(scale, 'rgb')}`
      : `${displace(scale + aberration, 'dispR')}
  <feColorMatrix in="dispR" type="matrix" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="red"/>
  ${displace(scale, 'dispG')}
  <feColorMatrix in="dispG" type="matrix" values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0" result="green"/>
  ${displace(Math.max(0, scale - aberration), 'dispB')}
  <feColorMatrix in="dispB" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0" result="blue"/>
  <feBlend in="red" in2="green" mode="screen" result="rg"/>
  <feBlend in="rg" in2="blue" mode="screen" result="rgb"/>`

  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="0" height="0" aria-hidden="true" style="position:absolute;width:0;height:0;overflow:hidden"><filter id="${id}" color-interpolation-filters="sRGB" ${region}>
  ${map}
  ${body}
  <feGaussianBlur in="rgb" stdDeviation="${frost}" edgeMode="duplicate"/>
</filter></svg>`
}
