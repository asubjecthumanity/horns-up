/**
 * Finds the lines, arcs, circles and blocks people are already standing on, so an imported show can be edited by its
 * shapes instead of dot by dot.
 *
 * It is careful in two ways. A shape is accepted only if everyone's spot on it rounds back to the dot that was printed,
 * so no coordinate changes. And the fewer people there are, the closer they have to fit, because three or four dots
 * fall on some line by accident all the time.
 */
import { formSpots } from '../forms'
import { dist, lerp } from '../geometry'
import { newId } from '../ids'
import { addForm } from '../ops'
import type { Form, PerformerId, Pt, Show } from '../types'

/** Beyond this, neighbours no longer look like one shape. */
const WIDEST_GAP = 8
const CLOSEST_GAP = 0.4
const LEAST_ON_LINE = 4
const LEAST_ON_ARC = 6
const LEAST_ON_CIRCLE = 8
const LEAST_IN_BLOCK = 8
/** Flatter than this in degrees, an arc is not worth having. */
const LEAST_SWEEP = 15
/** With no rounding to allow for, this much is still invisible on the field: about an inch. */
const CLOSE = 0.05

/** How finely a set of dots was rounded, in steps, going by the side-to-side values. 0 when there is no pattern. */
export function roundingOf(xs: number[]): number {
  if (!xs.length) return 0
  return [1, 1 / 2, 1 / 3, 1 / 4, 1 / 5, 1 / 8, 1 / 10, 1 / 16].find((g) => xs.filter((x) => Math.abs(x / g - Math.round(x / g)) * g < 0.006).length >= xs.length * 0.98) ?? 0
}

/** Whether `people` standing within `error` of an even line could be an accident. */
const convincing = (people: number, error: number, spare = 0): boolean => people - spare >= Math.round(2 + 4.25 / -Math.log(Math.min(0.6, Math.max(error, 0.01))))

// ───────────────────────── Fitting

const worst = (spots: Pt[], dots: Pt[]): number => {
  let most = 0
  for (let i = 0; i < dots.length; i++) most = Math.max(most, Math.abs(spots[i]!.x - dots[i]!.x), Math.abs(spots[i]!.y - dots[i]!.y))
  return most
}

/** The straight ramp a + b·i that keeps the largest miss smallest. Sheets round each axis on its own, so each is fitted on its own. */
function evenRamp(values: number[]): { from: number; to: number; miss: number } {
  const n = values.length - 1
  const spread = (b: number): [number, number] => {
    let low = Infinity
    let high = -Infinity
    for (let i = 0; i <= n; i++) {
      const v = values[i]! - b * i
      if (v < low) low = v
      if (v > high) high = v
    }
    return [low, high]
  }
  // The spread is convex in the slope, so narrowing in from both sides finds the best one.
  const mid = (values[n]! - values[0]!) / n
  let [lo, hi] = [mid - 1, mid + 1]
  for (let k = 0; k < 44; k++) {
    const a = lo + (hi - lo) * 0.382
    const b = lo + (hi - lo) * 0.618
    const [al, ah] = spread(a)
    const [bl, bh] = spread(b)
    if (ah - al < bh - bl) hi = b
    else lo = a
  }
  const b = (lo + hi) / 2
  const [low, high] = spread(b)
  const a = (low + high) / 2
  return { from: a, to: a + b * n, miss: (high - low) / 2 }
}

interface Fit { points: Pt[]; miss: number }

const alongLine = (from: Pt, to: Pt, n: number): Pt[] => Array.from({ length: n }, (_, i) => lerp(from, to, i / (n - 1)))

function fitLine(dots: Pt[], tolerance: number): Fit | null {
  const x = evenRamp(dots.map((p) => p.x))
  if (x.miss > tolerance) return null
  const y = evenRamp(dots.map((p) => p.y))
  if (y.miss > tolerance) return null
  // Ending on the printed dots themselves gives cleaner numbers, when everyone in between allows it.
  const ends = [dots[0]!, dots.at(-1)!]
  if (worst(alongLine(ends[0]!, ends[1]!, dots.length), dots) <= tolerance) return { points: ends, miss: Math.max(x.miss, y.miss) }
  return { points: [{ x: x.from, y: y.from }, { x: x.to, y: y.to }], miss: Math.max(x.miss, y.miss) }
}

