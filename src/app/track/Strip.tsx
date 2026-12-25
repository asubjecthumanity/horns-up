import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { compileShow } from '@core/motion'
import { addMark, measureLines, removeMark } from '@core/music'
import { mapSet, slideBoundary } from '@core/ops'
import { pushEdge } from '@core/counts'
import { plural } from '@core/words'
import { useStore } from '@app/state/store'
import { IconButton } from '@app/ui/kit'
import { CountsDialog, type CountsJob } from './CountsDialog'
import type { Rows } from './draw'
import { StripEngine, type Hit, type Tip } from './engine'
import { whereWords } from './NowBlock'
import { chooseRecording, takeMusicFile, useFileDrop, useRecording, type RecordingState } from './recording'
import { trackScale } from './scale'
import { StripMenu } from './StripMenu'
import { setWords } from './words'

export function Strip(): ReactNode {
  const host = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const playhead = useRef<HTMLDivElement>(null)
  const engine = useRef<StripEngine | null>(null)
  const [rows, setRows] = useState<Rows | null>(null)
  const [tip, setTip] = useState<Tip | null>(null)
  const [push, setPush] = useState(false)
  const [menu, setMenu] = useState<{ x: number; y: number; count: number; hit: Hit } | null>(null)
  const [job, setJob] = useState<CountsJob | null>(null)
  const [naming, setNaming] = useState<Naming | null>(null)
  const recording = useRecording()
  const drop = useFileDrop(takeMusicFile)

  useEffect(() => {
    const box = host.current!
    const made = new StripEngine(canvas.current!, playhead.current!, {
      tip: setTip,
      rowsChanged: (next) => setRows((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next)),
    })
    engine.current = made
    made.resize(box.clientWidth, box.clientHeight)
    const stop = made.start()
    const observer = new ResizeObserver(() => made.resize(box.clientWidth, box.clientHeight))
    observer.observe(box)
    const theme = new MutationObserver(made.queue)
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    const wheel = (e: WheelEvent): void => made.wheel(e, e.clientX - box.getBoundingClientRect().left)
    box.addEventListener('wheel', wheel, { passive: false })
    return () => {
      stop()
      observer.disconnect()
      theme.disconnect()
      box.removeEventListener('wheel', wheel)
    }
  }, [])
  useEffect(() => engine.current?.setRecording(recording.loudness, recording.duration), [recording.loudness, recording.duration])
  useEffect(() => {
    if (engine.current) engine.current.push = push
  }, [push])

  const at = (e: { clientX: number; clientY: number }): [number, number] => {
    const r = host.current!.getBoundingClientRect()
    return [e.clientX - r.left, e.clientY - r.top]
  }
  const cursor = (): void => {
    host.current!.style.cursor = engine.current!.cursor
  }
  const down = (e: ReactPointerEvent): void => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button, input')) return
    e.currentTarget.setPointerCapture(e.pointerId)
    engine.current!.pointerDown(...at(e), e.shiftKey)
    cursor()
  }
  const move = (e: ReactPointerEvent): void => {
    engine.current!.pointerMove(...at(e), e.shiftKey)
    cursor()
  }
  const up = (): void => {
    engine.current!.pointerUp()
    cursor()
  }
  const rename = useCallback((index: number) => setNaming({ kind: 'set', index, box: engine.current!.nameBox(index) }), [])
  const renameLetter = useCallback((count: number) => {
    const { top } = engine.current!.rows.ruler
    setNaming({ kind: 'letter', count, box: { left: Math.max(4, trackScale.x(count)), top: top - 3, width: 84 } })
  }, [])
  const openMenu = useCallback((x: number, y: number, count: number, hit: Hit) => {
    setTip(null)
    setMenu({ x, y, count, hit })
  }, [])

  return (
    <>
      <div
        ref={host}
        className="strip"
        data-drop={drop.over}
        {...drop.handlers}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={() => engine.current!.cancel()}
        onPointerLeave={() => engine.current!.leave()}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && engine.current!.cancel()) e.stopPropagation()
        }}
        onDoubleClick={(e) => {
          if ((e.target as HTMLElement).closest('input, button')) return
          const hit = engine.current!.hitAt(...at(e))
          if (hit.kind === 'frame' && hit.part === 'name') rename(hit.index)
          if (hit.kind === 'letter') renameLetter(hit.count)
        }}
        onContextMenu={(e) => {
          if ((e.target as HTMLElement).closest('input')) return
          e.preventDefault()
          const [x, y] = at(e)
          const hit = engine.current!.hitAt(x, y)
          if (hit.kind === 'bar' || hit.kind === 'none' || hit.kind === 'add') return
          openMenu(e.clientX, e.clientY, Math.max(0, Math.min(trackScale.end, Math.round(trackScale.countAt(x)))), hit)
        }}
      >
        <canvas ref={canvas} className="strip-canvas" aria-hidden="true" />
        {rows && (
          <>
            <SetList rows={rows} onRename={rename} onMenu={openMenu} />
            <TimeSlider rows={rows} />
            {!recording.loudness && <NoRecording rows={rows} state={recording.state} />}
          </>
        )}
        <div ref={playhead} className="strip-playhead" style={{ top: rows?.ruler.top }}><i /></div>
        {naming && <NameBox naming={naming} onClose={() => setNaming(null)} />}
      </div>
      {tip && !menu && !naming && <TrackTip tip={tip} strip={host.current!} />}
      <div className="strip-tools" role="toolbar" aria-label="Count track view" aria-orientation="vertical">
        <IconButton icon="fit" label="Show the whole show" tipSide="top" onClick={() => trackScale.fit()} />
        <IconButton icon="add" label="Zoom in on the count track" tipSide="top" onClick={() => trackScale.zoomBy(1.5)} />
        <IconButton icon="minus" label="Zoom out of the count track" tipSide="top" onClick={() => trackScale.zoomBy(1 / 1.5)} />
        <IconButton icon="push" label="Push later sets along when dragging an edge" tipSide="top" pressed={push} onClick={() => setPush(!push)} />
      </div>
      {menu && <StripMenu {...menu} onClose={() => setMenu(null)} onJob={setJob} onRename={rename} onRenameLetter={renameLetter} />}
      {job && <CountsDialog job={job} onClose={() => setJob(null)} />}
    </>
  )
}

