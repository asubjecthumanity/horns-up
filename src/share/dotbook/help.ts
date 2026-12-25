/** "How to read this": the words of a dot sheet, explained on the reader's own dot and drawn on the show's own field. */
import { formatSteps, references } from '@core/coords'
import { yardLines } from '@core/field'
import type { Pt } from '@core/types'
import { depthWords, sideWords } from '../phrases'
import { h } from './dom'
import { spotOf, type Heading } from './format'

type Ground = Pick<Heading, 'field' | 'rounding'>

function s(tag: string, props: Record<string, string | number>, ...children: (Node | string)[]): SVGElement {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag)
  for (const k in props) el.setAttribute(k, String(props[k]))
  el.append(...children)
  return el
}
/** Centered on y, because half of these labels hang from a line and the other half stand on one. */
const label = (text: string, x: number, y: number, size = 14, kind = '', anchor = 'middle'): SVGElement =>
  s('text', { x, y: y + size * 0.35, 'font-size': size, 'text-anchor': anchor, class: kind }, text)
const line = (x0: number, y0: number, x1: number, y1: number, kind: string): SVGElement => s('path', { d: `M${x0} ${y0}L${x1} ${y1}`, class: kind })
const arrow = (from: number, to: number, y: number): SVGElement => {
  const back = to > from ? -5 : 5
  return s('path', { d: `M${from} ${y}H${to}M${to + back} ${y - 4}L${to} ${y}l${back} 4`, class: 'd-ink' })
}
const steps = (n: number): string => `${formatSteps(n)} ${n === 1 ? 'step' : 'steps'}`

const WIDTH = 320

/** The whole field, seen the same way round as the picture the student came from. */
function drawField({ field, rounding }: Ground, me: Pt, turned: boolean): Element {
  const floor = field.kind === 'floor'
  const k = Math.min((WIDTH - 12) / field.width, 190 / field.depth)
  const [w, tall] = [field.width * k, field.depth * k]
  const [behind, before] = [26, 76]
  const top = turned ? before : behind
  const height = tall + behind + before
  const X = (x: number): number => WIDTH / 2 + (turned ? -x : x) * k
  const Y = (y: number): number => (turned ? top + y * k : top + tall - y * k)
  /** Away from the field, past the front line. */
  const out = (by: number): number => Y(0) + (turned ? -by : by)
  const [left, right] = [WIDTH / 2 - w / 2, WIDTH / 2 + w / 2]
  const middle = WIDTH / 2

  const parts: SVGElement[] = [s('rect', { x: left, y: top, width: w, height: tall, class: 'd-ground' })]
  for (const { x, yard } of yardLines(field)) {
    parts.push(line(X(x), top, X(x), top + tall, x ? 'd-line' : 'd-middle'))
    // The middle is always named, even the 55 of a Canadian field, and pushes out the 50s right beside it.
    const named = !x || (floor ? Math.abs(x) < field.width / 2 : yard > 0 && yard % 10 === 0 && Math.abs(x) > 8)
    if (named) parts.push(label(floor ? (x ? String(Math.abs(x)) : 'center') : String(yard), X(x), out(10), 12, 'd-soft'))
  }

  // Words go on the half where the student is not.
  const mine = spotOf({ field, rounding }, me)
  const [at, anchor] = X(me.x) > middle || !mine.side ? [left + 6, 'start'] : [right - 6, 'end']
  references(field).forEach(({ name, y }, i, all) => {
    const edge = i === 0 || i === all.length - 1
    if (!edge) parts.push(line(left, Y(y), right, Y(y), 'd-hash'))
    // Edge names hang inside the field, hash names sit on their line.
    const inward = Y(y) < top + tall / 2 ? 10 : -10
    parts.push(label(name, at, Y(y) + (edge ? inward : -9), 13, 'd-halo', anchor))
  })
  parts.push(s('rect', { x: left, y: top, width: w, height: tall, class: 'd-edge' }))

  const side = (a: number, b: number, name: string): SVGElement[] => {
    const [y, up] = [out(21), turned ? 5 : -5]
    return [s('path', { d: `M${a} ${y + up}V${y}H${b}V${y + up}`, class: 'd-ink' }), label(name, (a + b) / 2, out(35), 17, 'd-bold')]
  }
  parts.push(...side(left + 1, middle - 4, turned ? 'Side 2' : 'Side 1'), ...side(middle + 4, right - 1, turned ? 'Side 1' : 'Side 2'))
  parts.push(s('rect', { x: middle - 75, y: out(62) - 11, width: 150, height: 22, rx: 4, class: 'd-stands' }), label(floor ? 'The audience' : 'The stands', middle, out(62), 14, 'd-bold'))

  const rail = turned ? top + tall + 13 : top - 13
  parts.push(
    arrow(left + 15, left + 1, rail), label('outside', left + 19, rail, 14, '', 'start'), label('inside', middle - 22, rail, 14, '', 'end'), arrow(middle - 18, middle - 4, rail),
    arrow(middle + 18, middle + 4, rail), label('inside', middle + 22, rail, 14, '', 'start'), label('outside', right - 19, rail, 14, '', 'end'), arrow(right - 15, right - 1, rail),
  )

  const [x, y] = [X(me.x), Y(me.y)]
  parts.push(s('circle', { cx: x, cy: y, r: 3.5, class: 'd-me' }), s('circle', { cx: x, cy: y, r: 8, class: 'd-now' }))
  const beside = x > WIDTH - 44 ? -13 : 13
  parts.push(label('you', x + beside, y, 14, 'd-halo d-bold', beside > 0 ? 'start' : 'end'))

  return s('svg', {
    viewBox: `0 0 ${WIDTH} ${height}`, class: 'drawing', role: 'img',
    'aria-label': `The ${floor ? 'floor' : 'field'} from above, with ${floor ? 'the audience' : 'the stands'} at the ${turned ? 'top' : 'bottom'}. Side 1 is the ${turned ? 'right' : 'left'} half and side 2 the ${turned ? 'left' : 'right'} half. Inside points to the middle line, outside points away from it. From front to back: ${references(field).map((r) => r.name).join(', ')}.`,
  }, ...parts)
}

