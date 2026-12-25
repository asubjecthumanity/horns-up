import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { strideTenths, type Rounding } from '@core/coords'
import { emptySet, newShow, SECTION_LIBRARY } from '@core/create'
import { compileShow } from '@core/motion'
import { countToTime } from '@core/music'
import { labelOf, takeRevision } from '@core/ops'
import { sampleShow } from '@core/sample'
import type { DrillSet, Move, Pt, Show } from '@core/types'
import { makeCards, type CardOptions } from '@share/cards'
import { makeDotBook } from '@share/dotbook'
import { packBook } from '@share/dotbook/encode'
import { fromBase64, legAt, openBook, spotOf, wordsMatch, type Book } from '@share/dotbook/format'
import { measure, type Op, type Page } from '@share/page'
import { writePdf } from '@share/pdf'
import { csvBytes, makeCsv } from '@share/table'
import { sameDrill, stampOf, suggestVersion } from '@share/versions'
import { soundBy } from '@share/video'
import { changedSince, makeSheet, type Sheet } from '@share/words'

// ───────────────────────── A show, and readers that share no code with the writers

/** Any size, with holds, facings, subsets, a waiting group, a curve and a follow-the-leader. */
function bigShow(people: number, sets: number): Show {
  const base = newShow({ title: 'Big show' })
  const sections = SECTION_LIBRARY.slice(1, 13).map((s, i) => ({ ...s, id: `sec${i}` }))
  const performers = Array.from({ length: people }, (_, i) => ({ id: `p${i}`, sectionId: `sec${Math.floor((i * 12) / people)}`, number: (i % Math.ceil(people / 12)) + 1, name: `Performer ${i}` }))
  const spot = (i: number, s: number): Pt => {
    const turn = (s * 0.7 + i / people) * Math.PI * 2
    return s % 3 ? { x: Math.cos(turn) * (20 + (s % 5) * 6) + s / 7, y: 42 + Math.sin(turn) * (14 + (s % 4) * 5) } : { x: ((i % 30) - 14.5) * 2.13, y: 14 + Math.floor(i / 30) * 4.37 }
  }
  const list = Array.from({ length: sets }, (_, s): DrillSet => ({
    ...emptySet(String(s + 1), s ? [8, 16, 12, 24][s % 4]! : 0),
    hold: s % 4 === 2 ? 8 : 0,
    subset: s % 9 === 5,
    positions: Object.fromEntries(performers.map((p, i) => [p.id, spot(i, s)])),
    facings: s % 5 === 3 ? Object.fromEntries(performers.slice(0, 40).map((p) => [p.id, 90])) : {},
    moves: movesInto(s, performers.map((p) => p.id)),
    notes: s % 5 === 1 ? [{ id: `n${s}`, audience: 'Everyone', text: 'Horns up on count 1.' }] : [],
  }))
  return { ...base, sections, performers, sets: list }
}
function movesInto(set: number, ids: string[]): Move[] {
  if (set % 6 === 4) return [{ kind: 'straight', id: `w${set}`, performerIds: ids.slice(0, 20), delay: 4 }]
  if (set % 6 === 2) return [{ kind: 'curve', id: `c${set}`, performerIds: ids.slice(0, 30), bend: 5 }]
  return []
}

const everyone = (show: Show): string[] => show.performers.map((p) => p.id)
const allSets = (show: Show): number[] => show.sets.map((_, i) => i)
const cardOptions = (show: Show, over: Partial<CardOptions> = {}): CardOptions => ({
  paper: 'letter', size: 'quarter', people: everyone(show), sets: allSets(show), order: 'stack', bars: true, steps: 'next', mids: false, notes: true, privateNotes: false, blankRows: 0, stamp: 'Version 1', ...over,
})

