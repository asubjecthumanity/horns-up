/**
 * Composes and records "Beacon", the sample show's music, from nothing: every note is written below and every
 * sound is made from waveforms and noise. It reads the show's own tempo map, so count 144 in the drill is
 * count 144 in the recording to the sample.
 *
 *   node scripts/make-sample-music.mts          writes resources/sample/beacon.m4a (needs ffmpeg)
 *   node scripts/make-sample-music.mts out.wav  writes a WAV instead, for listening closely
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { countToTime } from '../src/core/music.ts'
import { beacon } from '../src/core/sample/music.ts'

const RATE = 48000
const COUNTS = 280
const at = (count: number): number => countToTime(beacon, count)
const LENGTH = Math.ceil((at(COUNTS) + 3) * RATE)

/** Same "random" numbers every run, so the file only changes when the music does. */
let seed = 20261225
const rand = (): number => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const spread = (amount: number): number => (rand() * 2 - 1) * amount

const dryL = new Float32Array(LENGTH)
const dryR = new Float32Array(LENGTH)
const wet = new Float32Array(LENGTH)

// ───────────────────────── Winds

interface Voice {
  /** People on the part. */
  players: number
  level: number
  /** Where the section sits, -1 to 1, and how far its people stand apart. */
  pan: number
  width: number
  reverb: number
  attack: number
  release: number
  /** How fast the overtones fall away when soft and when loud. */
  dark: number
  bright: number
  /** Where the bell or body rings, in Hz, and how strongly. */
  body: number
  ring: number
  /** Loudness of even overtones; a clarinet has few. */
  even: number
  vibrato: number
  breath: number
}

const VOICES = {
  flute: { players: 3, level: 0.84, pan: 0.35, width: 0.4, reverb: 0.34, attack: 0.035, release: 0.09, dark: 3.4, bright: 2.3, body: 900, ring: 0.6, even: 0.9, vibrato: 7, breath: 0.05 },
  clarinet: { players: 3, level: 0.8, pan: -0.35, width: 0.4, reverb: 0.3, attack: 0.03, release: 0.08, dark: 2.3, bright: 1.35, body: 1500, ring: 0.5, even: 0.16, vibrato: 0, breath: 0.012 },
  sax: { players: 3, level: 0.5, pan: 0.2, width: 0.6, reverb: 0.28, attack: 0.025, release: 0.07, dark: 2, bright: 1.15, body: 800, ring: 1.2, even: 1, vibrato: 4, breath: 0.015 },
  trumpet: { players: 4, level: 0.5, pan: 0, width: 0.45, reverb: 0.28, attack: 0.018, release: 0.07, dark: 2.3, bright: 0.72, body: 1500, ring: 1.6, even: 1, vibrato: 0, breath: 0.006 },
  mellophone: { players: 3, level: 0.5, pan: -0.15, width: 0.5, reverb: 0.32, attack: 0.026, release: 0.09, dark: 2.6, bright: 1.1, body: 900, ring: 1.3, even: 1, vibrato: 0, breath: 0.006 },
  trombone: { players: 3, level: 0.52, pan: 0.15, width: 0.5, reverb: 0.27, attack: 0.022, release: 0.08, dark: 2.2, bright: 0.8, body: 700, ring: 1.5, even: 1, vibrato: 0, breath: 0.005 },
  tuba: { players: 2, level: 0.74, pan: 0, width: 0.25, reverb: 0.18, attack: 0.024, release: 0.09, dark: 2.7, bright: 1.35, body: 300, ring: 1.3, even: 1, vibrato: 0, breath: 0.004 },
  solo: { players: 1, level: 0.6, pan: 0, width: 0, reverb: 0.42, attack: 0.045, release: 0.16, dark: 2.9, bright: 1.7, body: 700, ring: 1.1, even: 1, vibrato: 13, breath: 0.012 },
} satisfies Record<string, Voice>
type VoiceName = keyof typeof VOICES

const TABLE = 2048
const SHADES = 6
const tables = new Map<string, Float32Array[]>()

/** One cycle of the instrument at this pitch, from softest to loudest. No overtone reaches past hearing, so nothing folds back. */
function tablesFor(name: VoiceName, midi: number): Float32Array[] {
  const key = `${name}${midi}`
  let list = tables.get(key)
  if (list) return list
  const v = VOICES[name]
  const hz = 440 * 2 ** ((midi - 69) / 12)
  const top = Math.max(1, Math.min(60, Math.floor(15000 / hz)))
  list = Array.from({ length: SHADES }, (_, s) => {
    const fall = v.dark + (v.bright - v.dark) * (s / (SHADES - 1))
    const out = new Float32Array(TABLE)
    let power = 0
    for (let n = 1; n <= top; n++) {
      const octaves = Math.log2((n * hz) / v.body)
      const a = n ** -fall * (1 + v.ring * Math.exp(-octaves * octaves * 1.6)) * (n % 2 ? 1 : v.even) / (1 + ((n * hz) / 9000) ** 4)
      power += a * a
      const phase = n * n * 0.37
      for (let i = 0; i < TABLE; i++) out[i]! += a * Math.sin((2 * Math.PI * n * i) / TABLE + phase)
    }
    const k = 1 / Math.sqrt(power)
    for (let i = 0; i < TABLE; i++) out[i]! *= k
    return out
  })
  tables.set(key, list)
  return list
}

