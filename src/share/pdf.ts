/** Writes pages into a PDF. Page contents are written directly, because hundreds of cards mean a few hundred thousand pieces of text. */
import fontkit from '@pdf-lib/fontkit'
import { PDFDocument, PDFName, type PDFFont, type PDFImage, type PDFRef } from 'pdf-lib'
import { APP_NAME } from '@core/brand'
import { printFonts } from './fonts'
import { canSet, glyphOf, measure, type Face, type Op, type Page, type Path, type Sheets } from './page'

export interface PdfOptions {
  author?: string
  onProgress?: (done: number, total: number) => void
  signal?: AbortSignal
  /** Draws text the print fonts have no letters for. Without it those letters print as empty boxes. */
  raster?: (s: string, size: number, face: Face, color: string) => Promise<Uint8Array>
}

const FONT_KEY: Record<Face, string> = { text: 'F1', bold: 'F2', heavy: 'F3' }
const n = (v: number): string => {
  const r = Math.round(v * 100) / 100
  return Object.is(r, -0) ? '0' : String(r)
}
const breathe = (): Promise<void> => new Promise((done) => setTimeout(done, 0))

const colors = new Map<string, string>()
function rgb(hex: string): string {
  let c = colors.get(hex)
  if (!c) {
    const v = parseInt(hex.slice(1), 16)
    c = [(v >> 16) & 255, (v >> 8) & 255, v & 255].map((k) => String(Math.round((k / 255) * 1000) / 1000)).join(' ')
    colors.set(hex, c)
  }
  return c
}

const glyphRuns = new Map<string, string>()
function glyphRun(s: string): string {
  let hex = glyphRuns.get(s)
  if (!hex) {
    hex = [...s].map((ch) => glyphOf(ch.codePointAt(0)!).toString(16).padStart(4, '0')).join('')
    if (glyphRuns.size > 60000) glyphRuns.clear()
    glyphRuns.set(s, hex)
  }
  return hex
}

export async function writePdf(sheets: Sheets, opts: PdfOptions = {}): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.registerFontkit(fontkit)
  doc.setTitle(sheets.title, { showInWindowTitleBar: true })
  doc.setCreator(APP_NAME)
  doc.setProducer(APP_NAME)
  doc.setLanguage('en-US')
  if (opts.author) doc.setAuthor(opts.author)

  const bytes = printFonts()
  const fonts = {} as Record<Face, PDFFont>
  for (const face of ['text', 'bold', 'heavy'] as const) fonts[face] = await doc.embedFont(bytes[face])

  const { context } = doc
  const resources = context.obj({})
  const resourcesRef = context.register(resources)
  const alphas = new Map<number, string>()
  const pictures = new Map<string, { key: string; image: PDFImage }>()

  const picture = async (op: Extract<Op, { k: 'text' }>): Promise<string> => {
    const id = `${op.s}|${op.size}|${op.face}|${op.color}`
    let hit = pictures.get(id)
    if (!hit) {
      hit = { key: `P${pictures.size}`, image: await doc.embedPng(await opts.raster!(op.s, op.size, op.face, op.color)) }
      pictures.set(id, hit)
    }
    return hit.key
  }

  for (let i = 0; i < sheets.count; i++) {
    opts.signal?.throwIfAborted()
    const page = sheets.page(i)
    const content = await write(page, alphas, opts.raster ? picture : undefined)
    const leaf = doc.addPage([page.width, page.height]).node
    leaf.set(PDFName.of('Resources'), resourcesRef)
    leaf.set(PDFName.of('Contents'), context.register(context.flateStream(content)))
    if (i % 8 === 7) {
      opts.onProgress?.(i + 1, sheets.count)
      await breathe()
    }
  }

  const dict = (entries: Record<string, PDFRef>): ReturnType<typeof context.obj> => context.obj(entries)
  resources.set(PDFName.of('Font'), dict(Object.fromEntries(Object.entries(FONT_KEY).map(([face, key]) => [key, fonts[face as Face].ref]))))
  resources.set(PDFName.of('ExtGState'), dict(Object.fromEntries([...alphas].map(([a, key]) => [key, context.register(context.obj({ Type: 'ExtGState', ca: a, CA: a }))]))))
  resources.set(PDFName.of('XObject'), dict(Object.fromEntries([...pictures.values()].map((p) => [p.key, p.image.ref]))))
  const out = await doc.save()
  opts.onProgress?.(sheets.count, sheets.count)
  return out
}

