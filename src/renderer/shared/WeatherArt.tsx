import React from 'react'
import './weatherArt.css'

export type WeatherArtKind =
  | 'day-clear'
  | 'day-cloudy'
  | 'day-rain'
  | 'day-snow'
  | 'day-storm'
  | 'night-clear'
  | 'night-cloudy'
  | 'night-rain'
  | 'night-snow'
  | 'night-storm'

export interface WeatherArtTheme {
  label: string
  top: string
  bottom: string
  dark?: boolean
}

export const WEATHER_ART_THEMES: Record<WeatherArtKind, WeatherArtTheme> = {
  'day-clear': { label: 'Sunny', top: '#1565c0', bottom: '#4aa8e8' },
  'day-cloudy': { label: 'Cloudy', top: '#46698c', bottom: '#8fabc4' },
  'day-rain': { label: 'Rain', top: '#2f4a66', bottom: '#5f7f9c' },
  'day-snow': { label: 'Snow', top: '#dcecfa', bottom: '#a9c8e4', dark: true },
  'day-storm': { label: 'Thunderstorm', top: '#2b2f45', bottom: '#66637f' },
  'night-clear': { label: 'Clear night', top: '#14123a', bottom: '#373276' },
  'night-cloudy': { label: 'Cloudy night', top: '#161c33', bottom: '#3a466b' },
  'night-rain': { label: 'Night rain', top: '#0b1626', bottom: '#203a58' },
  'night-snow': { label: 'Night snow', top: '#1b2450', bottom: '#4b5a93' },
  'night-storm': { label: 'Stormy night', top: '#0c0818', bottom: '#35214f' },
}

export function resolveWeatherArtKind(condStr: string, hr = new Date().getHours()): WeatherArtKind {
  const low = condStr.toLowerCase()
  const isNight = hr < 6 || hr >= 18
  const prefix = isNight ? 'night' : 'day'
  if (/storm|thunder/.test(low)) return `${prefix}-storm`
  if (/rain|drizzle|shower/.test(low)) return `${prefix}-rain`
  if (/snow|sleet|ice/.test(low)) return `${prefix}-snow`
  if (/cloud|fog|mist|overcast/.test(low)) return `${prefix}-cloudy`
  return `${prefix}-clear`
}

const CloudShape: React.FC<{ x: number; y: number; s: number; fill: string; cls?: string }> = ({
  x,
  y,
  s,
  fill,
  cls,
}) => (
  <g className={cls}>
    <path
      transform={`translate(${x} ${y}) scale(${s})`}
      fill={fill}
      d="M20 50a20 20 0 0 1 3-40 28 28 0 0 1 52-2 22 22 0 0 1 9 42z"
    />
  </g>
)

const SunShape: React.FC<{ x: number; y: number; r: number }> = ({ x, y, r }) => (
  <>
    <g className="wa-glow">
      <circle cx={x} cy={y} r={r * 1.9} fill="#fff3b0" opacity={0.2} />
      <circle cx={x} cy={y} r={r * 1.4} fill="#fff3b0" opacity={0.35} />
    </g>
    <circle cx={x} cy={y} r={r} fill="#ffd43b" />
  </>
)

const MoonShape: React.FC<{ x: number; y: number }> = ({ x, y }) => (
  <>
    <circle className="wa-glow" cx={x} cy={y} r={44} fill="#fff" opacity={0.1} />
    <path
      transform={`translate(${x} ${y})`}
      fill="#ffeab5"
      d="M8-28A29 29 0 1 0 28 12 23 23 0 0 1 8-28z"
    />
  </>
)

const STAR_POSITIONS: [number, number][] = [
  [130, 24],
  [168, 58],
  [196, 18],
  [300, 30],
  [285, 96],
  [150, 96],
  [222, 88],
]

const Stars: React.FC = () => (
  <>
    {STAR_POSITIONS.map(([x, y], i) => (
      <circle
        key={i}
        className={i % 2 ? 'wa-glow' : undefined}
        cx={x}
        cy={y}
        r={1 + (i % 3) * 0.5}
        fill="#fff"
      />
    ))}
  </>
)

const Hills: React.FC<{ back: string; front: string }> = ({ back, front }) => (
  <>
    <path d="M0 132Q80 100 170 134T320 118V160H0Z" fill={back} />
    <path d="M0 148Q110 122 210 150T320 140V160H0Z" fill={front} />
  </>
)

