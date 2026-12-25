/**
 * The phone dot book: one page a student opens in any browser, with no network and no account.
 * Every word that came from a person goes in through textContent, never as markup.
 */
import '@app/styles/tokens.css'
import './style.css'
import type { Pt } from '@core/types'
import { depthWords, faceWords, sideWords, stepWords } from '../phrases'
import { fromBase64, openBook, spotOf, type Book } from './format'
import { closeUp, drawScene, readColors, toField, wholeField, type Camera, type Scene } from './picture'
import { Timekeeper } from './sound'

// ───────────────────────── Small tools

type Props = Partial<Omit<HTMLButtonElement & HTMLInputElement & HTMLTextAreaElement, 'style' | 'type'>> & { type?: string; htmlFor?: string; aria?: Record<string, string> }
function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: (Node | string | null | false)[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag)
  const { aria, ...rest } = props
  Object.assign(el, rest)
  for (const k in aria) el.setAttribute(k === 'role' ? k : `aria-${k}`, aria[k]!)
  for (const c of children) if (c) el.append(c)
  return el
}
const SHAPES: Record<string, string> = {
  left: 'M15 4 7 12l8 8', right: 'm9 4 8 8-8 8', down: 'm5 9 7 7 7-7', close: 'm6 6 12 12M18 6 6 18',
  play: 'M7 4v16l13-8z', pause: 'M8 4v16M16 4v16', again: 'M5 5v5h5M5.5 10a7.5 7.5 0 1 1-.6 5',
  sun: 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2m0-14-2 2M7 17l-2 2', moon: 'M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z',
}
function icon(name: string, size = 24): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  const path = document.createElementNS(ns, 'path')
  const solid = name === 'play'
  for (const [k, v] of Object.entries({ width: size, height: size, viewBox: '0 0 24 24', fill: solid ? 'currentColor' : 'none', stroke: 'currentColor', 'stroke-width': name === 'pause' ? 5 : 2.4, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) svg.setAttribute(k, String(v))
  path.setAttribute('d', SHAPES[name]!)
  svg.append(path)
  return svg
}

/** Storage is closed to pages opened in some previews. The book still works, it just forgets. */
const memory: Record<string, string> = {}
const recall = <T>(key: string, fallback: T): T => {
  let raw: string | null | undefined
  try {
    raw = localStorage.getItem(key)
  } catch {
    raw = memory[key]
  }
  try {
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}
const keep = (key: string, value: unknown): void => {
  memory[key] = JSON.stringify(value)
  try {
    localStorage.setItem(key, memory[key]!)
  } catch {
    // Private windows refuse. Nothing to tell the student: this visit still works.
  }
}

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`

// ───────────────────────── The book

const root = document.getElementById('app')!
const book: Book = openBook(fromBase64(document.getElementById('book')!.textContent!.trim()))
const KEY = `dotbook:${book.showId}:`
const readers = book.people.map((_, i) => i).filter((i) => book.people[i]!.id)
/** Notes and quiz answers hang on ids, so they are still there when a newer file is opened from the same place. */
const notes = recall<Record<string, string>>(`${KEY}notes`, {})
const known = recall<Record<string, number>>(`${KEY}known`, {})
const prefs = recall('dotbook:prefs', { theme: '', turned: false, whole: false, rate: 1, sound: 'click' as Timekeeper['mode'] })
const savePrefs = (): void => keep('dotbook:prefs', prefs)
const personalKey = (set: number): string => `${book.people[me]!.id}/${book.sets[set]!.id}`

const musicEl = document.getElementById('music')!
const hasMusic = musicEl.textContent!.trim().length > 0
const keeper = new Timekeeper(book, hasMusic ? () => new Audio(URL.createObjectURL(new Blob([fromBase64(musicEl.textContent!.trim())], { type: musicEl.dataset.type! }))) : null)
keeper.rate = prefs.rate
keeper.mode = prefs.sound === 'music' && !hasMusic ? 'click' : prefs.sound

const starts: number[] = []
let total = 0
for (const s of book.sets) {
  starts.push(total)
  total += s.counts + s.hold
}

let me = -1
let set = 0
/** Counts since the move into this set began. */
let t = book.sets[0]!.counts
let camera: Camera | null = null
let paint = (): void => undefined

const sideOf = (i: number, person = me): string => sideWords(spotOf(book, book.dots[person]![i]!.at), book.field, 'full')
const depthOf = (i: number, person = me): string => depthWords(spotOf(book, book.dots[person]![i]!.at), 'full')
const spotLine = (p: Pt): string => {
  const c = spotOf(book, p)
  return `${sideWords(c, book.field, 'medium')}, ${depthWords(c, 'medium').replace(/^On/, 'on')}`
}
const brief = (i: number): string => spotLine(book.dots[me]![i]!.at)
const facingAt = (i: number): number => {
  for (; i >= 0; i--) if (book.dots[me]![i]!.facing !== null) return book.dots[me]![i]!.facing!
  return 0
}
/** Bigger and smaller than the step everyone learns first. */
const stepLine = (i: number): string => {
  const s = book.dots[me]![i]!.step10
  if (!s) return 'Stand still'
  if (s > 320) return 'Tiny steps'
  return `${stepWords(s / 10)}${s < 70 ? ', big steps' : s > 105 ? ', small steps' : ''}`
}

const dark = (): boolean => (prefs.theme ? prefs.theme === 'lot' : window.matchMedia('(prefers-color-scheme: dark)').matches)
let colors = readColors()
function dress(): void {
  document.documentElement.setAttribute('data-theme', dark() ? 'lot' : 'day')
  colors = readColors()
  paint()
}
const schemes = window.matchMedia('(prefers-color-scheme: dark)')
// Older Safari has no addEventListener here.
if (schemes.addEventListener) schemes.addEventListener('change', dress)

/** Keeps a canvas sharp and the right size, and redraws it at most once a frame. */
function canvasOf(label: string, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void): { el: HTMLCanvasElement; draw: () => void } {
  const el = h('canvas', { aria: { role: 'img', label } })
  let queued = 0
  const run = (): void => {
    queued = 0
    const w = el.clientWidth
    const height = el.clientHeight
    if (!w || !height) return
    const k = Math.min(3, window.devicePixelRatio || 1)
    if (el.width !== Math.round(w * k) || el.height !== Math.round(height * k)) {
      el.width = Math.round(w * k)
      el.height = Math.round(height * k)
    }
    const ctx = el.getContext('2d')!
    ctx.setTransform(k, 0, 0, k, 0, 0)
    draw(ctx, w, height)
  }
  return { el, draw: () => { if (!queued) queued = requestAnimationFrame(run) } }
}

function show(view: HTMLElement): void {
  root.textContent = ''
  root.append(view)
}

// ───────────────────────── Choosing who you are

/** Covers the screen; focus goes in, Escape and the close button put things back. */
function sheet(title: string, body: (Node | string)[], onClose: (() => void) | null): () => void {
  const back = document.activeElement as HTMLElement | null
  const close = (): void => {
    el.remove()
    document.removeEventListener('keydown', key)
    root.classList.remove('hidden')
    if (back && back.isConnected) back.focus()
    if (onClose) onClose()
    paint()
  }
  const key = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && onClose) close()
  }
  const el = h('div', { className: 'sheet', aria: { role: 'dialog', modal: 'true', label: title } },
    h('div', { className: 'sheet-in' },
      h('div', { className: 'bar' }, h('h1', { tabIndex: -1 }, title), onClose && h('button', { className: 'tool', type: 'button', aria: { label: 'Close' }, onclick: close }, icon('close'))),
      ...body))
  document.addEventListener('keydown', key)
  document.body.append(el)
  root.classList.add('hidden')
  el.querySelector('h1')!.focus()
  return close
}

function choosePerson(): void {
  stop()
  const list = h('div')
  const named = readers.some((i) => book.people[i]!.name)
  let close = (): void => undefined
  const fill = (query: string): void => {
    list.textContent = ''
    const words = query.toLowerCase().split(/\s+/).filter(Boolean)
    let section = -1
    let n = 0
    for (const i of readers) {
      const p = book.people[i]!
      const s = book.sections[p.section]
      const text = `${p.label} ${p.name} ${s ? s.name : ''}`.toLowerCase()
      if (!words.every((w) => text.includes(w))) continue
      n++
      if (p.section !== section && s) list.append(h('h2', {}, s.name))
      section = p.section
      list.append(h('button', { className: 'row', type: 'button', onclick: () => pick(i), aria: i === me ? { current: 'true' } : {} }, h('b', {}, p.label), h('span', {}, p.name || (p.vacant ? 'Open spot' : ''))))
    }
    if (!n) list.append(h('p', { className: 'sub' }, h('br'), `Nobody matches “${query}”. Try ${named ? 'your last name or ' : ''}your label, like ${book.people[readers[0]!]!.label}.`))
  }
  const pick = (i: number): void => {
    me = i
    keep(`${KEY}me`, book.people[i]!.id)
    camera = null
    close()
    main()
  }
  const find = h('input', { className: 'find', type: 'search', placeholder: named ? 'Name or label' : `Label, like ${book.people[readers[0]!]!.label}`, autocomplete: 'off', aria: { label: 'Find yourself' }, oninput: () => fill(find.value) })
  fill('')
  close = sheet(named ? 'Find your name' : 'Find your label', [h('p', { className: 'sub' }, [book.title, book.ensemble, book.stamp].filter(Boolean).join(', ')), find, list], me >= 0 ? () => undefined : null)
}

// ───────────────────────── Your dot

function goTo(next: number, at?: number): void {
  const i = Math.max(0, Math.min(book.sets.length - 1, next))
  set = i
  t = at === undefined ? book.sets[i]!.counts : at
  refresh()
}

let refresh = (): void => undefined
let frame = 0

function stop(): void {
  if (!keeper.playing) return
  keeper.stop()
  cancelAnimationFrame(frame)
  if (wake) void wake.release().catch(() => undefined)
  wake = null
  refresh()
}

let wake: { release: () => Promise<void> } | null = null
async function play(from: number, until: number): Promise<void> {
  try {
    await keeper.start(from, until, true)
  } catch {
    keeper.stop()
    return refresh()
  }
  // A dark screen halfway through a run is no help. Only allowed on some phones and pages.
  const lock = (navigator as Navigator & { wakeLock?: { request: (kind: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock
  if (lock) lock.request('screen').then((w) => (keeper.playing ? (wake = w) : void w.release()), () => undefined)
  const step = (): void => {
    if (!keeper.playing) return
    const count = keeper.count()
    let i = set
    while (i < book.sets.length - 1 && count >= starts[i + 1]! - 1e-9 && count < until) i++
    const changed = i !== set
    set = i
    t = count - starts[i]!
    if (changed) refresh()
    else tick()
    if (count >= until - 1e-6) return stop()
    frame = requestAnimationFrame(step)
  }
  refresh()
  frame = requestAnimationFrame(step)
}

/** Small things that move every frame while playing. */
let tick = (): void => undefined

function segmented<T extends string>(label: string, options: [T, string][], value: () => T, choose: (v: T) => void): HTMLElement {
  const el = h('div', { className: 'seg', aria: { role: 'radiogroup', label } })
  const sync = (): void => options.forEach(([v], i) => {
    const b = el.children[i] as HTMLButtonElement
    b.setAttribute('aria-checked', String(v === value()))
    b.tabIndex = v === value() ? 0 : -1
  })
  options.forEach(([v, text], i) => el.append(h('button', { type: 'button', aria: { role: 'radio' }, onclick: () => { choose(v); sync() }, onkeydown: (e) => {
    const by = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!by) return
    e.preventDefault()
    e.stopPropagation()
    const next = (i + by + options.length) % options.length
    choose(options[next]![0])
    sync()
    ;(el.children[next] as HTMLElement).focus()
  } }, text)))
  sync()
  return el
}

function main(): void {
  const person = book.people[me]!
  if (location.hash.slice(1).toLowerCase() !== encodeURIComponent(person.label).toLowerCase()) {
    try {
      history.replaceState(null, '', `#${encodeURIComponent(person.label)}`)
    } catch {
      // Not allowed inside a preview frame.
    }
  }
  document.title = `${person.label}, ${book.title}`

  // ── Pieces
  const number = h('button', { className: 'number', type: 'button', onclick: allSets })
  const meta = h('div', { className: 'meta' })
  const previous = h('button', { className: 'arrow', type: 'button', aria: { label: 'Previous set' }, onclick: () => turnTo(set - 1) }, icon('left', 28))
  const next = h('button', { className: 'arrow', type: 'button', aria: { label: 'Next set' }, onclick: () => turnTo(set + 1) }, icon('right', 28))
  const words = h('p', { className: 'words', aria: { live: 'polite' } })
  const extra = h('ul', { className: 'extra' })
  const beat = h('div', { className: 'beat hidden', aria: { hidden: 'true' } })
  const before = h('button', { type: 'button', onclick: () => turnTo(set - 1) })
  const after = h('button', { type: 'button', onclick: () => turnTo(set + 1) })
  const go = h('button', { className: 'go', type: 'button' })
  const again = h('button', { className: 'again', type: 'button', aria: { label: 'Play this move again' }, onclick: () => { stop(); goTo(set, 0); void play(starts[set]!, starts[set]! + book.sets[set]!.counts) } }, icon('again'))
  const where = h('label', { htmlFor: 'scrub' })
  const scrub = h('input', { type: 'range', id: 'scrub', min: '0', step: '0.05' })

  go.onclick = () => {
    if (keeper.playing) return stop()
    // Parked on the last count of the last set there is nothing left to play, so run the show from the top.
    const from = starts[set]! + t >= total - 1e-6 ? 0 : starts[set]! + t
    if (!from) goTo(0, 0)
    void play(from, total)
  }
  scrub.oninput = () => {
    stop()
    t = Number(scrub.value)
    // Whole counts pull a little, because that is where feet land.
    if (Math.abs(t - Math.round(t)) < 0.12) t = Math.round(t)
    tick()
  }
  const turnTo = (i: number): void => {
    if (i < 0 || i >= book.sets.length) return
    stop()
    goTo(i)
  }

  // ── Picture
  let shown: Camera | null = camera
  let goal: Camera | null = null
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const picture = canvasOf('', (ctx, w, height) => {
    goal = prefs.whole ? wholeField(book, prefs.turned, w, height) : closeUp(book, me, set, prefs.turned, w, height)
    if (!shown || calm) shown = goal
    // Between sets the view slides to the next walk; during a move it holds still.
    const k = 0.22
    shown = { cx: shown.cx + (goal.cx - shown.cx) * k, cy: shown.cy + (goal.cy - shown.cy) * k, scale: shown.scale + (goal.scale - shown.scale) * k }
    const settled = Math.abs(shown.cx - goal.cx) + Math.abs(shown.cy - goal.cy) < 0.05 && Math.abs(shown.scale - goal.scale) < 0.02
    if (settled) shown = goal
    else picture.draw()
    camera = shown
    const scene: Scene = { set, t, me, turned: prefs.turned, dark: dark(), facing: t < book.sets[set]!.counts ? facingAt(set - 1) : facingAt(set) }
    drawScene(ctx, book, shown, w, height, scene, colors)
  })
  paint = picture.draw
  const views = h('div', { className: 'views' })
  const whole = h('button', { type: 'button', onclick: () => { prefs.whole = !prefs.whole; savePrefs(); viewWords(); paint() } })
  const turned = h('button', { type: 'button', onclick: () => { prefs.turned = !prefs.turned; savePrefs(); viewWords(); paint() } })
  const viewWords = (): void => {
    whole.textContent = prefs.whole ? 'Close up' : 'Whole field'
    turned.textContent = prefs.turned ? 'See it from the stands' : 'See it from the field'
  }
  viewWords()
  views.append(turned, whole)

  // ── Words
  tick = () => {
    const s = book.sets[set]!
    const holding = t > s.counts + 1e-6 || (!s.counts && s.hold > 0)
    const n = holding ? Math.max(0, Math.ceil(t - s.counts - 1e-6)) : Math.ceil(t - 1e-6)
    const playing = keeper.playing
    const label = !s.counts && !s.hold ? 'Opening set' : holding ? `Hold ${n} of ${s.hold}` : `Count ${n} of ${s.counts}`
    if (where.textContent !== label) where.textContent = label
    scrub.value = String(t)
    scrub.setAttribute('aria-valuetext', label)
    beat.classList.toggle('hidden', !playing)
    if (playing) {
      const off = keeper.countOff
      const big = off ? String(5 - off) : String(Math.max(1, n))
      if (beat.firstChild?.nodeValue !== big || (beat.lastChild as HTMLElement).tagName !== 'SMALL') {
        beat.textContent = big
        beat.append(h('small', {}, off ? 'Count off' : holding ? 'Hold' : ''))
      }
    }
    paint()
  }
  refresh = () => {
    const s = book.sets[set]!
    const dot = book.dots[me]![set]!
    number.textContent = s.name
    number.classList.toggle('long', s.name.length > 3)
    number.setAttribute('aria-label', `Set ${s.name}. Show all sets`)
    meta.textContent = ''
    meta.append(h('strong', {}, set === 0 ? (s.hold ? `Start, hold ${s.hold}` : 'Start here') : `${plural(s.counts, 'count')}${s.hold ? `, hold ${s.hold}` : ''}`))
    for (const m of s.marks) meta.append(h('span', { className: 'mark' }, m))
    if (s.bars) meta.append(`${/[–:]/.test(s.bars) ? 'Bars' : 'Bar'} ${s.bars}`)
    words.textContent = ''
    words.append(sideOf(set), h('br'), depthOf(set))
    extra.textContent = ''
    const line = (text: string, className = ''): void => void extra.append(h('li', { className }, text))
    if (dot.changed) line(`Changed since ${book.since}`, 'changed')
    if (set) line(stepLine(set))
    if (dot.mid) line(`Count ${dot.mid.count}: ${spotLine(dot.mid.at)}`)
    if (dot.facing !== null) line(faceWords(dot.facing))
    for (const l of dot.lines) line(l, 'note')
    const mine = notes[personalKey(set)]
    extra.append(h('li', {}, h('button', { type: 'button', className: 'mine', onclick: writeNote }, mine ? `My note: ${mine}` : 'Add my own note')))

    previous.disabled = set === 0
    next.disabled = set === book.sets.length - 1
    const fill = (el: HTMLButtonElement, i: number, lead: string): void => {
      const there = book.sets[i]
      el.textContent = ''
      el.disabled = !there
      if (!there) return void el.append(h('strong', {}, i < 0 ? 'First set' : 'Last set'))
      el.append(h('strong', {}, `${lead} ${there.name}`), h('span', {}, brief(i)), h('span', { className: 'more' }, i > set ? `${plural(there.counts, 'count')}, ${stepLine(i).split(',')[0]!.toLowerCase()}` : ''))
    }
    fill(before, set - 1, 'Back to')
    fill(after, set + 1, 'Next, set')
    go.textContent = ''
    go.append(icon(keeper.playing ? 'pause' : 'play', 28))
    go.setAttribute('aria-label', keeper.playing ? 'Pause' : 'Play on from here')
    again.disabled = !s.counts
    scrub.max = String(s.counts + s.hold)
    scrub.disabled = !(s.counts + s.hold)
    picture.el.setAttribute('aria-label', `Field drawing. You end at ${sideOf(set)}, ${depthOf(set)}.`)
    tick()
  }

  // ── Layout
  const theme = h('button', { className: 'tool', type: 'button', onclick: () => { prefs.theme = dark() ? 'day' : 'lot'; savePrefs(); themeIcon(); dress() } })
  const themeIcon = (): void => {
    theme.textContent = ''
    theme.append(icon(dark() ? 'sun' : 'moon'))
    theme.setAttribute('aria-label', dark() ? 'Light colors' : 'Dark colors')
  }
  themeIcon()
  const view = h('main', { className: 'book' },
    h('header', { className: 'top' },
      h('button', { className: 'who', type: 'button', aria: { label: `${person.label} ${person.name}. Choose someone else` }, onclick: choosePerson }, h('b', {}, person.label), h('span', {}, person.name || (book.sections[person.section] || { name: '' }).name), icon('down', 16)),
      h('button', { className: 'tool', type: 'button', onclick: quiz }, 'Quiz me'),
      theme),
    h('section', { className: 'now', aria: { label: 'Your dot' } }, h('div', { className: 'head' }, number, meta, previous, next), words, extra),
    h('section', { className: 'field', aria: { label: 'Field' } }, picture.el, beat, views),
    h('section', { className: 'play', aria: { label: 'Play' } },
      h('div', { className: 'line' }, go, again, h('div', { className: 'scrub' }, where, scrub)),
      h('div', { className: 'choices' },
        segmented('Speed', [['0.5', '50%'], ['0.75', '75%'], ['1', '100%']], () => String(prefs.rate), (v) => { prefs.rate = Number(v); savePrefs(); replay(() => (keeper.rate = prefs.rate)) }),
        segmented('Sound', [['click', 'Click'], ...(hasMusic ? ([['music', 'Music']] as [Timekeeper['mode'], string][]) : []), ['off', 'Quiet']], () => keeper.mode, (v) => { replay(() => (keeper.mode = prefs.sound = v)); savePrefs() }))),
    h('nav', { className: 'sides', aria: { label: 'Sets before and after' } }, before, after))

  // Changing speed or sound while it runs carries on from the same count.
  const replay = (change: () => void): void => {
    const was = keeper.playing
    const from = starts[set]! + t
    stop()
    change()
    if (was) void play(from, total)
  }

  // ── Swipes
  let x = 0
  let y = 0
  view.addEventListener('touchstart', (e) => {
    const touch = e.touches[0]!
    x = (e.target as HTMLElement).id === 'scrub' || e.touches.length > 1 ? NaN : touch.clientX
    y = touch.clientY
  }, { passive: true })
  view.addEventListener('touchend', (e) => {
    const touch = e.changedTouches[0]!
    const dx = touch.clientX - x
    if (Math.abs(dx) > 48 && Math.abs(touch.clientY - y) < Math.abs(dx) * 0.6) turnTo(set + (dx < 0 ? 1 : -1))
  }, { passive: true })

  show(view)
  refresh()
}