/** Stands above the strip, so it never hides the frames it is about. */
function TrackTip({ tip, strip }: { tip: Tip; strip: HTMLElement }): ReactNode {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current!
    el.style.left = `${strip.offsetLeft + Math.max(4, Math.min(strip.clientWidth - el.offsetWidth - 4, tip.x - el.offsetWidth / 2))}px`
  }, [tip, strip])
  return (
    <div ref={ref} className="strip-tip">
      <strong>{tip.title}</strong>
      {tip.lines.map((l) => <span key={l}>{l}</span>)}
    </div>
  )
}

// ───────────────────────── For keyboards and screen readers

/** The frames as a list: arrows move between sets, and everything a drag does has a key. */
function SetList({ rows, onRename, onMenu }: { rows: Rows; onRename: (index: number) => void; onMenu: (x: number, y: number, count: number, hit: Hit) => void }): ReactNode {
  const show = useStore((s) => s.show)
  const setIndex = useStore((s) => s.setIndex)
  const playing = useStore((s) => s.playing)
  // Dragging changes this many times a second; the words can wait until it settles.
  const busy = useStore((s) => s.gesture !== null)
  const settled = useRef(show)
  if (!busy) settled.current = show
  const names = useMemo(() => settled.current.sets.map((set) => `Set ${set.name}, ${plural(set.counts + set.hold, 'count')}`), [settled.current])
  // Working out who moves and what goes wrong takes time for a big band, so only the set being read out is described in full.
  const full = useMemo(() => settled.current.sets[setIndex] && setWords(settled.current, setIndex).join('. '), [settled.current, setIndex])
  const id = (i: number): string => `track-set-${i}`

  const key = (e: KeyboardEvent): void => {
    const s = useStore.getState()
    const change = (by: number): void => {
      if (e.shiftKey) s.apply('Change counts', (sh) => pushEdge(sh, s.setIndex, by), { merge: `counts${s.setIndex}` })
      else s.apply('Change counts', (sh) => slideBoundary(sh, s.setIndex, by), { merge: `edge${s.setIndex}` })
    }
    const by = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (by && (e.shiftKey || e.altKey)) change(by)
    else if (by) s.goToSet(s.setIndex + by)
    else if (e.key === 'Home') s.goToSet(0)
    else if (e.key === 'End') s.goToSet(s.show.sets.length - 1)
    else if (e.key === 'F2' || e.key === 'Enter') onRename(s.setIndex)
    else if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
      const r = e.currentTarget.getBoundingClientRect()
      const span = compileShow(s.show).spans[s.setIndex]!
      onMenu(r.left + Math.max(8, Math.min(r.width - 40, trackScale.x(span.start) + 8)), r.top + 20, Math.round(s.count), { kind: 'frame', index: s.setIndex, part: 'name' })
    } else return
    e.preventDefault()
    e.stopPropagation()
  }

  return (
    <div
      className="strip-sets"
      role="listbox"
      aria-orientation="horizontal"
      aria-label="Sets. Arrow keys move between sets, F2 renames, Shift with arrows changes the counts and pushes later sets, Alt with arrows takes counts from the next set."
      aria-activedescendant={id(setIndex)}
      tabIndex={0}
      aria-busy={playing}
      style={{ top: rows.frames.top, height: rows.frames.height }}
      onKeyDown={key}
    >
      <div className="visually-hidden">
        {names.map((name, i) => <div key={settled.current.sets[i]!.id} id={id(i)} role="option" aria-selected={i === setIndex}>{i === setIndex ? full : name}</div>)}
      </div>
    </div>
  )
}

