/** Chart colours, read from the CSS tokens so the canvas and the panels always agree. */
const NAMES = {
  chart: '--chart', out: '--chart-out', line: '--chart-line', lineStrong: '--chart-line-strong', grid: '--chart-grid', grid4: '--chart-grid-4',
  number: '--chart-number', dotInk: '--chart-dot-ink', select: '--chart-select', ink: '--ink', ink2: '--ink-2', paper: '--paper', panel: '--panel',
  go: '--go', now: '--now', flag: '--flag', stop: '--stop',
} as const
export type ChartTheme = Record<keyof typeof NAMES, string> & { dark: boolean; font: string }

/** The colours as they stand inside one part of the page, which may carry its own data-theme. */
export function themeOf(el: Element, dark: boolean): ChartTheme {
  const css = getComputedStyle(el)
  return {
    ...(Object.fromEntries(Object.entries(NAMES).map(([k, v]) => [k, css.getPropertyValue(v).trim()])) as Record<keyof typeof NAMES, string>),
    dark,
    font: "'Atkinson Hyperlegible Next Variable', system-ui, sans-serif",
  }
}

let cached: { key: string; theme: ChartTheme } | null = null
export function chartTheme(): ChartTheme {
  const root = document.documentElement
  const key = root.dataset.theme ?? 'day'
  if (cached?.key === key) return cached.theme
  const theme = themeOf(root, key === 'lot')
  cached = { key, theme }
  return theme
}

const shades = new Map<string, string>()
/** Dark section colours vanish on the lot, so lift them until they read against it. */
export function onGround(color: string, dark: boolean): string {
  if (!dark) return color
  const hit = shades.get(color)
  if (hit) return hit
  const n = parseInt(color.slice(1), 16)
  let [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255]
  for (let i = 0; i < 12 && 0.2126 * r + 0.7152 * g + 0.0722 * b < 120; i++) {
    r += (255 - r) * 0.14
    g += (255 - g) * 0.14
    b += (255 - b) * 0.14
  }
  const out = `rgb(${Math.round(r)} ${Math.round(g)} ${Math.round(b)})`
  shades.set(color, out)
  return out
}

/** Ink that can be read on top of a dot of this colour. */
export function inkOn(color: string): string {
  const n = parseInt(color.slice(1), 16)
  return 0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255) > 150 ? '#17211c' : '#ffffff'
}
