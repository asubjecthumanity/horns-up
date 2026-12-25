/** Dot cards: one performer, every set, cut from a sheet and carried onto the field. */
import { references } from '@core/coords'
import type { PerformerId } from '@core/types'
import { CAP, fitText, INK, landscape, measure, PAPER, Pen, RULE, SHADE, SOFT, wrap, type Face, type Page, type Paper, type Sheets } from './page'
import { depthWords, sideWords, strideLabel, type Changes, type Dot, type Person, type Sheet, type Wording } from './words'

export type CardSize = 'quarter' | 'half' | 'full'

export interface CardOptions {
  paper: Paper
  size: CardSize
  people: PerformerId[]
  /** Indices into the show's sets, in order. */
  sets: number[]
  /** 'stack' keeps cards in order when the whole pile is cut at once. */
  order: 'stack' | 'across'
  bars: boolean
  /** Which walk the step size on a line describes. */
  steps: 'next' | 'here' | 'off'
  mids: boolean
  /** What the writer wrote on a set, and how the walk goes. */
  notes: boolean
  /** What the writer wrote about the person, such as an injury. Theirs to keep off paper others can read. */
  privateNotes: boolean
  blankRows: number
  /** Printed in the corner: a version name, a date, or both. */
  stamp: string
  changes?: Changes
  /** With `changes`: leave out lines that are still right. */
  changedOnly?: boolean
}

interface Geometry { page: { width: number; height: number }; slot: { width: number; height: number }; slots: [number, number][]; margin: number; label: number; most: number; good: number }

function geometry(paper: Paper, size: CardSize): Geometry {
  const page = size === 'half' ? landscape(paper) : { width: PAPER[paper].width, height: PAPER[paper].height }
  if (size === 'quarter') {
    const slot = { width: page.width / 2, height: page.height / 2 }
    return { page, slot, slots: [[0, 0], [slot.width, 0], [0, slot.height], [slot.width, slot.height]], margin: 20, label: 31, most: 9.6, good: 8.5 }
  }
  if (size === 'half') {
    const slot = { width: page.width / 2, height: page.height }
    return { page, slot, slots: [[0, 0], [slot.width, 0]], margin: 27, label: 38, most: 10.5, good: 9 }
  }
  return { page, slot: page, slots: [[0, 0]], margin: 42, label: 48, most: 12, good: 10.5 }
}

// ───────────────────────── Columns

type ColumnKey = 'set' | 'counts' | 'hold' | 'bars' | 'x' | 'y' | 'step'
interface Column { key: ColumnKey; head: string[]; face: Face; align: 'left' | 'right'; x: number; width: number }
interface Table { columns: Column[]; size: number; wording: Wording }

const HEAD = 0.78
const GAP = 0.95

function cell(key: ColumnKey, dot: Dot, next: Dot | undefined, sheet: Sheet, wording: Wording, steps: CardOptions['steps']): string {
  const { set, spot } = dot
  switch (key) {
    case 'set': return set.name
    case 'counts': return set.index === 0 ? '' : String(set.counts)
    case 'hold': return set.hold ? String(set.hold) : ''
    case 'bars': return [...set.marks, set.bars].filter(Boolean).join(' ')
    case 'x': return sideWords(spot, sheet.show.field, wording)
    case 'y': return depthWords(spot, wording)
    case 'step': {
      const walk = steps === 'next' ? next : dot
      if (!walk) return 'End'
      if (steps === 'here' && set.index === 0) return ''
      return strideLabel(walk.step, wording === 'short')
    }
  }
}

