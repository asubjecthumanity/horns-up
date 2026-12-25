/** Turns what a sheet or table said into a whole show, and lists everything a person should look at before trusting it. */
import { emptySet, newShow } from '../create'
import { FIELD_PRESETS, fieldBounds } from '../field'
import { dist, lerp } from '../geometry'
import { newId } from '../ids'
import type { DrillSet, FieldPresetId, FieldSpec, Music, Performer, PerformerId, Pt, Show } from '../types'
import { readFrontToBack, readSideToSide, type AxisReading, type AxisResult, type HashKind } from './coordinates'
import { ImportError, type ParsedDot, type ParsedPerson, type ParsedShow } from './parsed'
import { listWords, plural } from '../words'
import { groupKey, groupSections, sectionFor, splitLabel, type SectionGroup } from './sections'
import { compareSets } from './sheets'

export type CountsAre =
  /** Counts to get to this set: the usual meaning. */
  | 'toHere'
  /** Counts from this set to the next one. */
  | 'toNext'
  /** Counts since the start of the show. */
  | 'running'

export interface BuildOptions {
  field: FieldSpec
  title: string
  countsAre: CountsAre
  /** The source has left and right the other way round. */
  mirrored: boolean
  groups: SectionGroup[]
}

export interface FindingLine { text: string; set?: number; people?: PerformerId[] }
export interface Finding {
  key: 'unread' | 'counts' | 'offField' | 'bigSteps' | 'duplicates' | 'hash' | 'noCounts' | 'firstCounts' | 'noStart' | 'holds' | 'leftRight' | 'unlabelled' | 'leftOut' | 'onLines' | 'noHolds' | 'shortCounts' | 'remark'
  /** 'check' may mean a wrong dot; 'note' says what was assumed. */
  level: 'check' | 'note'
  text: string
  lines: FindingLine[]
}

export interface Built { show: Show; findings: Finding[] }

const MOST_PEOPLE = 1000
const MOST_SETS = 1000
/** Steps per count nobody marches: 4-to-5. A bigger jump more likely means a misread row. */
const TOO_FAST = 2

// ───────────────────────── Good first guesses

export interface FieldGuess { preset: Exclude<FieldPresetId, 'custom'>; sure: boolean; why: string }

const HASH_NAMES: Record<HashKind, string> = { highSchool: 'high school', college: 'college', nfl: 'pro', canadian: 'Canadian' }

export function guessField(parsed: ParsedShow): FieldGuess {
  const votes = new Map<HashKind, number>()
  let floor = 0
  let canadian = 0
  const reach: number[] = []
  for (const text of phrases(parsed, 'depth')) {
    const y = readFrontToBack(text, FIELD_PRESETS.highSchool)
    if (/\bedge\b/i.test(text)) floor++
    if (!y.ok) continue
    if (y.hash) votes.set(y.hash, (votes.get(y.hash) ?? 0) + 1)
    if (y.distance && (y.from === 'frontLine' ? y.value > 0 : y.from === 'frontHash' && y.value < 28)) reach.push(y.distance)
  }
  for (const text of phrases(parsed, 'side')) {
    if (/step[\s-]line/i.test(text)) floor++
    if (/\b55\b/.test(text) && readSideToSide(text, FIELD_PRESETS.canadian).ok && !readSideToSide(text, FIELD_PRESETS.highSchool).ok) canadian++
  }
  if (floor > 2) return { preset: 'floor', sure: true, why: 'The dots count from floor edges.' }
  if (canadian > 2) return { preset: 'canadian', sure: true, why: 'The dots use a 55 yard line.' }
  const named = [...votes].sort((a, b) => b[1] - a[1])[0]
  if (named) return { preset: named[0], sure: true, why: `The dots name ${HASH_NAMES[named[0]]} hashes.` }
  // Sheets count from the nearest mark, so nobody in front of the hash is more than half its depth from one.
  reach.sort((a, b) => a - b)
  const far = reach[Math.floor(reach.length * 0.98)] ?? 0
  if (reach.length >= 20 && far > 14.3) {
    const preset = far <= 16.3 ? 'college' : 'nfl'
    return { preset, sure: false, why: `Dots reach ${far} steps from the front side line or hash, which fits ${HASH_NAMES[preset]} hashes.` }
  }
  return { preset: 'highSchool', sure: false, why: 'The file does not say which hashes it uses, so this is a guess.' }
}

