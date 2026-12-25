/** The phone dot book: one HTML file with everything in it. See build.mjs for how the page itself is made. */
import extraFont from '../fonts/phone-latin-ext.woff2?inline'
import type { Sheet } from '../words'
import { packBook, type BookOptions } from './encode'
import page from './page.html?raw'

export type { BookOptions } from './encode'

export interface BookMusic {
  type: string
  data: Uint8Array
}

const escapeHtml = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

export function toBase64(bytes: Uint8Array): string {
  let raw = ''
  // In pieces: a whole song is more arguments than one call can take.
  for (let i = 0; i < bytes.length; i += 0x8000) raw += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(raw)
}

/** Letters like ł and ő live in a second font, carried only by shows that use them. */
const needsMoreLetters = (sheet: Sheet): boolean => /[\u0100-\u024f\u1e00-\u1eff]/.test([sheet.show.title, sheet.show.ensemble, ...sheet.people.map((p) => p.name)].join(''))

export function makeDotBook(sheet: Sheet, opts: Omit<BookOptions, 'music'>, music?: BookMusic): string {
  const holes: Record<string, string> = {
    title: escapeHtml(`${sheet.show.title || 'Dot book'}${sheet.show.ensemble ? `, ${sheet.show.ensemble}` : ''}`),
    moreFont: needsMoreLetters(sheet) ? `@font-face{font-family:'Atkinson Hyperlegible Next Variable';font-weight:200 800;font-display:swap;unicode-range:U+100-24F,U+1E00-1EFF;src:url(${extraFont})format('woff2')}` : '',
    book: toBase64(packBook(sheet, { ...opts, music: !!music })),
    musicType: music ? escapeHtml(music.type) : '',
    music: music ? toBase64(music.data) : '',
  }
  // One pass over the template, so text from the show is never searched for holes itself.
  return page.replace(/\{\{(\w+)\}\}/g, (whole, name: string) => holes[name] ?? whole)
}