/** Picks the longest wording that still leaves type a good size, the same on every card of the job. */
function fitTable(sheet: Sheet, opts: CardOptions, width: number, geo: Geometry): Table {
  const sets = opts.sets.map((i) => sheet.sets[i]!)
  const anyHold = sets.some((s) => s.hold > 0)
  const keys: ColumnKey[] = ['set', 'counts', ...(anyHold ? (['hold'] as const) : []), ...(opts.bars ? (['bars'] as const) : []), 'x', 'y', ...(opts.steps !== 'off' ? (['step'] as const) : [])]
  const heads: Record<ColumnKey, string[]> = {
    set: ['Set'], counts: ['Counts'], hold: ['Hold'], bars: ['Bars'], x: ['Side to side'], y: ['Front to back'], step: opts.steps === 'next' ? ['Next', 'step'] : ['Step', 'size'],
  }
  const faces: Record<ColumnKey, Face> = { set: 'heavy', counts: 'bold', hold: 'text', bars: 'text', x: 'bold', y: 'bold', step: 'text' }
  let best: Table | null = null
  for (const wording of ['full', 'medium', 'short'] as const) {
    const need = keys.map((key) => {
      let w = Math.max(...heads[key].map((h) => measure(h, HEAD, 'bold')))
      const done = new Set<string>()
      for (const id of opts.people) {
        const dots = sheet.dots(id)
        for (const i of opts.sets) {
          const s = cell(key, dots[i]!, dots[i + 1], sheet, wording, opts.steps)
          if (done.has(s)) continue
          done.add(s)
          w = Math.max(w, measure(s, 1, faces[key]))
          if (opts.mids && (key === 'x' || key === 'y')) {
            const mid = dots[i]!.mid
            if (mid) w = Math.max(w, measure(key === 'x' ? sideWords(mid.spot, sheet.show.field, wording) : depthWords(mid.spot, wording), 0.95, 'text'))
          }
        }
        // These are the same for everybody.
        if (key !== 'x' && key !== 'y' && key !== 'step') break
      }
      if (key === 'set') w += 0.5
      return w
    })
    const total = need.reduce((a, b) => a + b, 0) + GAP * (keys.length - 1)
    const size = Math.min(geo.most, width / total)
    // Spare width goes between the columns, up to a point; beyond that the table would fall apart into islands.
    const spare = Math.min(2.2, Math.max(0, width / size - total) / Math.max(1, keys.length - 1))
    let x = 0
    const columns = keys.map((key, i): Column => {
      const column: Column = { key, head: heads[key], face: faces[key], align: key === 'counts' || key === 'hold' ? 'right' : 'left', x, width: need[i]! * size }
      x += (need[i]! + GAP + spare) * size
      return column
    })
    best = { columns, size, wording }
    if (size >= geo.good) break
  }
  return best!
}

/** What the short words on this job's cards stand for. Only the ones somebody's card uses, because every line costs a set. */
function keyTo(sheet: Sheet, opts: CardOptions, wording: Wording): string {
  const { field } = sheet.show
  const floor = field.kind === 'floor'
  const used = new Set<string>()
  let tiny = false
  let brief = wording !== 'full'
  for (const id of opts.people) {
    const dots = sheet.dots(id)
    for (const i of opts.sets) {
      const { spot, mid, how, step } = dots[i]!
      used.add(spot.refShort)
      if (opts.mids && mid) used.add(mid.spot.refShort)
      if (step > 32 && Number.isFinite(step)) tiny = true
      if (!opts.notes) continue
      for (const line of how)
        for (const r of references(field)) if (line.endsWith(` ${r.short.split(' ')[0]!}`)) {
          used.add(r.short)
          brief = true
        }
    }
  }
  const middle = floor ? 'the center' : `the ${Math.round((field.width / 16) * 5)}`
  return [
    `${wording !== 'full' ? 'S1, S2' : brief ? 'Side 1 or S1, side 2 or S2' : 'Side 1, side 2'}: left and right of ${middle}, seen from the stands.`,
    wording === 'short' && `in: toward ${middle}. out: away from it.`,
    ...(brief ? references(field).filter((r) => used.has(r.short)).map((r) => `${r.short.split(' ')[0]}: ${r.name}.`) : []),
    wording === 'short' && opts.steps !== 'off' && '8:5 is 8 steps to 5 yards.',
    wording === 'short' && opts.steps !== 'off' && tiny && 'Tiny: steps under 6 inches.',
    opts.mids && 'Gray lines: where to be halfway.',
  ].filter(Boolean).join(' ')
}

// ───────────────────────── Rows

interface Row { dot: Dot; next: Dot | undefined; lines: string[]; changed: boolean; continued: boolean; height: number; shaded: boolean }
interface Card { person: Person; rows: Row[]; number: number; of: number; blanks: number; lead: string[] }

const SUB = 0.92

