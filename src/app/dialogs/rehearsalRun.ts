/** Runs one move over and over for a rehearsal: count off, march, hold, stop, give people time to walk back, again. */
import { useEffect, useRef, useState } from 'react'
import { compileShow } from '@core/motion'
import { player } from '@app/audio/player'
import { useSettings } from '@app/state/settings'
import { useStore } from '@app/state/store'

export interface Plan {
  /** The set the move goes into. */
  index: number
  repeats: number
  countOff: number
  /** Seconds between repeats, for walking back. */
  reset: number
}

/** `pass` is which repeat is under way, from 1; 0 when idle. `wait` is the seconds left before the next one. */
export interface Progress { pass: number; wait: number; clicks: number }
const IDLE: Progress = { pass: 0, wait: 0, clicks: 0 }

export function useRun(plan: Plan): { progress: Progress; run: () => void; stop: () => void } {
  const [progress, setProgress] = useState(IDLE)
  const latest = useRef(plan)
  latest.current = plan
  /** The move being run. It keeps its own set number, because the store's follows the playhead. */
  const live = useRef<{ pass: number; index: number; timer: number } | null>(null)

  const stop = (): void => {
    const at = live.current
    if (!at) return
    live.current = null
    window.clearInterval(at.timer)
    setProgress(IDLE)
    useStore.getState().goToSet(at.index)
  }

  const go = (pass: number): void => {
    const { index, countOff } = latest.current
    const s = useStore.getState()
    live.current = { pass, index, timer: 0 }
    s.goToCount(compileShow(s.show).spans[index]!.start)
    player.setCountOff(countOff)
    setProgress({ pass, wait: 0, clicks: countOff })
    s.setUi({ playing: true, loop: false })
  }

  /** The move has arrived and held. Go again, wait for people to reset, or finish. */
  const finish = (): void => {
    const at = live.current!
    const { repeats, reset } = latest.current
    useStore.getState().goToSet(at.index)
    if (at.pass >= repeats) return stop()
    if (!reset) return go(at.pass + 1)
    let wait = reset
    setProgress({ pass: at.pass, wait, clicks: 0 })
    at.timer = window.setInterval(() => {
      if (--wait > 0) return setProgress({ pass: at.pass, wait, clicks: 0 })
      window.clearInterval(at.timer)
      go(at.pass + 1)
    }, 1000)
  }

  const act = useRef({ finish, stop })
  act.current = { finish, stop }
  useEffect(() => {
    const stops = [
      useStore.subscribe((s, before) => {
        const at = live.current
        if (!at || at.timer || !before.playing) return
        const { end } = compileShow(s.show).spans[at.index]!
        // The last set ends with the show, where the player stops by itself.
        if (s.count >= end - 0.02) act.current.finish()
        else if (!s.playing) act.current.stop()
      }),
      player.subscribe(({ countOff }) => {
        if (live.current) setProgress((p) => (p.clicks === countOff ? p : { ...p, clicks: countOff }))
      }),
    ]
    return () => {
      stops.forEach((x) => x())
      window.clearInterval(live.current?.timer)
      if (live.current) useStore.getState().goToSet(live.current.index)
      live.current = null
      player.setCountOff(useSettings.getState().countOff)
    }
  }, [])

  return { progress, run: () => go(1), stop }
}