/**
 * Adjusts the numbers that describe a shape until the largest miss is as small as it gets: least squares first, then
 * again and again with more weight on whoever is furthest off.
 */
function settle(start: number[], spots: (v: number[]) => Pt[], dots: Pt[], tolerance: number): { v: number[]; miss: number } | null {
  const n = dots.length
  let v = start
  let at = spots(v)
  const weight = dots.map(() => 1 / n)
  let best = { v, miss: worst(at, dots) }
  for (let round = 0; round < 26; round++) {
    const slopes = v.map((value, k) => {
      const h = 1e-4
      const moved = spots(v.map((w, j) => (j === k ? value + h : w)))
      return moved.map((p, i) => ({ x: (p.x - at[i]!.x) / h, y: (p.y - at[i]!.y) / h }))
    })
    const step = solve(
      slopes.map((a) => slopes.map((b) => sum(n, (i) => weight[i]! * (a[i]!.x * b[i]!.x + a[i]!.y * b[i]!.y)))),
      slopes.map((a) => sum(n, (i) => weight[i]! * (a[i]!.x * (dots[i]!.x - at[i]!.x) + a[i]!.y * (dots[i]!.y - at[i]!.y)))),
    )
    if (!step) break
    v = v.map((value, k) => value + step[k]!)
    at = spots(v)
    const miss = worst(at, dots)
    if (!Number.isFinite(miss)) break
    if (miss < best.miss) best = { v, miss }
    if (round === 4) {
      // The smallest possible largest miss is never below the least-squares average, so this cannot get there.
      const average = Math.sqrt(sum(n, (i) => (at[i]!.x - dots[i]!.x) ** 2 + (at[i]!.y - dots[i]!.y) ** 2) / (2 * n))
      if (average > tolerance) return null
    }
    if (best.miss <= tolerance * 0.5 && round > 5) break
    if (round >= 4) {
      const total = sum(n, (i) => (weight[i]! *= 1e-9 + Math.hypot(at[i]!.x - dots[i]!.x, at[i]!.y - dots[i]!.y)))
      for (let i = 0; i < n; i++) weight[i]! /= total || 1
    }
  }
  return best.miss <= tolerance ? best : null
}

function sum(n: number, f: (i: number) => number): number {
  let total = 0
  for (let i = 0; i < n; i++) total += f(i)
  return total
}

/** Gaussian elimination, for a handful of unknowns. */
function solve(a: number[][], b: number[]): number[] | null {
  const n = b.length
  const m = a.map((row, i) => [...row, b[i]!])
  for (let c = 0; c < n; c++) {
    let p = c
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r]![c]!) > Math.abs(m[p]![c]!)) p = r
    if (Math.abs(m[p]![c]!) < 1e-14) return null
    ;[m[c], m[p]] = [m[p]!, m[c]!]
    for (let r = 0; r < n; r++) {
      if (r === c) continue
      const k = m[r]![c]! / m[c]![c]!
      for (let j = c; j <= n; j++) m[r]![j]! -= k * m[c]![j]!
    }
  }
  return m.map((row, i) => row[n]! / row[i]!)
}

/** An arc from its two ends and how far its middle stands off the line between them. A flat one is simply a line. */
const alongArc = ([ax, ay, bx, by, rise]: number[], us: number[]): Pt[] => {
  const cx = (ax! + bx!) / 2
  const cy = (ay! + by!) / 2
  const chord = Math.hypot(bx! - ax!, by! - ay!) || 1e-9
  const tx = (bx! - ax!) / chord
  const ty = (by! - ay!) / chord
  const half = 2 * Math.atan((2 * rise!) / chord)
  return us.map((u) => {
    const a = half * (2 * u - 1)
    const flat = Math.abs(half) < 1e-7
    const along = flat ? chord * (u - 0.5) : (chord * Math.sin(a)) / (2 * Math.sin(half))
    const off = flat ? 0 : (chord * (Math.cos(a) - Math.cos(half))) / (2 * Math.sin(half))
    return { x: cx + tx * along - ty * off, y: cy + ty * along + tx * off }
  })
}