/** Each different wording once: a band repeats the same few hundred. */
const phrases = (parsed: ParsedShow, half: 'side' | 'depth'): Set<string> => new Set(parsed.people.flatMap((p) => p.dots.map((d) => d[half])))

export function guessCounts(parsed: ParsedShow): CountsAre {
  const raw = votedCounts(parsed, orderSets(parsed.people)).map((v) => v.counts)
  const given = raw.filter((c): c is number => c !== null)
  if (given.length < 2) return 'toHere'
  const rising = given.every((c, i) => !i || c > given[i - 1]!)
  if (rising && given.length >= 5 && given.at(-1)! > 64) return 'running'
  return (raw[0] ?? 0) > 0 && !raw.at(-1) ? 'toNext' : 'toHere'
}

// ───────────────────────── Sets

/** One order for all sets, though nobody may be listed in every one of them. */
function orderSets(people: ParsedPerson[]): string[] {
  const lists = new Map<string, string[]>()
  for (const p of people) {
    const names = [...new Set(p.dots.map((d) => d.set))]
    lists.set(JSON.stringify(names), names)
  }
  const [longest = [], ...others] = [...lists.values()].sort((a, b) => b.length - a.length)
  const order = longest.slice()
  const placed = new Set(order)
  for (const names of others) {
    const own = new Set(names)
    names.forEach((name, i) => {
      if (placed.has(name)) return
      let at = i ? order.indexOf(names[i - 1]!) + 1 : 0
      while (at < order.length && !own.has(order[at]!) && compareSets(order[at]!, name) < 0) at++
      order.splice(at, 0, name)
      placed.add(name)
    })
  }
  return order
}

/** Null where nothing says whether anyone holds. */
function holdsOf(parsed: ParsedShow, order: string[]): (number | null)[] {
  const holds = new Map<string, number>()
  for (const d of parsed.people.flatMap((p) => p.dots)) if (d.hold !== undefined && !holds.has(d.set)) holds.set(d.set, Math.min(d.hold, 999))
  return order.map((set) => holds.get(set) ?? null)
}

/** The measures printed for each set, as first and last. */
function measuresOf(parsed: ParsedShow): Map<string, [number, number]> {
  const out = new Map<string, [number, number]>()
  for (const d of parsed.people.flatMap((p) => p.dots)) {
    const m = d.measure.match(/^\D*(\d{1,4})(?:\s*[-–]\s*(\d{1,4}))?\s*$/)
    if (m && !out.has(d.set)) out.set(d.set, [Number(m[1]), Number(m[2] ?? m[1])])
  }
  return out
}

/** Every set starts in the measure after the one before it ended. */
const adjoining = (measureOf: Map<string, [number, number]>, order: string[]): boolean =>
  order.every((set, i) => i < 2 || (measureOf.has(set) && measureOf.has(order[i - 1]!) && measureOf.get(set)![0] === measureOf.get(order[i - 1]!)![1] + 1))