/** Turns printed words back into a place on the field, as a student would. */
function walkTo(side: string, depth: string, show: Show): Pt {
  const x = /^(?:S(?:ide )?([12]): )?(?:([\d.]+) (in|out|inside|outside)|[Oo]n) (\d+)$/.exec(side)
  const y = /^(?:([\d.]+) (behind|front of|in front of)|On) (.+)$/.exec(depth)
  if (!x || !y) throw new Error(`Cannot read "${side}" / "${depth}"`)
  const sign = x[1] === '1' ? -1 : 1
  const line = ((50 - Number(x[4])) / 5) * 8
  const refs: Record<string, number> = { FSL: 0, 'front side line': 0, BSL: show.field.depth, 'back side line': show.field.depth }
  for (const h of show.field.hashes) refs[h.name] = refs[h.short.split(' ')[0]!] = h.y
  return {
    x: sign * (line + (x[2] ? Number(x[2]) * (x[3]!.startsWith('in') ? -1 : 1) : 0)),
    y: refs[y[3]!]! + (y[1] ? Number(y[1]) * (y[2] === 'behind' ? 1 : -1) : 0),
  }
}

type Text = Extract<Op, { k: 'text' }>
const rightOf = (w: Text): number => w.x + measure(w.s, w.size, w.face)
const wordsOn = (page: Page): Text[] => page.ops.flatMap((o) => (o.k === 'text' && o.s ? [o] : []))

interface Line { set: string; counts: string; hold: string; side: string; depth: string; step: string; bars: string; marked: boolean }
/** Reads one full-page card by where its words sit, the way an eye would. */
function readCard(page: Page): { label: string; lines: Line[] } {
  const words = wordsOn(page)
  const head = Object.fromEntries(['Set', 'Counts', 'Hold', 'Bars', 'Side to side', 'Front to back', 'step', 'size'].map((h) => [h, words.find((w) => w.s === h)]))
  const heads = Object.entries(head).filter(([, w]) => w)
  const top = head['Set']!.y + 2
  const rows = new Map<number, Record<string, string>>()
  const near = (y: number): Record<string, string> => {
    const key = [...rows.keys()].find((k) => Math.abs(k - y) < 1) ?? y
    if (!rows.has(key)) rows.set(key, {})
    return rows.get(key)!
  }
  for (const w of words) {
    if (w.y < top || w.s.startsWith('Card ')) continue
    // Counts and holds line up on the right with their heading, everything else on the left.
    const column = heads.find(([name, h]) => (name === 'Counts' || name === 'Hold' ? Math.abs(rightOf(h!) - rightOf(w)) < 0.1 : Math.abs(h!.x - w.x) < 3))
    if (column) near(w.y)[column[0]] = w.s
  }
  const bars = page.ops.flatMap((o) => (o.k === 'rect' && o.w < 4 ? [o] : []))
  const lines = [...rows].filter(([, r]) => r['Set'] && r['Side to side']).map(([y, r]): Line => ({
    set: r['Set']!, counts: r['Counts'] ?? '', hold: r['Hold'] ?? '', side: r['Side to side']!, depth: r['Front to back']!, step: r['step'] ?? r['size'] ?? '', bars: r['Bars'] ?? '',
    marked: bars.some((b) => b.y < y && b.y + b.h > y),
  }))
  return { label: words[0]!.s, lines }
}
function readCards(show: Show, sheet: Sheet, over: Partial<CardOptions> = {}): Map<string, Line[]> {
  const cards = makeCards(sheet, cardOptions(show, { size: 'full', notes: false, ...over }))
  const out = new Map<string, Line[]>()
  for (let i = 0; i < cards.count; i++) {
    const { label, lines } = readCard(cards.page(i))
    out.set(label, [...(out.get(label) ?? []), ...lines])
  }
  return out
}

// ───────────────────────── Cards

