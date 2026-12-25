/**
 * Reads the instrument a student wrote down. Class lists say "Bb Clarinet", "T-bone", "Perc - Snare", "Baritone TC"
 * and "Alto Saxaphone", so keys, clefs, parts, ranks, word order and small misspellings must not get in the way.
 */

/** What people write for each section, keyed by the code in SECTION_LIBRARY. "Saxophone" is always read as "sax". */
const PHRASES: Record<string, string> = {
  P: 'piccolo|picc|pic',
  F: 'flute|fl|flt|flu',
  C: 'clarinet|cl|clar|clt|bc|bcl|bass clarinet|b clarinet|bass cl|bass clar|b cl|alto clarinet|contra clarinet|contra alto clarinet|contrabass clarinet',
  A: 'alto sax|alto|alt sax|a sax|as|asx|sax|soprano sax|sop sax',
  X: 'tenor sax|tenor|ten sax|t sax|ts|tsx|tx',
  R: 'bari sax|baritone sax|b sax|bar sax|bs|bsx|bass sax|low reed',
  T: 'trumpet|tpt|trp|tp|trpt|tmpt|trump|cornet|soprano|flugelhorn|flugel',
  M: 'mellophone|mello|mel|melo|horn|french horn|fr horn|f horn|fh|hn|hrn|alto horn',
  B: 'trombone|tbn|trb|tb|trom|tromb|bone|t bone|bass trombone|bass bone',
  E: 'baritone|bari|bar|euphonium|euph|baritone horn|low brass',
  U: 'sousaphone|sousa|tuba|tba|contra|contrabass',
  S: 'snare|snare drum|snare line|sd|percussion|perc|battery|drum line|drum|drummer',
  Q: 'tenors|tenor drum|tenor line|quad|quint|quad drum|multi tenor|tom|tri tom',
  D: 'bass drum|bass line|bass|bd',
  Y: 'cymbal|cymbal line|cym|crash|crash cymbal',
  G: 'color guard|colour guard|guard|cg|flag|flag line|rifle|rifle line|sabre|saber|weapon|weapon line|silk|auxiliary|aux|winter guard|dance|dancer|majorette|twirler|baton',
  DM: 'drum major|drum maj|dm|conductor|field commander',
}
/** These could be more than one section, so the director is asked to look. */
const LOOSE = new Set(['sax', 'soprano', 'lowreed', 'lowbrass', 'percussion', 'perc', 'battery', 'drumline', 'drum', 'drummer', 'bass', 'tenor', 'bari'])

/** Instruments with no section of their own here. Without them, "Cello" would pass for a misspelled "Mello". */
const ELSEWHERE = [
  'oboe', 'bassoon', 'cello', 'violin', 'string', 'piano', 'keyboard', 'synth', 'synthesizer', 'marimba', 'vibraphone', 'vibe', 'xylophone', 'glockenspiel', 'glock', 'bell', 'chime',
  'timpani', 'guitar', 'electric', 'upright', 'double', 'english', 'pit', 'front', 'mallet', 'rack', 'drumset', 'electronics', 'harp', 'aux percussion', 'auxiliary percussion', 'aux perc', 'drum set',
]

/** People have these names too, so alone on a line they are not taken for an instrument. */
const SURNAMES = new Set(['bell', 'english', 'front', 'double', 'string', 'harp', 'glock', 'rack'])

/** Words that only mean something next to others: "tenor" on the drumline is not a saxophone. */
const NEAR: [string, RegExp, Record<string, string>][] = [
  ['drums', /^(perc|percussion|battery|drum|drumline|snare|quad|cymbal)$/, { tenor: 'Q', bass: 'D' }],
  ['winds', /^(woodwind|reed|sax|clarinet|flute|piccolo)$/, { tenor: 'X', bass: 'C', baritone: 'R', bari: 'R', bar: 'R' }],
  ['brass', /^(brass|trumpet|trombone|tuba|sousaphone|euphonium|mellophone|horn)$/, { bass: 'U' }],
]
const FAMILY = /^(woodwind|wind|brass|percussion|perc|battery|drumline|reed|low|high|upper|color|colour|guard)$/
const PART = /^(i{1,3}|iv|first|second|third|fourth|part|voice|section|line|player|marching|leader|lead|captain|principal|solo|soloist|chair|head|assistant|asst|team|squad|student|in|of|the|jv|varsity)$/
const KEY = /^([a-g]b|bbb|cc|[a-g]|tc|bc)$/

const fold = (words: string[]): string => words.slice().sort().join(' ')
const single = (w: string): string => w.replace(/(?<=x|ss)es$/, '').replace(/(?<=[^s])s$/, '')

const JOINED = new Map<string, string>()
const FOLDED = new Map<string, string>()
const VOCABULARY = new Set(['saxophone', 'woodwind', 'brass', 'section', 'captain', 'leader'])
for (const [code, list] of Object.entries(PHRASES))
  for (const phrase of list.split('|')) {
    const words = phrase.split(' ')
    JOINED.set(words.join(''), code)
    FOLDED.set(fold(words), code)
    words.forEach((w) => VOCABULARY.add(w))
  }
ELSEWHERE.forEach((phrase) => phrase.split(' ').forEach((w) => VOCABULARY.add(w)))

/** One of these words says it all, whatever stands around it. */
const PLAIN = new Map(['piccolo', 'flute', 'clarinet', 'sax', 'trumpet', 'mellophone', 'trombone', 'euphonium', 'sousaphone', 'tuba', 'snare', 'quad', 'cymbal', 'guard', 'flag', 'rifle', 'sabre', 'saber'].map((w) => [w, JOINED.get(w)!]))