/** Sets that have more music than counts, going by the measures printed beside them. */
function shortSets(order: string[], sets: DrillSet[], measureOf: Map<string, [number, number]>): FindingLine[] {
  const list = sets.flatMap((set, i) => {
    const range = measureOf.get(order[i]!)
    return i && range && range[1] >= range[0] ? [{ set: i, range, bars: range[1] - range[0] + 1, counts: set.counts + set.hold }] : []
  })
  const usual = new Map<number, number>()
  for (const l of list) usual.set(l.counts / l.bars, (usual.get(l.counts / l.bars) ?? 0) + 1)
  const [beats = 0, votes = 0] = [...usual].sort((a, b) => b[1] - a[1])[0] ?? []
  if (!Number.isInteger(beats) || beats < 2 || votes < Math.max(3, list.length * 0.6)) return []
  return list.flatMap((l, k): FindingLine[] => {
    const next = list[k + 1]
    const between = next?.set === l.set + 1 ? next.range[0] - l.range[1] - 1 : 0
    return [
      ...(l.counts < l.bars * beats ? [{ set: l.set, text: `Set ${order[l.set]} lists ${plural(l.counts, 'count')} over ${plural(l.bars, 'measure')}, which is room for ${l.bars * beats}.` }] : []),
      ...(between > 0 ? [{ set: l.set, text: `After set ${order[l.set]}, measure${between > 1 ? 's' : ''} ${l.range[1] + 1}${between > 1 ? ` to ${l.range[1] + between}` : ''} ${between > 1 ? 'belong' : 'belongs'} to no set.` }] : []),
    ]
  })
}

interface Vote { counts: number | null; others: Map<number, ParsedPerson[]> }

function votedCounts(parsed: ParsedShow, order: string[]): Vote[] {
  const bySet = new Map<string, Map<number, ParsedPerson[]>>(order.map((s) => [s, new Map()]))
  for (const p of parsed.people)
    for (const d of p.dots) {
      if (d.counts === null) continue
      const tally = bySet.get(d.set)!
      const list = tally.get(d.counts)
      if (list) list.push(p)
      else tally.set(d.counts, [p])
    }
  return order.map((s) => {
    const tally = [...bySet.get(s)!].sort((a, b) => b[1].length - a[1].length)
    return { counts: tally[0]?.[0] ?? null, others: new Map(tally.slice(1)) }
  })
}

/** Measure numbers and counts together give the metre, when every set lands on a barline. */
function metersFrom(measureOf: Map<string, [number, number]>, order: string[], sets: DrillSet[], holds: (number | null)[]): Music['meters'] | null {
  const meters: Music['meters'] = []
  let count = sets[0]!.hold
  let expected: number | null = null
  for (const [i, set] of sets.entries()) {
    if (!i) continue
    const range = measureOf.get(order[i]!)
    if (range && range[1] >= range[0]) {
      // A table with its own hold column counts the hold into the measures.
      const beats = (set.counts + (holds[i] ?? 0)) / (range[1] - range[0] + 1)
      if (!Number.isInteger(beats) || beats < 1 || beats > 12) return null
      if (meters.at(-1)?.beats !== beats || range[0] !== expected) meters.push({ count, beats, unit: 4, measure: range[0] })
      expected = range[1] + 1
    } else expected = null
    count += set.counts + set.hold
  }
  // One odd range is a typing slip; a tidy run of them is the music.
  return meters.length && meters[0]!.count === 0 && measureOf.size > sets.length / 2 ? meters : null
}

// ───────────────────────── The show