describe('dot cards', () => {
  const shows: [string, Show][] = [['the sample show', sampleShow()], ['a big show', bigShow(60, 24)]]

  it.each(shows)('print the counts, holds, bars and dots of %s', (_, show) => {
    const rounding = 0.25
    const compiled = compileShow(show)
    const cards = readCards(show, makeSheet(show, rounding))
    expect(cards.size).toBe(show.performers.length)
    for (const p of show.performers) {
      const lines = cards.get(labelOf(show, p))!
      expect(lines.map((l) => l.set)).toEqual(show.sets.map((s) => s.name))
      lines.forEach((line, i) => {
        const set = show.sets[i]!
        const span = compiled.spans[i]!
        expect(line.counts).toBe(i ? String(set.counts) : '')
        expect(span.arrive - span.start).toBe(set.counts)
        expect(line.hold).toBe(set.hold ? String(set.hold) : '')
        const there = compiled.at(p.id, span.arrive)
        const printed = walkTo(line.side, line.depth, show)
        expect(Math.abs(printed.x - there.x), `${p.id} set ${set.name} side to side`).toBeLessThanOrEqual(rounding / 2 + 1e-6)
        expect(Math.abs(printed.y - there.y), `${p.id} set ${set.name} front to back`).toBeLessThanOrEqual(rounding / 2 + 1e-6)
      })
    }
  })

  it('print bars that agree with the running count', () => {
    const show = bigShow(12, 20)
    const lines = readCards(show, makeSheet(show, 0.25)).get('F1')!
    // Four counts to a bar from bar 1, so a move over counts 9 to 24 is bars 3 to 6.
    let from = 0
    show.sets.forEach((s, i) => {
      const to = from + s.counts + s.hold
      if (to > from) expect(lines[i]!.bars).toBe(to - from <= 4 ? `${from / 4 + 1}` : `${from / 4 + 1}–${to / 4}`)
      from = to
    })
  })

  it('print the step size of the walk to the next dot, never rounded in the easy direction', () => {
    const show = bigShow(12, 16)
    const compiled = compileShow(show)
    const lines = readCards(show, makeSheet(show, 0.25)).get('F1')!
    lines.forEach((line, i) => {
      if (i === lines.length - 1) return expect(line.step).toBe('End')
      const walk = compiled.travels(i + 1)[0]!
      const size = 8 / walk.pace
      if (walk.length < 0.05) return expect(line.step).toBe('Stand still')
      if (size > 32) return expect(line.step).toBe('Tiny steps')
      const printed = parseFloat(line.step)
      expect(printed).toBeLessThanOrEqual(size + 1e-6)
      expect(size - printed).toBeLessThan(0.1)
    })
  })

  it.each(['quarter', 'half', 'full'] as const)('keep every line inside its %s card', (size) => {
    const show = bigShow(24, 60)
    const cards = makeCards(makeSheet(show, 0.25), cardOptions(show, { size, mids: true, blankRows: 6 }))
    const across = size === 'full' ? 1 : 2
    const down = size === 'quarter' ? 2 : 1
    for (let i = 0; i < cards.count; i++) {
      const page = cards.page(i)
      const [w, h] = [page.width / across, page.height / down]
      const words = wordsOn(page)
      // Printers cannot reach the last sixth of an inch, and nobody cuts perfectly straight.
      expect(Math.min(...words.map((o) => o.x % w))).toBeGreaterThan(12)
      expect(Math.max(...words.map((o) => (o.x % w) + rightOf(o) - o.x))).toBeLessThan(w - 12)
      expect(Math.min(...words.map((o) => (o.y % h) - o.size))).toBeGreaterThan(6)
      expect(Math.max(...words.map((o) => o.y % h))).toBeLessThan(h - 12)
    }
  })

  it('come out in order when the pile is cut at once', () => {
    const show = bigShow(30, 6)
    const cards = makeCards(makeSheet(show, 0.25), cardOptions(show))
    const pages = Array.from({ length: cards.count }, (_, i) => cards.page(i))
    const labelIn = (page: Page, slot: number): string | undefined => {
      const [x, y] = [(slot % 2) * (page.width / 2), Math.floor(slot / 2) * (page.height / 2)]
      return wordsOn(page).flatMap((o) => (o.face === 'heavy' && o.size > 20 && o.x > x && o.x < x + page.width / 2 && o.y > y && o.y < y + page.height / 2 ? [o.s] : []))[0]
    }
    const pile = [0, 1, 2, 3].flatMap((slot) => pages.map((p) => labelIn(p, slot))).filter(Boolean)
    expect(pile).toEqual(show.performers.map((p) => labelOf(show, p)))
  })

  it('make a real PDF with the same words in it', async () => {
    const show = sampleShow()
    const cards = makeCards(makeSheet(show, 0.25), cardOptions(show, { size: 'full', people: [show.performers[0]!.id] }))
    const bytes = await writePdf(cards)
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
    const doc = await getDocument({ data: bytes, verbosity: 0 }).promise
    expect(doc.numPages).toBe(cards.count)
    const { items } = await (await doc.getPage(1)).getTextContent()
    const read = items.map((t) => ('str' in t ? t.str : '')).join('|')
    for (const line of readCard(cards.page(0)).lines) expect(read).toContain(line.side)
  })

  it('are quick for 300 people and 80 sets', async () => {
    const show = bigShow(300, 80)
    const started = performance.now()
    const cards = makeCards(makeSheet(show, 0.25), cardOptions(show))
    const laid = performance.now()
    const bytes = await writePdf(cards)
    const done = performance.now()
    console.info(`300 × 80: ${cards.cards} cards, ${cards.count} pages, laid out in ${Math.round(laid - started)} ms, PDF in ${Math.round(done - laid)} ms, ${(bytes.length / 1e6).toFixed(1)} MB`)
    expect(done - started).toBeLessThan(20_000)
  }, 60_000)
})