/** Edits between two words, counting a swap of neighbours as one: "Gaurd" is one slip, not two. */
function slips(a: string, b: string): number {
  let [older, old] = [[] as number[], Array.from({ length: b.length + 1 }, (_, j) => j)]
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    for (let j = 1; j <= b.length; j++) {
      let d = Math.min(old[j]! + 1, row[j - 1]! + 1, old[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1))
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, older[j - 2]! + 1)
      row.push(d)
    }
    ;[older, old] = [old, row]
  }
  return old[b.length]!
}

/** The word that was probably meant. Short words get no benefit of the doubt: too many of them are one letter apart. */
function meant(word: string): { word: string; off: number } {
  if (word.length < 4 || VOCABULARY.has(word) || PART.test(word) || FAMILY.test(word)) return { word, off: 0 }
  let best = { word, off: word.length < 7 ? 2 : 3 }
  for (const known of VOCABULARY) {
    if (known.length < 4) continue
    const off = slips(word, known)
    if (off < best.off) best = { word: known, off }
  }
  return best.word === word ? { word, off: 0 } : best
}

const tidy = (text: string): string =>
  text
    .toLowerCase()
    .replace(/♭/g, 'b')
    .replace(/\b([a-g])[\s-]?flat\b/g, '$1b')
    .replace(/\b([a-z])\.([a-z])\b\.?/g, '$1$2')
    .replace(/\b(treble|bass|tenor)\s*clef\b/g, ' ')
    // Only drums are numbered this way.
    .replace(/\bbass\s*\d+$/, 'bass drum')
    .replace(/\d+(st|nd|rd|th)?/g, ' ')
    .replace(/['’]/g, '')
    .replace(/saxophones?/g, 'sax')
const wordsOf = (text: string): string[] => text.split(/[^\p{L}]+/u).filter(Boolean)
/** "T-bone" is one instrument, "Picc/Flute" is two. */
const partsOf = (text: string): string[] => text.split(/[/,;&+|:()[\]]|\s[-–]\s|\band\b|\bor\b/).filter((p) => /\p{L}/u.test(p))

interface Hit { code: string; loose: boolean }

/** Drops what does not name an instrument a little at a time, so "B sax" and "F horn" are found before the key goes. */
function lookUp(words: string[], near: Record<string, string>): Hit | null {
  if (ELSEWHERE.some((p) => p.split(' ').every((w) => words.map(single).includes(w)))) return null
  let left = words
  const steps = [(w: string) => w, single, (w: string) => (PART.test(w) ? '' : w), (w: string) => (KEY.test(w) ? '' : w), (w: string) => (FAMILY.test(w) ? '' : w), (w: string) => (w.length === 1 ? '' : w)]
  for (const step of steps) {
    left = left.map(step).filter(Boolean)
    if (!left.length) return null
    const key = left.join('')
    if (near[key]) return { code: near[key], loose: false }
    const code = JOINED.get(key) ?? FOLDED.get(fold(left))
    if (code) return { code, loose: LOOSE.has(key) }
  }
  return null
}

export interface Instrument {
  /** Codes in SECTION_LIBRARY, as written: "Picc/Flute" gives both. */
  codes: string[]
  /** False when it is worth a look: a vague word, a big misspelling, or more than one instrument. */
  sure: boolean
}

function readWords(text: string, strict: boolean): Instrument | null {
  let off = 0
  const fix = (w: string): string => {
    if (strict) return w
    const m = meant(single(w))
    off = Math.max(off, m.off)
    return m.off ? (m.word === 'saxophone' ? 'sax' : m.word) : w
  }
  const clean = tidy(text)
  const all = wordsOf(clean).map(fix)
  const near = NEAR.find(([, re]) => all.some((w) => re.test(single(w))))?.[2] ?? {}
  const whole = lookUp(all, near)
  if (whole) return { codes: [whole.code], sure: !whole.loose && off < 2 }

  const parts = partsOf(clean).map((p) => wordsOf(p).map(fix)).filter((p) => !p.every((w) => FAMILY.test(single(w)) || PART.test(w)))
  const hits = parts.length > 1 ? parts.map((p) => lookUp(p, near)) : []
  const codes = [...new Set(hits.flatMap((h) => h?.code ?? []))]
  if (codes.length) return { codes, sure: codes.length === 1 && hits.every((h) => h && !h.loose) && off < 2 }
  if (strict || ELSEWHERE.some((w) => all.map(single).includes(w))) return null

  const named = all.map(single).filter((w) => !PART.test(w) && !KEY.test(w))
  const said = [...new Set(named.flatMap((w) => PLAIN.get(w) ?? []))]
  return said.length ? { codes: said, sure: said.length === 1 && off < 2 && named.every((w) => PLAIN.has(w)) } : null
}

/** The sections a written instrument could mean, or null when it is not one of the standard ones. */
export const readInstrument = (text: string): Instrument | null => (text && text.length <= 60 ? readWords(text, false) : null)

/**
 * Whether a line can only be an instrument or a part of the band. No spelling is forgiven here: a student called Horne
 * must not turn into a heading.
 */
export function namesInstrument(text: string): boolean {
  if (!text || text.length > 40) return false
  const words = wordsOf(tidy(text)).map(single)
  return !!readWords(text, true) || (words.length > 0 && words.every((w) => FAMILY.test(w))) || (ELSEWHERE.includes(words.join(' ')) && !SURNAMES.has(words[0]!)) || words.join(' ') === 'front ensemble'
}

/** Whether these words are only about a student's part or job: "2nd", "section leader". */
export const isRank = (text: string): boolean => wordsOf(tidy(text)).every((w) => PART.test(w))

/** The words that tell two sections apart, for finding one that is already in a show. */
export const sectionWords = (name: string): string => wordsOf(tidy(name)).filter((w) => !PART.test(w)).map(single).join(' ')
