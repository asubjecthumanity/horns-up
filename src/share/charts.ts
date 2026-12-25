/** Drill charts, one set to a page, and the storyboard that puts the whole show on a few. */
import type { PerformerId, Pt, Section } from '@core/types'
import { closeRegion, drawFacing, drawPaperField, drawPaperInk, drawPaperProps, drawSymbol, drawWalk, fieldRegion, frameFor, isFarOff, placeLabels, type Frame, type Region } from './field'
import { CAP, fitText, INK, landscape, measure, noteLines, PAPER, Pen, RULE, SOFT, wrap, type Page, type Paper, type Sheets } from './page'
import { audienceName, type Sheet } from './words'

export interface ChartOptions {
  paper: Paper
  sets: number[]
  people: PerformerId[]
  /** One chart of everybody, or a chart per caption with the others in the background. */
  split: 'together' | 'caption'
  view: 'director' | 'performer'
  /** The whole field, or closed in on the people chosen. */
  zoom: 'field' | 'people'
  labels: 'label' | 'name' | 'none'
  paths: boolean
  ghostNext: boolean
  notes: boolean
  ink: boolean
  /** Black symbols, for a school copier. */
  plain: boolean
  stamp: string
}

const CAPTIONS: { name: string; families: Section['family'][] }[] = [
  { name: 'Woodwinds', families: ['woodwind'] },
  { name: 'Brass', families: ['brass'] },
  { name: 'Percussion', families: ['percussion'] },
  { name: 'Guard', families: ['guard'] },
  { name: 'Drum majors and others', families: ['lead', 'other'] },
]

const MARGIN = 26

interface NoteBlock { title: string; text: string }

