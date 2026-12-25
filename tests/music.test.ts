import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { newShow } from '@core/create'
import { parseMidi } from '@core/import/midi'
import { parseMusicXml, readXml } from '@core/import/musicxml'
import { withScore, type ScoreImport } from '@core/import/score'
import * as m from '@core/music'
import type { Music } from '@core/types'
import { doubleBeats, fft, halveBeats, trackBeats } from '@app/audio/beats'
import { buildPeaks, peakBetween } from '@app/audio/peaks'
import { Stretcher } from '@app/audio/stretch'
import { band, beatTimes, clicks, grade, RATE } from './synth'

const music = (patch: Partial<Music> = {}): Music => ({ ...newShow().music, ...patch })
const steady = music({ tempo: [{ count: 0, bpm: 120 }] })

// ───────────────────────── Counts and seconds

describe('counts and seconds', () => {
  const ramps = music({ tempo: [{ count: 0, bpm: 144 }, { count: 16, bpm: 144, ramp: true }, { count: 32, bpm: 80 }, { count: 40, bpm: 80, ramp: true }, { count: 41, bpm: 200 }, { count: 60, bpm: 120.5, ramp: true }] })
  const mapped = music({ anchors: [{ count: 0, time: 1.3 }, { count: 8, time: 5.3 }, { count: 24, time: 11.9 }, { count: 25, time: 12.5 }] })
  const pinned = music({ tempo: ramps.tempo, anchors: [{ count: 20, time: 31.7 }] })

  it('runs at an even tempo from second 0', () => {
    expect(m.countToTime(steady, 0)).toBe(0)
    expect(m.countToTime(steady, 8)).toBeCloseTo(4, 12)
    expect(m.countToTime(steady, -4)).toBeCloseTo(-2, 12)
    expect(m.timeToCount(steady, 4)).toBeCloseTo(8, 12)
  })

  it('comes back to the same count in every kind of map, before, inside and past the end', () => {
    for (const map of [steady, ramps, mapped, pinned]) {
      let worst = 0
      let last = -Infinity
      for (let c = -10; c <= 90; c += 0.0625) {
        const t = m.countToTime(map, c)
        expect(t).toBeGreaterThan(last)
        last = t
        worst = Math.max(worst, Math.abs(m.timeToCount(map, t) - c))
      }
      expect(worst).toBeLessThan(1e-9)
    }
  })

  it('slides tempo evenly by count: the closed form agrees with adding up tiny steps', () => {
    let t = m.countToTime(ramps, 16)
    const n = 200000
    for (let i = 0; i < n; i++) t += (60 / (144 + ((80 - 144) * (i + 0.5)) / n)) * (16 / n)
    expect(m.countToTime(ramps, 32)).toBeCloseTo(t, 8)
    expect(m.bpmAt(ramps, 24)).toBeCloseTo(112, 10)
    expect(m.bpmAt(ramps, 32)).toBe(80)
    expect(m.bpmAt(ramps, 1000)).toBe(120.5)
  })

  it('is unbothered by a ramp between equal tempos', () => {
    const flat = music({ tempo: [{ count: 0, bpm: 120, ramp: true }, { count: 8, bpm: 120 + 1e-10 }] })
    expect(m.countToTime(flat, 8)).toBeCloseTo(4, 9)
  })

  it('follows anchors and carries on past them at the nearest tempo', () => {
    expect(m.countToTime(mapped, 0)).toBe(1.3)
    expect(m.countToTime(mapped, 4)).toBeCloseTo(3.3, 12)
    expect(m.countToTime(mapped, -2)).toBeCloseTo(0.3, 12)
    expect(m.countToTime(mapped, 27)).toBeCloseTo(13.7, 12)
    expect(m.bpmAt(mapped, 4)).toBeCloseTo(120, 10)
    expect(m.bpmAt(mapped, 99)).toBeCloseTo(100, 10)
  })

  it('uses one anchor to slide the tempo list along the recording', () => {
    expect(m.countToTime(pinned, 20)).toBeCloseTo(31.7, 12)
    expect(m.countToTime(pinned, 40) - m.countToTime(pinned, 3)).toBeCloseTo(m.countToTime(ramps, 40) - m.countToTime(ramps, 3), 10)
  })

  it('never lets a bad anchor stop the clock', () => {
    const odd = music({ anchors: [{ count: 0, time: 0 }, { count: 4, time: 2 }, { count: 5, time: 2 }, { count: 6, time: 1 }, { count: 8, time: 4 }] })
    expect(m.countToTime(odd, 6)).toBeCloseTo(3, 12)
  })

  it('stays fast enough to ask on every frame', () => {
    const long = m.applyBeats(steady, Array.from({ length: 1500 }, (_, i) => i * 0.4 + Math.sin(i / 3) * 0.05), 0)
    const start = performance.now()
    for (let i = 0; i < 200000; i++) m.countToTime(long, m.timeToCount(long, i * 0.003))
    expect(performance.now() - start).toBeLessThan(1000)
  })
})

