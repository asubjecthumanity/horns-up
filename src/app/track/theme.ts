import { chartTheme, type ChartTheme } from '@app/chart/theme'

/** The strip uses more of the panel colours than the chart does. Read from the same tokens. */
const NAMES = {
  ground: '--ground', sunk: '--sunk', rule: '--line', edge: '--control-line', ink3: '--ink-3',
  nowInk: '--now-ink', nowSoft: '--now-soft', goSoft: '--go-soft', flagInk: '--flag-ink',
} as const
export type TrackTheme = ChartTheme & Record<keyof typeof NAMES, string>

let cached: { of: ChartTheme; theme: TrackTheme } | null = null
export function trackTheme(): TrackTheme {
  const chart = chartTheme()
  if (cached?.of === chart) return cached.theme
  const css = getComputedStyle(document.documentElement)
  const own = Object.fromEntries(Object.entries(NAMES).map(([k, v]) => [k, css.getPropertyValue(v).trim()])) as Record<keyof typeof NAMES, string>
  const theme = { ...chart, ...own }
  cached = { of: chart, theme }
  return theme
}
