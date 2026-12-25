/**
 * The clock of "Beacon", the sample show's music. The drill and scripts/make-sample-music.mts both read it, so
 * the recording and the count track agree by construction.
 */
import type { Music } from '../types'

export const SAMPLE_AUDIO = 'media_beacon'

/** 144 for the opening, a ritardando through the hold after the hit, 96 for the ballad, then up to 160 for the close. */
export const beacon: Music = {
  title: 'Beacon',
  // show.ts fills this in; importing the name here would stop Node running the music script directly.
  composer: '',
  audioId: SAMPLE_AUDIO,
  audioName: 'beacon.m4a',
  // One anchor slides the tempo list so that count 0 falls just after the file opens.
  anchors: [{ count: 0, time: 0.25 }],
  tempo: [
    { count: 0, bpm: 144 },
    { count: 144, bpm: 144, ramp: true },
    { count: 152, bpm: 96 },
    { count: 200, bpm: 96, ramp: true },
    { count: 208, bpm: 160 },
  ],
  meters: [{ count: 0, beats: 4, unit: 4, measure: 1 }],
  marks: [
    { count: 16, label: 'A' },
    { count: 48, label: 'B' },
    { count: 80, label: 'C' },
    { count: 112, label: 'D' },
    { count: 128, label: 'E' },
    { count: 152, label: 'F' },
    { count: 176, label: 'G' },
    { count: 208, label: 'H' },
    { count: 232, label: 'I' },
    { count: 256, label: 'J' },
  ],
}