/** One written note, played by the whole section. Loudness runs from v0 to v1 (0 to 1). */
function blow(name: VoiceName, midi: number, start: number, end: number, v0: number, v1: number): void {
  const v = VOICES[name]
  const list = tablesFor(name, midi)
  const hz = 440 * 2 ** ((midi - 69) / 12)
  for (let p = 0; p < v.players; p++) {
    const late = v.players > 1 ? rand() * 0.004 : 0
    const from = Math.round((start + late) * RATE)
    const hold = Math.max(v.attack, end - start - late)
    const n = Math.round((hold + v.release * 4) * RATE)
    const cents = v.players > 1 ? spread(5) : 0
    const step0 = (hz * 2 ** (cents / 1200) * TABLE) / RATE
    const wobble = 4.7 + rand() * 0.9
    const wobblePhase = rand() * 6.28
    const pan = Math.max(-1, Math.min(1, v.pan + (v.players > 1 ? ((2 * p) / (v.players - 1) - 1) * v.width : 0)))
    const gain = (v.level * 0.17) / Math.sqrt(v.players)
    const gl = gain * Math.cos(((pan + 1) * Math.PI) / 4)
    const gr = gain * Math.sin(((pan + 1) * Math.PI) / 4)
    let phase = rand() * TABLE
    let air = 0
    for (let i = 0; i < n; i++) {
      const j = from + i
      if (j >= LENGTH) break
      const t = i / RATE
      const loud = v0 + (v1 - v0) * Math.min(1, t / hold)
      const rise = t < v.attack ? Math.sin((t / v.attack) * (Math.PI / 2)) : 1
      // A little bite at the front of the note that settles into the tone.
      const settle = 1 + 0.22 * Math.exp(-t / 0.07)
      const fade = t > hold ? Math.exp(-(t - hold) / v.release) : 1
      const env = rise * fade * settle
      const shade = Math.max(0, Math.min(SHADES - 1.001, loud * env * (SHADES - 1)))
      const s = Math.floor(shade)
      const mix = shade - s
      const depth = v.vibrato * Math.min(1, Math.max(0, (t - 0.18) / 0.35))
      phase += step0 * (1 + 0.000578 * depth * Math.sin(6.2832 * wobble * t + wobblePhase))
      while (phase >= TABLE) phase -= TABLE
      const k = Math.floor(phase)
      const f = phase - k
      const k1 = (k + 1) % TABLE
      const a = list[s]!
      const b = list[s + 1]!
      const tone = (a[k]! + (a[k1]! - a[k]!) * f) * (1 - mix) + (b[k]! + (b[k1]! - b[k]!) * f) * mix
      air += (rand() * 2 - 1 - air) * 0.35
      const out = (tone + air * v.breath * 6) * env * loud ** 1.35
      dryL[j]! += out * gl
      dryR[j]! += out * gr
      wet[j]! += out * gain * v.reverb
    }
  }
}

// ───────────────────────── Writing it down

