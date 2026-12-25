import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import { measureAt } from '@core/music'
import { compileShow } from '@core/motion'
import type { Show } from '@core/types'
import { plural } from '@core/words'
import { ChartCamera } from '@app/chart/camera'
import { themeOf } from '@app/chart/theme'
import { useSettings } from '@app/state/settings'
import { useStore } from '@app/state/store'
import { Button, Field, IconButton, Segmented, Select, Switch } from '@app/ui/kit'
import { audienceName } from '@share/words'
import { drawPicture, reach } from './rehearsalPicture'
import { useRun, type Progress } from './rehearsalRun'
import './rehearsal.css'

const SPEEDS = [0.5, 0.6, 0.7, 0.8, 0.9, 1]
const many = (list: number[]): { value: string; label: string }[] => list.map((n) => ({ value: String(n), label: String(n) }))

/** The whole window for running rehearsal: from the back of a lot, off a projector, or with a clicker in hand. */
export function Rehearsal({ onClose }: { onClose: () => void }): ReactNode {
  const root = useRef<HTMLDialogElement>(null)
  const show = useStore((s) => s.show)
  const rate = useStore((s) => s.rate)
  const metronome = useStore((s) => s.metronome)
  const music = useStore((s) => s.music)
  const { setUi } = useStore.getState()
  const [index, setIndex] = useState(() => useStore.getState().setIndex)
  const [repeats, setRepeats] = useState(1)
  const [reset, setReset] = useState(0)
  const [countOff, setCountOff] = useState<number>(() => useSettings.getState().countOff || 8)
  const [sectionId, setSectionId] = useState('all')
  const [light, setLight] = useState<'day' | 'lot'>(() => (document.documentElement.dataset.theme === 'lot' ? 'lot' : 'day'))
  const { progress, run, stop } = useRun({ index, repeats, countOff, reset })
  const running = progress.pass > 0

  useEffect(() => {
    const before = useStore.getState()
    before.goToSet(before.setIndex)
    // People march to a click here, whatever the desk was set to. Leaving puts the desk back.
    setUi({ metronome: true })
    root.current!.showModal()
    root.current!.focus()
    return () => setUi({ metronome: before.metronome, music: before.music, rate: before.rate, loop: before.loop })
  }, [setUi])

  /** When a set was last turned to by key. */
  const turned = useRef(0)
  const goTo = (i: number): void => {
    turned.current = performance.now()
    const next = Math.max(0, Math.min(show.sets.length - 1, i))
    stop()
    setIndex(next)
    useStore.getState().goToSet(next)
  }
  // Page Up and Page Down are also on the Set menu, which can take the press before this window sees it, or as well.
  const turn = useRef(goTo)
  turn.current = goTo
  const here = useRef(index)
  here.current = index
  useEffect(() => window.desk.onMenu((command) => {
    if (performance.now() - turned.current < 120) return
    if (command === 'set.next') turn.current(here.current + 1)
    if (command === 'set.prev') turn.current(here.current - 1)
  }), [])
  const speed = (by: number): void => {
    const i = SPEEDS.findIndex((s) => s >= rate - 0.001)
    setUi({ rate: SPEEDS[Math.max(0, Math.min(SPEEDS.length - 1, (i < 0 ? SPEEDS.length - 1 : i) + by))]! })
  }

  const onKey = (e: KeyboardEvent): void => {
    e.stopPropagation()
    if (e.metaKey || e.ctrlKey || e.altKey) return
    const el = e.target as HTMLElement
    // A control reached with Tab keeps the keys it needs.
    const own = el.matches('select') || (el.matches('button:focus-visible') && (e.key === ' ' || e.key === 'Enter')) || (!!el.closest('[role="radiogroup"]') && e.key.startsWith('Arrow'))
    if (own) return
    const key = e.key.toLowerCase()
    const acts: Record<string, () => void> = {
      ' ': () => (running ? stop() : run()), b: () => (running ? stop() : run()), '.': () => (running ? stop() : run()),
      arrowright: () => goTo(index + 1), pagedown: () => goTo(index + 1),
      arrowleft: () => goTo(index - 1), pageup: () => goTo(index - 1),
      arrowup: () => speed(1), arrowdown: () => speed(-1),
      m: () => setUi({ metronome: !metronome }),
      1: () => setRepeats(1), 2: () => setRepeats(2), 4: () => setRepeats(4), 8: () => setRepeats(8),
    }
    if (!acts[key]) return
    e.preventDefault()
    if (!e.repeat) acts[key]()
  }

  return (
    <dialog
      ref={root} className="rh" data-platform={window.desk.platform} data-theme={light} aria-label="Rehearsal" tabIndex={-1} onKeyDown={onKey}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      // A clicked button would otherwise keep the next press of the space bar.
      onClick={(e) => e.detail > 0 && (e.target as HTMLElement).closest('button') && root.current!.focus()}
    >
      <header className="rh-top">
        <span className="rh-title truncate">{show.title}</span>
        <Field row label="Show me"><Select label="Show me" value={sectionId} onChange={setSectionId} options={[{ value: 'all', label: 'Everyone' }, ...show.sections.map((s) => ({ value: s.id, label: s.name }))]} /></Field>
        <Segmented label="Light" value={light} onChange={setLight} options={[{ value: 'day', label: 'Sunlight', icon: 'sun' }, { value: 'lot', label: 'Dark', icon: 'moon' }]} />
        <Button onClick={() => void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen())}>Full screen</Button>
        <Button icon="close" onClick={onClose}>Leave</Button>
      </header>
      <Picture show={show} index={index} sectionId={sectionId === 'all' ? null : sectionId} light={light} />
      <Facts show={show} index={index} progress={progress} repeats={repeats} />
      <footer className="rh-foot">
        <div className="rh-step">
          <IconButton icon="left" label="Previous set" keys="Page Up" tipSide="top" disabled={index === 0} onClick={() => goTo(index - 1)} />
          <Button look={running ? 'plain' : 'primary'} className="rh-go" onClick={running ? stop : run}>{running ? 'Stop' : index === 0 ? 'Run the opening' : 'Run this move'}</Button>
          <IconButton icon="right" label="Next set" keys="Page Down" tipSide="top" disabled={index === show.sets.length - 1} onClick={() => goTo(index + 1)} />
        </div>
        <Field label="Times"><Segmented label="Times" value={String(repeats)} onChange={(v) => setRepeats(Number(v))} options={many([1, 2, 4, 8])} /></Field>
        <Field label="To walk back"><Select label="Time to walk back between repeats" value={String(reset)} onChange={(v) => setReset(Number(v))} options={[{ value: '0', label: 'No wait' }, ...[10, 20, 30, 45].map((n) => ({ value: String(n), label: `${n} seconds` }))]} /></Field>
        <Field label="Count-off"><Segmented label="Count-off" value={String(countOff)} onChange={(v) => setCountOff(Number(v))} options={many([0, 4, 8])} /></Field>
        <Field label="Speed"><Select label="Speed" value={String(SPEEDS.find((s) => Math.abs(s - rate) < 0.001) ?? '')} onChange={(v) => setUi({ rate: Number(v) })} options={SPEEDS.map((s) => ({ value: String(s), label: `${Math.round(s * 100)}%` }))} /></Field>
        <Field label="Metronome"><Switch label="Metronome" on={metronome} onChange={(on) => setUi({ metronome: on })} /></Field>
        <Field label="Music"><Switch label="Music" on={music} onChange={(on) => setUi({ music: on })} /></Field>
      </footer>
    </dialog>
  )
}

