/** Reads MusicXML scores, plain or compressed: measures, tempo, rehearsal marks and repeats, never the notes themselves. */
import { strFromU8, unzipSync } from 'fflate'
import { layOut, MusicFileError, pulsesInQuarters, sum, type Bar, type BarEvent, type ScoreImport } from './score'

// ───────────────────────── XML

export interface XmlNode { name: string; attrs: Record<string, string>; children: XmlNode[]; text: string }

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const decode = (s: string): string =>
  s.includes('&')
    ? s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (all, ref: string) => {
        if (ref[0] !== '#') return ENTITIES[ref] ?? all
        const code = ref[1]?.toLowerCase() === 'x' ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10)
        return code <= 0x10ffff ? String.fromCodePoint(code) : all
      })
    : s

/**
 * A small forgiving XML reader, so scores can be read without a browser. Elements named in `skip` are left out,
 * which keeps a full band score of many megabytes quick. Unmatched closing tags are ignored.
 */
export function readXml(source: string, skip: ReadonlySet<string> = new Set()): XmlNode {
  const root: XmlNode = { name: '', attrs: {}, children: [], text: '' }
  const open = [root]
  const after = (mark: string, from: number): number => {
    const i = source.indexOf(mark, from)
    return i < 0 ? source.length : i + mark.length
  }
  let pos = 0
  while (pos < source.length) {
    const lt = source.indexOf('<', pos)
    const here = open.at(-1)!
    const text = source.slice(pos, lt < 0 ? source.length : lt)
    if (text.trim()) here.text += decode(text)
    if (lt < 0) break
    if (source.startsWith('<!--', lt)) pos = after('-->', lt + 4)
    else if (source.startsWith('<![CDATA[', lt)) {
      pos = after(']]>', lt)
      here.text += source.slice(lt + 9, pos - 3)
    } else if (source[lt + 1] === '?') pos = after('?>', lt)
    else if (source[lt + 1] === '!') {
      const gt = after('>', lt)
      pos = source.slice(lt, gt).includes('[') ? after('>', after(']', lt)) : gt
    } else if (source[lt + 1] === '/') {
      pos = after('>', lt)
      const name = localName(source.slice(lt + 2, pos - 1).trim())
      const depth = open.findLastIndex((n) => n.name === name)
      if (depth > 0) open.length = depth
    } else {
      let gt = lt + 1
      for (let quote = ''; gt < source.length; gt++) {
        const c = source[gt]!
        if (quote) quote = c === quote ? '' : quote
        else if (c === '"' || c === "'") quote = c
        else if (c === '>') break
      }
      pos = gt + 1
      const closed = source[gt - 1] === '/'
      const tag = source.slice(lt + 1, closed ? gt - 1 : gt)
      const qualified = /^[^\s/>]*/.exec(tag)![0]
      const name = localName(qualified)
      if (skip.has(name)) {
        const end = closed ? -1 : source.indexOf(`</${qualified}`, pos)
        if (end >= 0) pos = after('>', end)
        continue
      }
      const attrs: Record<string, string> = {}
      for (const m of tag.slice(qualified.length).matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[localName(m[1]!)] = decode(m[2] ?? m[3] ?? '')
      const node: XmlNode = { name, attrs, children: [], text: '' }
      here.children.push(node)
      if (!closed) open.push(node)
    }
  }
  return root
}

const localName = (name: string): string => name.slice(name.indexOf(':') + 1)
const child = (node: XmlNode | undefined, name: string): XmlNode | undefined => node?.children.find((c) => c.name === name)
const all = (node: XmlNode, name: string): XmlNode[] => node.children.filter((c) => c.name === name)
const find = (node: XmlNode, name: string): XmlNode | undefined => {
  for (const c of node.children) {
    const hit = c.name === name ? c : find(c, name)
    if (hit) return hit
  }
  return undefined
}
const textOf = (node: XmlNode | undefined): string => (node?.text ?? '').replace(/\s+/g, ' ').trim()

// ───────────────────────── The file

/** Nothing below these matters for counting. */
const SKIP = new Set([
  'defaults', 'part-list', 'print', 'harmony', 'figured-bass', 'pitch', 'unpitched', 'lyric', 'notations', 'beam',
  'accidental', 'notehead', 'stem', 'instrument', 'transpose', 'staff-details', 'clef', 'key', 'midi-instrument',
])

function readText(bytes: Uint8Array): string {
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes)
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  const declared = /encoding\s*=\s*["']([\w-]+)["']/.exec(strFromU8(bytes.subarray(0, 200), true))?.[1]
  try {
    return new TextDecoder(declared && !/^utf-16/i.test(declared) ? declared : 'utf-8').decode(bytes)
  } catch {
    return new TextDecoder().decode(bytes)
  }
}

/** A full band score is a few dozen megabytes unpacked. A small file can claim to hold anything. */
const MOST = 300e6

function unzipScore(bytes: Uint8Array): string {
  let files: Record<string, Uint8Array>
  let room = MOST
  try {
    files = unzipSync(bytes, { filter: (file) => /\.xml$|\.musicxml$/i.test(file.name) && (room -= file.originalSize) >= 0 })
  } catch {
    throw new MusicFileError('This score file is damaged. Export it from your notation program again.')
  }
  const container = files['META-INF/container.xml']
  const path = container && find(readXml(readText(container)), 'rootfile')?.attrs['full-path']
  const score = (path && files[path]) || Object.entries(files).find(([name]) => /^(?!META-INF).*\.(musicxml|xml)$/i.test(name))?.[1]
  if (room < 0) throw new MusicFileError('This score claims to be far larger than any score is, so it was not opened. Export it from your notation program again.')
  if (!score) throw new MusicFileError('There is no score inside this file. Export it from your notation program again.')
  return readText(score)
}

export function parseMusicXml(data: Uint8Array | string): ScoreImport {
  const source = typeof data === 'string' ? data : data[0] === 0x50 && data[1] === 0x4b ? unzipScore(data) : readText(data)
  const doc = readXml(source, SKIP)
  const partwise = child(doc, 'score-partwise')
  const score = partwise ?? child(doc, 'score-timewise')
  if (!score) throw new MusicFileError('This is not a MusicXML score. In your notation program, export the score as MusicXML and open that file.')
  // Either way round, end up with one row per measure holding every part's version of it.
  const rows = partwise
    ? all(score, 'part').reduce<XmlNode[][]>((out, part) => {
        all(part, 'measure').forEach((m, i) => (out[i] ??= []).push(m))
        return out
      }, [])
    : all(score, 'measure').map((m) => all(m, 'part').map((p) => ({ ...p, attrs: m.attrs })))
  if (!rows.length) throw new MusicFileError('This score has no measures in it.')

  const warnings: string[] = []
  const measures = readMeasures(rows, warnings)
  const times = new Map<number, number>()
  const bars = playOrder(measures, warnings).map((i): Bar => {
    const pass = (times.get(i) ?? 0) + 1
    times.set(i, pass)
    const { bar } = measures[i]!
    if (pass === 1) return bar
    const nth = pass === 2 ? '2nd' : pass === 3 ? '3rd' : `${pass}th`
    return { ...bar, events: bar.events.map((e) => (e.kind === 'mark' ? { ...e, label: `${e.label} (${nth} time)` } : e)) }
  })
  const credit = all(score, 'credit').find((c) => textOf(child(c, 'credit-type')).toLowerCase() === 'title')
  return {
    title: textOf(child(child(score, 'work'), 'work-title')) || textOf(child(score, 'movement-title')) || textOf(credit && child(credit, 'credit-words')),
    composer: textOf(all(child(score, 'identification') ?? score, 'creator').find((c) => c.attrs.type === 'composer')),
    ...layOut(bars, warnings),
    warnings,
  }
}

// ───────────────────────── Measures

interface Ending { numbers: number[]; from: number; to: number; group: { last: number; endings: number; end: number } }

interface Measure {
  bar: Bar
  repeatStart: boolean
  /** Times the section is played when it ends in a repeat sign here. */
  repeatEnd: number
  ending: Ending | null
  toCoda: boolean
  coda: boolean
  segno: boolean
  fine: boolean
  back: 'D.C.' | 'D.S.' | null
}

const NOTE_LENGTHS: Record<string, number> = { breve: 8, whole: 4, half: 2, quarter: 1, eighth: 0.5, '16th': 0.25, '32nd': 0.125 }
/** Note signs as they come out of notation programs: Unicode, the SMuFL music fonts, and the old letters-as-notes fonts. */
const NOTE_SIGNS: Record<string, number> = { '\ue1d3': 2, '\ueca3': 2, h: 2, '♩': 1, '\ue1d5': 1, '\ueca5': 1, q: 1, '♪': 0.5, '\ue1d7': 0.5, '\ueca7': 0.5, e: 0.5 }
const WRITTEN_TEMPO = /(?:([\ue1d3\ueca3♩\ue1d5\ueca5♪\ue1d7\ueca7]|\b[hqe](?=[\s.=]))\s*([.\ue1e7\uecb7])?)?\s*=\s*(?:c(?:a|irca)?\.?\s*)?(\d{2,3}(?:\.\d+)?)/

function readMeasures(rows: XmlNode[][], warnings: string[]): Measure[] {
  const divisions: number[] = []
  const endings: Omit<Ending, 'group'>[] = []
  const codaSigns: number[] = []
  let meter = { beats: 4, unit: 4, pulses: [1, 1, 1, 1] }
  let tempo = 0
  let number = 0

  const measures = rows.map((parts, index): Measure => {
    const m: Measure = {
      bar: { ...meter, number: 0, length: 0, tempo: 0, events: [] },
      repeatStart: false, repeatEnd: 0, ending: null, toCoda: false, coda: false, segno: false, fine: false, back: null,
    }
    const printed = parseInt(parts[0]?.attrs.number ?? '', 10)
    number = Number.isNaN(printed) ? number : printed

    const time = parts.map((p) => all(p, 'attributes').flatMap((a) => all(a, 'time'))).flat().find((t) => child(t, 'beats'))
    if (time) meter = readMeter(time, number, warnings)
    const full = sum(meter.pulses)

    const events = new Map<string, BarEvent>()
    const add = (e: BarEvent): void => {
      // Every part repeats the same directions; the first one speaks for all.
      const key = `${e.kind}${e.kind === 'mark' ? e.label : ''}@${e.at.toFixed(3)}`
      if (!events.has(key)) events.set(key, e)
    }
    const lengths = parts.map((part, p) => {
      let at = 0
      let end = 0
      for (const node of part.children) {
        const length = (name = 'duration'): number => (parseFloat(textOf(child(node, name))) || 0) / (divisions[p] ?? 1)
        if (node.name === 'attributes') divisions[p] = parseFloat(textOf(child(node, 'divisions'))) || (divisions[p] ?? 1)
        else if (node.name === 'note') {
          if (!child(node, 'chord') && !child(node, 'grace')) at += length()
        } else if (node.name === 'backup') at = Math.max(0, at - length())
        else if (node.name === 'forward') at += length()
        else if (node.name === 'barline') readBarline(node, m, index, endings)
        else if (node.name === 'sound') {
          readJumps(node, '', m)
          const bpm = parseFloat(node.attrs.tempo ?? '')
          if (bpm > 0) add({ at, kind: 'tempo', bpm })
        } else if (node.name === 'direction') {
          const offset = child(node, 'offset')
          const place = Math.max(0, at + (offset?.attrs.sound === 'yes' ? length('offset') : 0))
          const current = [...events.values()].findLast((e) => e.kind === 'tempo')?.bpm ?? tempo
          for (const e of readDirection(node, place, meter.pulses[0]!, current)) add(e)
          const words = readJumps(child(node, 'sound'), directionWords(node), m)
          if (all(node, 'direction-type').some((t) => child(t, 'segno'))) m.segno = true
          if (!words && !m.toCoda && all(node, 'direction-type').some((t) => child(t, 'coda')) && codaSigns.at(-1) !== index) codaSigns.push(index)
        }
        end = Math.max(end, at)
      }
      return end
    })

    // One full part is enough to trust the time signature; otherwise the longest part tells how long the measure really is.
    const longest = Math.max(0, ...lengths)
    const length = longest < 1e-4 || lengths.some((l) => Math.abs(l - full) < 1e-3) ? full : longest
    const implicit = parts.some((p) => p.attrs.implicit === 'yes')
    if (index > 0 && !implicit && Math.abs(length - full) > 1e-3 && index < rows.length - 1) {
      warnings.push(`Measure ${number} is ${length < full ? 'shorter' : 'longer'} than its time signature. Its counts follow the notes.`)
    }
    m.bar = { ...meter, number, length, tempo, events: [...events.values()].filter((e) => e.at < length - 1e-4 || e.at < 1e-4) }
    for (const e of [...events.values()].sort((a, b) => a.at - b.at)) if (e.kind === 'tempo') tempo = e.bpm
    return m
  })

  const firstTempo = measures.flatMap((m) => m.bar.events).find((e) => e.kind === 'tempo')
  if (!firstTempo) warnings.push('This score has no tempo number, so it is set to 120. Change it in the music panel.')
  for (const m of measures) m.bar.tempo ||= firstTempo?.bpm ?? 120

  // Bare coda signs: the first says where to leave, the last where to land.
  if (!measures.some((m) => m.coda)) {
    const landing = codaSigns.findLast((i) => !measures[i]!.toCoda)
    if (landing !== undefined) measures[landing]!.coda = true
    if (codaSigns.length > 1 && !measures.some((m) => m.toCoda)) measures[codaSigns[0]!]!.toCoda = true
  }
  groupEndings(endings, measures)
  return measures
}

function readMeter(time: XmlNode, measure: number, warnings: string[]): { beats: number; unit: number; pulses: number[] } {
  const units = all(time, 'beat-type').map((t) => parseInt(textOf(t), 10) || 4)
  const groups = all(time, 'beats').map((b) => (textOf(b).match(/\d+/g) ?? ['4']).map(Number))
  const unit = Math.max(...units, 1)
  // Mixed signatures such as 3/8 + 2/4 are counted in the smaller note.
  const beats = sum(groups.map((g, i) => (sum(g) * unit) / (units[i] ?? unit)))
  const written = groups.length === 1 && groups[0]!.length > 1 ? groups[0]! : null
  // A signature written 3+2+2 says itself where the long count goes.
  if (written && unit > 4 && written.every((g) => g === 2 || g === 3)) {
    if (written.length !== pulsesInQuarters(beats, unit).length) {
      warnings.push(`Measure ${measure} is written ${written.join('+')} over ${unit}. It is counted as ${written.length} beats to the measure.`)
    }
    return { beats, unit, pulses: written.map((g) => (g * 4) / unit) }
  }
  return { beats, unit, pulses: pulsesInQuarters(beats, unit) }
}

function readBarline(node: XmlNode, m: Measure, index: number, endings: Omit<Ending, 'group'>[]): void {
  const repeat = child(node, 'repeat')
  if (repeat?.attrs.direction === 'forward') m.repeatStart = true
  if (repeat?.attrs.direction === 'backward') m.repeatEnd = Math.max(2, parseInt(repeat.attrs.times ?? '', 10) || 2)
  if (child(node, 'segno')) m.segno = true
  const ending = child(node, 'ending')
  if (!ending) return
  if (ending.attrs.type === 'start') {
    const numbers = (ending.attrs.number?.match(/\d+/g) ?? ['1']).map(Number)
    if (!endings.some((e) => e.from === index)) endings.push({ numbers, from: index, to: -1 })
  } else {
    const open = endings.findLast((e) => e.from <= index)
    if (open && open.to < 0) open.to = index
  }
}

/** Endings standing next to each other belong together: 1st, 2nd, 3rd time. */
function groupEndings(endings: Omit<Ending, 'group'>[], measures: Measure[]): void {
  let last: Ending | null = null
  for (const [i, e] of endings.entries()) {
    const to = e.to >= 0 ? e.to : Math.max(e.from, (endings[i + 1]?.from ?? e.from + 1) - 1)
    const ending: Ending = { ...e, to, group: last && last.to + 1 === e.from ? last.group : { last: 0, endings: 0, end: 0 } }
    ending.group.endings++
    ending.group.last = Math.max(ending.group.last, ...e.numbers)
    ending.group.end = to
    for (let k = e.from; k <= to; k++) if (measures[k]) measures[k]!.ending = ending
    last = ending
  }
}

const directionWords = (node: XmlNode): string => all(node, 'direction-type').flatMap((t) => all(t, 'words')).map((w) => w.text).join(' ').replace(/\s+/g, ' ').trim()

/** Reads D.C., D.S., To Coda and Fine from playback data, or from the words when there is none. */
function readJumps(sound: XmlNode | undefined, words: string, m: Measure): boolean {
  const a = sound?.attrs ?? {}
  const before = `${m.toCoda}${m.coda}${m.back}${m.fine}`
  if (a.tocoda || /\bto coda\b/i.test(words)) m.toCoda = true
  else if (a.coda || /^coda$/i.test(words)) m.coda = true
  if (a.segno) m.segno = true
  if (a.dacapo === 'yes' || /\bD\. ?C\.|\bda capo\b/i.test(words)) m.back = 'D.C.'
  else if (a.dalsegno || /\bD\. ?S\.|\bdal segno\b/i.test(words)) m.back = 'D.S.'
  if (a.fine || /^fine$/i.test(words)) m.fine = true
  return before !== `${m.toCoda}${m.coda}${m.back}${m.fine}`
}

function readDirection(node: XmlNode, at: number, pulse: number, current: number): BarEvent[] {
  const out: BarEvent[] = []
  const types = all(node, 'direction-type')
  for (const r of types.flatMap((t) => all(t, 'rehearsal'))) if (textOf(r)) out.push({ at, kind: 'mark', label: textOf(r) })

  const words = directionWords(node)
  // The printed number wins over the playback number: some programs export a dotted beat's playback tempo wrongly.
  const bpm =
    metronomeTempo(types.map((t) => child(t, 'metronome')).find(Boolean), current) ||
    parseFloat(child(node, 'sound')?.attrs.tempo ?? '') ||
    wordsTempo(words, pulse)
  if (bpm > 0) out.push({ at, kind: 'tempo', bpm })
  const slide = /\b(?:(accel|string)|(rit|rall|allarg))/i.exec(words)
  if (slide) out.push({ at, kind: 'slide', faster: !!slide[1], text: words })
  return out
}

/** Quarter notes per minute, from "♩. = 120" or, against the tempo so far, from "♩ = ♩.". */
function metronomeTempo(node: XmlNode | undefined, current: number): number {
  const notes: number[] = []
  let dot = 0
  for (const c of node?.children ?? []) {
    if (c.name === 'beat-unit') notes.push((dot = NOTE_LENGTHS[textOf(c)] ?? 1))
    else if (c.name === 'beat-unit-dot' && notes.length) notes[notes.length - 1]! += dot /= 2
    else if (c.name === 'per-minute') return (parseFloat(/\d+(\.\d+)?/.exec(textOf(c))?.[0] ?? '') || 0) * (notes[0] ?? 1)
  }
  return notes.length === 2 ? (current * notes[1]!) / notes[0]! : 0
}

function wordsTempo(words: string, pulse: number): number {
  const m = WRITTEN_TEMPO.exec(words)
  if (!m) return 0
  const note = m[1] ? NOTE_SIGNS[m[1]]! * (m[2] ? 1.5 : 1) : pulse
  return parseFloat(m[3]!) * note
}

// ───────────────────────── Repeats

/** Measure indexes in the order they are played: repeats, numbered endings, D.C. and D.S., Fine and Coda. */
function playOrder(measures: Measure[], warnings: string[]): number[] {
  const order: number[] = []
  const segno = measures.findIndex((m) => m.segno)
  const coda = measures.findIndex((m) => m.coda)
  let start = 0
  let pass = 1
  // Once a D.C. or D.S. is taken, repeats are not played again and only the last ending is.
  let jumped = false
  let group: Ending['group'] | null = null
  let i = 0
  const jumpTo = (target: number): void => {
    i = target
    group = null
  }
  while (i < measures.length) {
    if (order.length > 32 * measures.length) {
      warnings.push('The repeats in this score lead in a circle, so it is laid out once from start to end.')
      return measures.map((_, k) => k)
    }
    const m = measures[i]!
    const left: Ending['group'] | null = group
    if ((m.repeatStart && i !== start) || (left && i > left.end)) {
      start = i
      pass = 1
    }
    group = m.ending?.group ?? null
    if (m.ending && !m.ending.numbers.includes(jumped ? m.ending.group.last : pass)) {
      i = m.ending.to + 1
      continue
    }
    order.push(i)
    if (jumped && m.fine) break
    if (jumped && m.toCoda && coda > i) {
      jumpTo(coda)
      continue
    }
    if (m.repeatEnd && !jumped) {
      const { ending } = m
      const passes = Math.max(m.repeatEnd, !ending ? 0 : ending.group.endings > 1 ? ending.group.last : Math.max(...ending.numbers) + 1)
      if (pass < passes) {
        pass++
        jumpTo(start)
        continue
      }
      if (!ending) {
        start = i + 1
        pass = 1
      }
    }
    if (m.back && !jumped) {
      const target = m.back === 'D.C.' ? 0 : segno
      if (target >= 0) {
        jumped = true
        jumpTo(target)
        continue
      }
      warnings.push(`Measure ${m.bar.number} says ${m.back}, but the score has no segno sign to go back to. It plays straight on.`)
    }
    i++
  }
  if (jumped && measures.some((m) => m.toCoda) && coda < 0) warnings.push('The score says To Coda, but no coda was found. It plays straight on.')
  return order
}