function fitArc(dots: Pt[], tolerance: number): (Fit & { sweep: number }) | null {
  const n = dots.length
  const [a, b] = [dots[0]!, dots.at(-1)!]
  const chord = dist(a, b)
  if (chord < 1) return null
  const us = dots.map((_, i) => i / (n - 1))
  const middle = n % 2 ? dots[(n - 1) / 2]! : lerp(dots[n / 2 - 1]!, dots[n / 2]!, 0.5)
  const rise = ((b.x - a.x) * (middle.y - (a.y + b.y) / 2) - (b.y - a.y) * (middle.x - (a.x + b.x) / 2)) / chord
  const fit = settle([a.x, a.y, b.x, b.y, rise], (v) => alongArc(v, us), dots, tolerance)
  if (!fit) return null
  const [ax, ay, bx, by, h] = fit.v as [number, number, number, number, number]
  const sweep = Math.abs(4 * Math.atan((2 * h) / Math.hypot(bx - ax, by - ay))) * (180 / Math.PI)
  return { points: [{ x: ax, y: ay }, alongArc(fit.v, [0.5])[0]!, { x: bx, y: by }], miss: fit.miss, sweep }
}

function fitCircle(dots: Pt[], tolerance: number): Fit | null {
  const n = dots.length
  const cx = sum(n, (i) => dots[i]!.x) / n
  const cy = sum(n, (i) => dots[i]!.y) / n
  const spots = ([x, y, px, py]: number[]): Pt[] =>
    dots.map((_, i) => {
      const turn = (-2 * Math.PI * i) / n
      const [dx, dy] = [px! - x!, py! - y!]
      return { x: x! + dx * Math.cos(turn) - dy * Math.sin(turn), y: y! + dx * Math.sin(turn) + dy * Math.cos(turn) }
    })
  const fit = settle([cx, cy, dots[0]!.x, dots[0]!.y], spots, dots, tolerance)
  return fit && { points: [{ x: fit.v[0]!, y: fit.v[1]! }, { x: fit.v[2]!, y: fit.v[3]! }], miss: fit.miss }
}

// ───────────────────────── Neighbours

class Crowd {
  private cells = new Map<string, number[]>()
  constructor(readonly at: Pt[]) {
    at.forEach((p, i) => {
      const key = this.key(p.x, p.y)
      const list = this.cells.get(key)
      if (list) list.push(i)
      else this.cells.set(key, [i])
    })
  }
  private key(x: number, y: number): string {
    return `${Math.floor(x / 4)},${Math.floor(y / 4)}`
  }
  within(p: Pt, reach: number): number[] {
    const out: number[] = []
    for (let x = Math.floor((p.x - reach) / 4); x <= Math.floor((p.x + reach) / 4); x++)
      for (let y = Math.floor((p.y - reach) / 4); y <= Math.floor((p.y + reach) / 4); y++)
        for (const i of this.cells.get(`${x},${y}`) ?? []) if (dist(this.at[i]!, p) <= reach) out.push(i)
    return out
  }
  nearest(p: Pt, reach: number, skip: (i: number) => boolean): number {
    let best = -1
    let least = Infinity
    for (const i of this.within(p, reach)) {
      const d = dist(this.at[i]!, p)
      if (d < least && !skip(i)) [best, least] = [i, d]
    }
    return best
  }
}

const slack = (gap: number, tolerance: number): number => Math.min(gap * 0.7, Math.max(gap * 0.3, tolerance * 3))