/** Redraws from the store on every frame, outside React. */
function Picture({ show, index, sectionId, light }: { show: Show; index: number; sectionId: string | null; light: string }): ReactNode {
  const host = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const cam = useMemo(() => new ChartCamera(), [])
  useEffect(() => {
    const el = canvas.current!
    const ctx = el.getContext('2d')!
    const theme = themeOf(host.current!, light === 'lot')
    const compiled = compileShow(show)
    const corners = reach(show)
    let queued = 0
    const draw = (): void => {
      queued = 0
      const s = useStore.getState()
      if (!s.show) return
      const k = window.devicePixelRatio || 1
      ctx.setTransform(k, 0, 0, k, 0, 0)
      drawPicture(ctx, cam, { show, compiled, index, count: s.count, playing: s.playing, sectionId }, theme)
    }
    const ask = (): void => void (queued ||= requestAnimationFrame(draw))
    const size = new ResizeObserver(([entry]) => {
      const { width, height } = entry!.contentRect
      const k = window.devicePixelRatio || 1
      el.width = Math.round(width * k)
      el.height = Math.round(height * k)
      cam.resize(width, height)
      cam.frame(corners)
      draw()
    })
    size.observe(host.current!)
    const stop = useStore.subscribe((s, before) => {
      if (s.count !== before.count || s.playing !== before.playing) ask()
    })
    return () => {
      cancelAnimationFrame(queued)
      size.disconnect()
      stop()
    }
  }, [cam, show, index, sectionId, light])
  return <div ref={host} className="rh-field"><canvas ref={canvas} role="img" aria-label={`Set ${show.sets[index]!.name} on the field`} /></div>
}

