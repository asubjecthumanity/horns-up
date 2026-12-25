/** What sort of file somebody handed over, and what to do instead when it cannot be read. */
import { FILE_EXT } from '../brand'

export interface Advice { title: string; text: string; steps?: string[] }

/** `content` files are told apart by looking inside them. */
export type FileKind = { read: 'pdf' | 'openmarch' | 'text' } | { read: null; advice: Advice }

export const PYWARE_STEPS = [
  'Open the show in Pyware and choose File, then Print Coordinates.',
  'Pick the performer’s coordinate sheet, for everyone and every set.',
  'Save it as a PDF. In 3DX the button is Create Print File.',
]
export const ENVISION_STEPS = [
  'Open the show in EnVision and print the coordinate sheets for all performers.',
  'In the print window, choose Save as PDF instead of a printer.',
]
const LAST = 'Bring that PDF in here.'

const NOT_READ: [RegExp, Advice][] = [
  [/^(3dj|3dz|3da|3dx|drl)$/, {
    title: 'Pyware’s own files are locked',
    text: 'Only Pyware can read the positions inside them. Print the coordinate sheets to a PDF and bring those in.',
    steps: [...PYWARE_STEPS, LAST],
  }],
  [/^env$/, {
    title: 'EnVision’s own files cannot be read',
    text: 'Print the coordinate sheets to a PDF and bring those in.',
    steps: [...ENVISION_STEPS, LAST],
  }],
  [/^dots$/, {
    title: 'This is an OpenMarch working file',
    text: 'In OpenMarch, export the show as an .om file. Then bring that in.',
  }],
  [/^(xlsx?|xlsm|numbers|ods)$/, {
    title: 'Save the spreadsheet as CSV first',
    text: 'In your spreadsheet program, choose Save as or Export and pick CSV. You can also copy the cells and paste them here.',
  }],
  [/^(mid|midi|musicxml|mxl|xml|mp3|wav|m4a|aac|flac|ogg|aif|aiff)$/, {
    title: 'This is music, not drill',
    text: 'Open or start a show first. Then add music from the Music panel.',
  }],
  [new RegExp(`^${FILE_EXT}$`), {
    title: 'This show is already in the right form',
    text: 'Choose File, then Open to open it.',
  }],
  [/^(jpe?g|png|heic|gif|tiff?|webp|bmp)$/, {
    title: 'Pictures cannot be read',
    text: 'The words have to be real text. Ask whoever wrote the drill for the coordinate sheets as a PDF.',
  }],
  [/^(docx?|rtf|pages|pptx?)$/, {
    title: 'Save the document as a PDF first',
    text: 'Then bring the PDF in. If the dots are in a table, you can also copy it and paste it here.',
  }],
]
const UNKNOWN: Advice = {
  title: 'This file cannot be read',
  text: 'Bring in coordinate sheets as a PDF, a spreadsheet saved as CSV, or an OpenMarch .om file.',
}

export const READABLE = ['pdf', 'csv', 'tsv', 'txt', 'om', 'omz']
/** Choosable too, so that picking one explains what to do rather than leaving it greyed out without a word. */
export const EXPLAINED = ['3dj', '3dz', '3da', 'drl', 'env', 'dots', 'xlsx', 'xls']

export function kindOfFile(name: string, data: Uint8Array): FileKind {
  const ext = name.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase() ?? ''
  const start = String.fromCharCode(...data.subarray(0, 1024))
  // Some printers put a few bytes in front.
  if (start.includes('%PDF-')) return { read: 'pdf' }
  if (/^(om|omz|omt|ompb|dots)$/.test(ext) || /^\s*\{/.test(start)) return { read: 'openmarch' }
  const advice = NOT_READ.find(([re]) => re.test(ext))?.[1]
  if (advice) return { read: null, advice }
  // Text has no zero bytes, unless it is the two-byte kind spreadsheets call Unicode text.
  const wide = (data[0] === 0xff && data[1] === 0xfe) || (data[0] === 0xfe && data[1] === 0xff)
  return data.length && (wide || !data.subarray(0, 4096).includes(0)) ? { read: 'text' } : { read: null, advice: UNKNOWN }
}

/** Spreadsheet programs save text in several alphabets without saying which. */
export function decodeText(data: Uint8Array): string {
  if (data[0] === 0xff && data[1] === 0xfe) return new TextDecoder('utf-16le').decode(data)
  if (data[0] === 0xfe && data[1] === 0xff) return new TextDecoder('utf-16be').decode(data)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data)
  } catch {
    return new TextDecoder('windows-1252').decode(data)
  }
}