/** Walks on from the end of a chain, each time to whoever stands where the next person of a line or arc would be. */
function walk(crowd: Crowd, start: number[], tolerance: number): { chain: number[]; closed: boolean } {
  const chain = start.slice()
  const used = new Set(chain)
  const { at } = crowd
  const heading = (i: number): number => Math.atan2(at[chain[i + 1]!]!.y - at[chain[i]!]!.y, at[chain[i + 1]!]!.x - at[chain[i]!]!.x)
  for (;;) {
    const last = chain.length - 1
    const back = Math.min(4, last)
    let turn = heading(last - 1) - heading(last - back)
    turn = (turn - Math.round(turn / (2 * Math.PI)) * 2 * Math.PI) / (back - 1)
    const from = at[chain[last - back]!]!
    const here = at[chain[last]!]!
    // The average of the last few steps points where the middle one of them did. Turn it to where the next one goes.
    const lean = (turn * (back + 1)) / 2
    const step = { x: (here.x - from.x) / back, y: (here.y - from.y) / back }
    const next = { x: here.x + step.x * Math.cos(lean) - step.y * Math.sin(lean), y: here.y + step.x * Math.sin(lean) + step.y * Math.cos(lean) }
    const hit = crowd.nearest(next, slack(Math.hypot(step.x, step.y), tolerance), (i) => used.has(i) && i !== chain[0])
    if (hit < 0) return { chain, closed: false }
    if (hit === chain[0]) return { chain, closed: chain.length >= LEAST_ON_CIRCLE }
    chain.push(hit)
    used.add(hit)
  }
}

// ───────────────────────── Finding

interface Found { form: Omit<Form, 'id' | 'slots'>; members: number[]; gap: number }

export interface RecognizeInput {
  positions: Record<PerformerId, Pt>
  /** People to look at, in the order they should be numbered along a shape. */
  people: PerformerId[]
  /** How finely the dots were rounded, in steps; 0 when they were not. */
  rounding: number
}

export function recognizeForms({ positions, people, rounding }: RecognizeInput): Form[] {
  const tolerance = Math.max(CLOSE, rounding / 2 + 0.005)
  const ids = people.filter((id) => positions[id])
  const at = ids.map((id) => positions[id]!)
  const forms: Form[] = []
  const keep = (found: Found): void => {
    const form: Form = { ...found.form, id: newId('form'), slots: found.members.map((i) => ids[i]!) }
    // The fit and the drawing code work this out separately; what is drawn is what counts.
    if (worst(formSpots(form), found.members.map((i) => at[i]!)) > tolerance + 0.01) return
    forms.push(form)
  }
  const crowd = new Crowd(at)
  choose(at, tolerance, [...findBlocks(crowd, tolerance), ...findRuns(crowd, tolerance)]).forEach(keep)
  return forms
}

const averageGap = (at: Pt[], members: number[]): number => sum(members.length - 1, (i) => dist(at[members[i]!]!, at[members[i + 1]!]!)) / (members.length - 1)

/** The line or arc through these people in this order, if they stand on one evenly enough to be sure. */
function fitRun(at: Pt[], kind: 'line' | 'arc', run: number[], tolerance: number): Found | null {
  const gap = averageGap(at, run)
  if (gap > WIDEST_GAP || gap < CLOSEST_GAP) return null
  const members = inOrder(run) ? run : run.slice().reverse()
  const dots = members.map((i) => at[i]!)
  if (kind === 'line') {
    const fit = members.length >= LEAST_ON_LINE ? fitLine(dots, tolerance) : null
    return fit && convincing(members.length, fit.miss) ? { members, gap, form: { kind, points: fit.points, spacing: 'fit', interval: gap } } : null
  }
  const fit = members.length >= LEAST_ON_ARC ? fitArc(dots, tolerance) : null
  return fit && fit.sweep >= LEAST_SWEEP && fit.sweep < 345 && convincing(members.length, fit.miss, 2) ? { members, gap, form: { kind, points: fit.points, spacing: 'fit', interval: gap } } : null
}

const nearby = (crowd: Crowd, a: number, most: number): number[] => {
  const p = crowd.at[a]!
  const far = (i: number): number => dist(crowd.at[i]!, p)
  return crowd.within(p, WIDEST_GAP).filter((i) => i !== a && far(i) > CLOSEST_GAP).sort((i, j) => far(i) - far(j)).slice(0, most)
}