/** The playhead as a slider over the bars and the waveform. */
function TimeSlider({ rows }: { rows: Rows }): ReactNode {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const write = (): void => {
      const s = useStore.getState()
      if (!ref.current || !s.show) return
      const { set, count, bar } = whereWords(s)
      ref.current.setAttribute('aria-valuemax', String(compileShow(s.show).total))
      ref.current.setAttribute('aria-valuenow', String(Math.round(s.count)))
      ref.current.setAttribute('aria-valuetext', `Set ${set}, ${count}, ${bar}`)
    }
    write()
    return useStore.subscribe((s, before) => {
      if (!s.playing && (s.count !== before.count || s.show !== before.show || before.playing)) write()
    })
  }, [])
  const key = (e: KeyboardEvent): void => {
    const s = useStore.getState()
    const { total } = compileShow(s.show)
    const here = Math.round(s.count)
    const bars = measureLines(s.show.music, total)
    const to: Record<string, number | undefined> = {
      ArrowLeft: here - (e.shiftKey ? 4 : 1),
      ArrowDown: here - 1,
      ArrowRight: here + (e.shiftKey ? 4 : 1),
      ArrowUp: here + 1,
      PageUp: bars.find((b) => b.count > here)?.count ?? total,
      PageDown: bars.findLast((b) => b.count < here)?.count ?? 0,
      Home: 0,
      End: total,
    }
    const next = to[e.key]
    if (next === undefined || e.metaKey || e.ctrlKey) return
    e.preventDefault()
    e.stopPropagation()
    s.goToCount(next)
    trackScale.reveal(useStore.getState().count, useStore.getState().count)
  }
  return (
    <div
      ref={ref}
      className="strip-time"
      role="slider"
      aria-label="Playhead"
      aria-valuemin={0}
      tabIndex={0}
      style={{ top: rows.ruler.top, height: rows.ruler.height + rows.wave.height }}
      onKeyDown={key}
    />
  )
}

function NoRecording({ rows, state }: { rows: Rows; state: RecordingState }): ReactNode {
  return (
    <div className="strip-empty" style={{ top: rows.wave.top, height: rows.wave.height }}>
      {state === 'reading' ? (
        <span role="status">Reading the recording…</span>
      ) : (
        <>
          <span>{state === 'failed' ? 'This recording could not be read.' : 'No recording yet. Drop one here, or'}</span>
          <button type="button" onClick={() => void chooseRecording()}>choose a recording</button>
        </>
      )}
    </div>
  )
}

type Naming = { box: { left: number; top: number; width: number } } & ({ kind: 'set'; index: number } | { kind: 'letter'; count: number })

/** Typing over the name itself. Enter keeps it, Escape does not. */
function NameBox({ naming, onClose }: { naming: Naming; onClose: () => void }): ReactNode {
  const first = useMemo(() => {
    const { show } = useStore.getState()
    return naming.kind === 'set' ? show.sets[naming.index]!.name : (show.music.marks.find((m) => m.count === naming.count)?.label ?? '')
  }, [naming])
  const [text, setText] = useState(first)
  const done = useRef(false)
  const finish = (keep: boolean, byKey = false): void => {
    if (done.current) return
    done.current = true
    // The box is about to go; without this the arrow keys would stop moving between sets.
    if (byKey) document.querySelector<HTMLElement>('.strip-sets')?.focus({ preventScroll: true })
    const next = text.trim()
    const s = useStore.getState()
    if (keep && next !== first) {
      if (naming.kind === 'set' && next) s.apply('Rename set', (show) => mapSet(show, naming.index, (set) => ({ ...set, name: next })))
      if (naming.kind === 'letter') s.apply(next ? 'Rename letter' : 'Remove letter', (show) => ({ ...show, music: next ? addMark(show.music, naming.count, next) : removeMark(show.music, naming.count) }))
    }
    onClose()
  }
  return (
    <input
      className="input strip-name"
      style={naming.box}
      autoFocus
      value={text}
      maxLength={naming.kind === 'set' ? 8 : 24}
      spellCheck={false}
      aria-label={naming.kind === 'set' ? 'Set name' : 'Rehearsal letter'}
      onFocus={(e) => e.target.select()}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => finish(true)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') finish(true, true)
        if (e.key === 'Escape') finish(false, true)
        e.stopPropagation()
      }}
    />
  )
}
