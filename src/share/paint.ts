/** Draws a page on a canvas: the live preview, and letters the print fonts do not have. */
import { PRINT_FAMILY } from './fonts'
import { canSet, measure, type Face, type Op, type Page, type Path } from './page'

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

const fontOf = (face: Face, size: number): string => `${size}px '${PRINT_FAMILY[face]}', system-ui, sans-serif`

function trace(ctx: Ctx, d: Path): void {
  ctx.beginPath()
  for (const c of d) {
    if (c[0] === 'M') ctx.moveTo(c[1], c[2])
    else if (c[0] === 'L') ctx.lineTo(c[1], c[2])
    else if (c[0] === 'C') ctx.bezierCurveTo(c[1], c[2], c[3], c[4], c[5], c[6])
    else ctx.closePath()
  }
}

/** The caller scales the context so that one unit is one point. */
export function paintOps(ctx: Ctx, ops: readonly Op[]): void {
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.fontKerning = 'none'
  ctx.lineJoin = 'round'
  for (const op of ops) {
    if (op.k === 'text') {
      ctx.font = fontOf(op.face, op.size)
      ctx.fillStyle = op.color
      const room = canSet(op.s) ? undefined : measure(op.s, op.size, op.face)
      if (op.turn) {
        ctx.save()
        ctx.translate(op.x, op.y)
        ctx.rotate((op.turn * Math.PI) / 180)
        ctx.fillText(op.s, 0, 0, room)
        ctx.restore()
      } else ctx.fillText(op.s, op.x, op.y, room)
      continue
    }
    if (op.k === 'clip') {
      ctx.save()
      ctx.beginPath()
      ctx.rect(op.x, op.y, op.w, op.h)
      ctx.clip()
      continue
    }
    if (op.k === 'end') {
      ctx.restore()
      continue
    }
    ctx.globalAlpha = op.alpha ?? 1
    if (op.k === 'rect') {
      ctx.beginPath()
      ctx.rect(op.x, op.y, op.w, op.h)
    } else trace(ctx, op.d)
    if (op.fill) {
      ctx.fillStyle = op.fill
      ctx.fill()
    }
    if (op.stroke) {
      ctx.strokeStyle = op.stroke
      ctx.lineWidth = op.width ?? 1
      ctx.setLineDash(op.k === 'path' ? (op.dash ?? []) : [])
      ctx.stroke()
      ctx.setLineDash([])
    }
    ctx.globalAlpha = 1
  }
}

export function paintPage(canvas: HTMLCanvasElement, page: Page, scale: number): void {
  canvas.width = Math.round(page.width * scale)
  canvas.height = Math.round(page.height * scale)
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.setTransform(scale, 0, 0, scale, 0, 0)
  paintOps(ctx, page.ops)
}

/** A name in Chinese, Arabic or Greek as a sharp picture, for the PDF. The box runs from one size above the baseline to 0.4 below. */
export async function rasterText(s: string, size: number, face: Face, color: string): Promise<Uint8Array> {
  const k = 6
  const w = measure(s, size, face)
  const canvas = new OffscreenCanvas(Math.max(1, Math.ceil(w * k)), Math.ceil(size * 1.4 * k))
  const ctx = canvas.getContext('2d')!
  ctx.scale(k, k)
  ctx.font = fontOf(face, size)
  ctx.fillStyle = color
  ctx.fillText(s, 0, size, w)
  return new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer())
}