function findRuns(crowd: Crowd, tolerance: number): Found[] {
  const { at } = crowd
  const seen = new Set<string>()
  const chains: { chain: number[]; closed: boolean }[] = []
  at.forEach((p, a) => {
    for (const b of nearby(crowd, a, 8)) {
      const q = at[b]!
      const gap = dist(p, q)
      // Around a small circle of eight, each step turns by an eighth.
      const ahead = crowd.within({ x: 2 * q.x - p.x, y: 2 * q.y - p.y }, Math.max(gap * 0.8, tolerance * 3))
      for (const c of ahead) {
        if (c === a || c === b || seen.has(`${a},${b},${c}`)) continue
        const next = dist(q, at[c]!)
        if (Math.abs(next - gap) > Math.max(gap * 0.25, tolerance * 3)) continue
        const forward = walk(crowd, [a, b, c], tolerance)
        const run = forward.closed ? forward : { chain: walk(crowd, forward.chain.reverse(), tolerance).chain, closed: false }
        const { chain } = run
        for (let i = 0; i + 2 < chain.length; i++) seen.add(`${chain[i]},${chain[i + 1]},${chain[i + 2]}`).add(`${chain[i + 2]},${chain[i + 1]},${chain[i]}`)
        if (chain.length >= LEAST_ON_LINE) chains.push(run)
      }
    }
  })

  const found: Found[] = []
  const offered = new Set<string>()
  for (const { chain, closed } of chains) {
    if (closed) {
      const dots = chain.map((i) => at[i]!)
      const area = sum(dots.length, (i) => dots[i]!.x * dots[(i + 1) % dots.length]!.y - dots[(i + 1) % dots.length]!.x * dots[i]!.y)
      // Slots run clockwise on a circle.
      const ring = area < 0 ? chain : chain.slice().reverse()
      const first = ring.indexOf(Math.min(...ring))
      const members = [...ring.slice(first), ...ring.slice(0, first)]
      const gap = averageGap(at, members)
      const fit = fitCircle(members.map((i) => at[i]!), tolerance)
      if (fit) {
        found.push({ members, gap, form: { kind: 'circle', points: fit.points, spacing: 'fit', interval: gap } })
        continue
      }
    }
    // Part of a line is a line and part of an arc is an arc, so the longest stretches come from sliding both ends.
    for (const kind of ['line', 'arc'] as const) {
      const fits = kind === 'line' ? fitLine : fitArc
      const least = kind === 'line' ? LEAST_ON_LINE : LEAST_ON_ARC
      let end = 0
      for (let start = 0; start + least <= chain.length; start++) {
        const before = end
        end = Math.max(end, start + least - 1)
        while (end < chain.length && fits(chain.slice(start, end + 1).map((i) => at[i]!), tolerance)) end++
        if (end <= before || end - start < least) continue
        const run = chain.slice(start, end)
        const key = `${kind}${run[0]! < run.at(-1)! ? run : run.slice().reverse()}`
        if (offered.has(key)) continue
        offered.add(key)
        const hit = fitRun(at, kind, run, tolerance)
        if (hit) found.push(hit)
      }
    }
  }
  return found
}

/** Settles overlaps: most people first. Whatever is left of an overlapped run gets another chance on its own. */
function choose(at: Pt[], tolerance: number, found: Found[]): Found[] {
  // An arc bends to fit more than a line does, so it has to explain one more person to win.
  const rank = (f: Found): number => f.members.length - (f.form.kind === 'arc' ? 1 : 0) - f.gap / 100
  const pool = found.slice()
  const out: Found[] = []
  const taken = new Set<number>()
  while (pool.length) {
    const best = pool.reduce((a, b) => (rank(b) > rank(a) ? b : a))
    pool.splice(pool.indexOf(best), 1)
    if (!best.members.some((i) => taken.has(i))) {
      out.push(best)
      for (const i of best.members) taken.add(i)
      continue
    }
    const { kind } = best.form
    if (kind !== 'line' && kind !== 'arc') continue
    let part: number[] = []
    for (const i of [...best.members, -1]) {
      if (i >= 0 && !taken.has(i)) part.push(i)
      else {
        const hit = part.length >= LEAST_ON_LINE ? fitRun(at, kind, part, tolerance) : null
        if (hit) pool.push(hit)
        part = []
      }
    }
  }
  return out
}