const RainLines: React.FC<{ color: string }> = ({ color }) => (
  <g className="wa-rain" stroke={color} strokeWidth={2.5} strokeLinecap="round">
    {Array.from({ length: 24 }, (_, i) => (
      <path key={i} d={`M${120 + ((i * 37) % 200)} ${60 + ((i * 29) % 90)}l-5 14`} />
    ))}
  </g>
)

const SnowFlakes: React.FC = () => (
  <g className="wa-snow" fill="#fff">
    {Array.from({ length: 40 }, (_, i) => (
      <circle
        key={i}
        cx={(i * 47) % 320}
        cy={(i % 5) * 40 + (i % 3) * 7}
        r={1.5 + (i % 3)}
      />
    ))}
  </g>
)

const Bolt: React.FC = () => (
  <path className="wa-flash" fill="#ffd43b" d="M238 76l-24 40h17l-10 34 36-48h-19l14-26z" />
)

const Pine: React.FC<{ x: number; fill: string }> = ({ x, fill }) => (
  <path fill={fill} d={`M${x} 92l18 28h-9l16 26h-50l16-26h-9z`} />
)

export const WeatherArtSvg: React.FC<{ kind: WeatherArtKind; className?: string }> = ({
  kind,
  className,
}) => (
  <svg
    className={className ? `wa-svg ${className}` : 'wa-svg'}
    viewBox="0 0 320 160"
    preserveAspectRatio="xMidYMid slice"
    aria-hidden="true"
  >
    {kind === 'day-clear' && (
      <>
        <SunShape x={252} y={56} r={30} />
        <Hills back="#2f8f6b" front="#1d6b50" />
      </>
    )}
    {kind === 'day-cloudy' && (
      <>
        <SunShape x={268} y={40} r={22} />
        <CloudShape x={196} y={14} s={1.15} fill="#fff" cls="wa-drift" />
        <CloudShape x={150} y={54} s={0.8} fill="#dbe7f1" />
        <Hills back="#557a78" front="#3b5f60" />
      </>
    )}
    {kind === 'day-rain' && (
      <>
        <CloudShape x={196} y={14} s={1.15} fill="#b9c9d8" cls="wa-drift" />
        <CloudShape x={150} y={54} s={0.8} fill="#93a8bd" />
        <RainLines color="#cfeaff" />
        <Hills back="#335566" front="#22404f" />
      </>
    )}
    {kind === 'day-snow' && (
      <>
        <CloudShape x={196} y={14} s={1.15} fill="#fff" cls="wa-drift" />
        <CloudShape x={150} y={54} s={0.8} fill="#f1f7fd" />
        <Hills back="#e8f2fb" front="#fff" />
        <Pine x={272} fill="#2f5d73" />
        <SnowFlakes />
      </>
    )}
    {kind === 'day-storm' && (
      <>
        <CloudShape x={164} y={6} s={1.5} fill="#8b8aa6" cls="wa-drift" />
        <CloudShape x={232} y={34} s={1} fill="#6d6b89" />
        <RainLines color="#b9c4ee" />
        <Bolt />
        <Hills back="#33334a" front="#1f1f30" />
      </>
    )}
    {kind === 'night-clear' && (
      <>
        <Stars />
        <MoonShape x={252} y={56} />
        <Hills back="#1d1a4a" front="#0b0a22" />
      </>
    )}
    {kind === 'night-cloudy' && (
      <>
        <Stars />
        <MoonShape x={268} y={46} />
        <CloudShape x={196} y={14} s={1.15} fill="#6a759d" cls="wa-drift" />
        <CloudShape x={150} y={54} s={0.8} fill="#4d587e" />
        <Hills back="#202844" front="#11162a" />
      </>
    )}
    {kind === 'night-rain' && (
      <>
        <CloudShape x={196} y={14} s={1.15} fill="#3d5270" cls="wa-drift" />
        <CloudShape x={150} y={54} s={0.8} fill="#2e415c" />
        <RainLines color="#7fc4ff" />
        <Hills back="#12243a" front="#08111f" />
      </>
    )}
    {kind === 'night-snow' && (
      <>
        <MoonShape x={262} y={48} />
        <Hills back="#8d9bcb" front="#c3ccec" />
        <Pine x={272} fill="#141c40" />
        <SnowFlakes />
      </>
    )}
    {kind === 'night-storm' && (
      <>
        <CloudShape x={164} y={6} s={1.5} fill="#40305e" cls="wa-drift" />
        <CloudShape x={232} y={34} s={1} fill="#2d2146" />
        <RainLines color="#9d8ad6" />
        <Bolt />
        <Hills back="#1a1030" front="#0a0614" />
      </>
    )}
  </svg>
)