export function makeCards(sheet: Sheet, options: CardOptions): Sheets & { cards: number; perSheet: number } {
  const geo = geometry(options.paper, options.size)
  const inner = geo.slot.width - geo.margin * 2
  const people = options.changes ? options.people.filter((id) => options.changes!.people.has(id)) : options.people
  const opts = { ...options, people }
  const byId = new Map(sheet.people.map((p) => [p.id, p]))
  const table = people.length && opts.sets.length ? fitTable(sheet, opts, inner, geo) : { columns: [], size: geo.good, wording: 'short' as const }
  const { size } = table
  const rowH = size * 1.62
  const lineH = size * 1.28
  const textX = table.columns[1]?.x ?? 0
  const headH = geo.label * 1.16
  const tableHeadH = size * (opts.steps === 'off' ? 1.35 : 2.1)
  const tiny = Math.max(6.4, size * 0.76)
  // The corner is kept for "Card 1 of 2".
  const foot = [...(opts.changes ? [`Bar at the edge: changed since ${opts.changes.since.name}.`] : []), ...(table.columns.length ? [keyTo(sheet, opts, table.wording)] : [])].flatMap((t) => wrap(t, inner - 52, tiny))
  const footH = foot.length * tiny * 1.25 + size * 0.4
  const lead = (person: Person): string[] => {
    const out: string[] = []
    if (person.notes && opts.privateNotes) out.push(...wrap(person.notes, inner, size * SUB, 'bold'))
    if (opts.changes?.removed.length) out.push(...wrap(`Cut since ${opts.changes.since.name}: ${opts.changes.removed.map((n) => `set ${n}`).join(', ')}.`, inner, size * SUB, 'bold'))
    return out
  }
  const room = (first: boolean, leadLines: number): number =>
    geo.slot.height - geo.margin * 2 - headH - tableHeadH - footH - (first && leadLines ? leadLines * lineH + size * 0.5 : 0)

  const showsMid = (dot: Dot): boolean => opts.mids && !!dot.mid && !(opts.notes && dot.mid.told)

  const cards: Card[] = []
  for (const id of people) {
    const person = byId.get(id)
    if (!person) continue
    const dots = sheet.dots(id)
    // A card with the walk out of each set shows a changed step one line above the set it leads to.
    const isChanged = (i: number): boolean => {
      const [here, next] = [dots[i]!.set.id, dots[i + 1]?.set.id]
      return !!opts.changes?.sets.get(id)?.has(here) || (opts.steps === 'next' && !!next && !!opts.changes?.steps.get(id)?.has(next))
    }
    const top = lead(person)
    const mine: Card[] = [{ person, rows: [], number: 1, of: 1, blanks: 0, lead: top }]
    let left = room(true, top.length)
    const nextCard = (): void => {
      mine.push({ person, rows: [], number: mine.length + 1, of: 1, blanks: 0, lead: [] })
      left = room(false, 0)
    }
    let shaded = false
    for (const i of opts.sets) {
      const dot = dots[i]
      if (!dot || (opts.changedOnly && !isChanged(i))) continue
      const words = [dot.facing, ...dot.how].filter(Boolean).join('. ')
      let lines = opts.notes ? [...(words ? wrap(`${words}.`, inner - textX, size * SUB) : []), ...dot.notes.flatMap((t) => wrap(t, inner - textX, size * SUB))] : []
      const mid = showsMid(dot) ? lineH : 0
      let continued = false
      const make = (take: string[]): Row => ({
        dot, next: dots[i + 1], lines: take, changed: isChanged(i), continued, shaded,
        height: (continued ? 0 : mid) + rowH + take.length * lineH + (take.length ? size * 0.12 : 0),
      })
      let row = make(lines)
      if (row.height > left && mine.at(-1)!.rows.length) nextCard()
      // A note longer than a whole card runs on, with its set named again at the top.
      while (row.height > left) {
        const fits = Math.max(1, Math.floor((left - mid - rowH - size * 0.12) / lineH))
        if (fits >= lines.length) break
        mine.at(-1)!.rows.push(make(lines.slice(0, fits)))
        lines = lines.slice(fits)
        continued = true
        nextCard()
        row = make(lines)
      }
      mine.at(-1)!.rows.push(row)
      left -= row.height
      shaded = !shaded
    }
    for (let k = 0; k < opts.blankRows; k++) {
      if (left < rowH * 1.25) nextCard()
      mine.at(-1)!.blanks++
      left -= rowH * 1.25
    }
    for (const c of mine) c.of = mine.length
    cards.push(...mine)
  }

  const per = geo.slots.length
  const count = Math.ceil(cards.length / per)

  const page = (index: number): Page => {
    const pen = new Pen()
    geo.slots.forEach(([x, y], slot) => {
      const at = opts.order === 'stack' ? slot * count + index : index * per + slot
      const card = cards[at]
      if (card) drawCard(pen, card, x + geo.margin, y + geo.margin)
    })
    const { width, height } = geo.page
    if (per > 1) pen.line(width / 2, 0, width / 2, height, 0.5, RULE, [3, 4])
    if (per > 2) pen.line(0, height / 2, width, height / 2, 0.5, RULE, [3, 4])
    return { ...geo.page, ops: pen.ops }
  }

  const drawCard = (pen: Pen, card: Card, x0: number, y0: number): void => {
    const { person } = card
    const big = geo.label
    // Very long labels shrink instead of running into the title.
    const labelSize = Math.min(big, (inner * 0.42) / measure(person.label, 1, 'heavy'))
    const labelW = pen.text(person.label, x0, y0 + big * CAP + 1, labelSize, { face: 'heavy' })
    const small = Math.max(7.2, size * 0.92)
    const right = inner - labelW - 10
    const title = sheet.show.title
    const who = person.name || (person.vacant ? 'Open spot' : person.sectionName)
    const under = person.name || person.vacant ? person.sectionName : ''
    const whoSize = Math.min(big * 0.42, Math.max(small, (right * 0.62) / measure(who || ' ', 1, 'bold')))
    const whoW = Math.min(right * 0.62, Math.max(measure(who, whoSize, 'bold'), measure(under, small)))
    pen.text(fitText(who, right * 0.62, whoSize, 'bold'), x0 + labelW + 9, y0 + whoSize * CAP + 1, whoSize, { face: 'bold' })
    pen.text(fitText(under, right * 0.62, small, 'text'), x0 + labelW + 9, y0 + big * CAP + 1, small, { color: SOFT })
    const edge = x0 + inner
    const corner = right - whoW - 10
    pen.text(fitText(title, corner, small, 'bold'), edge, y0 + whoSize * CAP + 1, small, { face: 'bold', align: 'right' })
    pen.text(fitText(opts.stamp, corner, small, 'text'), edge, y0 + big * CAP + 1, small, { color: SOFT, align: 'right' })

    let y = y0 + headH
    if (card.lead.length) {
      for (const line of card.lead) {
        y += lineH
        pen.text(line, x0, y - lineH * 0.3, size * SUB, { face: 'bold' })
      }
      y += size * 0.5
    }

    const base = y + tableHeadH - size * 0.5
    for (const c of table.columns) {
      c.head.forEach((h, i) => {
        const line = base - (c.head.length - 1 - i) * size * HEAD * 1.05
        pen.text(h, c.align === 'right' ? x0 + c.x + c.width : x0 + c.x, line, size * HEAD, { face: 'bold', color: SOFT, align: c.align })
      })
    }
    y += tableHeadH
    pen.line(x0, y, edge, y, 1.1)

    for (const row of card.rows) {
      const { dot } = row
      if (row.shaded) pen.rect(x0, y, inner, row.height, { fill: SHADE })
      if (row.changed) pen.rect(x0 - 5.5, y + 0.8, 3.2, row.height - 1.6, { fill: INK })
      if (dot.mid && showsMid(dot) && !row.continued) {
        const line = y + lineH * 0.82
        const spot = dot.mid.spot
        for (const c of table.columns) {
          if (c.key === 'counts') pen.text(`ct ${dot.mid.count}`, x0 + c.x + c.width, line, size * 0.86, { color: SOFT, align: 'right' })
          if (c.key === 'x') pen.text(sideWords(spot, sheet.show.field, table.wording), x0 + c.x, line, size * 0.95, { color: SOFT })
          if (c.key === 'y') pen.text(depthWords(spot, table.wording), x0 + c.x, line, size * 0.95, { color: SOFT })
        }
        y += lineH
      }
      const line = y + rowH / 2 + (size * CAP) / 2
      for (const c of table.columns) {
        if (row.continued && c.key !== 'set') continue
        const s = cell(c.key, dot, row.next, sheet, table.wording, opts.steps)
        const face = c.key === 'set' && dot.set.subset ? 'bold' : c.face
        pen.text(s, c.align === 'right' ? x0 + c.x + c.width : x0 + c.x + (c.key === 'set' ? size * 0.2 : 0), line, c.key === 'set' && !dot.set.subset ? size * 1.12 : size, { face, align: c.align })
      }
      y += rowH
      row.lines.forEach((t, i) => pen.text(t, x0 + textX, y + lineH * i + size * 0.72, size * SUB))
      y += row.lines.length * lineH + (row.lines.length ? size * 0.12 : 0)
    }
    if (card.rows.length) pen.line(x0, y, edge, y, 0.6, RULE)
    for (let k = 0; k < card.blanks; k++) {
      y += rowH * 1.25
      pen.line(x0, y, edge, y, 0.6, RULE)
    }

    const bottom = y0 + geo.slot.height - geo.margin * 2
    if (card.of > 1) pen.text(`Card ${card.number} of ${card.of}`, edge, bottom, tiny, { face: 'bold', align: 'right' })
    foot.forEach((line, i) => pen.text(line, x0, bottom - (foot.length - 1 - i) * tiny * 1.25, tiny, { color: SOFT }))
  }

  return { title: `${sheet.show.title}: dot cards`, count, page, cards: cards.length, perSheet: per }
}
