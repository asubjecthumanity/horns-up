import type { ReactNode } from 'react'
import type { DotSymbol } from '@core/types'
import { symbolPath } from '@app/chart/draw'
import { onGround } from '@app/chart/theme'
import { useSettings } from '@app/state/settings'

const paths = new Map<DotSymbol, string>()

/** The chart's own drawing of a symbol, taken down as an SVG path so panels and chart can never disagree. */
function pathOf(symbol: DotSymbol): string {
  const hit = paths.get(symbol)
  if (hit) return hit
  const out: string[] = []
  const f = (v: number): string => v.toFixed(2)
  const pen = {
    beginPath: () => undefined,
    moveTo: (x: number, y: number) => out.push(`M${f(x)} ${f(y)}`),
    lineTo: (x: number, y: number) => out.push(`L${f(x)} ${f(y)}`),
    closePath: () => out.push('Z'),
    rect: (x: number, y: number, w: number, h: number) => out.push(`M${f(x)} ${f(y)}h${f(w)}v${f(h)}h${f(-w)}Z`),
    arc: (x: number, y: number, r: number) => out.push(`M${f(x - r)} ${f(y)}a${f(r)} ${f(r)} 0 1 0 ${f(2 * r)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-2 * r)} 0Z`),
  }
  symbolPath(pen as unknown as CanvasRenderingContext2D, symbol, 9, 9, 5.6)
  const d = out.join('')
  paths.set(symbol, d)
  return d
}

/** A section's dot, exactly as it looks on the chart. */
export function SymbolMark({ symbol, color, size = 16, vacant }: { symbol: DotSymbol; color: string; size?: number; vacant?: boolean }): ReactNode {
  // Dark section colours are lifted on the lot; reading the setting redraws this when the theme changes.
  const theme = useSettings((s) => s.theme)
  const dark = theme === 'lot' || (theme === 'system' && document.documentElement.dataset.theme === 'lot')
  const ink = onGround(color, dark)
  return (
    <svg className="symbol-mark" width={size} height={size} viewBox="0 0 18 18" aria-hidden="true">
      {vacant ? (
        <path d={pathOf(symbol)} fill="none" stroke={ink} strokeWidth="1.5" strokeDasharray="2.6 1.8" />
      ) : symbol === 'ring' ? (
        <circle cx="9" cy="9" r="4.8" fill="none" stroke={ink} strokeWidth="2.4" />
      ) : (
        <path d={pathOf(symbol)} fill={ink} />
      )}
    </svg>
  )
}
