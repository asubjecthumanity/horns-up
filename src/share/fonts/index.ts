import { APP_NAME } from '@core/brand'
import type { Face } from '../page'
import textUrl from './print-text.ttf?inline'
import boldUrl from './print-bold.ttf?inline'
import heavyUrl from './print-heavy.ttf?inline'

export const PRINT_FAMILY: Record<Face, string> = { text: `${APP_NAME} Print Text`, bold: `${APP_NAME} Print Bold`, heavy: `${APP_NAME} Print Heavy` }

export function fromBase64(base64: string): Uint8Array<ArrayBuffer> {
  const raw = atob(base64)
  const out = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

const bytesOf = (dataUrl: string): Uint8Array<ArrayBuffer> => fromBase64(dataUrl.slice(dataUrl.indexOf(',') + 1))

/** Carried inside the program rather than fetched, so printing never depends on where the app is installed. */
export const printFonts = (): Record<Face, Uint8Array<ArrayBuffer>> => ({ text: bytesOf(textUrl), bold: bytesOf(boldUrl), heavy: bytesOf(heavyUrl) })

let ready: Promise<void> | null = null
/** Makes the print fonts available to canvases in this window. */
export function loadPrintFonts(): Promise<void> {
  ready ??= Promise.all(
    Object.entries(printFonts()).map(async ([face, bytes]) => {
      const font = new FontFace(PRINT_FAMILY[face as Face], bytes)
      document.fonts.add(await font.load())
    }),
  ).then(() => undefined)
  return ready
}
