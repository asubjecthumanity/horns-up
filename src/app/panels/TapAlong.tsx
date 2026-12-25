import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { applyBeats, countToTime, measureAt } from '@core/music'
import { plural } from '@core/words'
import { useStore } from '@app/state/store'
import { undoThis } from '@app/state/undo'
import { settleTaps, tappedBpm, TapPlayer } from '@app/track/taps'
import { trackScale } from '@app/track/scale'
import { Button, Segmented } from '@app/ui/kit'

/** Hands are looser than the beat finder: smaller wobbles than this are not tempo changes. */
const LOOSE = 0.03
/** Seconds of music before the first tap, to pick up the pulse. */
const RUN_UP = 3

/** Plays the recording while someone taps the counts, then lines the show up with what they tapped. */
export function TapAlong({ buffer, onClose }: { buffer: AudioBuffer; onClose: () => void }): ReactNode {
  const music = useStore((s) => s.show.music)
  const [playhead] = useState(() => Math.round(useStore.getState().count))
  const [from, setFrom] = useState<'start' | 'here'>('start')
  const [taps, setTaps] = useState<number[] | null>(null)
  const session = useRef<{ player: TapPlayer; taps: number[]; pressed: number } | null>(null)
  const button = useRef<HTMLButtonElement>(null)
  const first = from === 'here' ? playhead : 0

  const stop = useCallback((): number[] => {
    const got = session.current?.taps ?? []
    session.current?.player.stop()
    session.current = null
    setTaps(null)
    return got
  }, [])
  useEffect(() => () => void stop(), [stop])

  const finish = useCallback((): void => {
    const got = stop()
    const s = useStore.getState()
    if (got.length < 4) return s.toast('Tap at least four counts so the tempo is clear.')
    const { times, snapped, filled } = settleTaps(buffer.getChannelData(0), buffer.sampleRate, got)
    s.apply('Tap along', (show) => ({
      ...show,
      music: applyBeats(first === 0 && from === 'start' && got.length > 32 ? { ...show.music, anchors: [] } : show.music, times, first, LOOSE),
    }))
    const extra = [snapped > times.length / 2 ? 'moved onto the notes you heard' : '', filled ? `${plural(filled, 'missed count')} filled in` : ''].filter(Boolean)
    useStore.getState().toast(`${plural(times.length, 'count')} lined up${extra.length ? `, ${extra.join(', ')}` : ''}.`, 'good', undoThis())
    trackScale.reveal(first, first + 8)
    onClose()
  }, [buffer, first, from, onClose, stop])

  const start = async (): Promise<void> => {
    const s = useStore.getState()
    if (s.playing) s.setUi({ playing: false })
    const at = Math.max(0, countToTime(s.show.music, first) - RUN_UP)
    const player = new TapPlayer(buffer, from === 'start' && at < 2 ? 0 : at, finish)
    session.current = { player, taps: [], pressed: 0 }
    setTaps([])
    await player.start()
    button.current?.focus()
  }

  const tap = useCallback((moment: number): void => {
    const now = session.current
    if (!now) return
    const second = now.player.secondAt(moment)
    if (second <= 0 || second >= buffer.duration || second <= (now.taps.at(-1) ?? 0) + 0.08) return
    now.taps = [...now.taps, second]
    setTaps(now.taps)
  }, [buffer])

  const running = taps !== null
  useEffect(() => {
    if (!running) return
    // Space plays and pauses everywhere else, so take it before anyone hears of it.
    const key = (e: KeyboardEvent): void => {
      if (e.key === ' ') {
        if (!e.repeat) tap(e.timeStamp)
      } else if (e.key === 'Escape') stop()
      else if (e.key === 'Enter' && !(document.activeElement as HTMLElement | null)?.closest('[data-tap-action]')) finish()
      else return
      e.preventDefault()
      e.stopImmediatePropagation()
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [running, tap, stop, finish])

  const place = (count: number): string => {
    const { measure, beat } = measureAt(music, count)
    return measure === 0 ? `Pickup, beat ${beat}` : `Bar ${measure}, beat ${beat}`
  }

  if (!running)
    return (
      <section className="section">
        <header><h3>Tap along</h3></header>
        <p className="quiet-text">The recording plays by itself. Tap the space bar on every count, like clapping along. Taps near a drum hit or a new note move onto it.</p>
        <Segmented label="Where to start" value={from} onChange={setFrom} options={[{ value: 'start', label: 'From the start' }, { value: 'here', label: `From ${place(playhead).toLowerCase()}` }]} />
        <p className="quiet-text">{from === 'start' ? 'Your first tap is the first count of the show.' : `You hear a few seconds before it. Your first tap is ${place(playhead).toLowerCase()}. Stop when it sounds right: later counts keep their place.`}</p>
        <Button look="primary" big icon="play" onClick={() => void start()}>Play and tap</Button>
        <Button onClick={onClose}>Cancel</Button>
      </section>
    )

  const bpm = tappedBpm(taps)
  return (
    <section className="section">
      <header><h3>Tap along</h3><span className="sp-aside">{plural(taps.length, 'tap')}</span></header>
      <button ref={button} type="button" className="mp-tap" onPointerDown={(e) => {
        e.preventDefault()
        tap(e.timeStamp)
      }}>
        <span key={taps.length} className="mp-tap-flash" data-on={taps.length > 0} aria-hidden="true" />
        <strong>{taps.length ? place(first + taps.length - 1) : 'Tap on the first count'}</strong>
        <span>{bpm ? `${Math.round(bpm)} beats a minute` : 'Space bar, or press here'}</span>
      </button>
      <Steadiness taps={taps} />
      <Button look="primary" data-tap-action disabled={taps.length < 4} onClick={finish}>Done, use these taps</Button>
      <div className="pair">
        <Button data-tap-action onClick={() => {
          stop()
          void start()
        }}>Start over</Button>
        <Button data-tap-action onClick={() => {
          stop()
          onClose()
        }}>Cancel</Button>
      </div>
    </section>
  )
}

/** The last taps as a row of dots: level means steady, above the line is early, below is late. */
function Steadiness({ taps }: { taps: number[] }): ReactNode {
  const last = taps.slice(-20)
  const steady = last.length > 3 ? (last.at(-1)! - last[0]!) / (last.length - 1) : 0
  return (
    <div className="mp-steady">
      <svg viewBox="0 0 280 44" role="img" aria-label={steady ? 'How steady your last taps were' : 'Taps will show here'}>
        <path d="M0 22H280" />
        {steady > 0 && last.map((t, i) => {
          const off = (t - (last[0]! + i * steady)) / steady
          return <circle key={t} cx={8 + i * 14} cy={22 + Math.max(-18, Math.min(18, off * 70))} r={i === last.length - 1 ? 5 : 3.2} />
        })}
      </svg>
      <span className="quiet-text">Early above the line, late below</span>
    </div>
  )
}
