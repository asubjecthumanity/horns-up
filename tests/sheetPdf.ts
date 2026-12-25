/**
 * Draws coordinate sheets for a known show in the arrangements other programs use, so the reader can be checked
 * against the truth. Layouts follow published descriptions; no vendor's file is copied here.
 */
import { degrees, PDFDocument, StandardFonts, type PDFFont, type PDFPage } from 'pdf-lib'
import { coordinateOf, type Coordinate } from '@core/coords'
import { FIELD_PRESETS } from '@core/field'
import { placeText, type TextItem } from '@core/import/sheets'
import type { FieldSpec, Pt } from '@core/types'

export interface TruthPerson { symbol: string; number: number; name: string; spots: Pt[] }
export interface Truth { title: string; sets: { name: string; counts: number; measure: string }[]; people: TruthPerson[] }

/** Repeatable noise. */
export function dice(seed: number): () => number {
  let s = seed
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

export function makeTruth(people: number, sets: number, seed = 7, field: FieldSpec = FIELD_PRESETS.highSchool): Truth {
  const roll = dice(seed)
  const names: Truth['sets'] = []
  let measure = 1
  for (let i = 0, n = 0; i < sets; i++) {
    const sub = i > 1 && roll() < 0.25
    if (!sub) n++
    const counts = i ? [8, 12, 16][Math.floor(roll() * 3)]! : 0
    names.push({ name: sub ? `${n}${String.fromCharCode(65 + (names.at(-1)!.name.charCodeAt(String(n).length) - 64 || 0))}` : String(n), counts, measure: i ? `${measure} - ${measure + counts / 4 - 1}` : '0' })
    measure += counts / 4
  }
  const codes = ['F', 'C', 'A', 'T', 'M', 'B', 'S', 'G']
  const quarter = (v: number): number => Math.round(v * 4) / 4
  return {
    title: 'Harbor Lights',
    sets: names,
    people: Array.from({ length: people }, (_, i) => {
      let at = { x: quarter(roll() * 120 - 60), y: quarter(roll() * 70 + 6) }
      return {
        symbol: codes[Math.floor((i * codes.length) / people)]!, number: 0, name: i % 3 ? '' : `Student ${i + 1}`,
        spots: names.map((_, k) => {
          if (k) at = { x: Math.max(-76, Math.min(76, quarter(at.x + roll() * 10 - 5))), y: Math.max(1, Math.min(field.depth - 1, quarter(at.y + roll() * 10 - 5))) }
          return at
        }),
      }
    }).map((p, i, all) => ({ ...p, number: all.slice(0, i).filter((q) => q.symbol === p.symbol).length + 1 })),
  }
}

// ───────────────────────── Wordings

type Wording = { side: (c: Coordinate) => string; depth: (c: Coordinate) => string; headings: [string, string, string, string, string] }
const TAGS: Record<string, string> = { highSchool: 'HS', college: 'CH', nfl: 'NFL' }
const title = (s: string): string => s.replace(/\b[a-z]/g, (l) => l.toUpperCase())
const fixed = (v: number, d: number): string => v.toFixed(d).replace(/(\.\d)0$/, '$1')

export const WORDINGS = {
  /** "Side 1: 2.5 steps Outside 45 yd ln", "4.0 steps Behind Front Hash (HS)" */
  full: (field: FieldSpec): Wording => ({
    side: (c) => (c.side ? `Side ${c.side}: ` : 'Side 1: ') + (c.xDir === 'on' ? `On ${c.line} yd ln` : `${fixed(c.xSteps, 2)} steps ${title(c.xDir)} ${c.line} yd ln`),
    depth: (c) => (c.yDir === 'on' ? 'On ' : `${fixed(c.ySteps, 2)} steps ${title(c.yDir)} `) + title(c.ref) + (c.ref.includes('hash') ? ` (${TAGS[field.preset]})` : ''),
    headings: ['Set', 'Measure', 'Counts', 'Side 1-Side 2', 'Front-Back'],
  }),
  /** "3.00 Inside 25 Stage Right", "12.25 Outside Front Hash" */
  stage: (): Wording => ({
    side: (c) => `${c.xSteps.toFixed(2)} ${c.xDir === 'inside' ? 'Inside' : 'Outside'} ${c.line} Stage ${c.side === 2 ? 'Left' : 'Right'}`,
    depth: (c) => {
      const inward = c.ref.startsWith('front') === (c.yDir === 'behind')
      return `${c.ySteps.toFixed(2)} ${inward ? 'Inside' : 'Outside'} ${title(c.ref.replace('side line', 'sideline'))}`
    },
    headings: ['Set', 'Bar', 'Counts', 'Left-Right', 'Front-Back'],
  }),
  /** "S1 45 +2.5 out", "FH +4 behind" */
  short: (): Wording => ({
    side: (c) => (c.side ? `S${c.side} ` : '') + c.line + (c.xDir === 'on' ? '' : ` +${c.xSteps} ${c.xDir === 'inside' ? 'in' : 'out'}`),
    depth: (c) => c.refShort.replace(' HS', '') + (c.yDir === 'on' ? '' : ` +${c.ySteps} ${c.yDir === 'behind' ? 'behind' : 'in front'}`),
    headings: ['Page', 'Meas', 'Cts', 'Side to Side', 'Front to Back'],
  }),
}

// ───────────────────────── Layouts

export interface Layout {
  wording?: keyof typeof WORDINGS
  field?: FieldSpec
  /** Cards across and down one page. */
  across?: 1 | 2 | 3
  down?: 1 | 2
  /** Rows before the card continues on another. */
  rowsPerCard?: number
  /** Repeats the performer's header on the second card. */
  repeatHeader?: boolean
  /** Writes counts and side-to-side as one piece of text without a space between them. */
  merged?: boolean
  /** 'page' turns the page, 'text' turns every word on an upright page. */
  turned?: 'page' | 'text'
  /** Places every letter separately. */
  letters?: boolean
  /** Breaks the long cells over two lines. */
  wrap?: boolean
  /** Leaves out rows where the performer does not move. */
  skipHolds?: boolean
  header?: 'keys' | 'title' | 'plain'
  size?: number
  measures?: boolean
  footer?: boolean
  /** Prints everything exactly as asked for one cell. */
  spoil?: (person: number, set: number, side: string, depth: string) => [string, string]
}

export async function drawSheets(truth: Truth, layout: Layout = {}): Promise<Uint8Array> {
  const { field = FIELD_PRESETS.highSchool, across = 2, down = 2, header = 'keys', measures = true, footer = true } = layout
  const words = WORDINGS[layout.wording ?? 'full'](field)
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const size = layout.size ?? (across === 1 ? 10 : across === 3 ? 5 : 6.5)
  const pitch = size * (layout.wrap ? 2.9 : 1.35)
  // Landscape paper, except one column of cards, which prints upright.
  const [w, h] = across === 1 ? [612, 792] : [792, 612]

  // As many rows as fit between the header and the footer.
  const perCard = layout.rowsPerCard ?? Math.floor(((h - 40) / down) / pitch - 7)

  type Card = { person: TruthPerson; index: number; rows: number[]; first: boolean }
  const cards: Card[] = truth.people.flatMap((person, index) => {
    const rows = truth.sets.map((_, i) => i).filter((i) => !layout.skipHolds || !i || person.spots[i]!.x !== person.spots[i - 1]!.x || person.spots[i]!.y !== person.spots[i - 1]!.y)
    const out: Card[] = []
    for (let at = 0; at < rows.length; at += perCard) out.push({ person, index, rows: rows.slice(at, at + perCard), first: !at })
    return out
  })

  const perPage = across * down
  for (let p = 0; p * perPage < cards.length; p++) {
    const page: PDFPage = doc.addPage(layout.turned ? [h, w] : [w, h])
    if (layout.turned === 'page') page.setRotation(degrees(90))
    // (x, y) from the top left of the page as read.
    const put = (s: string, x: number, y: number, f: PDFFont = font): void => {
      const draw = (t: string, tx: number): void =>
        layout.turned
          ? page.drawText(t, { x: y, y: tx, size, font: f, rotate: degrees(90) })
          : page.drawText(t, { x: tx, y: h - y, size, font: f })
      if (!layout.letters) return draw(s, x)
      let at = x
      for (const ch of s) {
        if (ch !== ' ') draw(ch, at)
        at += f.widthOfTextAtSize(ch, size)
      }
    }
    cards.slice(p * perPage, (p + 1) * perPage).forEach((card, k) => {
      const left = 30 + (k % across) * ((w - 40) / across)
      let y = 40 + Math.floor(k / across) * ((h - 40) / down)
      const cw = (w - 60) / across
      const col = [0, 0.08, 0.2, 0.31, 0.63].map((f) => left + f * cw * (across === 1 ? 0.95 : 1))
      const { person } = card
      const showHeader = card.first || layout.repeatHeader !== false
      if (showHeader && header === 'keys') {
        put(`Performer: ${person.name || '(unnamed)'}`, left, y)
        put(`Symbol: ${person.symbol}`, left + cw * 0.34, y)
        put(`Label: ${person.number}`, left + cw * 0.48, y)
        put(`ID:${100 + card.index}`, left + cw * 0.62, y)
        put(truth.title + (card.first ? '' : ' (continued)'), left + cw * 0.76, y)
      } else if (showHeader && header === 'title') {
        put(`Title: ${truth.title}`, left, y, bold)
        y += pitch
        put(`Performer: ${person.symbol}${person.number}`, left, y, bold)
      } else if (showHeader) {
        put(`${person.symbol}${person.number}  ${person.name}`, left, y, bold)
        y += pitch
        put(truth.title, left, y)
      }
      y += pitch * 1.6
      words.headings.forEach((t, i) => (i !== 1 || measures) && put(t, col[i]!, y, bold))
      for (const i of card.rows) {
        y += pitch
        const c = coordinateOf(person.spots[i]!, field)
        const set = truth.sets[i]!
        const [side, depth] = layout.spoil?.(card.index, i, words.side(c), words.depth(c)) ?? [words.side(c), words.depth(c)]
        put((layout.wording === 'stage' ? '#' : '') + set.name, col[0]!, y)
        if (measures) put(set.measure, col[1]!, y)
        if (layout.merged) put(`${set.counts}${side}`, col[2]!, y)
        else {
          put(String(set.counts), col[2]!, y)
          if (layout.wrap) {
            const fold = (t: string): [string, string] => {
              const cut = t.indexOf(' ', t.length * 0.45)
              return cut < 0 ? [t, ''] : [t.slice(0, cut), t.slice(cut + 1)]
            }
            const [s1, s2] = fold(side)
            const [d1, d2] = fold(depth)
            put(s1, col[3]!, y)
            put(d1, col[4]!, y)
            if (s2) put(s2, col[3]!, y + size * 1.15)
            if (d2) put(d2, col[4]!, y + size * 1.15)
            continue
          }
          put(side, col[3]!, y)
        }
        put(depth, col[4]!, y)
      }
      if (footer) put('Printed: Thu Aug 6 2026 09:14', left, y + pitch * 1.6)
    })
    if (footer) put(`Page ${p + 1} of ${Math.ceil(cards.length / perPage)}`, w - 90, h - 14)
  }
  return doc.save()
}

// ───────────────────────── Reading a PDF outside the browser

export async function textOf(bytes: Uint8Array): Promise<TextItem[]> {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const task = getDocument({ data: bytes.slice(), verbosity: 0 })
  const pdf = await task.promise
  const out: TextItem[] = []
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n)
    const { items } = await page.getTextContent()
    out.push(...placeText(items.filter((i) => 'str' in i), page.getViewport({ scale: 1 }).transform, n))
  }
  await task.destroy()
  return out
}