// ───────────────────────── Only what changed

describe('changes since a version', () => {
  const before = takeRevision(bigShow(40, 12), 'Version 1')
  const revision = before.revisions[0]!
  const shift = (show: Show, set: number, id: string, by: number): Show => ({ ...show, sets: show.sets.map((s, i) => (i === set ? { ...s, positions: { ...s.positions, [id]: { x: s.positions[id]!.x + by, y: s.positions[id]!.y } } } : s)) })
  const print = (show: Show, changedOnly: boolean): Map<string, Line[]> => {
    const sheet = makeSheet(show, 0.25)
    return readCards(show, sheet, { changes: changedSince(sheet, revision), changedOnly })
  }

  it('prints nobody when nothing changed', () => {
    expect(print(before, false).size).toBe(0)
  })

  it('prints only the people whose sheet is now wrong, with the wrong lines marked', () => {
    const now = shift(shift(before, 4, 'p3', 2), 7, 'p11', -1)
    const cards = print(now, false)
    const label = (id: string): string => labelOf(now, now.performers.find((p) => p.id === id)!)
    expect([...cards.keys()]).toEqual([label('p3'), label('p11')])
    // The dot that moved, and the set after it: the walk between them is another walk now.
    expect(cards.get(label('p3'))!.map((l) => l.marked)).toEqual(now.sets.map((_, i) => i === 4 || i === 5))
    const short = print(now, true)
    expect(short.get(label('p3'))!.map((l) => l.set)).toEqual(['5', '6'])
    // These cards print the walk out of each dot, so the new step into set 8 stands beside set 7.
    expect(short.get(label('p11'))!.map((l) => l.set)).toEqual(['7', '8', '9'])
  })

  it('ignores a nudge too small to print', () => {
    const at = before.sets[4]!.positions['p3']!.x
    // Stays on the same side of the quarter-step rounding edge.
    const room = Math.round(at * 4) / 4 - at
    expect(print(shift(before, 4, 'p3', room / 2), false).size).toBe(0)
  })

  it('gives everyone a new card when counts change', () => {
    const now = { ...before, sets: before.sets.map((s, i) => (i === 5 ? { ...s, counts: s.counts + 8 } : s)) }
    expect(print(now, false).size).toBe(40)
  })

  it('knows when the show is still the version that was handed out', () => {
    expect(sameDrill(before)?.name).toBe('Version 1')
    const reopened = JSON.parse(JSON.stringify(before)) as Show
    expect(sameDrill(reopened)?.name).toBe('Version 1')
    const now = shift(before, 4, 'p3', 2)
    expect(sameDrill(now)).toBeNull()
    expect(suggestVersion(now)).toBe('Version 2')
    expect(stampOf(now, 'Version 2', new Date(2026, 8, 5))).toBe('Version 2, Sep 5, 2026')
    expect(stampOf({ ...now, revisions: [] }, null, new Date(2026, 8, 5))).toBe('Sep 5, 2026')
  })
})

// ───────────────────────── Spreadsheet

/** A plain reader of the CSV standard. */
function readCsv(text: string): string[][] {
  const rows: string[][] = [[]]
  for (const m of text.matchAll(/(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r\n|$)/g)) {
    rows.at(-1)!.push(m[1] !== undefined ? m[1].replace(/""/g, '"') : m[2]!)
    if (m[3] === '\r\n') rows.push([])
    if (m[3] === '') break
  }
  return rows.filter((r) => r.length > 1)
}