// ───────────────────────── Measures

describe('measures', () => {
  it('counts the marching pulse', () => {
    const counts = (beats: number, unit: number): number => m.countsPerMeasure({ beats, unit })
    expect([counts(4, 4), counts(3, 4), counts(2, 2), counts(3, 2)]).toEqual([4, 3, 2, 3])
    expect([counts(3, 8), counts(6, 8), counts(9, 8), counts(12, 8)]).toEqual([1, 2, 3, 4])
    expect([counts(5, 8), counts(7, 8), counts(8, 8), counts(11, 8), counts(1, 8)]).toEqual([2, 3, 4, 5, 1])
    expect(m.pulsesOf(7, 8)).toEqual([2, 2, 3])
    expect(m.pulsesOf(5, 8)).toEqual([2, 3])
  })

  const mixed = music({
    meters: [
      { count: 0, beats: 4, unit: 4, measure: 1 },
      { count: 16, beats: 6, unit: 8, measure: 5 },
      { count: 20, beats: 7, unit: 8, measure: 7 },
      { count: 23, beats: 3, unit: 4, measure: 8 },
    ],
  })
  it('knows the measure and beat across metre changes', () => {
    expect(m.measureAt(mixed, 0)).toEqual({ measure: 1, beat: 1, isDownbeat: true, beatsInMeasure: 4 })
    expect(m.measureAt(mixed, 15.99)).toMatchObject({ measure: 4, beat: 4 })
    expect(m.measureAt(mixed, 15.9999999999)).toMatchObject({ measure: 5, beat: 1 })
    expect(m.measureAt(mixed, 19)).toEqual({ measure: 6, beat: 2, isDownbeat: false, beatsInMeasure: 2 })
    expect(m.measureAt(mixed, 22)).toEqual({ measure: 7, beat: 3, isDownbeat: false, beatsInMeasure: 3 })
    expect(m.measureAt(mixed, 29)).toEqual({ measure: 10, beat: 1, isDownbeat: true, beatsInMeasure: 3 })
    expect(m.measureAt(mixed, -1)).toMatchObject({ measure: 0, beat: 4 })
    expect(m.countOfMeasure(mixed, 6)).toBe(18)
    expect(m.countOfMeasure(mixed, 9)).toBe(26)
    expect(m.countOfMeasure(mixed, 0)).toBeNull()
  })
  it('draws every barline once', () => {
    expect(m.measureLines(mixed, 26).map((l) => l.count)).toEqual([0, 4, 8, 12, 16, 18, 20, 23, 26])
    expect(m.measureLines(mixed, 26).filter((l) => l.newMeter).map((l) => `${l.measure}: ${l.beats}/${l.unit}`)).toEqual(['1: 4/4', '5: 6/8', '7: 7/8', '8: 3/4'])
  })
  it('numbers a pickup as the end of a measure', () => {
    const pickup = music({ meters: [{ count: 0, beats: 1, unit: 4, measure: 0 }, { count: 1, beats: 4, unit: 4, measure: 1 }] })
    expect(m.measureAt(pickup, 0)).toEqual({ measure: 0, beat: 4, isDownbeat: false, beatsInMeasure: 4 })
    expect(m.measureAt(pickup, 1)).toMatchObject({ measure: 1, beat: 1, isDownbeat: true })
  })
})

// ───────────────────────── Edits

