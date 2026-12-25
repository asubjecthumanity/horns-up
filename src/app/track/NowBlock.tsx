import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { compileShow } from '@core/motion'
import { measureAt, setTempo } from '@core/music'
import { plural } from '@core/words'
import { player } from '@app/audio/player'
import { run } from '@app/state/commands'
import { useSettings } from '@app/state/settings'
import { useStore, type Store } from '@app/state/store'
import { IconButton, MenuList, Popover, Select, Tip } from '@app/ui/kit'
import { tempoAt } from './draw'
import { RecordedTempo } from './RecordedTempo'
import { letterWords } from './words'

const SPEEDS = [50, 60, 70, 75, 80, 90, 100, 110, 125]

/** The count being marched: while playing the one that is sounding, when stopped the one just finished. */
export const soundingCount = (count: number, playing: boolean): number => (playing ? Math.floor(count + 1e-6) : Math.max(0, Math.ceil(count - 1e-6) - 1))

export function whereWords(s: Pick<Store, 'show' | 'count' | 'setIndex' | 'playing'>): { set: string; count: string; bar: string; letter: string } {
  const { show } = s
  const span = compileShow(show).spans[s.setIndex]!
  const set = show.sets[s.setIndex]!
  const at = soundingCount(s.count, s.playing)
  const held = at - span.arrive + 1
  const place = measureAt(show.music, at)
  const letter = show.music.marks.findLast((m) => m.count <= at + 1e-6)?.label
  return {
    set: set.name,
    count: held > 0 && set.hold ? `hold ${Math.min(held, set.hold)} of ${set.hold}` : set.counts ? `count ${Math.max(1, Math.min(set.counts, at - span.start + 1))} of ${set.counts}` : 'opening set',
    bar: `${place.measure === 0 ? 'pickup' : `bar ${place.measure}`}, beat ${place.beat}`,
    letter: letter ? letterWords(letter) : '',
  }
}

export function NowBlock(): ReactNode {
  return (
    <div className="now">
      <Where />
      <Transport />
      <div className="now-row">
        <Speed />
        <Tempo />
        <IconButton icon="sheet" label="Count sheet" keys="Mod+Shift+C" tipSide="top" onClick={() => run('view.countSheet')} />
      </div>
    </div>
  )
}

/** Changes on every frame of playback, so it writes straight into the page instead of rendering. */
function Where(): ReactNode {
  const set = useRef<HTMLSpanElement>(null)
  const count = useRef<HTMLSpanElement>(null)
  const bar = useRef<HTMLSpanElement>(null)
  const letter = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    let clicksLeft = 0
    const put = (el: HTMLElement | null, text: string): void => {
      if (el && el.textContent !== text) el.textContent = text
    }
    const write = (s: Store): void => {
      if (!s.show) return
      const words = whereWords(s)
      put(set.current, words.set)
      set.current?.setAttribute('data-long', String(Math.min(6, words.set.length)))
      put(count.current, clicksLeft ? `${plural(clicksLeft, 'click')} to go` : words.count)
      count.current?.toggleAttribute('data-clicks', clicksLeft > 0)
      put(bar.current, words.bar)
      put(letter.current, words.letter)
    }
    write(useStore.getState())
    const stops = [
      useStore.subscribe((s, before) => {
        // Paused before the music began: the clicks still to come never will.
        if (!s.playing) clicksLeft = 0
        if (s.count !== before.count || s.show !== before.show || s.setIndex !== before.setIndex || s.playing !== before.playing) write(s)
      }),
      // The count stands still during the count-off, so the store has nothing to say about it.
      player.subscribe(({ countOff, playing }) => {
        const left = playing ? countOff : 0
        if (left === clicksLeft) return
        clicksLeft = left
        write(useStore.getState())
      }),
    ]
    return () => stops.forEach((stop) => stop())
  }, [])
  return (
    <div className="now-where">
      <span className="now-set"><span className="visually-hidden">Set </span><span ref={set} className="now-name" /></span>
      <span className="now-words">
        <span ref={count} className="now-count" />
        <span ref={bar} />
        <span ref={letter} className="now-letter" />
      </span>
    </div>
  )
}

function Transport(): ReactNode {
  const playing = useStore((s) => s.playing)
  const loop = useStore((s) => s.loop)
  const metronome = useStore((s) => s.metronome)
  const music = useStore((s) => s.music)
  const setUi = useStore((s) => s.setUi)
  return (
    <div className="now-row" role="toolbar" aria-label="Playback">
      <IconButton icon="toStart" label="Back to the start" tipSide="top" onClick={() => run('play.start')} />
      <Tip text={playing ? 'Pause' : 'Play'} keys="Space" side="top">
        <button type="button" className="btn primary now-play" aria-label={playing ? 'Pause' : 'Play'} onClick={() => run('play.toggle')}>
          <PlayGlyph playing={playing} />
        </button>
      </Tip>
      <IconButton icon="loop" label="Loop this set" tipSide="top" pressed={loop} onClick={() => setUi({ loop: !loop })} />
      <IconButton icon="metronome" label="Metronome" tipSide="top" pressed={metronome} onClick={() => setUi({ metronome: !metronome })} />
      <CountOff />
      <IconButton icon="speaker" label="Music" tipSide="top" pressed={music} onClick={() => setUi({ music: !music })} />
    </div>
  )
}

const COUNT_OFFS = [0, 4, 8] as const