document.addEventListener('keydown', (e) => {
  if (document.querySelector('.sheet') || !document.querySelector('.book') || (e.target as HTMLElement).tagName === 'INPUT') return
  if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
    stop()
    goTo(set + (e.key === 'ArrowRight' ? 1 : -1))
  }
})
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stop()
})
window.addEventListener('resize', () => paint())

// ───────────────────────── All sets, and your own notes

function allSets(): void {
  stop()
  let close = (): void => undefined
  const rows = book.sets.map((s, i) => {
    const dot = book.dots[me]![i]!
    return h('button', { className: 'row', type: 'button', aria: i === set ? { current: 'true' } : {}, onclick: () => { close(); goTo(i) } },
      h('b', {}, s.name),
      h('span', {}, brief(i), h('small', {}, [i ? plural(s.counts, 'count') : 'Start', s.hold ? `hold ${s.hold}` : '', i ? stepLine(i).toLowerCase() : '', notes[personalKey(i)] ? 'my note' : ''].filter(Boolean).join(', '))),
      dot.changed && h('span', { className: 'changed-dot' }, h('span', { className: 'sr' }, `Changed since ${book.since}`)),
      h('em', {}, s.marks.join(' ')))
  })
  close = sheet(`${book.people[me]!.label}, all sets`, [h('p', { className: 'sub' }, [book.title, book.stamp].filter(Boolean).join(', ')), ...rows], () => undefined)
  const here = rows[set]!
  if (here.scrollIntoView) here.scrollIntoView({ block: 'center' })
}