describe('music edits', () => {
  it('never touches the music it is given', () => {
    const frozen = music({ marks: [{ count: 4, label: 'A' }] })
    for (const list of [frozen, frozen.tempo, frozen.meters, frozen.marks, frozen.anchors, frozen.tempo[0], frozen.meters[0]]) Object.freeze(list)
    m.setTempo(frozen, 100)
    m.addTempoChange(frozen, 8, 100, true)
    m.setMeterAt(frozen, 8, 3, 4)
    m.addMark(frozen, 0, 'B')
    m.removeMark(frozen, 4)
    m.applyBeats(frozen, [1, 2, 3], 0)
    m.shiftAudio(frozen, 1)
  })
  it('changes the tempo in force and adds new ones', () => {
    let x = m.addTempoChange(steady, 16, 160)
    x = m.addTempoChange(x, 8, 100, true)
    expect(x.tempo).toEqual([{ count: 0, bpm: 120 }, { count: 8, bpm: 100, ramp: true }, { count: 16, bpm: 160 }])
    x = m.setTempo(x, 90, 12)
    expect(x.tempo[1]).toEqual({ count: 8, bpm: 90, ramp: true })
    expect(m.setTempo(x, 9999).tempo[0]!.bpm).toBe(400)
    expect(m.setTempo(x, NaN)).toBe(x)
    expect(m.removeTempoChange(x, 8).tempo).toHaveLength(2)
    expect(m.removeTempoChange(x, 0)).toBe(x)
  })
  it('renumbers later measures when the metre changes', () => {
    let x = m.setMeterAt(steady, 16, 3, 4)
    x = m.setMeterAt(x, 28, 4, 4)
    expect(x.meters.map((e) => [e.count, e.beats, e.measure])).toEqual([[0, 4, 1], [16, 3, 5], [28, 4, 9]])
    x = m.setMeterAt(x, 0, 2, 4)
    expect(x.meters.map((e) => [e.count, e.beats, e.measure])).toEqual([[0, 2, 1], [16, 3, 9], [28, 4, 13]])
    x = m.setMeterAt(x, 16, 2, 4)
    expect(x.meters.map((e) => [e.count, e.beats, e.measure])).toEqual([[0, 2, 1], [28, 4, 15]])
  })
  it('keeps the printed numbers of a written-out repeat', () => {
    const repeated = music({ meters: [{ count: 0, beats: 4, unit: 4, measure: 1 }, { count: 16, beats: 4, unit: 4, measure: 1 }] })
    const x = m.setMeterAt(repeated, 8, 2, 4)
    expect(x.meters.map((e) => [e.count, e.measure])).toEqual([[0, 1], [8, 3], [16, 3]])
    expect(m.measureAt(repeated, 16).measure).toBe(1)
  })
  it('adds, replaces and removes marks in order', () => {
    let x = m.addMark(m.addMark(steady, 32, 'B'), 8, 'A')
    x = m.addMark(x, 32, 'Drum break')
    expect(x.marks).toEqual([{ count: 8, label: 'A' }, { count: 32, label: 'Drum break' }])
    expect(m.removeMark(x, 8).marks).toEqual([{ count: 32, label: 'Drum break' }])
  })
  it('keeps only the anchors a straight line cannot predict', () => {
    const beats = Array.from({ length: 64 }, (_, i) => 1.3 + i * 0.5 + (i % 2 ? 0.004 : -0.004))
    expect(m.applyBeats(steady, beats, 0).anchors).toHaveLength(2)
    const faster = [...beats, ...Array.from({ length: 64 }, (_, i) => 1.3 + 63 * 0.5 + (i + 1) * 0.4)]
    const x = m.applyBeats(steady, faster, 4)
    expect(x.anchors.length).toBeLessThanOrEqual(4)
    for (const [i, t] of faster.entries()) expect(Math.abs(m.countToTime(x, 4 + i) - t)).toBeLessThanOrEqual(0.0101)
  })
  it('replaces a retapped stretch and leaves the rest', () => {
    let x = m.applyBeats(steady, Array.from({ length: 33 }, (_, i) => i * 0.5), 0)
    x = m.applyBeats(x, [4.2, 4.6, 5.3], 8)
    expect(x.anchors).toEqual([{ count: 0, time: 0 }, { count: 8, time: 4.2 }, { count: 9, time: 4.6 }, { count: 10, time: 5.3 }, { count: 32, time: 16 }])
    expect(m.applyBeats(x, [15], 30).anchors.at(-2)).toEqual({ count: 30, time: 15 })
  })
  it('slides and forgets the recording', () => {
    expect(m.countToTime(m.shiftAudio(steady, 1.3), 0)).toBeCloseTo(1.3, 12)
    const x = m.shiftAudio(m.applyBeats(steady, [1, 2, 3.5], 0), -0.25)
    expect(m.countToTime(x, 2)).toBeCloseTo(3.25, 12)
    expect(m.countToTime(m.clearAudioMap(x), 2)).toBeCloseTo(1, 12)
  })
})

// ───────────────────────── MusicXML