export function buildShow(source: ParsedShow, options: BuildOptions): Built {
  const { field } = options
  const { parsed, lost, readDot } = placeable(source, field)
  const { people } = parsed
  const order = orderSets(people)
  if (people.length > MOST_PEOPLE) throw new ImportError(`This has ${people.length} performers. The most that can be brought in is ${MOST_PEOPLE}.`)
  if (order.length > MOST_SETS) throw new ImportError(`This has ${order.length} sets. The most that can be brought in is ${MOST_SETS}.`)
  const findings: Finding[] = []
  const find = (key: Finding['key'], level: Finding['level'], text: string, lines: FindingLine[] = []): void => void findings.push({ key, level, text, lines })

  const { sections, performers, idOf, twins } = castOf(people, options.groups)
  const labels = new Map(performers.map((p) => [p.id, p.label ?? `${sections.find((s) => s.id === p.sectionId)!.code}${p.number}`]))
  const nameOf = (p: ParsedPerson): string => labels.get(idOf.get(p)!)!

  // Counts
  const votes = votedCounts(parsed, order)
  const lines: FindingLine[] = []
  const through = new Map<ParsedPerson, Set<string>>()
  const unknown: string[] = []
  const raw = votes.map((v) => v.counts)
  const counts = raw.map((c, i): number => {
    if (!i) return 0
    const given = options.countsAre === 'toHere' ? c : options.countsAre === 'toNext' ? raw[i - 1]! : c !== null && raw[i - 1] !== null ? c - raw[i - 1]! : null
    if (given !== null && given > 0) return Math.min(given, 999)
    unknown.push(order[i]!)
    return 8
  })
  const top = options.countsAre === 'toHere' ? (raw[0] ?? 0) : 0
  const tail = options.countsAre === 'toNext' ? (raw.at(-1) ?? 0) : 0

  // Where everyone stands
  const unread: FindingLine[] = parsed.unread.map((u) => ({ text: `${sentence(u.where)}: “${u.text}” ${u.why}.` }))
  const noStart: FindingLine[] = []
  let holds = 0
  let [written, onYardLine, onMark] = [0, 0, 0]
  let leftRight = false
  const strangers = new Map<HashKind, number>()
  const own = field.preset === 'highSchoolExact' ? 'highSchool' : field.preset
  const positions: Record<PerformerId, Pt>[] = order.map(() => ({}))
  const setAt = new Map(order.map((s, i) => [s, i]))

  for (const person of people) {
    const id = idOf.get(person)!
    const spots: (Pt | undefined)[] = order.map(() => undefined)
    const listed = new Map<number, number | null>()
    for (const dot of person.dots) {
      const i = setAt.get(dot.set)!
      const skip = (why: string): void =>
        void unread.push({ text: `${nameOf(person)}, set ${dot.set} (${dot.where}): “${[dot.side, dot.depth].filter(Boolean).join(' | ').slice(0, 110)}” ${why}.`, set: i, people: [id] })
      if (listed.has(i)) {
        skip('is a second dot for the same set, so the first one was used')
        continue
      }
      listed.set(i, dot.counts)
      const read = readDot(dot)
      if ('why' in read) {
        skip(read.why)
        continue
      }
      spots[i] = read.at
      if (!read.words) continue
      const { x, y } = read.words
      leftRight ||= !!x.leftRight
      if (y.hash && y.hash !== own && field.preset !== 'custom') strangers.set(y.hash, (strangers.get(y.hash) ?? 0) + 1)
      written++
      if (Math.abs(x.value / 8 - Math.round(x.value / 8)) < 1e-6) onYardLine++
      if (y.distance === 0) onMark++
    }

    const first = spots.findIndex((s) => s)
    if (first > 0) noStart.push({ text: `${nameOf(person)} has no dot before set ${order[first]}, so they wait at that spot.`, set: 0, people: [id] })
    let last = spots[first]!
    for (let i = 0; i < order.length; i++) {
      let here = spots[i]
      if (!here) {
        // Someone not listed for a subset may be walking straight through it. Their next counts say so.
        const next = spots.findIndex((s, k) => k > i && s)
        const stretch = next > 0 ? counts.slice(i, next + 1).reduce((a, b) => a + b, 0) : 0
        if (next > 0 && i > 0 && spots[i - 1] && options.countsAre === 'toHere' && listed.get(next) === stretch) {
          const passed = through.get(person) ?? new Set()
          let gone = 0
          for (let k = i; k < next; k++) {
            gone += counts[k]!
            spots[k] = lerp(last, spots[next]!, gone / stretch)
          }
          through.set(person, passed.add(order[next]!))
          here = spots[i]!
        } else {
          here = last
          if (i > first && !listed.has(i)) holds++
        }
      }
      last = here
      positions[i]![id] = { x: options.mirrored ? -here.x || 0 : here.x, y: here.y }
    }
  }

  // Disagreements about counts, leaving out the people whose longer count was just explained.
  votes.forEach((v, i) => {
    for (const [n, who] of v.others) {
      const odd = who.filter((p) => !through.get(p)?.has(order[i]!))
      if (odd.length) lines.push({ text: `Set ${order[i]}: ${listNames(odd.map(nameOf))} ${odd.length === 1 ? 'has' : 'have'} ${n} counts, everyone else has ${v.counts}.`, set: i, people: odd.map((p) => idOf.get(p)!) })
    }
  })

  const listedHolds = holdsOf(parsed, order)
  const sets = order.map((name, i): DrillSet => ({
    ...emptySet(name, counts[i]!),
    hold: (listedHolds[i] ?? 0) + (i === 0 ? top : i === order.length - 1 ? tail : 0),
    positions: positions[i]!,
    subset: i > 0 && /^\d+[A-Z]+$/.test(name),
  }))
  const base = newShow({ title: options.title || parsed.title || 'Imported show', field, sections })
  const show: Show = { ...base, performers, sets }
  const measureOf = measuresOf(parsed)
  const meters = metersFrom(measureOf, order, sets, listedHolds)
  if (meters) show.music = { ...show.music, meters }

  // What to look at, most serious first
  if (unread.length) find('unread', 'check', `${plural(unread.length, 'row')} could not be read and ${unread.length === 1 ? 'was' : 'were'} skipped. Where a dot is missing, the performer holds the last one.`, unread)
  if (lost.length) find('leftOut', 'check', `${plural(lost.length, 'performer')} had no dot that could be read, so ${lost.length === 1 ? 'that performer was' : 'they were'} left out.`, lost.map((text) => ({ text })))
  for (const r of parsed.remarks) find('remark', r.level, r.text)
  // Nobody drills a whole show without once standing between the lines.
  const stuck = written < 40 ? [] : [...(onYardLine > written * 0.97 ? ['yard line'] : []), ...(onMark > written * 0.97 ? ['hash or side line'] : [])]
  if (stuck.length) find('onLines', 'check', `Every dot is exactly on a ${stuck.join(' and on a ')}. The steps may be in a part of the file that was not read.`)
  if (noStart.length) find('noStart', 'check', `${plural(noStart.length, 'performer')} ${noStart.length === 1 ? 'has' : 'have'} no dot at the start of the show.`, noStart)
  if (twins.length) find('duplicates', 'check', `${plural(twins.length, 'label')} ${twins.length === 1 ? 'is' : 'are'} used by more than one performer. The extra ones were renamed.`, twins.map((t) => ({ text: t.text, set: 0, people: t.people })))
  const off = offField(show, labels)
  if (off.length) find('offField', 'check', `${plural(off.length, 'dot')} ${off.length === 1 ? 'is' : 'are'} off the field.`, off)
  for (const [hash, n] of strangers) find('hash', 'check', `${plural(n, 'different wording')} count from ${HASH_NAMES[hash]} hashes, but the field is ${field.name.toLowerCase()}. The dots were put where those hashes really are.`)
  const jumps = bigSteps(show, labels)
  if (jumps.length) {
    const trips = performers.length * (sets.length - 1)
    find('bigSteps', 'check', jumps.length > trips * 0.15
      ? `Many steps are impossibly big (${jumps.length} of ${trips} moves). The numbers in the counts column may mean something else. Try the other choices for them below.`
      : `${plural(jumps.length, 'move')} ${jumps.length === 1 ? 'is' : 'are'} too big to march. Often one of the two dots was misprinted.`, jumps)
  }
  if (lines.length) find('counts', 'check', `Performers disagree about the counts in ${plural(new Set(lines.map((l) => l.set)).size, 'set')}. The most common number was used.`, lines)
  if (unknown.length) find('noCounts', 'check', `No counts were found for ${unknown.length > 6 ? plural(unknown.length, 'set') : `${unknown.length === 1 ? 'set' : 'sets'} ${listWords(unknown)}`}, so 8 was used.`)
  const short = shortSets(order, sets, measureOf)
  if (short.length) find('shortCounts', 'check', `${plural(short.length, 'set')} ${short.length === 1 ? 'has' : 'have'} more measures than counts. The band probably holds there. Add those counts as a hold, or everything after comes too early for the music.`, short)
  // Counts since the show began have the holds in them, and measures that all add up leave no room for one.
  else if (order.length > 2 && listedHolds.every((h) => h === null) && options.countsAre !== 'running' && !(meters && adjoining(measureOf, order)))
    find('noHolds', 'note', 'The file does not say where the band holds. If it does hold anywhere, add those counts to the set, or everything after comes too early for the music.')
  if (top) find('firstCounts', 'note', `Set ${order[0]} lists ${top} counts. Nobody moves into the opening set, so they became a hold at the start.`)
  if (holds) find('holds', holds > people.length * order.length * 0.1 ? 'check' : 'note', `${plural(holds, 'row')} ${holds === 1 ? 'is' : 'are'} missing from the file. Those performers hold where they were.`)
  const bare = people.filter((p) => !p.label).length
  if (bare) find('unlabelled', 'note', `${plural(bare, 'performer')} had no label and got ${bare === 1 ? 'a number' : 'numbers'}.`)
  if (leftRight) find('leftRight', 'note', 'Left was read as side 1, the left side seen from the stands. If the picture looks mirrored, switch on “Swap left and right”.')
  return { show, findings }
}