/** Whether people are, on the whole, numbered in the direction the run goes. */
const inOrder = (members: number[]): boolean => {
  const middle = (members.length - 1) / 2
  return sum(members.length, (i) => (i - middle) * members[i]!) >= 0
}

// ───────────────────────── Blocks

function findBlocks(crowd: Crowd, tolerance: number): Found[] {
  const { at } = crowd
  const seen = new Set<string>()
  const found: Found[] = []
  at.forEach((p, a) => {
    const near = nearby(crowd, a, 6)
    for (const b of near)
      for (const c of near) {
        const u = { x: at[b]!.x - p.x, y: at[b]!.y - p.y }
        const v = { x: at[c]!.x - p.x, y: at[c]!.y - p.y }
        const [ul, vl] = [Math.hypot(u.x, u.y), Math.hypot(v.x, v.y)]
        // A square corner, with the rows going back from the front as our blocks do.
        if (u.x * v.y - u.y * v.x <= 0 || Math.abs(u.x * v.x + u.y * v.y) > 2 * tolerance * (ul + vl)) continue
        if (Math.max(ul, vl) > 3 * Math.min(ul, vl)) continue
        // Only from the side that faces the stands most squarely, or each block would be found four times.
        if (u.x < Math.abs(u.y) - 1e-9 || seen.has(`${a},${b},${c}`)) continue
        const block = growBlock(crowd, a, u, v, tolerance, seen)
        if (block) found.push(block)
      }
  })
  return found
}

function growBlock(crowd: Crowd, first: number, u: Pt, v: Pt, tolerance: number, seen: Set<string>): Found | null {
  const { at } = crowd
  const cells = new Map<string, number>([['0,0', first]])
  const used = new Set([first])
  const steps = [{ total: { ...u }, n: 1 }, { total: { ...v }, n: 1 }]
  const queue: [number, number][] = [[0, 0]]
  while (queue.length) {
    const [i, j] = queue.shift()!
    const here = at[cells.get(`${i},${j}`)!]!
    for (const [axis, way] of [[0, 1], [0, -1], [1, 1], [1, -1]] as const) {
      const [ni, nj] = axis ? [i, j + way] : [i + way, j]
      if (cells.has(`${ni},${nj}`)) continue
      const s = steps[axis]!
      const step = { x: s.total.x / s.n, y: s.total.y / s.n }
      const hit = crowd.nearest({ x: here.x + step.x * way, y: here.y + step.y * way }, Math.min(Math.hypot(step.x, step.y) * 0.45, tolerance * 3), (k) => used.has(k))
      if (hit < 0) continue
      cells.set(`${ni},${nj}`, hit)
      used.add(hit)
      s.total.x += (at[hit]!.x - here.x) * way
      s.total.y += (at[hit]!.y - here.y) * way
      s.n++
      queue.push([ni, nj])
    }
  }
  for (const [key, k] of cells) {
    const [i, j] = key.split(',').map(Number) as [number, number]
    const [b, c] = [cells.get(`${i + 1},${j}`), cells.get(`${i},${j + 1}`)]
    if (b !== undefined && c !== undefined) seen.add(`${k},${b},${c}`)
  }
  const box = biggestFull(cells)
  if (!box || box.files * box.rows < LEAST_IN_BLOCK || Math.max(box.files, box.rows) < 3 || Math.min(box.files, box.rows) < 2) return null
  const members = Array.from({ length: box.files * box.rows }, (_, k) => cells.get(`${box.i + (k % box.files)},${box.j + Math.floor(k / box.files)}`)!)
  const dots = members.map((i) => at[i]!)
  const end = dots[box.files - 1]!
  const spots = ([ox, oy, ex, ey, rowGap]: number[]): Pt[] => {
    const width = Math.hypot(ex! - ox!, ey! - oy!) || 1e-9
    const [tx, ty] = [(ex! - ox!) / width, (ey! - oy!) / width]
    const fileGap = width / (box.files - 1)
    return dots.map((_, k) => {
      const across = (k % box.files) * fileGap
      const back = Math.floor(k / box.files) * rowGap!
      return { x: ox! + tx * across - ty * back, y: oy! + ty * across + tx * back }
    })
  }
  const clean = [dots[0]!.x, dots[0]!.y, end.x, end.y, dist(dots[0]!, dots[box.files * (box.rows - 1)]!) / (box.rows - 1)]
  const fit = worst(spots(clean), dots) < 0.01 ? { v: clean, miss: 0 } : settle(clean, spots, dots, tolerance)
  if (!fit) return null
  const [ox, oy, ex, ey, rowGap] = fit.v as [number, number, number, number, number]
  const fileGap = Math.hypot(ex - ox, ey - oy) / (box.files - 1)
  return {
    members, gap: Math.max(fileGap, rowGap),
    form: { kind: 'block', points: [{ x: ox, y: oy }, { x: ex, y: ey }], spacing: 'fit', interval: fileGap, files: box.files, fileGap, rowGap },
  }
}