const note = (duration: number, extra = ''): string => `<note>${extra}<pitch><step>C</step><octave>4</octave></pitch><duration>${duration}</duration><type>quarter</type></note>`
const measure = (number: string, body: string, attrs = ''): string => `<measure number="${number}" ${attrs}>${body}</measure>`
const time = (beats: string, unit: number): string => `<attributes><time><beats>${beats}</beats><beat-type>${unit}</beat-type></time></attributes>`
const metronome = (unit: string, dots: number, bpm: string, sound = ''): string =>
  `<direction><direction-type><metronome><beat-unit>${unit}</beat-unit>${'<beat-unit-dot/>'.repeat(dots)}<per-minute>${bpm}</per-minute></metronome></direction-type>${sound}</direction>`
const words = (text: string, sound = ''): string => `<direction><direction-type><words>${text}</words></direction-type>${sound}</direction>`
const rehearsal = (label: string): string => `<direction><direction-type><rehearsal>${label}</rehearsal></direction-type></direction>`
const score = (measures: string, head = ''): string =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">\n<score-partwise version="4.0">${head}<part-list><score-part id="P1"><part-name>Flute</part-name></score-part></part-list><part id="P1">${measures}</part></score-partwise>`
const full = note(8) + note(8)
const clock = (s: ScoreImport): Music => withScore(music(), s)