type Read = { at: Pt; words?: { x: AxisReading; y: AxisReading } } | { why: string }

/** Sets apart the people who have a dot. Somebody with none is left out and named, never stood on a spot nobody wrote down. */
function placeable(source: ParsedShow, field: FieldSpec): { parsed: ParsedShow; lost: string[]; readDot: (dot: ParsedDot) => Read } {
  // Each different phrase is read once.
  const sides = new Map<string, AxisResult>()
  const depths = new Map<string, AxisResult>()
  const once = (cache: Map<string, AxisResult>, text: string, read: (t: string, f: FieldSpec) => AxisResult): AxisResult => {
    const hit = cache.get(text) ?? read(text, field)
    cache.set(text, hit)
    return hit
  }
  const readDot = (dot: ParsedDot): Read => {
    if (dot.at) return { at: dot.at }
    const x = once(sides, dot.side, readSideToSide)
    const y = once(depths, dot.depth, readFrontToBack)
    return !x.ok ? { why: x.why } : !y.ok ? { why: y.why } : { at: { x: x.value, y: y.value }, words: { x, y } }
  }
  const lost: string[] = []
  let [placed, missed, example] = [0, source.unread.length, source.unread[0] ? `“${source.unread[0].text}” ${source.unread[0].why}.` : '']
  const people = source.people.filter((p) => {
    let first = ''
    let found = 0
    for (const dot of p.dots) {
      const read = readDot(dot)
      if ('at' in read) found++
      else first ||= `“${[dot.side, dot.depth].filter(Boolean).join(' | ').slice(0, 110)}” ${read.why}.`
    }
    placed += found
    missed += p.dots.length - found
    example ||= first
    if (!found) lost.push(`${p.label || p.name || p.id || 'Somebody'} (${p.where}): ${first}`)
    return found > 0
  })
  if (!placed) throw new ImportError(`No performers with dots were found.${example ? ` ${example}` : ''}`)
  if (missed > placed / 2) throw new ImportError(`Only ${placed} of ${placed + missed} dots could be read, and the rest would be guesses. For example, ${example}`)
  return { parsed: { ...source, people }, lost, readDot }
}