/** Three walks from one yard line to the next. The number of hops is the whole idea. */
function drawSteps(floor: boolean): Element {
  const [from, to] = [100, 312]
  const parts: SVGElement[] = [line(from, 24, from, 146, 'd-middle'), line(to, 24, to, 146, 'd-middle')]
  parts.push(label(floor ? 'one line to the next' : '5 yards', (from + to) / 2, 11, 14), arrow(from + 34, from + 2, 11), arrow(to - 34, to - 2, 11))
  ;[[6, 'big steps'], [8, 'the usual'], [12, 'small steps']].forEach(([n, words], row) => {
    const [count, y] = [n as number, 58 + row * 40]
    const hop = (to - from) / count
    parts.push(label(`${count} to 5`, 4, y - 16, 16, 'd-bold', 'start'), label(words as string, 4, y + 1, 13, 'd-soft', 'start'))
    parts.push(s('path', { d: `M${from} ${y}${`q${hop / 2} ${-Math.min(22, hop * 0.9)} ${hop} 0`.repeat(count)}`, class: count === 8 ? 'd-usual' : 'd-ink' }))
  })
  return s('svg', { viewBox: `0 0 ${WIDTH} 150`, class: 'drawing', role: 'img', 'aria-label': `Three walks over the same ${floor ? 'distance' : '5 yards'}: in 6 big steps, in 8 usual steps, and in 12 small steps.` }, ...parts)
}