describe('MusicXML', () => {
  const march = score(
    [
      measure('0', `<attributes><divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>${words('Allegro (♩ = 144)')}${note(4)}`, 'implicit="yes"'),
      measure('1', `<barline location="left"><repeat direction="forward"/></barline>${rehearsal('A')}${full}`),
      measure('2', full),
      measure('3', `<barline location="left"><ending number="1" type="start"/></barline>${full}<barline location="right"><ending number="1" type="stop"/><repeat direction="backward"/></barline>`),
      measure('4', `<barline location="left"><ending number="2" type="start"/></barline>${full}<barline location="right"><ending number="2" type="stop"/></barline>`),
      measure('5', `${time('6', 8)}${rehearsal('B &amp; C')}${metronome('quarter', 1, 'c. 120')}${note(6)}${note(6)}`),
      measure('6', note(12)),
      measure('7', `${time('2', 2)}${metronome('half', 0, '96')}${note(16)}`),
    ].join(''),
    '<work><work-title>Two\n  Step</work-title></work><identification><creator type="arranger">X</creator><creator type="composer">A. Writer</creator></identification>',
  )
  const s = parseMusicXml(march)

  it('reads pickup, repeat with endings, 6/8, cut time and tempo text', () => {
    expect(s).toMatchObject({ title: 'Two Step', composer: 'A. Writer', warnings: [] })
    // Pickup 1, then 1 2 3 1 2 4 (24 counts), two measures of 6/8 (4) and one of cut time (2).
    expect(s.totalCounts).toBe(31)
    expect(s.meters).toEqual([
      { count: 0, beats: 1, unit: 4, measure: 0 },
      { count: 1, beats: 4, unit: 4, measure: 1 },
      { count: 13, beats: 4, unit: 4, measure: 1 },
      { count: 21, beats: 4, unit: 4, measure: 4 },
      { count: 25, beats: 6, unit: 8, measure: 5 },
      { count: 29, beats: 2, unit: 2, measure: 7 },
    ])
    expect(s.tempo).toEqual([{ count: 0, bpm: 144 }, { count: 25, bpm: 120 }, { count: 29, bpm: 96 }])
    expect(s.marks).toEqual([{ count: 1, label: 'A' }, { count: 13, label: 'A (2nd time)' }, { count: 25, label: 'B & C' }])
    expect(m.countToTime(clock(s), 31)).toBeCloseTo((25 * 60) / 144 + 4 * 0.5 + (2 * 60) / 96, 9)
    expect(m.measureLines(clock(s), 30).map((l) => l.measure)).toEqual([0, 1, 2, 3, 1, 2, 4, 5, 6, 7])
  })

  it('reads the compressed kind and other encodings', () => {
    const mxl = zipSync({
      'META-INF/container.xml': strToU8('<container><rootfiles><rootfile full-path="scores/two.xml"/></rootfiles></container>'),
      'scores/two.xml': strToU8(march),
    })
    expect(parseMusicXml(mxl)).toEqual(s)
    const utf16 = new Uint8Array([0xff, 0xfe, ...new Uint8Array(Uint16Array.from([...march], (c) => c.charCodeAt(0)).buffer)])
    expect(parseMusicXml(utf16)).toEqual(s)
  })

  it('says plainly what is wrong with a file', () => {
    expect(() => parseMusicXml('<html></html>')).toThrow(/not a MusicXML score/)
    expect(() => parseMusicXml(new Uint8Array([0x50, 0x4b, 3, 4, 0, 0]))).toThrow(/damaged/)
  })

  it('keeps time in 7/8 and 5/8 with one long count to the measure', () => {
    const x = parseMusicXml(score(
      measure('1', `<attributes><divisions>2</divisions></attributes>${time('7', 8)}${metronome('quarter', 0, '160')}${note(7)}`) +
      measure('2', note(7)) + measure('3', time('3+2+2', 8) + note(7)) + measure('4', time('5', 8) + note(5)) + measure('5', time('4', 4) + note(8)),
    ))
    expect(x.totalCounts).toBe(3 * 3 + 2 + 4)
    const map = clock(x)
    expect([0, 3, 6, 9, 11, 15].map((c) => m.countToTime(map, c) * (160 / 60))).toEqual([0, 3.5, 7, 10.5, 13, 17].map((q) => expect.closeTo(q, 9)))
    expect(m.countToTime(map, 7) - m.countToTime(map, 6)).toBeCloseTo((1.5 * 60) / 160, 9)
    expect(m.countToTime(map, 3) - m.countToTime(map, 2)).toBeCloseTo((1.5 * 60) / 160, 9)
  })

  it('pads a pickup so the first full measure starts on a count', () => {
    const x = parseMusicXml(score(
      measure('0', `<attributes><divisions>2</divisions></attributes>${time('4', 4)}<sound tempo="120"/>${note(3)}`, 'implicit="yes"') + measure('1', note(8)) + measure('2', note(8)),
    ))
    expect(x.meters.map((e) => [e.count, e.measure])).toEqual([[0, 0], [2, 1]])
    expect(m.countToTime(clock(x), 2)).toBeCloseTo(1, 9)
  })

  it('joins a measure split by a repeat, and a returning pickup', () => {
    const x = parseMusicXml(score(
      measure('0', `<attributes><divisions>1</divisions></attributes>${time('4', 4)}${metronome('quarter', 0, '120')}${note(1)}`, 'implicit="yes"') +
      measure('1', note(4)) + measure('2', `${note(3)}<barline location="right"><repeat direction="backward"/></barline>`) + measure('3', note(4)),
    ))
    // 0 | 1 | 2 with the pickup inside | 1 | 2 (three beats) | 3
    expect(x.totalCounts).toBe(1 + 4 + 4 + 4 + 3 + 4)
    expect(m.measureLines(clock(x), 19).map((l) => [l.count, l.measure, l.beats])).toEqual([[0, 0, 1], [1, 1, 4], [5, 2, 4], [9, 1, 4], [13, 2, 3], [16, 3, 4]])
  })

  it('follows D.S. al Coda, and Fine', () => {
    const plain = (n: number, extra = '', after = ''): string => measure(String(n), extra + note(4) + after)
    const setup = `<attributes><divisions>1</divisions></attributes>${time('4', 4)}${metronome('quarter', 0, '120')}`
    const coda = parseMusicXml(score(
      plain(1, setup) + plain(2, '<direction><direction-type><segno/></direction-type></direction>') +
      plain(3, '', '<direction><direction-type><words>To Coda</words></direction-type></direction>') +
      plain(4, '', words('D.S. al Coda', '<sound dalsegno="segno"/>')) + plain(5, '<direction><direction-type><coda/></direction-type></direction>'),
    ))
    const played = (x: ScoreImport): number[] => m.measureLines(clock(x), x.totalCounts - 1).map((l) => l.measure)
    expect(played(coda)).toEqual([1, 2, 3, 4, 2, 3, 5])
    const fine = parseMusicXml(score(plain(1, setup) + plain(2, '', words('Fine')) + plain(3, '', words('D.C. al Fine'))))
    expect(played(fine)).toEqual([1, 2, 3, 1, 2])
    const lost = parseMusicXml(score(plain(1, setup) + plain(2, '', words('D.S.'))))
    expect(played(lost)).toEqual([1, 2])
    expect(lost.warnings[0]).toMatch(/no segno/)
  })

  it('plays three endings and repeats without brackets', () => {
    const bar = (n: number, left = '', right = ''): string => measure(String(n), `${n === 1 ? `<attributes><divisions>1</divisions></attributes>${time('4', 4)}<sound tempo="120"/>` : ''}<barline location="left">${left}</barline>${note(4)}<barline location="right">${right}</barline>`)
    const start = (n: string): string => `<ending number="${n}" type="start"/>`
    const stop = (n: string, back = true): string => `<ending number="${n}" type="${back ? 'stop' : 'discontinue'}"/>${back ? '<repeat direction="backward"/>' : ''}`
    const played = (x: ScoreImport): number[] => m.measureLines(clock(x), x.totalCounts - 1).map((l) => l.measure)
    expect(played(parseMusicXml(score(bar(1) + bar(2, start('1, 2'), stop('1, 2')) + bar(3, start('3'), stop('3', false)) + bar(4))))).toEqual([1, 2, 1, 2, 1, 3, 4])
    expect(played(parseMusicXml(score(bar(1) + bar(2, start('1'), stop('1')) + bar(3) + bar(4, '', '<repeat direction="backward"/>') + bar(5))))).toEqual([1, 2, 1, 3, 4, 3, 4, 5])
    expect(played(parseMusicXml(score(bar(1) + bar(2, '<repeat direction="forward"/>', '<repeat direction="backward" times="3"/>') + bar(3))))).toEqual([1, 2, 2, 2, 3])
  })

  it('turns an accel. into a slide when the next tempo says where it goes', () => {
    const bars = (goal: string): string =>
      measure('1', `<attributes><divisions>1</divisions></attributes>${time('4', 4)}${metronome('quarter', 0, '120')}${note(4)}`) + measure('2', words('accel.') + note(4)) + measure('3', note(4)) + measure('4', goal + note(4))
    expect(parseMusicXml(score(bars(metronome('quarter', 0, '160')))).tempo).toEqual([{ count: 0, bpm: 120 }, { count: 4, bpm: 120, ramp: true }, { count: 12, bpm: 160 }])
    const open = parseMusicXml(score(bars('')))
    expect(open.tempo).toEqual([{ count: 0, bpm: 120 }])
    expect(open.warnings[0]).toMatch(/accel.*measure 2/)
  })

  it('takes measure length from the fullest part and reads metric changes', () => {
    const two = score(
      measure('1', `<attributes><divisions>2</divisions></attributes>${time('4', 4)}${metronome('quarter', 0, '120')}${note(8)}<backup><duration>8</duration></backup>${note(4)}`) +
      measure('2', `${time('6', 8)}<direction><direction-type><metronome><beat-unit>quarter</beat-unit><beat-unit>quarter</beat-unit><beat-unit-dot/></metronome></direction-type></direction>${note(6)}`),
    ).replace('</part>', `</part><part id="P2">${measure('1', `<attributes><divisions>3</divisions></attributes>${note(2)}`)}${measure('2', '')}</part>`)
    const x = parseMusicXml(two)
    expect(x.totalCounts).toBe(6)
    expect(x.tempo).toEqual([{ count: 0, bpm: 120 }])
    expect(x.warnings).toEqual([])
  })

  it('reads untidy XML', () => {
    const doc = readXml(`<a x='1>2' y="&#65;&amp;"><!-- <b> --><b/><![CDATA[<raw>]]></c><skip><b/></skip><ns:d>é</ns:d></a>`, new Set(['skip']))
    expect(doc.children[0]).toEqual({ name: 'a', attrs: { x: '1>2', y: 'A&' }, text: '<raw>', children: [{ name: 'b', attrs: {}, children: [], text: '' }, { name: 'd', attrs: {}, children: [], text: 'é' }] })
  })
})