function writeNote(): void {
  stop()
  const id = personalKey(set)
  const text = h('textarea', { value: notes[id] || '', placeholder: 'Guide right to C4. Horn up on 5.', aria: { label: `My note for set ${book.sets[set]!.name}` } })
  let close = (): void => undefined
  const save = h('button', { className: 'big yes', type: 'button', onclick: () => {
    const value = text.value.trim()
    if (value) notes[id] = value
    else delete notes[id]
    keep(`${KEY}notes`, notes)
    close()
    refresh()
  } }, 'Save note')
  close = sheet(`My note, set ${book.sets[set]!.name}`, [h('p', { className: 'sub' }, 'Only on this phone. Nobody else sees it.'), text, save], () => undefined)
  text.focus()
}

// ───────────────────────── Quiz

/** Asks for dots at random, the ones not known yet first. */
function quiz(): void {
  stop()
  const isKnown = (i: number): boolean => !!known[personalKey(i)]
  let asked = -1
  let guess: Pt | null = null
  let answer = false
  let look: Camera | null = null

  const number = h('span', { className: 'number' })
  const meta = h('div', { className: 'meta' })
  const words = h('p', { className: 'words', aria: { live: 'polite' } })
  const foot = h('div', { className: 'foot' })
  const progress = h('strong')
  const picture = canvasOf('Empty field. Tap where your dot is.', (ctx, w, height) => {
    look = look || wholeField(book, prefs.turned, w, height)
    drawScene(ctx, book, look, w, height, { set: asked, t: 0, me, turned: prefs.turned, dark: dark(), facing: 0, quiz: { guess, answer } }, colors)
  })

  const ask = (): void => {
    const all = book.sets.map((_, i) => i)
    const open = all.filter((i) => !isKnown(i))
    if (!open.length) return done()
    const pool = open.length > 1 ? open.filter((i) => i !== asked) : open
    asked = pool[Math.floor(Math.random() * pool.length)]!
    guess = null
    answer = false
    look = null
    draw()
  }
  const mark = (right: boolean): void => {
    if (right) known[personalKey(asked)] = 1
    else delete known[personalKey(asked)]
    keep(`${KEY}known`, known)
    ask()
  }
  const button = (text: string, run: () => void, look = ''): HTMLElement => h('button', { className: `big ${look}`, type: 'button', onclick: run }, text)
  const reveal = (): void => {
    answer = true
    const at = book.dots[me]![asked]!.at
    const w = picture.el.clientWidth
    const height = picture.el.clientHeight
    const pts = guess ? [at, guess] : [at]
    const xs = pts.map((p) => p.x)
    const ys = pts.map((p) => p.y)
    look = { cx: (Math.min(...xs) + Math.max(...xs)) / 2, cy: (Math.min(...ys) + Math.max(...ys)) / 2, scale: Math.min(w / (Math.max(...xs) - Math.min(...xs) + 30), height / (Math.max(...ys) - Math.min(...ys) + 24)) }
    draw()
  }
  const draw = (): void => {
    const s = book.sets[asked]!
    number.textContent = s.name
    number.classList.toggle('long', s.name.length > 3)
    progress.textContent = `${book.sets.filter((_, i) => isKnown(i)).length} of ${plural(book.sets.length, 'set')} known`
    meta.textContent = ''
    words.textContent = ''
    foot.textContent = ''
    if (!answer) {
      meta.append(h('strong', {}, 'Where is your dot?'), guess ? 'Tap again to fix it, then check.' : 'Say it out loud, or tap the field.')
      foot.append(guess ? button('Check', reveal, 'yes wide') : button('Show me', reveal, 'wide'))
    } else {
      const at = book.dots[me]![asked]!.at
      const off = guess ? Math.hypot(guess.x - at.x, guess.y - at.y) : 0
      meta.append(h('strong', {}, !guess ? 'Did you have it?' : off <= 2 ? 'That is it' : `${plural(Math.round(off), 'step')} off`))
      words.append(sideOf(asked), h('br'), depthOf(asked))
      const good = guess !== null && off <= 2
      foot.append(button('Ask again later', () => mark(false), guess && !good ? 'yes' : ''), button('I know this one', () => mark(true), good ? 'yes' : ''))
    }
    picture.draw()
  }
  const done = (): void => {
    const again = (): void => {
      book.sets.forEach((_, i) => delete known[personalKey(i)])
      keep(`${KEY}known`, known)
      quiz()
    }
    show(h('main', { className: 'sheet-in' }, h('h1', { className: 'number long' }, `All ${book.sets.length} sets`), h('p', { className: 'words' }, 'You know every dot in the show.'), h('br'), button('Start over', again), ' ', button('Back to my dots', main, 'yes')))
  }

  picture.el.addEventListener('click', (e) => {
    if (answer || !look) return
    const r = picture.el.getBoundingClientRect()
    guess = toField(look, prefs.turned, r.width, r.height, e.clientX - r.left, e.clientY - r.top)
    // A fingertip covers ten steps of the whole field, so the first tap moves in for a second look.
    if (look.scale < 6) look = { cx: guess.x, cy: guess.y, scale: Math.max(8, r.width / 44) }
    draw()
  })
  paint = picture.draw
  refresh = draw
  show(h('main', { className: 'quiz' },
    h('header', { className: 'top' }, progress, h('button', { className: 'tool', type: 'button', onclick: main }, 'Done')),
    h('section', { className: 'now' }, h('div', { className: 'head' }, number, meta), words),
    h('section', { className: 'field' }, picture.el),
    foot))
  ask()
}

// ───────────────────────── Opening

/** Links get mangled on their way through chat apps; a broken one opens the list of names. */
function plainText(encoded: string): string {
  try {
    return decodeURIComponent(encoded)
  } catch {
    return ''
  }
}
function open(): void {
  const label = plainText(location.hash.slice(1) || root.dataset.open || '').trim().toLowerCase()
  const linked = label ? readers.find((i) => book.people[i]!.label.toLowerCase() === label) : undefined
  const last = recall<string>(`${KEY}me`, '')
  const remembered = last ? readers.find((i) => book.people[i]!.id === last) : undefined
  const who = linked !== undefined ? linked : readers.length === 1 ? readers[0] : remembered
  if (who === undefined) return me < 0 ? choosePerson() : undefined
  if (who === me) return
  me = who
  keep(`${KEY}me`, book.people[me]!.id)
  camera = null
  main()
}
window.addEventListener('hashchange', open)
dress()
open()
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => paint(), () => undefined)