export function makeCharts(sheet: Sheet, opts: ChartOptions): Sheets {
  const { show, compiled } = sheet
  const paper = landscape(opts.paper)
  const inner = { width: paper.width - MARGIN * 2, height: paper.height - MARGIN * 2 }
  const chosen = new Set(opts.people)
  const captions =
    opts.split === 'together'
      ? [{ name: '', ids: chosen }]
      : CAPTIONS.map((c) => ({ name: c.name, ids: new Set(sheet.people.filter((p) => chosen.has(p.id) && p.section && c.families.includes(p.section.family)).map((p) => p.id)) })).filter((c) => c.ids.size)
  const jobs = captions.flatMap((caption) => opts.sets.map((set) => ({ caption, set })))
  const everywhere = fieldRegion(show.field, opts.sets.flatMap((i) => Object.values(show.sets[i]!.positions)))

  const notesOf = (i: number): NoteBlock[] =>
    opts.notes ? show.sets[i]!.notes.filter((n) => n.text.trim()).map((n) => ({ title: audienceName(n.audience, show), text: n.text.trim() })) : []
  // Every page keeps the same field in the same place, so flipping through them reads like film.
  const headH = 58
  const EDGES = 34
  const natural = ((everywhere.maxY - everywhere.minY) * inner.width) / (everywhere.maxX - everywhere.minX)
  const spare = inner.height - headH - EDGES - natural
  const layouts = new Map(opts.sets.map((i) => [i, layNotes(notesOf(i), inner.width, Math.max(spare, inner.height * 0.3))]))
  const notesH = Math.max(0, ...[...layouts.values()].map((l) => l.height))
  const fieldBox = { x: MARGIN, y: MARGIN + headH + 21, w: inner.width, h: Math.min(opts.zoom === 'field' ? natural : Infinity, inner.height - headH - EDGES - notesH) }

  const page = (index: number): Page => {
    const { caption, set: i } = jobs[index]!
    const set = show.sets[i]!
    const facts = sheet.sets[i]!
    const pen = new Pen()

    // Heading
    const nameSize = Math.min(64, 150 / measure(facts.name, 1, 'heavy'))
    const top = MARGIN
    const base = top + 64 * CAP + 2
    let x = MARGIN + pen.text(facts.name, MARGIN, base, nameSize, { face: 'heavy' }) + 14
    const counts = i === 0 ? (facts.hold ? `Opening set, hold ${facts.hold}` : 'Opening set') : `${facts.counts} counts${facts.hold ? `, hold ${facts.hold}` : ''}`
    const under = [facts.bars && `Bars ${facts.bars}`, `${Math.round(facts.bpm)} beats a minute`].filter(Boolean).join(',  ')
    const w = Math.max(pen.text(counts, x, top + 17, 17, { face: 'bold' }), pen.text(under, x, base, 10.5, { color: SOFT }))
    x += w + 16
    for (const mark of facts.marks) {
      const s = fitText(mark, 120, 15, 'heavy')
      const mw = Math.max(22, measure(s, 15, 'heavy') + 12)
      pen.rect(x, top + 2, mw, 22, { stroke: INK, width: 1.4 })
      pen.text(s, x + mw / 2, top + 13 + (15 * CAP) / 2, 15, { face: 'heavy', align: 'center' })
      x += mw + 6
    }
    const edge = MARGIN + inner.width
    const room = edge - x - 10
    pen.text(fitText(show.title, room, 13, 'bold'), edge, top + 13, 13, { face: 'bold', align: 'right' })
    const next = sheet.sets[i + 1]
    const where = next ? `Next: set ${next.name} in ${next.counts} counts` : 'Last set'
    const turned = opts.view === 'performer'
    pen.text(fitText([caption.name, turned && 'Stands at the top', opts.stamp].filter(Boolean).join(',  '), room, 10, 'text'), edge, top + 28, 10, { color: SOFT, align: 'right' })
    pen.text(where, edge, base, 10, { color: SOFT, align: 'right' })

    // Field
    const travels = compiled.travels(i)
    const focus: Pt[] = []
    for (const id of caption.ids) {
      focus.push(set.positions[id]!)
      if (opts.paths && i > 0) focus.push(show.sets[i - 1]!.positions[id]!)
    }
    const region: Region = opts.zoom === 'people' ? closeRegion(show.field, focus, fieldBox.w / fieldBox.h) : everywhere
    const frame = frameFor(region, fieldBox.x, fieldBox.y, fieldBox.w, fieldBox.h, turned)
    drawPaperField(pen, frame, region, show.field, { grid: true, numbers: true, edges: 7, bold: 1 })
    const audience = turned ? frame.y - 13.5 : frame.y + frame.h + 18.5
    pen.text(turned ? 'Side 2' : 'Side 1', frame.x, audience, 8.5, { face: 'bold' })
    pen.text(turned ? 'Side 1' : 'Side 2', frame.x + frame.w, audience, 8.5, { face: 'bold', align: 'right' })

    const r = Math.max(1.8, Math.min(5.5, frame.scale * 0.42))
    let missing = ''
    pen.clip(frame.x - 1, frame.y - 1, frame.w + 2, frame.h + 2, () => {
      drawPaperProps(pen, frame, show, i, opts.plain)
      if (opts.ink && set.ink?.length) drawPaperInk(pen, frame, set.ink, opts.plain)
      missing = drawPeople(pen, frame, r, caption.ids)
    })
    if (missing) pen.text(missing, frame.x + frame.w / 2, audience, 8, { face: 'bold', align: 'center' })

    /** Answers with what the chart leaves out, in words to print under it. */
    function drawPeople(pen: Pen, frame: Frame, r: number, ids: ReadonlySet<string>): string {
      const colorOf = (k: number): string => (opts.plain ? INK : (sheet.people[k]!.section?.color ?? INK))
      const at = (k: number): Pt => frame.at(set.positions[sheet.people[k]!.id]!)
      const inFront: number[] = []
      sheet.people.forEach((p, k) => {
        if (ids.has(p.id)) inFront.push(k)
        else drawSymbol(pen, 'circle', at(k), r * 0.55, RULE, 'open')
      })
      const later = show.sets[i + 1]
      if (opts.ghostNext && later)
        for (const k of inFront) drawSymbol(pen, sheet.people[k]!.section?.symbol ?? 'circle', frame.at(later.positions[sheet.people[k]!.id]!), r * 0.6, opts.plain ? RULE : colorOf(k), 'open')
      if (opts.paths && i > 0) for (const k of inFront) drawWalk(pen, frame, travels[k]!, r, opts.plain ? SOFT : colorOf(k), 0.55)
      for (const k of inFront) {
        const p = sheet.people[k]!
        drawFacing(pen, frame, at(k), r, set.facings[p.id] ?? 0, colorOf(k))
        drawSymbol(pen, p.section?.symbol ?? 'circle', at(k), r, colorOf(k), p.vacant ? 'vacant' : 'solid')
      }
      const lost = opts.zoom === 'people' ? [] : inFront.filter((k) => isFarOff(show.field, set.positions[sheet.people[k]!.id]!))
      const far = lost.length ? `${lost.slice(0, 3).map((k) => sheet.people[k]!.label).join(', ')}${lost.length > 3 ? ` and ${lost.length - 3} more` : ''} ${lost.length === 1 ? 'is' : 'are'} too far off the field to show. Look under Check in the app.` : ''
      if (opts.labels === 'none') return far
      const wishes = inFront.filter((k) => !lost.includes(k)).map((k) => ({ text: opts.labels === 'name' ? firstName(sheet.people[k]!.name) || sheet.people[k]!.label : sheet.people[k]!.label, at: at(k) }))
      const biggest = Math.max(6, Math.min(9, frame.scale * 1.35))
      const { places, left } = placeLabels(wishes, inFront.map(at), r, [biggest, biggest * 0.88, biggest * 0.78, 4.8, 4.3])
      for (const l of places) {
        pen.rect(l.x - 0.4, l.y - l.size * CAP - 0.4, measure(l.text, l.size, 'bold') + 0.8, l.size * CAP + 0.8, { fill: '#ffffff', alpha: 0.72 })
        pen.text(l.text, l.x, l.y, l.size, { face: 'bold' })
      }
      return far || (left ? `${left} ${left === 1 ? 'label does' : 'labels do'} not fit here. Print by caption, or close in on the people.` : '')
    }

    // Notes
    const notes = layouts.get(i)!
    const y0 = fieldBox.y + fieldBox.h + 26
    for (const block of notes.blocks) {
      pen.text(block.title, MARGIN + block.x, y0 + notes.size, notes.size, { face: 'heavy' })
      block.lines.forEach((line, n) => pen.text(line, MARGIN + block.x, y0 + notes.size * (2.3 + n * 1.3), notes.size))
    }
    return { ...paper, ops: pen.ops }
  }
  return { title: `${show.title}: drill charts`, count: jobs.length, page }
}