// ───────────────────────── MIDI

const chunk = (type: string, body: number[]): number[] => [...strToU8(type), ...[24, 16, 8, 0].map((s) => (body.length >> s) & 255), ...body]
const midi = (format: number, ppq: number, ...tracks: number[][]): Uint8Array =>
  new Uint8Array([...chunk('MThd', [0, format, 0, tracks.length, ppq >> 8, ppq & 255]), ...tracks.flatMap((t) => chunk('MTrk', [...t, 0, 0xff, 0x2f, 0]))])
const vlq = (n: number): number[] => (n < 128 ? [n] : [...vlq(n >> 7).map((b) => b | 128), n & 127])
const meta = (delta: number, type: number, body: number[]): number[] => [...vlq(delta), 0xff, type, body.length, ...body]
const tempoEvent = (delta: number, bpm: number): number[] => {
  const us = Math.round(6e7 / bpm)
  return meta(delta, 0x51, [us >> 16, (us >> 8) & 255, us & 255])
}

describe('MIDI', () => {
  const conductor = [
    ...meta(0, 0x03, [...strToU8('Halftime')]), ...meta(0, 0x58, [1, 2, 24, 8]), ...tempoEvent(0, 144),
    ...meta(480, 0x58, [4, 2, 24, 8]), ...meta(0, 0x06, [...strToU8('A')]),
    ...meta(1920 * 2, 0x58, [6, 3, 36, 8]), ...tempoEvent(0, 180), ...meta(0, 0x06, [...strToU8('B')]),
  ]
  // Running status: the second and third messages leave out the 0x90.
  const notes = [0, 0x90, 60, 100, ...vlq(480), 60, 0, 0, 62, 100, ...vlq(1920 * 2 + 1440 * 2 - 10), 0x80, 62, 0]

  it('reads tempo, pickup, compound metre, markers and length', () => {
    const s = parseMidi(midi(1, 480, conductor, notes))
    expect(s.title).toBe('Halftime')
    expect(s.meters).toEqual([{ count: 0, beats: 1, unit: 4, measure: 0 }, { count: 1, beats: 4, unit: 4, measure: 1 }, { count: 9, beats: 6, unit: 8, measure: 3 }])
    expect(s.tempo).toEqual([{ count: 0, bpm: 144 }, { count: 9, bpm: 120 }])
    expect(s.marks).toEqual([{ count: 1, label: 'A' }, { count: 9, label: 'B' }])
    expect(s.totalCounts).toBe(13)
    expect(s.warnings).toEqual([expect.stringMatching(/pickup/)])
  })
  it('reads a single-track file and one with nothing but notes', () => {
    expect(parseMidi(midi(0, 480, [...tempoEvent(0, 96), ...notes])).tempo).toEqual([{ count: 0, bpm: 96 }])
    const bare = parseMidi(midi(0, 96, [0, 0x90, 60, 1, ...vlq(96 * 5), 0x80, 60, 0]))
    expect(bare).toMatchObject({ totalCounts: 8, tempo: [{ count: 0, bpm: 120 }] })
    expect(bare.warnings).toHaveLength(2)
  })
  it('reads an exported tempo map without notes', () => {
    const s = parseMidi(midi(0, 480, [...tempoEvent(0, 120), ...tempoEvent(1920, 130), ...meta(1920, 0x06, [65])]))
    expect(s.totalCounts).toBe(8)
    expect(s.tempo).toEqual([{ count: 0, bpm: 120 }, { count: 4, bpm: 130 }])
  })
  it('says plainly what is wrong with a file', () => {
    expect(() => parseMidi(strToU8('hello there, not midi'))).toThrow(/not a MIDI file/)
    expect(() => parseMidi(midi(1, 480, conductor).subarray(0, 40))).toThrow(/damaged/)
  })
})