/** Clicks before playback starts, so people can step off together. Shown as its number, lit when it is on. */
function CountOff(): ReactNode {
  const clicks = useSettings((s) => s.countOff)
  const set = useSettings((s) => s.set)
  const button = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  return (
    <>
      <Tip text={clicks ? `Count-off: ${clicks} clicks first` : 'Count-off'} side="top">
        <button ref={button} type="button" className="icon-btn now-count-off" data-on={clicks > 0} aria-haspopup="menu" aria-expanded={open} aria-label={`Count-off, ${clicks ? `${clicks} clicks` : 'none'}`} onClick={() => setOpen(!open)}>
          {clicks || 4}
        </button>
      </Tip>
      {open && (
        <Popover anchor={button} onClose={close} label="Count-off">
          <MenuList onDone={close} items={COUNT_OFFS.map((n) => ({ label: n ? `Count off ${n} clicks first` : 'No count-off', checked: n === clicks, run: () => set({ countOff: n }) }))} />
        </Popover>
      )}
    </>
  )
}

const PlayGlyph = ({ playing }: { playing: boolean }): ReactNode => (
  <svg width="16" height="16" viewBox="0 0 18 18" fill="currentColor" aria-hidden="true">
    {playing ? <path d="M4 3h3.6v12H4zM10.4 3H14v12h-3.6z" /> : <path d="M4.5 2.4v13.2L15.5 9z" />}
  </svg>
)

function Speed(): ReactNode {
  const rate = useStore((s) => s.rate)
  const setUi = useStore((s) => s.setUi)
  return (
    <Tip text="Playback speed. The pitch stays the same." side="top">
      <span className="now-speed">
        <Select label="Playback speed" value={String(Math.round(rate * 100))} options={SPEEDS.map((v) => ({ value: String(v), label: `${v}%` }))} onChange={(v) => setUi({ rate: Number(v) / 100 })} />
      </span>
    </Tip>
  )
}

const tidy = (bpm: number): string => String(Math.round(bpm * 10) / 10)

/** Hands over the tempo under the playhead whenever it may have changed, without rendering. */
function useTempoHere(write: (bpm: number | null) => void): void {
  useEffect(() => {
    const tell = (s: Store): void => {
      if (s.show) write(tempoAt(s.show.music, soundingCount(s.count, s.playing)))
    }
    tell(useStore.getState())
    return useStore.subscribe((s, before) => {
      if (s.count !== before.count || s.show?.music !== before.show?.music || s.playing !== before.playing) tell(s)
    })
  }, [write])
}

function Tempo(): ReactNode {
  return useStore((s) => s.show.music.anchors.length > 1) ? <HeardTempo /> : <TypedTempo />
}

/** With the beats lined up the recording decides. Pressing says so, and offers the way out. */
function HeardTempo(): ReactNode {
  const button = useRef<HTMLButtonElement>(null)
  const number = useRef<HTMLSpanElement>(null)
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  useTempoHere(useCallback((bpm) => {
    const text = bpm === null ? '' : String(Math.round(bpm))
    if (number.current!.textContent !== text) number.current!.textContent = text
  }, []))
  return (
    <>
      <Tip text="Tempo here, from the recording" side="top">
        <button ref={button} type="button" className="now-tempo now-heard" aria-label="Tempo, set by the recording" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span ref={number} />
          <span className="unit" aria-hidden="true">bpm</span>
        </button>
      </Tip>
      {open && <Popover anchor={button} onClose={close} label="Tempo from the recording"><RecordedTempo onDone={close} /></Popover>}
    </>
  )
}

/** The tempo under the playhead. Typing changes the tempo that is in force there. */
function TypedTempo(): ReactNode {
  const input = useRef<HTMLInputElement>(null)
  useTempoHere(useCallback((bpm) => {
    const el = input.current!
    const text = bpm === null ? '' : tidy(bpm)
    if (document.activeElement !== el && el.value !== text) el.value = text
  }, []))
  const here = (): number => soundingCount(useStore.getState().count, useStore.getState().playing)
  const put = (bpm: number): void => useStore.getState().apply('Change tempo', (show) => ({ ...show, music: setTempo(show.music, bpm, here()) }), { merge: 'tempo' })
  const commit = (): void => {
    const s = useStore.getState()
    const typed = Number(input.current!.value.replace(',', '.'))
    const now = tempoAt(s.show.music, here())
    if (typed > 0 && now !== null && Math.abs(typed - now) > 0.05) put(typed)
    // Show what was really taken: 1200 is not a tempo.
    input.current!.value = tidy(tempoAt(useStore.getState().show.music, here()) ?? 0)
  }
  return (
    <Tip text="Tempo here" side="top">
      <span className="now-tempo">
        <input
          ref={input}
          className="input"
          inputMode="decimal"
          aria-label="Tempo at the playhead, in beats per minute"
          onFocus={(e) => e.target.select()}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit()
            if (e.key === 'Escape') {
              e.currentTarget.value = tidy(tempoAt(useStore.getState().show.music, here()) ?? 0)
              e.currentTarget.blur()
            }
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
              e.preventDefault()
              const next = Number(e.currentTarget.value) + (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : 1)
              if (!(next > 0)) return
              put(next)
              e.currentTarget.value = tidy(next)
            }
          }}
        />
        <span className="unit" aria-hidden="true">bpm</span>
      </span>
    </Tip>
  )
}