const sentence = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)
const listNames = (names: string[]): string => (names.length > 4 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} others` : names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]!)

export interface Cast { sections: Show['sections']; performers: Performer[]; idOf: Map<ParsedPerson, PerformerId>; twins: { text: string; people: PerformerId[] }[] }

/** Sections in score order, people by number, every label different. */
export function castOf(people: ParsedPerson[], groups: SectionGroup[]): Cast {
  const known = groups.length ? groups : groupSections(people)
  const sections = known.map((g) => ({ ...sectionFor(g), id: newId('sec') }))
  const at = new Map(known.map((g, i) => [g.key, i]))
  // "12" can mean one person in a band numbered straight through, or one in every section.
  const plain = people.filter((p) => p.section && /^\d+$/.test(p.label)).map((p) => p.label)
  const keepPlain = new Set(plain).size === plain.length

  const seen = new Map<string, { person: ParsedPerson; id: PerformerId }>()
  const taken = sections.map(() => new Set<number>())
  const idOf = new Map<ParsedPerson, PerformerId>()
  const twins: Cast['twins'] = []
  const made: { performer: Performer; section: number }[] = []
  const late: { person: ParsedPerson; id: PerformerId; section: number; label?: string }[] = []

  for (const person of people) {
    const section = at.get(groupKey(person)) ?? 0
    const id = newId('p')
    idOf.set(person, id)
    const { code, number } = splitLabel(person.label)
    const key = `${section}:${person.label.toUpperCase()}`
    const twin = person.label ? seen.get(key) : undefined
    if (number === null || twin || taken[section]!.has(number)) {
      let label: string | undefined = person.label || undefined
      if (twin) {
        let n = 2
        while (seen.has(`${key} (${n})`)) n++
        label = `${person.label} (${n})`
        seen.set(`${key} (${n})`, { person, id })
        twins.push({ text: `${person.label} is on ${twin.person.where}${twin.person.where === person.where ? ' twice' : ` and ${person.where}`}. The second one is now ${label}.`, people: [twin.id, id] })
      }
      late.push({ person, id, section, label })
      continue
    }
    seen.set(key, { person, id })
    taken[section]!.add(number)
    const whole = `${sections[section]!.code}${number}`
    const keep = person.section && !code ? keepPlain : whole !== person.label.toUpperCase()
    made.push({ section, performer: { id, sectionId: sections[section]!.id, number, ...(person.name && { name: person.name }), ...(person.vacant && { vacant: true }), ...(keep && whole !== person.label && { label: person.label }) } })
  }
  for (const { person, id, section, label } of late) {
    let number = 1
    while (taken[section]!.has(number)) number++
    taken[section]!.add(number)
    made.push({ section, performer: { id, sectionId: sections[section]!.id, number, ...(person.name && { name: person.name }), ...(person.vacant && { vacant: true }), ...(label && { label }) } })
  }
  made.sort((a, b) => a.section - b.section || a.performer.number - b.performer.number)
  return { sections, performers: made.map((m) => m.performer), idOf, twins }
}

function offField(show: Show, labels: Map<PerformerId, string>): FindingLine[] {
  const b = fieldBounds(show.field)
  const wide = show.field.endZone + 0.01
  const out: FindingLine[] = []
  show.sets.forEach((set, i) => {
    for (const p of show.performers) {
      const at = set.positions[p.id]!
      // The front ensemble stands in front of the side line, so a little room there is normal.
      if (at.x < b.minX - wide || at.x > b.maxX + wide || at.y > b.maxY + 0.01 || at.y < -16) out.push({ text: `${labels.get(p.id)} in set ${set.name}.`, set: i, people: [p.id] })
    }
  })
  return out
}

function bigSteps(show: Show, labels: Map<PerformerId, string>): FindingLine[] {
  const out: (FindingLine & { pace: number })[] = []
  show.sets.forEach((set, i) => {
    const before = show.sets[i - 1]
    if (!before) return
    for (const p of show.performers) {
      const far = dist(before.positions[p.id]!, set.positions[p.id]!)
      const pace = far / set.counts
      if (pace > TOO_FAST) out.push({ pace, text: `${labels.get(p.id)} would walk ${Math.round(far)} steps in ${plural(set.counts, 'count')} going into set ${set.name}.`, set: i, people: [p.id] })
    }
  })
  return out.sort((a, b) => b.pace - a.pace)
}