/** The numbers people shout across a field. The count is written straight to the page; it changes too often for React. */
function Facts({ show, index, progress, repeats }: { show: Show; index: number; progress: Progress; repeats: number }): ReactNode {
  const set = show.sets[index]!
  const next = show.sets[index + 1]
  const span = compileShow(show).spans[index]!
  const big = useRef<HTMLSpanElement>(null)
  const small = useRef<HTMLSpanElement>(null)
  const { pass, wait, clicks } = progress
  useEffect(() => {
    const write = (): void => {
      // Leaving puts the desk's settings back, which reaches here after the page has gone.
      if (!big.current || !small.current) return
      const { count, playing } = useStore.getState()
      const into = Math.floor(count - span.start + 1e-6) + 1
      const [number, words] =
        wait ? [String(wait), 'seconds to walk back']
        : clicks ? [String(clicks), clicks === 1 ? 'click to go' : 'clicks to go']
        : !playing ? (set.counts ? [String(set.counts), set.hold ? `${set.counts === 1 ? 'count' : 'counts'}, then hold ${set.hold}` : set.counts === 1 ? 'count' : 'counts'] : [String(set.hold), 'counts to hold'])
        : into <= set.counts ? [String(Math.max(1, into)), `of ${set.counts}`]
        : [String(Math.min(set.hold, into - set.counts)), `of ${set.hold}, holding`]
      if (big.current.textContent !== number) big.current.textContent = number!
      if (small.current.textContent !== words) small.current.textContent = words!
    }
    write()
    return useStore.subscribe(write)
  }, [set, span, wait, clicks])

  const first = measureAt(show.music, span.start).measure
  const last = measureAt(show.music, Math.max(span.start, span.end - 1)).measure
  const letter = show.music.marks.findLast((m) => m.count <= span.start)?.label
  const notes = set.notes.filter((n) => n.text.trim())
  return (
    <section className="rh-facts" aria-label="This set">
      <div className="rh-set"><span className="rh-word">Set</span><span className="rh-number" style={{ '--chars': set.name.length } as CSSProperties}>{set.name}</span></div>
      <div className="rh-count" data-live={pass > 0}><span ref={big} className="rh-big" /><span ref={small} className="rh-small" /></div>
      <p className="rh-line">{first === last ? `Bar ${first}` : `Bars ${first} to ${last}`}{letter && `, letter ${letter}`}</p>
      {pass > 0 && repeats > 1 && <p className="rh-line">Time {pass} of {repeats}</p>}
      <p className="rh-line rh-next">{next ? <>Next: set {next.name}, {plural(next.counts, 'count')}{next.hold > 0 && `, hold\u00a0${next.hold}`}</> : 'This is the last set'}</p>
      {notes.length > 0 && <ul className="rh-notes">{notes.map((n) => <li key={n.id}><b>{audienceName(n.audience, show)}:</b> {n.text}</li>)}</ul>}
    </section>
  )
}