// ───────────────────────── Beats in a recording

describe('beat tracking', { timeout: 30000 }, () => {
  const minute = (bpm: number): number[] => beatTimes(1.3, [bpm, Math.round(bpm * 0.8)])

  it('has a correct Fourier transform', () => {
    const x = Array.from({ length: 16 }, (_, i) => Math.sin(i * 1.7) + (i % 3))
    const re = Float64Array.from(x)
    const im = new Float64Array(16)
    fft(re, im)
    for (let k = 0; k < 16; k++) {
      expect(re[k]).toBeCloseTo(x.reduce((a, v, i) => a + v * Math.cos((2 * Math.PI * k * i) / 16), 0), 9)
      expect(im[k]).toBeCloseTo(x.reduce((a, v, i) => a - v * Math.sin((2 * Math.PI * k * i) / 16), 0), 9)
    }
  })

  it.each([72, 96, 120, 144, 168, 184])('finds every click at %i after a silent start', (bpm) => {
    const real = minute(bpm)
    const found = trackBeats(clicks(real), RATE)
    const g = grade(found.beats, real)
    expect(g).toMatchObject({ hit: 1, extra: 0 })
    expect(g.p95).toBeLessThan(3)
    expect(found.bpm).toBeCloseTo(bpm, 0)
  })

  it.each([96, 120, 144, 168, 184])('follows a noisy band at %i', (bpm) => {
    const real = minute(bpm)
    const g = grade(trackBeats(band(real, { sloppy: 0.015, crowd: 0.05 }), RATE).beats, real)
    expect(g.hit).toBeGreaterThan(0.97)
    expect(g.extra).toBeLessThan(0.02)
    expect(g.median).toBeLessThan(10)
    expect(g.p95).toBeLessThan(25)
  })

  it('may count slow music in double time, and offers both ways out', () => {
    const real = minute(72)
    const audio = band(real)
    const hinted = grade(trackBeats(audio, RATE, { bpm: 75 }).beats, real)
    const ranged = grade(trackBeats(audio, RATE, { min: 60, max: 100 }).beats, real)
    const fixed = grade(halveBeats(trackBeats(audio, RATE, { bpm: 144 }).beats), real)
    for (const g of [hinted, ranged, fixed]) {
      expect(g.hit).toBeGreaterThan(0.97)
      expect(g.extra).toBeLessThan(0.02)
    }
    expect(doubleBeats([1, 2, 4])).toEqual([1, 1.5, 2, 3, 4])
    expect(halveBeats([1, 2, 3, 4], 1)).toEqual([2, 4])
  })

  it('keeps up when the tempo jumps or slides', () => {
    const jump = beatTimes(1.3, [120, 60], [160, 80])
    const slide = beatTimes(1.3, ...Array.from({ length: 120 }, (_, i): [number, number] => [100 + i * 0.6, 1]))
    expect(grade(trackBeats(clicks(jump), RATE).beats, jump)).toMatchObject({ hit: 1, extra: 0 })
    for (const real of [jump, slide]) {
      const g = grade(trackBeats(band(real), RATE).beats, real)
      expect(g.hit).toBeGreaterThan(0.97)
      expect(g.extra).toBeLessThan(0.03)
    }
  })

  it('leads to a count map that matches the recording', () => {
    const real = beatTimes(1.3, [132, 48], [152, 64])
    const map = m.applyBeats(steady, trackBeats(band(real), RATE).beats, 0)
    expect(map.anchors.length).toBeLessThan(20)
    for (const [count, time] of real.entries()) expect(Math.abs(m.countToTime(map, count) - time)).toBeLessThan(0.035)
  })

  it('finds nothing in silence', () => {
    expect(trackBeats(new Float32Array(RATE * 5), RATE).beats).toEqual([])
    expect(trackBeats(new Float32Array(0), RATE).beats).toEqual([])
  })
})