/** The largest rectangle of cells with somebody in every one. */
function biggestFull(cells: Map<string, number>): { i: number; j: number; files: number; rows: number } | null {
  const spots = [...cells.keys()].map((k) => k.split(',').map(Number) as [number, number])
  const lowI = Math.min(...spots.map((s) => s[0]))
  const highI = Math.max(...spots.map((s) => s[0]))
  const lowJ = Math.min(...spots.map((s) => s[1]))
  const highJ = Math.max(...spots.map((s) => s[1]))
  let best: ReturnType<typeof biggestFull> = null
  const height = new Map<number, number>()
  for (let j = lowJ; j <= highJ; j++) {
    for (let i = lowI; i <= highI; i++) height.set(i, cells.has(`${i},${j}`) ? (height.get(i) ?? 0) + 1 : 0)
    for (let i = lowI; i <= highI; i++) {
      let rows = Infinity
      for (let k = i; k <= highI && height.get(k)!; k++) {
        rows = Math.min(rows, height.get(k)!)
        const files = k - i + 1
        // A block is at least two each way, so a long single row must not win.
        if (rows >= 2 && files >= 2 && (!best || files * rows > best.files * best.rows)) best = { i, j: j - rows + 1, files, rows }
      }
    }
  }
  return best
}

// ───────────────────────── On a show

/**
 * Puts everyone who clearly stands on a shape in one set onto it. People already on a shape are left alone, and so are
 * people whose gate or follow the leader decides where they end up.
 */
export function findForms(show: Show, index: number, only?: PerformerId[], rounding?: number): { show: Show; found: Form[] } {
  const set = show.sets[index]
  if (!set) return { show, found: [] }
  const busy = new Set<PerformerId | null>([
    ...set.forms.flatMap((f) => f.slots),
    ...set.moves.flatMap((m) => (m.kind === 'gate' || m.kind === 'follow' ? m.performerIds : [])),
  ])
  const wanted = only && new Set(only)
  const people = show.performers.map((p) => p.id).filter((id) => !busy.has(id) && (!wanted || wanted.has(id)))
  const found = recognizeForms({ positions: set.positions, people, rounding: rounding ?? roundingOf(people.map((id) => set.positions[id]!.x)) })
  return { show: found.reduce((s, form) => addForm(s, index, form), show), found }
}

/** Every set of an imported show. A shape that stands still from one set to the next keeps exactly the same spots. */
export function findAllForms(show: Show): { show: Show; found: number } {
  const rounding = roundingOf(show.sets.flatMap((s) => show.performers.map((p) => s.positions[p.id]!.x)))
  let out = show
  let found = 0
  show.sets.forEach((set, i) => {
    const before = show.sets[i - 1]
    for (const form of out.sets[i - 1]?.forms ?? []) {
      const still = form.slots.every((id) => id && before && dist(before.positions[id]!, set.positions[id]!) < 1e-6)
      if (still && !set.moves.length) out = addForm(out, i, { ...form, id: newId('form') })
    }
    found += out.sets[i]!.forms.length
    const next = findForms(out, i, undefined, rounding)
    out = next.show
    found += next.found.length
  })
  return { show: out, found }
}
