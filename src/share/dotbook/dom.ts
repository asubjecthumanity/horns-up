/** Building the page by hand. Words always go in as text, never as markup. */

type Props = Partial<Omit<HTMLButtonElement & HTMLInputElement & HTMLTextAreaElement, 'style' | 'type'>> & { type?: string; htmlFor?: string; aria?: Record<string, string> }
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: (Node | string | null | false)[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag)
  const { aria, ...rest } = props
  Object.assign(el, rest)
  for (const k in aria) el.setAttribute(k === 'role' ? k : `aria-${k}`, aria[k]!)
  for (const c of children) if (c) el.append(c)
  return el
}
const SHAPES: Record<string, string> = {
  left: 'M15 4 7 12l8 8', right: 'm9 4 8 8-8 8', down: 'm5 9 7 7 7-7', close: 'm6 6 12 12M18 6 6 18',
  play: 'M7 4v16l13-8z', pause: 'M8 4v16M16 4v16', again: 'M5 5v5h5M5.5 10a7.5 7.5 0 1 1-.6 5',
  sun: 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2m0-14-2 2M7 17l-2 2', moon: 'M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z',
}
export function icon(name: string, size = 24): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  const path = document.createElementNS(ns, 'path')
  const solid = name === 'play'
  for (const [k, v] of Object.entries({ width: size, height: size, viewBox: '0 0 24 24', fill: solid ? 'currentColor' : 'none', stroke: 'currentColor', 'stroke-width': name === 'pause' ? 5 : 2.4, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) svg.setAttribute(k, String(v))
  path.setAttribute('d', SHAPES[name]!)
  svg.append(path)
  return svg
}