/** What to do with your feet. The same dot as the sheet, said as directions. */
export function directions({ field, rounding }: Ground, at: Pt): string[] {
  const c = spotOf({ field, rounding }, at)
  const floor = field.kind === 'floor'
  const named = c.line !== '0' ? (floor ? `the ${c.line}-step line` : `the ${c.line} yard line`) : floor ? 'the center line' : 'the goal line'
  const middle = c.line === (floor ? '0' : String(Math.round((field.width / 16) * 5)))
  const center = floor ? 'the center' : `the ${Math.round((field.width / 16) * 5)}`
  const stands = floor ? 'the audience' : 'the stands'
  return [
    !c.side ? `Stand on ${named}.`
      : middle ? `Start on ${named}. Go ${steps(c.xSteps)} onto side ${c.side}.`
        : c.xDir === 'on' ? `Go to side ${c.side}. Stand on ${named}.`
          : `Go to side ${c.side} and find ${named}. From there, go ${steps(c.xSteps)} ${c.xDir === 'inside' ? 'toward' : 'away from'} ${center}.`,
    c.yDir === 'on' ? `Stand right on the ${c.ref}.` : `From the ${c.ref}, go ${steps(c.ySteps)} ${c.yDir === 'behind' ? 'away from' : 'toward'} ${stands}.`,
  ]
}

export function helpFor(ground: Ground, setName: string, at: Pt, turned: boolean): Node[] {
  const { field } = ground
  const floor = field.kind === 'floor'
  const c = spotOf(ground, at)
  const stands = floor ? 'the audience' : 'the stands'
  const middle = floor ? 'the center line' : `the ${Math.round((field.width / 16) * 5)}`
  const refs = references(field)
  const near = (y: number): string => {
    const front = y <= field.depth / 2
    return `${steps(Math.round((front ? y : field.depth - y) * 4) / 4)} from the ${refs[front ? 0 : refs.length - 1]!.name}`
  }
  const meaning = (word: string, ...text: string[]): Node => h('div', {}, h('dt', {}, word), ...text.map((t) => h('dd', {}, t)))
  return [
    h('h2', {}, `Your dot in set ${setName}`),
    h('p', { className: 'said' }, sideWords(c, field, 'full'), h('br'), depthWords(c, 'full')),
    h('p', {}, 'That means:'),
    h('ol', { className: 'todo' }, ...directions(ground, at).map((d) => h('li', {}, d))),
    h('h2', {}, floor ? 'The floor' : 'The field'),
    drawField(ground, at, turned),
    h('dl', {},
      meaning('Side 1, side 2', `The two halves of the ${floor ? 'floor' : 'field'}. When you face ${stands}, side 1 is on your right and side 2 is on your left.`),
      meaning('Inside, outside', `Inside is toward ${middle}. Outside is away from it, toward the ${floor ? 'side edge' : 'end zone'}.`),
      meaning('In front of, behind', `In front of is closer to ${stands}. Behind is farther from ${floor ? 'it' : 'them'}.`),
      floor
        ? meaning('Front edge, back edge', 'This floor has no hashes, so count from the front edge or the back edge. The 8-step line is 8 steps from the center line.')
        : meaning('Front hash, back hash', `The rows of short marks across the field. Here the ${field.hashes.map((r) => `${r.name} is ${near(r.y)}`).join(', and the ')}.`),
      !floor && meaning('Side lines', `The long edges of the field. The front side line is the one by ${stands}.`),
    ),
    h('h2', {}, 'Step size'),
    drawSteps(floor),
    h('dl', {},
      meaning('8 to 5', `8 even steps for every 5 yards${floor ? '' : ', which is one yard line to the next'}. Each step is 22 and a half inches. A smaller number means bigger steps.`),
      meaning('Tiny steps', 'So small that a number does not help. Take your time and arrive on the last count.'),
    ),
    h('h2', {}, 'Counts and short words'),
    h('dl', {},
      meaning('“Count 8” and a spot', 'Be on that spot on that count, on your way to the dot.'),
      meaning('Hold', 'Counts to stand still after you arrive.'),
      meaning('S1, S2', 'Side 1, side 2.'),
      meaning(refs.map((r) => r.short.split(' ')[0]).join(', '), `${refs.map((r) => r.name).join(', ').replace(/^./, (l) => l.toUpperCase())}.`),
      meaning('In the picture', 'The orange ring is where you end up. The open circle is where you start, and the small dot on your path is where you are halfway.'),
    ),
  ]
}