// ───────────────────────── Drawing and slowing a recording

const recording = (...channels: Float32Array[]) => ({ sampleRate: RATE, length: channels[0]!.length, numberOfChannels: channels.length, getChannelData: (c: number) => channels[c] as Float32Array<ArrayBuffer> })

describe('waveform', () => {
  it('shows the true extremes at any zoom', () => {
    const left = Float32Array.from({ length: RATE * 20 }, (_, i) => 0.2 * Math.sin(i / 9))
    const right = left.slice()
    right[RATE * 7 + 11] = 0.9
    left[RATE * 13] = -0.8
    const peaks = buildPeaks(recording(left, right))
    expect(peaks.levels.length).toBeGreaterThan(2)
    expect(peakBetween(peaks, 0, 20)).toEqual([Math.fround(-0.8), Math.fround(0.9)])
    expect(peakBetween(peaks, 6.99, 7.01)[1]).toBeCloseTo(0.9)
    expect(peakBetween(peaks, 8, 12)[1]).toBeCloseTo(0.2, 3)
    expect(peakBetween(peaks, 25, 26)).toEqual([0, 0])
  })
})

describe('slow playback', () => {
  const rates = [0.5, 0.75, 0.9, 1.25]
  it.each(rates)('keeps pitch and smoothness at %f speed', (rate) => {
    const tone = Float32Array.from({ length: RATE * 6 }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 440 * i) / RATE))
    const out = new Stretcher([tone], RATE, rate, 777).next(RATE * 3)[0]!
    let turns = 0
    let step = 0
    for (let i = 1; i < out.length; i++) {
      if (out[i - 1]! < 0 && out[i]! >= 0) turns++
      step = Math.max(step, Math.abs(out[i]! - out[i - 1]!))
    }
    expect(turns / 3).toBeCloseTo(440, -0.5)
    expect(step).toBeLessThan(0.5 * ((2 * Math.PI * 440) / RATE) * 1.05)
  })
  it.each(rates)('puts every beat within 20 ms at %f speed', (rate) => {
    const real = beatTimes(0.4, [144, 40])
    const out = new Stretcher([clicks(real)], RATE, rate, 0).next(Math.floor((17 / rate) * RATE))[0]!
    for (const t of real.map((b) => b / rate)) {
      const around = Array.from(out.subarray(Math.round((t - 0.05) * RATE), Math.round((t + 0.05) * RATE)), Math.abs)
      expect(Math.abs(around.indexOf(Math.max(...around)) / RATE - 0.05)).toBeLessThan(0.02)
    }
  })
})