const firstName = (name: string): string => name.split(/\s+/)[0] ?? ''

/** Notes stand side by side under the field, in the biggest type that fits. */
function layNotes(notes: NoteBlock[], width: number, most: number): { blocks: { title: string; lines: string[]; x: number }[]; size: number; height: number } {
  if (!notes.length) return { blocks: [], size: 9, height: 0 }
  // Several notes for the same people read as one.
  const merged = new Map<string, string>()
  for (const n of notes) merged.set(n.title, merged.has(n.title) ? `${merged.get(n.title)}\n${n.text}` : n.text)
  const gap = 16
  const each = Math.min(300, (width - gap * (merged.size - 1)) / merged.size)
  for (let size = 9.5; ; size -= 0.5) {
    const blocks = [...merged].map(([title, text], i) => ({ title, lines: wrap(text, each, size), x: i * (each + gap) }))
    const height = size * (1.2 + Math.max(...blocks.map((b) => b.lines.length)) * 1.3)
    if (height <= most) return { blocks, size, height }
    if (size <= 6) {
      const fits = Math.floor((most / size - 1.2) / 1.3)
      return { blocks: blocks.map((b) => ({ ...b, lines: b.lines.length > fits ? [...b.lines.slice(0, fits - 1), `${b.lines[fits - 1]}…`] : b.lines })), size, height: most }
    }
  }
}

// ───────────────────────── Storyboard

export interface StoryboardOptions {
  paper: Paper
  sets: number[]
  /** Pictures across; the page fills with as many rows as fit. */
  across: 2 | 3 | 4 | 5
  view: 'director' | 'performer'
  notes: boolean
  ink: boolean
  plain: boolean
  stamp: string
}