async function write(page: Page, alphas: Map<number, string>, picture?: (op: Extract<Op, { k: 'text' }>) => Promise<string>): Promise<string> {
  const H = page.height
  const out: string[] = ['1 j']
  let fill = ''
  let stroke = ''
  let width = -1
  let dash = ''
  let alpha = 1
  // Settings survive until a clip ends, which puts back whatever was there before it.
  const saved: [string, string, number, string, number][] = []

  const setFill = (c: string): void => {
    if (c !== fill) out.push(`${rgb((fill = c))} rg`)
  }
  const setAlpha = (a: number): void => {
    if (a === alpha) return
    let key = alphas.get(a)
    if (!key) alphas.set(a, (key = `A${alphas.size}`))
    out.push(`/${key} gs`)
    alpha = a
  }
  const paint = (op: { fill?: string; stroke?: string; width?: number; dash?: number[] }): string => {
    if (op.stroke) {
      if (op.stroke !== stroke) out.push(`${rgb((stroke = op.stroke))} RG`)
      const w = op.width ?? 1
      if (w !== width) out.push(`${n((width = w))} w`)
      const d = (op.dash ?? []).map(n).join(' ')
      if (d !== dash) out.push(`[${(dash = d)}] 0 d`)
    }
    if (op.fill) setFill(op.fill)
    return op.fill && op.stroke ? 'B' : op.fill ? 'f' : 'S'
  }

  for (const op of page.ops) {
    switch (op.k) {
      case 'text': {
        setAlpha(1)
        if (picture && !canSet(op.s)) {
          const key = await picture(op)
          out.push(`q ${n(measure(op.s, op.size, op.face))} 0 0 ${n(op.size * 1.4)} ${n(op.x)} ${n(H - op.y - op.size * 0.4)} cm /${key} Do Q`)
          break
        }
        setFill(op.color)
        const a = ((op.turn ?? 0) * Math.PI) / 180
        const spot = op.turn ? `${n(Math.cos(a))} ${n(-Math.sin(a))} ${n(Math.sin(a))} ${n(Math.cos(a))}` : '1 0 0 1'
        out.push(`BT /${FONT_KEY[op.face]} ${n(op.size)} Tf ${spot} ${n(op.x)} ${n(H - op.y)} Tm <${glyphRun(op.s)}> Tj ET`)
        break
      }
      case 'rect': {
        setAlpha(op.alpha ?? 1)
        const how = paint(op)
        out.push(`${n(op.x)} ${n(H - op.y - op.h)} ${n(op.w)} ${n(op.h)} re ${how}`)
        break
      }
      case 'path': {
        setAlpha(op.alpha ?? 1)
        const how = paint(op)
        out.push(`${route(op.d, H)} ${how}`)
        break
      }
      case 'clip':
        saved.push([fill, stroke, width, dash, alpha])
        out.push(`q ${n(op.x)} ${n(H - op.y - op.h)} ${n(op.w)} ${n(op.h)} re W n`)
        break
      case 'end': {
        out.push('Q')
        const was = saved.pop()
        if (was) [fill, stroke, width, dash, alpha] = was
      }
    }
  }
  return out.join('\n')
}

const route = (d: Path, H: number): string =>
  d
    .map((c) => {
      if (c[0] === 'C') return `${n(c[1])} ${n(H - c[2])} ${n(c[3])} ${n(H - c[4])} ${n(c[5])} ${n(H - c[6])} c`
      if (c[0] === 'Z') return 'h'
      return `${n(c[1])} ${n(H - c[2])} ${c[0] === 'M' ? 'm' : 'l'}`
    })
    .join(' ')
