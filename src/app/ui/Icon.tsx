import type { ReactNode } from 'react'

/** Drawn on an 18-unit square. Dots are people, dashes are paths, matching the chart. */
const d = (r: number, ...at: [number, number][]): ReactNode => at.map(([x, y], i) => <circle key={i} cx={x} cy={y} r={r} fill="currentColor" stroke="none" />)

const ICONS = {
  select: <path d="M4 2.8 14 9l-4.4 1.1L7.4 14z" />,
  hand: <path d="M6 9V4.6a1.1 1.1 0 0 1 2.2 0V8m0-3.9a1.1 1.1 0 0 1 2.2 0V8m0-2.8a1.1 1.1 0 0 1 2.2 0V11c0 2.6-1.6 4.3-4 4.3-2 0-3-.9-4-2.7L3.3 10.1a1.1 1.1 0 0 1 1.9-1.1L6 10" />,
  line: <>{d(1.5, [3, 14], [7, 10.7], [11, 7.3], [15, 4])}</>,
  arc: <>{d(1.5, [2.8, 12.8], [5, 7.6], [9, 5.4], [13, 7.6], [15.2, 12.8])}</>,
  curve: <>{d(1.4, [2.5, 11], [5.2, 7], [8.2, 8], [10.2, 11], [13, 12], [15.5, 8])}</>,
  circle: <>{d(1.4, [9, 3], [13.2, 4.8], [15, 9], [13.2, 13.2], [9, 15], [4.8, 13.2], [3, 9], [4.8, 4.8])}</>,
  ellipse: <>{d(1.3, [9, 5], [13, 6], [15.6, 9], [13, 12], [9, 13], [5, 12], [2.4, 9], [5, 6])}</>,
  block: <>{d(1.4, [4, 4], [9, 4], [14, 4], [4, 9], [9, 9], [14, 9], [4, 14], [9, 14], [14, 14])}</>,
  polygon: <>{d(1.3, [9, 3], [15.2, 14], [2.8, 14], [6, 8.5], [12, 8.5], [9, 14])}</>,
  star: <path d="m9 2.6 1.9 4.3 4.7.5-3.5 3.1 1 4.6L9 12.7l-4.1 2.4 1-4.6L2.4 7.4l4.7-.5z" />,
  spiral: <path d="M9 9.5a1.3 1.3 0 0 1 1.3-1.3c1.7 0 2.5 1.2 2.5 2.5 0 2-1.7 3.4-3.8 3.4-2.9 0-4.8-2-4.8-4.8C4.2 5.8 6.8 3.4 10.2 3.4c2.9 0 5 1.7 5.5 4.3" />,
  freehand: <path d="M2.5 12c2-6 4-7.5 5.5-6s-2 6 .5 6.5S11 5.5 15.5 5" />,
  follow: <>{d(1.5, [3, 14.5], [3, 10.5])}<path d="M3 7.5V6.2C3 4.4 4.2 3.3 6 3.3h7.5" strokeDasharray="2.2 1.7" /><path d="m11.8 1 2.7 2.3-2.7 2.3" /></>,
  gate: <>{d(1.6, [4, 14])}<path d="M4 14V3.5" /><path d="M6.5 4.2c4 .6 6.6 3.2 7.3 7" strokeDasharray="2.2 1.7" /><path d="m11.7 9.7 2.2 2.2 1.9-2.5" /></>,
  measure: <path d="m2.5 12.5 10-10 3 3-10 10zM5.5 9.5 7 11m.5-3.5L9 9m.5-3.5L11 7" />,
  pencil: <path d="m3 15 .8-3.3L12 3.5l2.5 2.5-8.2 8.2zM10.5 5l2.5 2.5" />,
  prop: <path d="M3 6.5 9 3.5l6 3v6l-6 3-6-3zM3 6.5l6 3 6-3M9 9.5v6" />,
  play: <path d="M5 3.2v11.6L14.5 9z" fill="currentColor" />,
  pause: <path d="M5.5 3.5v11M12.5 3.5v11" strokeWidth="3" />,
  toStart: <path d="M4 3.5v11M14 3.5 7 9l7 5.5z" />,
  loop: <path d="M12 2.5 14.5 5 12 7.5M14.2 5H6.5C4.5 5 3 6.5 3 8.5M6 15.5 3.5 13 6 10.5M3.8 13h7.7c2 0 3.5-1.5 3.5-3.5" />,
  metronome: <path d="M6.5 3h5l2.5 12H4zM9 11.5 13.5 4M5 11.5h8" />,
  speaker: <path d="M3 7v4h2.5L9 14V4L5.5 7zM11.5 6.5a3.5 3.5 0 0 1 0 5M13.5 4.5a6.3 6.3 0 0 1 0 9" />,
  undo: <path d="M6 3 3 6l3 3M3.5 6H11a4 4 0 0 1 0 8H7" />,
  redo: <path d="m12 3 3 3-3 3M14.5 6H7a4 4 0 0 0 0 8h4" />,
  add: <path d="M9 3.5v11M3.5 9h11" />,
  minus: <path d="M3.5 9h11" />,
  close: <path d="m4.5 4.5 9 9m0-9-9 9" />,
  check: <path d="m3.5 9.5 3.5 3.5 7.5-8" />,
  flag: <path d="M4.5 16V3M4.5 3.5h8.5L11 6.8l2 3.2H4.5" fill="none" />,
  trash: <path d="M3 5h12M7 5V3.2h4V5M4.5 5l.7 10h7.6l.7-10M7.5 8v4.5m3-4.5v4.5" />,
  copy: <path d="M6 6V3h9v9h-3M3 6h9v9H3z" />,
  split: <path d="M9 2.5v13M6.5 6 3.5 9l3 3M11.5 6l3 3-3 3" />,
  more: <>{d(1.4, [4, 9], [9, 9], [14, 9])}</>,
  down: <path d="m5 7 4 4 4-4" />,
  up: <path d="m5 11 4-4 4 4" />,
  left: <path d="m11 4-5 5 5 5" />,
  right: <path d="m7 4 5 5-5 5" />,
  search: <path d="M7.8 13a5.2 5.2 0 1 0 0-10.4 5.2 5.2 0 0 0 0 10.4zM11.6 11.6 15.5 15.5" />,
  print: <path d="M5 7V2.8h8V7M5 13H3V7h12v6h-2M5 10.5h8v4.7H5z" />,
  phone: <path d="M5.5 2.5h7v13h-7zM8 13.3h2" />,
  film: <path d="M2.5 4h13v10h-13zM6 4v10m6-10v10M2.5 9H6m6 0h3.5" />,
  people: <>{d(2, [6, 6], [12.5, 6.5])}<path d="M2.5 14.5c0-3 1.5-4.7 3.5-4.7s3.5 1.7 3.5 4.7M11.5 10.2c2.4-.3 4 1.5 4 4.3" /></>,
  note: <path d="M3.5 3h11v8.5L11 15H3.5zM11 15v-3.5h3.5M6 6.5h6M6 9.5h3.5" />,
  music: <path d="M6.5 13.5V4l8-1.5V12M6.5 13.5a2 2 0 1 1-4 0 2 2 0 0 1 4 0zM14.5 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0z" />,
  history: <path d="M3 9a6 6 0 1 0 2-4.5L3 6.3M3 3v3.3h3.3M9 5.8V9l2.3 1.5" />,
  stands: <path d="M2 14.5h14M3.5 14.5v-3h11v3M5.5 11.5v-3h7v3M7.5 8.5V5.2h3v3.3" />,
  chart: <><path d="M2.5 3.5h13v11h-13zM6.8 3.5v11m4.4-11v11" />{d(1.2, [4.7, 9], [9, 7], [13.3, 9])}</>,
  both: <path d="M2.5 3.5h13v11h-13zM2.5 9h13" />,
  eye: <path d="M1.8 9S4.5 4.5 9 4.5 16.2 9 16.2 9 13.5 13.5 9 13.5 1.8 9 1.8 9zM9 11a2 2 0 1 0 0-4 2 2 0 0 0 0 4z" />,
  settings: <path d="M3 5h6m4 0h2M3 13h2m4 0h6M11 3.2v3.6M7 11.2v3.6" />,
  help: <path d="M9 15.8A6.8 6.8 0 1 0 9 2.2a6.8 6.8 0 0 0 0 13.6zM7 7a2 2 0 1 1 2.9 1.8c-.6.3-.9.7-.9 1.4M9 12.6v.1" />,
  sun: <path d="M9 12a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM9 1.8v1.7m0 11v1.7M1.8 9h1.7m11 0h1.7M3.9 3.9l1.2 1.2m7.8 7.8 1.2 1.2m0-10.2-1.2 1.2m-7.8 7.8-1.2 1.2" />,
  moon: <path d="M14.8 11A6.3 6.3 0 0 1 7 3.2 6.3 6.3 0 1 0 14.8 11z" />,
  mirror: <path d="M9 2v14" strokeDasharray="2 1.6" />,
  rotate: <path d="M14.5 9A5.5 5.5 0 1 1 12.6 4.8M12.8 2v3H9.8" />,
  swap: <path d="M3 6h11m-3-3 3 3-3 3M15 12H4m3-3-3 3 3 3" />,
  snap: <path d="M3 6h12M3 12h12M6 3v12m6-12v12" />,
  shuffle: <path d="M2.5 13.5h2.5l7-9h3m-2-2 2 2-2 2M2.5 4.5H5l1.8 2.3m3.4 4.4L12 13.5h3m-2-2 2 2-2 2" />,
  spread: <>{d(1.3, [3.5, 9], [9, 9], [14.5, 9])}<path d="M3.5 4v2m11-2v2m-11 6v2m11-2v2" /></>,
  alignX: <path d="M9 2.5v13" />,
  link: <path d="M7.5 10.5 10.5 7.5M8 5.5l1.8-1.8a3 3 0 0 1 4.3 4.3L12.3 9.8M10 12.5l-1.8 1.8a3 3 0 0 1-4.3-4.3l1.8-1.8" />,
  lock: <path d="M4.5 8.5h9V15h-9zM6.3 8.5V6a2.7 2.7 0 0 1 5.4 0v2.5" />,
  folder: <path d="M2.5 14V4h4.5l1.5 2h7v8z" />,
  sheet: <path d="M2.5 3.5h13v11h-13zM2.5 7.2h13M2.5 10.8h13M6.8 3.5v11" />,
  push: <path d="M3.5 3v12M6.5 9h8m-3-3 3 3-3 3" />,
  fit: <path d="M3 6.5V3h3.5M11.5 3H15v3.5M15 11.5V15h-3.5M6.5 15H3v-3.5" />,
} satisfies Record<string, ReactNode>

export type IconName = keyof typeof ICONS

export function Icon({ name, size = 18 }: { name: IconName; size?: number }): ReactNode {
  return (
    <svg width={size} height={size} viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONS[name]}
    </svg>
  )
}