export function makeStoryboard(sheet: Sheet, opts: StoryboardOptions): Sheets {
  const { show } = sheet
  const paper = PAPER[opts.paper]
  const width = paper.width - MARGIN * 2
  const region = fieldRegion(show.field, opts.sets.flatMap((i) => Object.values(show.sets[i]!.positions)))
  const gap = 14
  const w = (width - gap * (opts.across - 1)) / opts.across
  const type = Math.max(7, Math.min(11, w / 17))
  const pictureH = w * ((region.maxY - region.minY) / (region.maxX - region.minX))
  const small = type * 0.92
  const lineH = type * 1.15
  const headH = 26
  const room = paper.height - MARGIN * 2 - headH + 12
  const bare = type * 2 + pictureH + 12
  // Whole notes, up to a page of them for one set.
  const most = Math.max(1, Math.floor((room - bare) / lineH))
  const notes = new Map(opts.sets.map((i) => {
    const lines = opts.notes ? show.sets[i]!.notes.filter((n) => n.text.trim()).flatMap((n) => noteLines(audienceName(n.audience, show), n.text, w, small)) : []
    return [i, lines.length > most ? [...lines.slice(0, most - 1), { lead: '', text: 'The rest is on the count sheet.' }] : lines]
  }))

  // A row is as tall as the longest note in it, so a page holds as many rows as really fit.
  interface Row { sets: number[]; height: number }
  const pages: { rows: Row[]; left: number }[] = []
  for (let n = 0; n < opts.sets.length; n += opts.across) {
    const sets = opts.sets.slice(n, n + opts.across)
    const height = bare + Math.max(...sets.map((i) => notes.get(i)!.length)) * lineH
    if (!pages.length || height > pages.at(-1)!.left) pages.push({ rows: [], left: room })
    pages.at(-1)!.rows.push({ sets, height })
    pages.at(-1)!.left -= height
  }
  const count = pages.length

  const page = (index: number): Page => {
    const pen = new Pen()
    const edge = MARGIN + width
    pen.text(fitText(show.title, width * 0.7, 14, 'bold'), MARGIN, MARGIN + 11, 14, { face: 'bold' })
    pen.text([opts.stamp, count > 1 ? `Page ${index + 1} of ${count}` : ''].filter(Boolean).join(',  '), edge, MARGIN + 11, 8.5, { color: SOFT, align: 'right' })
    const { rows, left } = pages[index]!
    // Leftover height goes between the rows.
    const spread = Math.min(22, left / rows.length)
    const tops = rows.map((_, r) => MARGIN + headH + rows.slice(0, r).reduce((sum, row) => sum + row.height + spread, 0))
    rows.forEach((row, down) => row.sets.forEach((i, n) => {
      const x = MARGIN + n * (w + gap)
      const y = tops[down]!
      const set = show.sets[i]!
      const facts = sheet.sets[i]!
      const line = y + type * 1.35
      let at = x + pen.text(facts.name, x, line, type * 1.75, { face: 'heavy' }) + type * 0.6
      for (const mark of facts.marks) {
        const mw = measure(mark, type, 'heavy') + type * 0.6
        pen.rect(at, line - type * 1.02, mw, type * 1.36, { stroke: INK, width: 0.8 })
        at += pen.text(mark, at + type * 0.3, line, type, { face: 'heavy' }) + type * 1.1
      }
      const words = `${i === 0 ? 'Start' : `${facts.counts} counts`}${facts.hold ? `, hold ${facts.hold}` : ''}`
      const bars = facts.bars ? `  bars ${facts.bars}` : ''
      const spare = x + w - at
      pen.text(measure(words + bars, type) <= spare ? words + bars : fitText(words, spare, type, 'text'), x + w, line, type, { align: 'right' })
      const top = y + type * 2
      const frame = frameFor(region, x, top, w, pictureH, opts.view === 'performer')
      drawPaperField(pen, frame, region, show.field, { grid: false, numbers: false, edges: 0, bold: frame.scale < 1.6 ? 0.55 : 0.8 })
      drawPaperProps(pen, frame, show, i, opts.plain)
      if (opts.ink && set.ink?.length) drawPaperInk(pen, frame, set.ink, opts.plain)
      const r = Math.max(0.8, frame.scale * 0.62)
      for (const p of sheet.people) {
        const spot = frame.at(set.positions[p.id]!)
        const color = opts.plain ? INK : (p.section?.color ?? INK)
        if (p.vacant) drawSymbol(pen, 'circle', spot, r * 0.8, color, 'open')
        else drawSymbol(pen, r < 1.6 ? 'circle' : (p.section?.symbol ?? 'circle'), spot, r, color, 'solid')
      }
      notes.get(i)!.forEach((l, k) => {
        const at = top + pictureH + type * 1.1 + k * lineH
        const led = pen.text(l.lead, x, at, small, { face: 'bold' })
        pen.text(l.text, x + led, at, small)
      })
    }))
    return { width: paper.width, height: paper.height, ops: pen.ops }
  }
  return { title: `${show.title}: storyboard`, count, page }
}