describe('the spreadsheet', () => {
  it('has a row for each person in each set, whatever is in the names', () => {
    const base = bigShow(12, 5)
    const names = ['O"Neil, Pat', '=HYPERLINK("http://bad","x")', 'two\nlines', '+1', 'Łukasz', '@cmd', '-2+3']
    const show = { ...base, performers: base.performers.map((p, i) => ({ ...p, name: names[i] ?? p.name })) }
    const text = makeCsv(makeSheet(show, 0.25), { people: everyone(show), sets: allSets(show) })
    const [head, ...rows] = readCsv(text)
    expect(rows).toHaveLength(12 * 5)
    expect(rows.every((r) => r.length === head!.length)).toBe(true)
    const name = (i: number): string => rows[i * 5]![head!.indexOf('Name')]!
    expect(name(0)).toBe('O"Neil, Pat')
    expect(name(2)).toBe('two\nlines')
    expect(name(4)).toBe('Łukasz')
    // Nothing a person typed may start a formula.
    for (const i of [1, 3, 5, 6]) expect(name(i)).toBe(`'${names[i]}`)
    rows.forEach((r, k) => {
      const at = show.sets[k % 5]!.positions[show.performers[Math.floor(k / 5)]!.id]!
      expect(Number(r[head!.indexOf('Steps from the 50')])).toBeCloseTo(at.x, 3)
      expect(Number(r[head!.indexOf('Steps from the front')])).toBeCloseTo(at.y, 3)
    })
  })
  it('starts with the mark Excel needs to read accents', () => {
    expect([...csvBytes('é').slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
  })
})

// ───────────────────────── Video

describe('the sound of a video', () => {
  it.each([6.6667, 10.3, 13.3333, 20, 0.4])('goes in once from start to end when the clip is %s seconds long', (seconds) => {
    const sound = { length: Math.round(seconds * 48000), sampleRate: 48000 }
    const frames = Math.round(seconds * 30)
    const marks = Array.from({ length: Math.ceil(frames / 30) }, (_, s) => soundBy(s * 30, 30, frames, sound))
    expect(marks.at(-1)).toBe(sound.length)
    marks.slice(0, -1).forEach((m, s) => expect(m).toBe((s + 1) * 48000))
  })
})

// ───────────────────────── Phone dot book

const bookOptions = (show: Show) => ({ people: everyone(show), names: true, notes: true, stamp: 'Version 1' })
const bookIn = (html: string): Book => openBook(fromBase64(/id="book">([^<]*)</.exec(html)![1]!))

describe('the phone dot book', () => {
  it.each([[0.25], [0.5], [1], [0.1]] as [Rounding][])('says the same words as the card when rounding to %s', (rounding) => {
    const show = bigShow(80, 30)
    const sheet = makeSheet(show, rounding)
    const book = openBook(packBook(sheet, bookOptions(show)))
    show.performers.forEach((p, k) => {
      sheet.dots(p.id).forEach((dot, i) => {
        const there = book.dots[k]![i]!
        expect(wordsMatch(spotOf(book, there.at), dot.spot), `${p.id} set ${i + 1}`).toBe(true)
        expect(there.step10).toBe(!Number.isFinite(dot.step) ? 0 : dot.step > 32 ? 330 : strideTenths(dot.step))
        expect(!!there.mid).toBe(!!dot.mid)
        if (dot.mid && there.mid) {
          expect(there.mid.count).toBe(dot.mid.count)
          expect(wordsMatch(spotOf(book, there.mid.at), dot.mid.spot), `${p.id} halfway to set ${i + 1}`).toBe(true)
        }
        expect(there.lines).toEqual([...dot.how, ...dot.notes])
      })
    })
  })

  it('plays moves where the app plays them, at the tempo of the show', () => {
    const show = sampleShow()
    const compiled = compileShow(show)
    const book = openBook(packBook(makeSheet(show, 0.25), bookOptions(show)))
    let worst = 0
    show.sets.forEach((set, i) => {
      const travels = compiled.travels(i)
      show.performers.forEach((p, k) => {
        const walk = travels[compiled.indexOf.get(p.id)!]!
        for (let c = 0; c <= set.counts; c += 0.5) {
          const a = walk.at(c)
          const b = legAt(book.dots[k]![i]!.legs, c)
          worst = Math.max(worst, Math.hypot(a.x - b.x, a.y - b.y))
        }
      })
    })
    expect(worst).toBeLessThan(0.25)
    const zero = countToTime(show.music, 0)
    for (let c = 0; c <= compiled.total; c++) {
      const next = Math.max(1, book.clock.findIndex(([count]) => count >= c))
      const [[c0, t0], [c1, t1]] = [book.clock[next - 1]!, book.clock[next]!]
      expect(Math.abs(t0 + ((c - c0) * (t1 - t0)) / (c1 - c0) - (countToTime(show.music, c) - zero))).toBeLessThan(0.02)
    }
  })

  it('carries names and notes only for the people it is for', () => {
    const show = bigShow(24, 6)
    const sheet = makeSheet(show, 0.25)
    const book = openBook(packBook(sheet, { ...bookOptions(show), people: ['p0', 'p1'] }))
    expect(book.people.filter((p) => p.id).map((p) => p.name)).toEqual(['Performer 0', 'Performer 1'])
    expect(book.people.filter((p) => p.name)).toHaveLength(2)
    expect(book.dots[5]!.every((d) => d.lines.length === 0)).toBe(true)
    expect(openBook(packBook(sheet, { ...bookOptions(show), names: false })).people.every((p) => !p.name)).toBe(true)
  })

  it('cannot be broken by anything typed into the show', () => {
    const nasty = ['</script><script>alert(1)</script>', '<img src=x onerror=alert(1)>', '{{script}} {{book}} $& $1', '"&\'<!--', ']]>']
    const base = bigShow(12, 4)
    const show: Show = {
      ...base,
      title: `</title>${nasty[0]!}`,
      ensemble: nasty[2]!,
      performers: base.performers.map((p, i) => ({ ...p, name: nasty[i % nasty.length]! })),
      sections: base.sections.map((s, i) => ({ ...s, name: nasty[i % nasty.length]! })),
      sets: base.sets.map((s) => ({ ...s, notes: [{ id: 'n', audience: 'Everyone', text: nasty[0]! }] })),
    }
    const html = makeDotBook(makeSheet(show, 0.25), { ...bookOptions(show), stamp: nasty[1]! }, { type: 'audio/mpeg"><script>', data: new Uint8Array([1, 2, 3]) })
    const plain = makeDotBook(makeSheet(base, 0.25), bookOptions(base))
    const tags = (s: string): string[] => s.match(/<(?:script|img|title|\/script|\/title)\b/gi) ?? []
    expect(tags(html)).toEqual(tags(plain))
    expect(html.includes('alert(1)</')).toBe(false)
    // Typed into the title, these stay as typed; filling them in would drop the script into the heading.
    expect(html.match(/\{\{\w+\}\}/g)).toEqual(['{{script}}', '{{book}}'])
    const book = bookIn(html)
    expect(book.people.map((p) => p.name)).toEqual(show.performers.map((p) => p.name))
    expect(book.title).toBe(show.title)
    // The page itself must never turn text into markup.
    const source = ['app.ts', 'dom.ts', 'help.ts', 'picture.ts', 'sound.ts'].map((f) => readFileSync(resolve('src/share/dotbook', f), 'utf8')).join('')
    expect(source).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function/)
  })

  it('stays small and asks for nothing from the network', () => {
    const show = bigShow(150, 60)
    const html = makeDotBook(makeSheet(show, 0.25), bookOptions(show))
    console.info(`Dot book for 150 × 60: ${Math.round(html.length / 1000)} KB`)
    expect(html.length).toBeLessThan(250_000)
    expect(html.match(/(?:src|href)=["']?https?:|@import|url\(["']?https?:|fetch\(|XMLHttpRequest/)).toBeNull()
  })

  it('is built from the current source, and the window allows exactly that script', () => {
    execFileSync(process.execPath, ['src/share/dotbook/build.mjs', '--check'], { stdio: 'pipe' })
    const page = readFileSync('src/share/dotbook/page.html', 'utf8')
    const script = page.slice(page.lastIndexOf('<script>') + 8, page.lastIndexOf('</script>'))
    expect(readFileSync('src/app/index.html', 'utf8')).toContain(`'sha256-${createHash('sha256').update(script).digest('base64')}'`)
  }, 60_000)
})
