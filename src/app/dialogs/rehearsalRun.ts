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

export interface Runner {
  run: () => void
  stop: () => void
  /** Stops, and lets go of the store and the player. */
  leave: () => void
}

export function makeRunner(plan: () => Plan, report: (progress: Progress) => void): Runner {
  /**
   * What is under way. It keeps its own set number, because the store's follows the playhead. `timer` is there only
   * while people walk back, and then nothing the playhead does counts: parking it on the set looks just like arriving.
   */
  let live: { pass: number; index: number; clicks: number; timer: ReturnType<typeof setInterval> | null } | null = null

  const end = (): void => {
    if (live?.timer) clearInterval(live.timer)
    live = null
  }
  const stop = (): void => {
    if (!live) return
    const { index } = live
    end()
    report(IDLE)
    useStore.getState().goToSet(index)
  }

  const go = (pass: number): void => {
    end()
    const { index, countOff } = plan()
    const s = useStore.getState()
    s.goToCount(compileShow(s.show).spans[index]!.start)
    player.setCountOff(countOff)
    live = { pass, index, clicks: countOff, timer: null }
    report({ pass, wait: 0, clicks: countOff })
    s.setUi({ playing: true, loop: false })
  }

  /** The move has arrived and held. Go again, wait for people to reset, or finish. */
  const finish = ({ pass, index }: { pass: number; index: number }): void => {
    const { repeats, reset } = plan()
    if (pass >= repeats) return stop()
    // Off the books before the playhead is parked, or the store's news of it would finish the same run twice.
    end()
    useStore.getState().goToSet(index)
    if (!reset) return go(pass + 1)
    let wait = reset
    const timer = setInterval(() => {
      if (--wait > 0) report({ pass, wait, clicks: 0 })
      else go(pass + 1)
    }, 1000)
    live = { pass, index, clicks: 0, timer }
    report({ pass, wait, clicks: 0 })
  }

  const letGo = [
    useStore.subscribe((s, before) => {
      if (!live || live.timer || !before.playing) return
      const { end: over } = compileShow(s.show).spans[live.index]!
      // The last set ends with the show, where the player stops by itself.
      if (s.count >= over - 0.02) finish(live)
      else if (!s.playing) stop()
    }),
    player.subscribe(({ countOff }) => {
      if (!live || live.timer || live.clicks === countOff) return
      live.clicks = countOff
      report({ pass: live.pass, wait: 0, clicks: countOff })
    }),
  ]
  return {
    run: () => go(1),
    stop,
    leave: () => {
      stop()
      letGo.forEach((x) => x())
      player.setCountOff(useSettings.getState().countOff)
    },
  }
}

export function useRun(plan: Plan): { progress: Progress; run: () => void; stop: () => void } {
  const [progress, setProgress] = useState(IDLE)
  const latest = useRef(plan)
  latest.current = plan
  const runner = useRef<Runner | null>(null)
  useEffect(() => {
    const made = (runner.current = makeRunner(() => latest.current, setProgress))
    return made.leave
  }, [])
  return { progress, run: () => runner.current?.run(), stop: () => runner.current?.stop() }
}