const STEPS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }
const midiOf = (name: string): number => {
  const m = /^([A-G])([b#]?)(\d)$/.exec(name)!
  return 12 * (Number(m[3]) + 1) + STEPS[m[1]!]! + (m[2] === 'b' ? -1 : m[2] === '#' ? 1 : 0)
}

interface Note { count: number; length: number; midi: number }
/** "D5:1.5 C5:.5 F5:2 r:4": pitch and length in counts, one after another. */
function read(start: number, text: string): Note[] {
  let count = start
  const out: Note[] = []
  for (const word of text.trim().split(/\s+/)) {
    const [name, len] = word.split(':') as [string, string]
    const length = Number(len)
    if (name !== 'r') out.push({ count, length, midi: midiOf(name) })
    count += length
  }
  return out
}

/** Loudness over a passage: one number, or a line from the first to the last. */
type Loud = number | [from: number, to: number]
interface How { loud: Loud; /** Share of its written length each note sounds. */ long?: number; up?: number }

function play(voice: VoiceName, notes: Note[], { loud, long = 0.94, up = 0 }: How): void {
  const first = notes[0]!.count
  const last = notes.at(-1)!
  const span = last.count + last.length - first
  const level = (c: number): number => (typeof loud === 'number' ? loud : loud[0] + ((loud[1] - loud[0]) * (c - first)) / span)
  for (const n of notes) blow(voice, n.midi + 12 * up, at(n.count), at(n.count + n.length * long), level(n.count), level(n.count + n.length))
}
const sing = (voices: VoiceName[], start: number, text: string, how: How): void => {
  for (const v of voices) play(v, read(start, text), how)
}

type Chord = { root: string; tones: number[] }
/** "Bb", "Gm", "Eb/G": the pitch classes, and the bass note. */
function chord(name: string): Chord {
  const [body, bass] = name.split('/') as [string, string?]
  const m = /^([A-G][b#]?)(m7|maj7|m|7|sus|2)?$/.exec(body)!
  const root = midiOf(`${m[1]}4`) % 12
  const shape = { '': [0, 4, 7], m: [0, 3, 7], 7: [0, 4, 7, 10], m7: [0, 3, 7, 10], maj7: [0, 4, 7, 11], sus: [0, 5, 7], 2: [0, 2, 4, 7] }[m[2] ?? '']!
  return { root: bass ?? m[1]!, tones: shape.map((s) => (root + s) % 12) }
}
/** The nth chord tone below a note. */
function under(midi: number, c: Chord, nth: number): number {
  let m = midi
  for (let found = 0; found < nth;) if (c.tones.includes(--m % 12)) found++
  return m
}

interface Bar { name: string; counts: number }
const bars = (text: string): Bar[] => text.trim().split(/\s+/).map((w) => { const [name, n] = w.split(':') as [string, string?]; return { name, counts: Number(n ?? 4) } })
const chordAt = (start: number, prog: Bar[], count: number): Chord => {
  let c = start
  for (const b of prog) if (count < (c += b.counts) - 1e-6) return chord(b.name)
  return chord(prog.at(-1)!.name)
}

/** A melody in the lead voice with parts for the others hung under it on chord tones. */
function harmonise(lead: VoiceName, parts: [VoiceName, number][], start: number, text: string, prog: Bar[], how: How): void {
  const notes = read(start, text)
  play(lead, notes, how)
  for (const [voice, nth] of parts) play(voice, notes.map((n) => ({ ...n, midi: under(n.midi, chordAt(start, prog, n.count), nth) })), how)
}

/** Held chords in the middle of the band, each part near `around`. */
function pads(voices: [VoiceName, number][], start: number, prog: Bar[], how: How): void {
  for (const [voice, around] of voices) {
    let c = start
    const notes = prog.map((b): Note => {
      const tones = chord(b.name).tones
      let midi = around
      for (let d = 0; ; d++) {
        if (tones.includes((around + d) % 12)) { midi = around + d; break }
        if (tones.includes((around - d) % 12)) { midi = around - d; break }
      }
      const n = { count: c, length: b.counts, midi }
      c += b.counts
      return n
    })
    play(voice, notes, how)
  }
}

/** Bass notes on a rhythm: offsets within each bar, with lengths. `fifth` offsets take the note a fifth up. */
function bass(voices: [VoiceName, number][], start: number, prog: Bar[], rhythm: [offset: number, length: number, fifth?: boolean][], how: How): void {
  let c = start
  const notes: Note[] = []
  for (const b of prog) {
    const root = midiOf(`${chord(b.name).root}2`)
    const low = root > 47 ? root - 12 : root
    for (const [o, length, fifth] of rhythm) if (o < b.counts) notes.push({ count: c + o, length: Math.min(length, b.counts - o), midi: low + (fifth ? 7 : 0) })
    c += b.counts
  }
  for (const [voice, up] of voices) play(voice, notes, { ...how, up })
}

/** Broken chords in running notes, up and down through the chord. */
function ripple(voice: VoiceName, start: number, prog: Bar[], step: number, low: number, how: How, shape = [0, 1, 2, 3, 4, 3, 2, 1]): void {
  let c = start
  let k = 0
  const notes: Note[] = []
  for (const b of prog) {
    const { tones } = chord(b.name)
    const ladder: number[] = []
    for (let m = low; ladder.length < 6; m++) if (tones.includes(m % 12)) ladder.push(m)
    for (let o = 0; o < b.counts - 1e-6; o += step) notes.push({ count: c + o, length: step, midi: ladder[shape[k++ % shape.length]!]! })
    c += b.counts
  }
  play(voice, notes, how)
}

// ───────────────────────── Drums

function strike(start: number, seconds: number, pan: number, level: number, reverb: number, sound: (t: number, i: number) => number): void {
  const from = Math.round(start * RATE)
  const n = Math.min(Math.round(seconds * RATE), LENGTH - from)
  const gl = level * Math.cos(((pan + 1) * Math.PI) / 4)
  const gr = level * Math.sin(((pan + 1) * Math.PI) / 4)
  for (let i = 0; i < n; i++) {
    const s = sound(i / RATE, i)
    dryL[from + i]! += s * gl
    dryR[from + i]! += s * gr
    wet[from + i]! += s * level * reverb
  }
}

/** Noise with the low end taken out. */
const hiss = (cut: number): (() => number) => {
  let low = 0
  return () => {
    const x = rand() * 2 - 1
    low += (x - low) * cut
    return x - low
  }
}

function snare(count: number, v: number): void {
  const wires = hiss(0.22)
  const ringing = 0.045 + 0.05 * v
  strike(at(count), 0.4, spread(0.12), 0.2 * v ** 1.5, 0.16, (t) =>
    wires() * Math.exp(-t / ringing) * 0.9 + (Math.sin(6.2832 * 418 * t) * 0.7 + Math.sin(6.2832 * 655 * t) * 0.35) * Math.exp(-t / 0.022) + Math.sin(6.2832 * 205 * t) * 0.6 * Math.exp(-t / 0.04))
}
/** A stick on the rim. */
const rim = (count: number, v: number): void => strike(at(count), 0.12, spread(0.1), 0.17 * v, 0.2, (t) => (Math.sin(6.2832 * 1720 * t) + 0.6 * Math.sin(6.2832 * 2590 * t)) * Math.exp(-t / 0.009))
const TENOR_HZ = [322, 262, 214, 172]
const tenor = (count: number, drum: number, v: number): void => {
  const hz = TENOR_HZ[drum]!
  strike(at(count), 0.5, 0.18 - drum * 0.08, 0.2 * v ** 1.3, 0.2, (t) => Math.sin(6.2832 * hz * (t + 0.010 * (1 - Math.exp(-t / 0.02)))) * Math.exp(-t / 0.085) + (rand() * 2 - 1) * 0.35 * Math.exp(-t / 0.004))
}
/** The bass line: drum 0 is the highest, 3 the biggest. */
const BASS_HZ = [104, 84, 68, 54]
const boom = (count: number, drum: number, v: number): void => {
  const hz = BASS_HZ[drum]!
  strike(at(count), 0.9, (drum - 1.5) * 0.14, 0.27 * v ** 1.25, 0.14, (t) =>
    Math.sin(6.2832 * hz * (t + 0.016 * (1 - Math.exp(-t / 0.018)))) * Math.exp(-t / (0.12 + drum * 0.03)) + (rand() * 2 - 1) * 0.3 * Math.exp(-t / 0.003))
}
/** Eight seconds of ringing bronze, struck once and reused. */
const METAL = new Float32Array(8 * RATE)
for (let k = 0; k < 26; k++) {
  const turn = (6.2832 * (2100 + rand() * 8600)) / RATE
  const phase = rand() * 6.28
  for (let i = 0; i < METAL.length; i++) METAL[i]! += 0.085 * Math.sin(turn * i + phase)
}
const crash = (count: number, v: number, ringing = 1.1): void => {
  const air = hiss(0.55)
  strike(at(count), ringing * 4, 0, 0.13 * v, 0.2, (t, i) => (air() * 1.1 + METAL[i]!) * (Math.exp(-t / ringing) * 0.8 + Math.exp(-t / 0.05) * 0.5))
}
/** Cymbals brushed into a wave of sound that breaks on the last count. */
function wash(from: number, to: number, v: number): void {
  const air = hiss(0.6)
  const a = at(from)
  const length = at(to) - a
  strike(a, length + 0.5, 0, 0.11 * v, 0.3, (t) => air() * (t < length ? (t / length) ** 2.4 : Math.exp(-(t - length) / 0.09)))
}
/** A buzz roll: strokes too close to count. */
function roll(from: number, to: number, v0: number, v1: number, perCount = 8): void {
  const n = Math.round((to - from) * perCount)
  for (let i = 0; i < n; i++) snare(from + i / perCount, (v0 + ((v1 - v0) * i) / n) * (i % 2 ? 0.74 : 0.86))
}

/**
 * Drum parts as text, one character to a sixteenth note. Snare: X accent, x tap, g ghost, r rim, z buzz.
 * Tenors and bass drums: the number of the drum, U for the whole bass line together. Anything else rests.
 */
function drums(start: number, parts: { snare?: string; tenors?: string; bass?: string; cymbals?: string }, v = 1, times = 1): void {
  const clean = (s = ''): string[] => [...s.replace(/[\s|]/g, '')]
  const length = Math.max(...Object.values(parts).map((s) => clean(s).length)) / 4
  for (let k = 0; k < times; k++) {
    const c = start + k * length
    clean(parts.snare).forEach((x, i) => {
      const n = c + i / 4
      if (x === 'X') snare(n, v)
      else if (x === 'x') snare(n, 0.52 * v)
      else if (x === 'g') snare(n, 0.3 * v)
      else if (x === 'r') rim(n, v)
      else if (x === 'z') for (let j = 0; j < 3; j++) snare(n + j / 12, 0.44 * v)
    })
    clean(parts.tenors).forEach((x, i) => { if (/[0-3]/.test(x)) tenor(c + i / 4, Number(x), 0.85 * v) })
    clean(parts.bass).forEach((x, i) => {
      if (/[0-3]/.test(x)) boom(c + i / 4, Number(x), 0.8 * v)
      else if (x === 'U') for (let d = 0; d < 4; d++) boom(c + i / 4, d, 0.62 * v)
    })
    clean(parts.cymbals).forEach((x, i) => { if (x === 'c') crash(c + i / 4, 0.45 * v, 0.22); else if (x === 'C') crash(c + i / 4, v) })
  }
}

// ───────────────────────── The piece

/**
 * The lamp motif is a falling step and a leap up: D C F. Everything grows out of it. The theme climbs through it
 * three times; the ballad slows it down; the ending stacks it up the scale.
 */
const THEME = 'D5:1.5 C5:.5 F5:2 | C5:1.5 Bb4:.5 C5:2 | Bb4:1.5 A4:.5 D5:2 | G4:1 Bb4:1 C5:1 D5:1 | F5:1.5 D5:.5 Bb5:2 | G5:1.5 F5:.5 Eb5:1 D5:1 | Eb5:1.5 F5:.5 G5:1 C5:1 | F5:3 r:1'.replaceAll('|', ' ')
const THEME_CHORDS = 'Bb F/A Gm Eb Bb/D Eb Cm7 F'

// Horizon, counts 0 to 16: a low light far away.
{
  sing(['tuba'], 0, 'Bb1:8 Bb1:8', { loud: [0.12, 0.42] })
  sing(['trombone'], 0, 'F2:8 F2:8', { loud: [0.08, 0.36] })
  sing(['clarinet'], 0, 'Bb3:8 C4:4 D4:4', { loud: [0.1, 0.4] })
  sing(['mellophone'], 8, 'F3:4 F3:4', { loud: [0.12, 0.4] })
  sing(['solo'], 4, 'D5:1.5 C5:.5 F5:2 r:4 D5:1.5 C5:.5 F5:2', { loud: 0.34 })
  sing(['flute'], 12, 'Bb4:.5 C5:.5 D5:.5 F5:.5 G5:.5 A5:.5 Bb5:.5 C6:.5', { loud: [0.12, 0.5] })
  for (const c of [0, 4, 8, 12]) { boom(c, 3, 0.4 + c / 40); boom(c + 0.5, 3, 0.26 + c / 50) }
  roll(12, 16, 0.08, 0.5)
  wash(10, 16, 0.8)
}

// A, 16 to 48: the theme, warm and low, then the whole band leans in.
{
  const prog = bars(THEME_CHORDS)
  harmonise('mellophone', [['trombone', 2]], 16, THEME, prog, { loud: [0.5, 0.74], up: 0 })
  sing(['sax'], 16, THEME, { loud: [0.34, 0.62], up: -1 })
  bass([['tuba', 0]], 16, prog, [[0, 1.5], [1.5, 0.5], [2, 1], [3, 1, true]], { loud: [0.46, 0.64], long: 0.8 })
  ripple('clarinet', 16, prog, 0.5, 58, { loud: [0.24, 0.46], long: 0.8 })
  pads([['flute', 77]], 32, bars('Bb/D Eb Cm7 F'), { loud: [0.24, 0.5] })
  crash(16, 0.62)
  drums(16, { snare: 'x.g.X.gg x.g.X.xx', bass: '3...2...1...2.0.' }, 0.52, 4)
  drums(32, { snare: 'x.ggX.gg x.xgX.xx', tenors: '....2.1.....10..', bass: '3..32...1.2.3.0.' }, 0.62, 3)
  drums(44, { snare: 'x.xxX.xx zzzzXxXx', tenors: '....2.1.0011 2233', bass: '3..32...0.1.2.3.' }, 0.72)
  wash(44, 48, 0.8)
}

// B, 48 to 80: brass through the window, woodwinds running round the ring.
{
  const prog = bars(THEME_CHORDS)
  harmonise('trumpet', [['trumpet', 1], ['mellophone', 2]], 48, THEME, prog, { loud: [0.72, 0.82] })
  pads([['trombone', 58], ['trombone', 53]], 48, prog, { loud: [0.52, 0.62] })
  bass([['tuba', 0], ['trombone', 0]], 48, prog, [[0, 1], [1, 0.5], [2, 1], [3, 0.5, true], [3.5, 0.5]], { loud: 0.64, long: 0.75 })
  ripple('flute', 48, prog, 0.25, 74, { loud: 0.42, long: 0.9 })
  ripple('clarinet', 48, prog, 0.25, 62, { loud: 0.44, long: 0.9 })
  sing(['sax'], 48, 'F4:4 F4:2 Eb4:2 D4:4 Eb4:2 G4:2 F4:4 G4:4 G4:4 A4:2 C5:2', { loud: [0.46, 0.6] })
  crash(48, 0.85)
  drums(48, { snare: 'XxxxXxgxXxxxXgxx', tenors: '3..2..1.0..1..2.', bass: '3..23...1..03...', cymbals: '..c...c...c...c.' }, 0.72, 3)
  drums(60, { snare: 'XxxxXxgxXzXzXXXX', tenors: '3..2..1.00112233', bass: '3..23...0.1.2.U.' }, 0.76)
  drums(64, { snare: 'XxxxXxgxXxxxXgxx', tenors: '3..2..1.0..1..2.', bass: '3..23...1..03...', cymbals: '..c...c...c...c.' }, 0.74, 3)
  drums(76, { snare: 'XxxxXxxxX...X...', tenors: '0123012 3........', bass: '3..23...U...U...' }, 0.84)
}

// C, 80 to 112: the doors. Short, square, in the minor. The first four counts of rest belong to the hold at 92.
{
  const prog = bars('Gm Gm/F Eb D Gm Cm Eb F')
  const riff = (r: string[]): string => `${r[0]}:.5 ${r[0]}:.5 r:.5 ${r[1]}:.5 r:.5 ${r[0]}:.5 ${r[2]}:1`
  sing(['tuba'], 80, [['G2', 'Bb2', 'D2'], ['F2', 'A2', 'C2'], ['Eb2', 'G2', 'Bb1']].map(riff).join(' ') + ' D2:.5 r:.5 D2:.5 r:.5 D2:1 r:1', { loud: 0.78, long: 0.62 })
  sing(['trombone'], 80, [['G3', 'Bb3', 'D3'], ['F3', 'A3', 'C3'], ['Eb3', 'G3', 'Bb2']].map(riff).join(' ') + ' D3:.5 r:.5 D3:.5 r:.5 D3:1 r:1', { loud: 0.8, long: 0.62 })
  harmonise('trumpet', [['trumpet', 1], ['mellophone', 2]], 80, 'r:1.5 D5:.5 r:.5 D5:.5 G5:1 r:1.5 C5:.5 r:.5 C5:.5 F5:1 r:1.5 Bb4:.5 r:.5 Bb4:.5 Eb5:1 D5:.5 r:.5 F#5:.5 r:.5 A5:1 r:1', prog, { loud: [0.72, 0.84], long: 0.6 })
  sing(['flute', 'clarinet'], 80, 'G5:.25 A5:.25 Bb5:.25 A5:.25 G5:.5 r:2.5 F5:.25 G5:.25 A5:.25 G5:.25 F5:.5 r:2.5 Eb5:.25 F5:.25 G5:.25 F5:.25 Eb5:.5 r:2.5 r:3 D5:.25 E5:.25 F#5:.25 A5:.25', { loud: 0.52, long: 0.8 })
  const more = bars('Gm Cm Eb F')
  harmonise('mellophone', [['trombone', 1], ['trombone', 3]], 96, 'Bb4:1.5 A4:.5 D5:2 C5:1.5 Bb4:.5 Eb5:2 Bb4:1.5 C5:.5 G5:2 F5:2 A4:1 C5:1', more, { loud: [0.62, 0.84] })
  bass([['tuba', 0]], 96, more, [[0, 0.5], [0.5, 0.5], [1.5, 0.5], [2, 0.5], [2.5, 0.5, true], [3, 1]], { loud: [0.64, 0.8], long: 0.66 })
  ripple('clarinet', 96, more, 0.25, 62, { loud: [0.4, 0.56], long: 0.85 })
  ripple('flute', 96, more, 0.25, 74, { loud: [0.36, 0.54], long: 0.85 }, [4, 3, 2, 1, 0, 1, 2, 3])
  sing(['trumpet'], 104, 'r:2 D5:.5 Eb5:.5 G5:1 r:1 A4:1 C5:1 F5:1', { loud: [0.66, 0.86], long: 0.8 })
  crash(80, 0.8, 0.7)
  drums(80, { snare: 'X.X..X..X.xxX...', tenors: '3.3..2..1.0.....', bass: 'U.U..3..U.2.3...' }, 0.86, 3)
  drums(92, { snare: 'X.X.X...rr.r.rr.', tenors: '................', bass: 'U.U.U...........' }, 0.86)
  drums(96, { snare: 'XxgxXxgxXxgxXxxx', tenors: '3..3..2.1..1..0.', bass: '3.2.3..13.2.1.0.' }, 0.72, 3)
  drums(108, { snare: 'XxXxXxXxzzzzzzzz', tenors: '3232101000112233', bass: '3.2.1.0.0.1.2.3.' }, 0.84)
  wash(106, 112, 1)
}

// D, 112 to 128: breathe in. A pedal, a hush, and the same three notes from far away.
{
  crash(112, 0.6)
  boom(112, 3, 0.9)
  sing(['tuba'], 112, 'Bb1:4 Bb1:4 Bb1:4 Bb1:4', { loud: [0.24, 0.6] })
  const prog = bars('Bb Ab Gb Ab')
  pads([['trombone', 53], ['mellophone', 58], ['sax', 62], ['clarinet', 65]], 112, prog, { loud: [0.18, 0.62], long: 0.99 })
  sing(['solo'], 112, 'r:2 D5:.75 C5:.25 F5:1 r:2 C5:.75 Bb4:.25 Eb5:1', { loud: 0.4 })
  sing(['trumpet'], 120, 'r:2 Bb4:.75 Ab4:.25 Db5:1 r:2 C5:.75 Bb4:.25 Eb5:1', { loud: [0.34, 0.66] })
  ripple('flute', 112, prog, 0.5, 74, { loud: [0.14, 0.46], long: 0.7 })
  for (let c = 113; c < 128; c++) boom(c, 3, 0.16 + (c - 112) * 0.026)
  roll(120, 128, 0.06, 0.56)
  wash(120, 128, 1)
}

// E, 128 to 152: the motif climbs three steps and the lamp blazes at 144. The chord rides the ritardando down.
{
  const prog = bars('Gb Ab Bbsus Bb7')
  harmonise('trumpet', [['trumpet', 1], ['mellophone', 2]], 128, 'Bb4:1.5 Ab4:.5 Db5:2 C5:1.5 Bb4:.5 Eb5:2 Eb5:1.5 D5:.5 F5:2 F5:1 G5:1 Ab5:1 Bb5:1', prog, { loud: [0.66, 0.96] })
  pads([['trombone', 58], ['trombone', 54], ['sax', 65]], 128, prog, { loud: [0.6, 0.9] })
  bass([['tuba', 0], ['trombone', 0]], 128, prog, [[0, 1.5], [1.5, 0.5], [2, 1], [3, 1]], { loud: [0.66, 0.94], long: 0.86 })
  ripple('flute', 128, prog, 0.25, 77, { loud: [0.42, 0.64], long: 0.9 })
  ripple('clarinet', 128, prog, 0.25, 65, { loud: [0.42, 0.66], long: 0.9 })
  crash(128, 0.8)
  crash(136, 0.7)
  drums(128, { snare: 'X.xxX.xxX.xxX.xx', tenors: '3..23..21..01..2', bass: '3.3.2.2.1.1.0.0.' }, 0.8, 2)
  drums(136, { snare: 'XxxxXxxxXxxxXxxx', tenors: '3232212110100101', bass: 'U...U...U...U...' }, 0.86)
  roll(140, 144, 0.36, 0.95)
  drums(140, { tenors: '3322110033221100', bass: 'U.U.U.U.UUUUUUUU' }, 0.9)
  wash(138, 144, 1.3)

  crash(144, 1.35, 1.9)
  for (let d = 0; d < 4; d++) boom(144, d, 0.95)
  snare(144, 1)
  const blaze: [VoiceName, string][] = [['trumpet', 'Bb5'], ['trumpet', 'G5'], ['trumpet', 'Eb5'], ['mellophone', 'Bb4'], ['mellophone', 'G4'], ['trombone', 'Eb4'], ['trombone', 'Bb3'], ['trombone', 'G3'], ['tuba', 'Eb2'], ['trombone', 'Eb3'], ['sax', 'G4'], ['sax', 'Bb4'], ['flute', 'G6'], ['flute', 'Eb6'], ['clarinet', 'Bb5'], ['clarinet', 'Eb5']]
  for (const [voice, note] of blaze) {
    sing([voice], 144, `${note}:4`, { loud: [0.98, 0.8], long: 1 })
    sing([voice], 148, `${note}:4`, { loud: [0.78, 0.12], long: 0.96 })
  }
  roll(144, 150, 0.6, 0.06)
}

// F, 152 to 176: lanterns. One trumpet, a slow turn of clarinets, and the low brass breathing underneath.
{
  const prog = bars('Eb Bb/D Cm7 Abmaj7 Eb/G Fm7')
  sing(['solo'], 152, 'G4:1.5 F4:.5 Bb4:2 F4:1.5 Eb4:.5 F4:2 Eb4:1.5 D4:.5 G4:2 C5:1.5 Bb4:.5 G4:2 Bb4:1.5 G4:.5 Eb5:2 C5:1.5 Bb4:.5 Ab4:1 Bb4:1', { loud: [0.62, 0.78], long: 0.98 })
  pads([['mellophone', 58], ['trombone', 51], ['sax', 55]], 152, prog, { loud: [0.27, 0.38], long: 0.99 })
  bass([['tuba', 0]], 152, prog, [[0, 4]], { loud: [0.3, 0.4], long: 0.97 })
  ripple('clarinet', 152, prog, 0.5, 63, { loud: 0.27, long: 0.95 })
  for (let c = 152; c < 176; c += 4) boom(c, 3, 0.3)
}

// G, 176 to 208: the rings turn, flutes answer the solo, and from 200 the tide comes in.
{
  const prog = bars('Ab Bb/Ab Gm7 Cm7 Fm7 Eb/G')
  sing(['solo'], 176, 'C5:1.5 Bb4:.5 Eb5:2 D5:1.5 C5:.5 F5:2 D5:2 Bb4:2 C5:1.5 Bb4:.5 G4:2 Ab4:1 C5:1 Eb5:2 D5:1 Eb5:1 Bb4:2', { loud: [0.76, 0.6], long: 0.98 })
  sing(['flute'], 176, 'r:2 Eb5:.5 G5:.5 C6:1 r:2 F5:.5 Ab5:.5 D6:1 Bb5:1 G5:1 D5:2 Eb5:1.5 D5:.5 Bb4:2 C5:1 Eb5:1 Ab5:2 G5:4', { loud: [0.34, 0.42] })
  pads([['mellophone', 60], ['trombone', 53], ['sax', 56]], 176, prog, { loud: [0.36, 0.42], long: 0.99 })
  bass([['tuba', 0]], 176, prog, [[0, 3], [3, 1, true]], { loud: 0.42, long: 0.96 })
  ripple('clarinet', 176, prog, 0.5, 63, { loud: 0.32, long: 0.95 })
  for (let c = 176; c < 200; c += 4) { boom(c, 3, 0.34); boom(c + 3, 2, 0.22) }
  wash(188, 192, 0.35)

  const rise = bars('Fsus F7')
  pads([['trombone', 53], ['trombone', 57], ['mellophone', 60], ['sax', 63]], 200, rise, { loud: [0.34, 0.88], long: 0.99 })
  bass([['tuba', 0]], 200, rise, [[0, 1], [1, 1], [2, 1], [3, 1]], { loud: [0.4, 0.84], long: 0.8 })
  ripple('clarinet', 200, rise, 0.25, 65, { loud: [0.28, 0.62], long: 0.9 })
  ripple('flute', 200, rise, 0.25, 77, { loud: [0.24, 0.6], long: 0.9 })
  sing(['trumpet'], 204, 'F4:1 A4:1 C5:1 Eb5:1', { loud: [0.5, 0.9] })
  for (let c = 200; c < 208; c += 0.5) boom(c, 3 - (Math.floor(c * 2) % 4), 0.3 + (c - 200) * 0.06)
  roll(200, 208, 0.08, 0.8)
  wash(202, 208, 1.1)
}

// H, 208 to 232: the battery's turn. The band hits and gets out of the way; 214 to 216 is all drums.
{
  const hits: [count: number, length: number, name: string, top: string][] = [
    [208, 0.5, 'Bb', 'F5'], [209.5, 0.5, 'Bb', 'F5'], [211, 0.5, 'Ab', 'Eb5'], [212, 0.5, 'Eb', 'G5'], [213.5, 0.5, 'Bb', 'F5'],
    [216, 0.5, 'Bb', 'F5'], [217.5, 0.5, 'Bb', 'F5'], [219, 0.5, 'Db', 'Ab5'], [220, 0.5, 'Eb', 'G5'], [221.5, 0.5, 'F', 'A5'], [223, 0.5, 'F', 'A5'],
    [224, 1, 'Eb', 'Eb5'], [225, 1, 'F', 'F5'], [226, 1, 'Gb', 'Gb5'], [227, 1, 'Ab', 'Ab5'], [228, 1, 'Bb', 'Bb5'],
  ]
  for (const [count, length, name, top] of hits) {
    const c = chord(name)
    const high = midiOf(top)
    const note = (midi: number): Note[] => [{ count, length, midi }]
    const how: How = { loud: count === 228 ? 0.96 : 0.86, long: length === 1 ? 0.8 : 0.72 }
    const lead = high > 82 ? high - 12 : high
    play('trumpet', note(lead), how)
    play('trumpet', note(under(lead, c, 1)), how)
    play('mellophone', note(under(lead, c, 3)), how)
    play('trombone', note(under(lead, c, 4)), how)
    play('trombone', note(under(lead, c, 5)), how)
    play('tuba', note(midiOf(`${c.root}2`) > 46 ? midiOf(`${c.root}1`) : midiOf(`${c.root}2`)), how)
    play('sax', note(under(lead, c, 2)), how)
    play('flute', note(high), { ...how, loud: 0.6 })
    crash(count, count === 228 ? 1 : 0.5, count === 228 ? 0.9 : 0.25)
  }
  drums(208, { snare: 'XxxXxxXxXxxxXxXx', tenors: '3..3..2.1..1..0.', bass: 'U..32.U.U.21U.U.' }, 0.95)
  drums(212, { snare: 'XxxXxxXx', tenors: '3..2..1.', bass: 'U.21..U.' }, 0.95)
  drums(214, { snare: 'XxXxXXzX', tenors: '00112233', bass: '0123012U' }, 1.05)
  drums(216, { snare: 'XxxXxxXxXxxxXxXx', tenors: '3..3..2.1..1..0.', bass: 'U..32.U.U.21U.U.' }, 0.98)
  drums(220, { snare: 'XxxXxxXxXXxxXxxx', tenors: '3322110010203040', bass: 'U.21..U.0123U...' }, 1)
  drums(224, { snare: 'XzzzXzzzXzzzXzzz', tenors: '3210321032103210', bass: 'U.U.U.U.U.U.U.UU' }, 1)
  drums(228, { snare: 'X.....rrr.r.rrrr', bass: 'U...........0123' }, 0.92)
}

// I, 232 to 256: eight players, then twenty-four, then forty. The band gets bigger with the line.
{
  const [one, two, three] = ['D5:1.5 C5:.5 F5:2 C5:1.5 Bb4:.5 C5:2', 'Bb4:1.5 A4:.5 D5:2 G4:1 Bb4:1 C5:1 D5:1', 'F5:1.5 D5:.5 Bb5:2 G5:1.5 F5:.5 Eb5:1 D5:1'] as const
  sing(['trumpet'], 232, one, { loud: 0.7 })
  bass([['tuba', 0]], 232, bars('Bb F/A'), [[0, 1], [2, 1]], { loud: 0.5, long: 0.7 })
  harmonise('trumpet', [['trumpet', 1], ['mellophone', 2]], 240, two, bars('Gm Eb'), { loud: [0.74, 0.8] })
  bass([['tuba', 0], ['trombone', 0]], 240, bars('Gm Eb'), [[0, 1], [1, 0.5], [2, 1], [3, 1, true]], { loud: 0.64, long: 0.75 })
  pads([['trombone', 55], ['sax', 62]], 240, bars('Gm Eb'), { loud: 0.52 })
  harmonise('trumpet', [['trumpet', 1], ['mellophone', 2], ['trombone', 4]], 248, three, bars('Bb/D Eb'), { loud: [0.82, 0.88] })
  bass([['tuba', 0], ['trombone', 0]], 248, bars('Bb/D Eb'), [[0, 1], [1, 0.5], [1.5, 0.5], [2, 1], [3, 0.5, true], [3.5, 0.5]], { loud: 0.76, long: 0.75 })
  pads([['trombone', 58], ['sax', 65]], 248, bars('Bb/D Eb'), { loud: 0.62 })
  ripple('flute', 248, bars('Bb/D Eb'), 0.25, 77, { loud: 0.54, long: 0.9 })
  ripple('clarinet', 248, bars('Bb/D Eb'), 0.25, 65, { loud: 0.54, long: 0.9 })
  drums(232, { snare: 'x...x...x...x.x.', bass: '3...3...3...3...' }, 0.62, 2)
  crash(240, 0.6)
  drums(240, { snare: 'X.xxX.xxX.xxXxxx', tenors: '3..2..1.3..2..1.', bass: '3..23...1..23...' }, 0.74, 2)
  crash(248, 0.8)
  drums(248, { snare: 'XxxxXxgxXxxxXgxx', tenors: '3..2..1.0..1..2.', bass: '3..23...1..0U...', cymbals: '..c...c...c...c.' }, 0.86)
  drums(252, { snare: 'XxxxXxxxXzXzXzXz', tenors: '3322110032103210', bass: 'U..2U..1U.U.U.U.' }, 0.94)
  wash(251, 256, 1)
}

// J, 256 to 280: the motif stacked up the scale, and the whole line at the front of the field.
{
  const prog = bars('Eb F Gb Ab')
  harmonise('trumpet', [['trumpet', 1], ['mellophone', 2], ['trombone', 3]], 256, 'G4:1.5 F4:.5 Bb4:2 A4:1.5 G4:.5 C5:2 Bb4:1.5 Ab4:.5 Db5:2 C5:1.5 Bb4:.5 Eb5:1 F5:1', prog, { loud: [0.84, 0.98] })
  sing(['flute', 'clarinet'], 256, 'G5:1.5 F5:.5 Bb5:2 A5:1.5 G5:.5 C6:2 Bb5:1.5 Ab5:.5 Db6:2 C6:1.5 Bb5:.5 Eb6:1 F6:1', { loud: [0.58, 0.74] })
  pads([['trombone', 58], ['sax', 62], ['mellophone', 65]], 256, prog, { loud: [0.66, 0.84] })
  bass([['tuba', 0], ['trombone', 0]], 256, prog, [[0, 1], [1, 1], [2, 1], [3, 1]], { loud: [0.82, 0.96], long: 0.82 })
  for (const c of [256, 260, 264, 268]) crash(c, 0.85)
  drums(256, { snare: 'X.xxX.xxX.xxX.xx', tenors: '3..23..21..01..2', bass: 'U...U...U...U...' }, 0.92, 2)
  drums(264, { snare: 'XxxxXxxxXxxxXxxx', tenors: '3232212110100101', bass: 'U.3.U.3.U.3.U.3.' }, 0.95)
  drums(268, { snare: 'XxXxXxXxzzzzzzzz', tenors: '3322110033221100', bass: 'U.U.U.U.UUUUUUUU' }, 1)
  wash(266, 272, 1.3)

  crash(272, 1.35, 1.8)
  for (let d = 0; d < 4; d++) boom(272, d, 1)
  snare(272, 1)
  const landfall: [VoiceName, string][] = [['trumpet', 'Bb5'], ['trumpet', 'F5'], ['trumpet', 'D5'], ['mellophone', 'Bb4'], ['mellophone', 'F4'], ['trombone', 'D4'], ['trombone', 'Bb3'], ['trombone', 'F3'], ['trombone', 'Bb2'], ['tuba', 'Bb1'], ['tuba', 'Bb2'], ['sax', 'F4'], ['sax', 'D4'], ['flute', 'D6'], ['flute', 'F6'], ['clarinet', 'Bb5'], ['clarinet', 'F5']]
  for (const [voice, note] of landfall) sing([voice], 272, `${note}:4 ${note}:4`, { loud: [0.82, 1], long: 1 })
  roll(273, 280, 0.3, 0.95)
  for (let c = 276; c < 280; c += 0.25) boom(c, 3 - (Math.round(c * 4) % 4), 0.4 + (c - 276) * 0.12)
  wash(274, 280, 1.2)
  crash(280, 0.9, 0.5)
  for (let d = 0; d < 4; d++) boom(280, d, 0.9)
  snare(280, 1)
}

// ───────────────────────── The room, and the finished level

/** Eight echoes feeding each other: an open hall about two seconds long. */
function room(send: Float32Array): [Float32Array, Float32Array] {
  const sizes = [1553, 1867, 2203, 2531, 2963, 3319, 3761, 4177]
  const lines = sizes.map((n) => new Float32Array(n))
  const pos = sizes.map(() => 0)
  const low = sizes.map(() => 0)
  const keep = sizes.map((n) => 10 ** ((-3 * n) / RATE / 1.9))
  const outL = new Float32Array(LENGTH)
  const outR = new Float32Array(LENGTH)
  const pre = Math.round(0.022 * RATE)
  const now = new Float32Array(8)
  for (let i = 0; i < LENGTH; i++) {
    const x = i >= pre ? send[i - pre]! : 0
    let sum = 0
    for (let k = 0; k < 8; k++) {
      low[k]! += (lines[k]![pos[k]!]! - low[k]!) * 0.42
      now[k] = low[k]! * keep[k]!
      sum += now[k]!
    }
    for (let k = 0; k < 8; k++) {
      lines[k]![pos[k]!] = x + now[k]! - sum / 4
      if (++pos[k]! === sizes[k]) pos[k] = 0
    }
    outL[i] = now[0]! - now[2]! + now[4]! - now[6]!
    outR[i] = now[1]! - now[3]! + now[5]! - now[7]!
  }
  return [outL, outR]
}

const [wetL, wetR] = room(wet)
const left = new Float32Array(LENGTH)
const right = new Float32Array(LENGTH)
{
  // Rumble below the biggest drum only eats headroom; a little lift above 2.5 kHz keeps the edges clear.
  let lowL = 0
  let lowR = 0
  let midL = 0
  let midR = 0
  for (let i = 0; i < LENGTH; i++) {
    const l = dryL[i]! + wetL[i]! * 0.8
    const r = dryR[i]! + wetR[i]! * 0.8
    lowL += (l - lowL) * 0.0039
    lowR += (r - lowR) * 0.0039
    midL += (l - midL) * 0.28
    midR += (r - midR) * 0.28
    left[i] = l - lowL + 0.45 * (l - midL)
    right[i] = r - lowR + 0.45 * (r - midR)
  }
}

/** Evens out the loud half of the show by up to 6 dB, then keeps every peak under the ceiling by looking 4 ms ahead. */
function finish(gain: number, ceiling: number): void {
  const smooth = 1 - Math.exp(-1 / (0.18 * RATE))
  let power = 0
  for (let i = 0; i < LENGTH; i++) {
    power += ((left[i]! ** 2 + right[i]! ** 2) / 2 - power) * smooth
    const over = Math.max(0, 10 * Math.log10(power * gain * gain + 1e-12) + 14)
    const k = gain * 10 ** (-Math.min(5, over * 0.4) / 20)
    left[i]! *= k
    right[i]! *= k
  }
  const ahead = Math.round(0.004 * RATE)
  const need = new Float32Array(LENGTH + ahead).fill(1)
  for (let i = 0; i < LENGTH; i++) need[i] = Math.min(1, ceiling / Math.max(1e-9, Math.abs(left[i]!), Math.abs(right[i]!)))
  let hold = 1
  for (let i = 0; i < LENGTH; i++) {
    let low = 1
    for (let j = i; j <= i + ahead; j++) if (need[j]! < low) low = need[j]!
    hold = low < hold ? hold + (low - hold) * 0.06 : hold + (low - hold) * 0.0004
    left[i] = Math.max(-ceiling, Math.min(ceiling, left[i]! * hold))
    right[i] = Math.max(-ceiling, Math.min(ceiling, right[i]! * hold))
  }
  // The last echo fades to nothing instead of being cut.
  const tail = Math.round(1.2 * RATE)
  for (let i = 0; i < tail; i++) {
    left[LENGTH - 1 - i]! *= i / tail
    right[LENGTH - 1 - i]! *= i / tail
  }
}
finish(1.42, 0.84)

function wav(): Buffer {
  const out = Buffer.alloc(44 + LENGTH * 4)
  out.write('RIFF', 0)
  out.writeUInt32LE(36 + LENGTH * 4, 4)
  out.write('WAVEfmt ', 8)
  out.writeUInt32LE(16, 16)
  out.writeUInt16LE(1, 20)
  out.writeUInt16LE(2, 22)
  out.writeUInt32LE(RATE, 24)
  out.writeUInt32LE(RATE * 4, 28)
  out.writeUInt16LE(4, 32)
  out.writeUInt16LE(16, 34)
  out.write('data', 36)
  out.writeUInt32LE(LENGTH * 4, 40)
  for (let i = 0; i < LENGTH; i++) {
    out.writeInt16LE(Math.round(left[i]! * 32767), 44 + i * 4)
    out.writeInt16LE(Math.round(right[i]! * 32767), 46 + i * 4)
  }
  return out
}

const asked = process.argv[2]
if (asked) writeFileSync(asked, wav())
else {
  const folder = mkdtempSync(join(tmpdir(), 'beacon-'))
  const file = join(folder, 'beacon.wav')
  writeFileSync(file, wav())
  const target = new URL('../resources/sample/beacon.m4a', import.meta.url).pathname
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', file, '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', '-metadata', 'title=Beacon', '-metadata', 'artist=Coverdown', target])
  rmSync(folder, { recursive: true })
}
console.log(`Beacon: ${(LENGTH / RATE).toFixed(1)} s, count 280 at ${at(COUNTS).toFixed(3)} s`)
