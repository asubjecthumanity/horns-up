import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { run } from '@app/state/commands'
import { useSettings } from '@app/state/settings'
import { useStore, type Store } from '@app/state/store'
import { Button, IconButton } from '@app/ui/kit'
import { Icon } from '@app/ui/Icon'
import { TOUR_START, TOUR_STEPS, TOUR_WELCOME, type TourStep } from './tourSteps'
import './tour.css'

const LAST = TOUR_START + TOUR_STEPS.length

const go = (tour: number | null): void => useStore.getState().setUi({ tour })

/** A card that floats beside the work. The whole app stays usable, keyboard included. */
export function Tour(): ReactNode {
  const at = useStore((s) => s.tour)!
  const trackHeight = useSettings((s) => s.trackHeight)
  /** How long the undo list was when the tour began, so the sample can be put back afterwards. */
  const undoFrom = useRef(useStore.getState().past.length)

  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      const s = useStore.getState()
      // Escape first backs out of whatever is under way: a menu, a dialog, a half-drawn shape, a tool, typing.
      const busy = s.gesture || s.dialog || s.tool !== 'select' || document.querySelector('dialog[open], .pop') || document.activeElement?.matches('input, textarea, select')
      if (e.key === 'Escape' && !e.defaultPrevented && !busy) go(null)
    }
    // Capturing, so the state is read before the chart has acted on the same key.
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [])

  return (
    <div className="tour-layer" style={{ '--above-track': `${trackHeight + 16}px` } as CSSProperties}>
      {at === TOUR_WELCOME ? <Welcome /> : at >= LAST ? <Finish undoFrom={undoFrom.current} /> : <Step key={at} at={at} step={TOUR_STEPS[at - TOUR_START]!} />}
    </div>
  )
}

function Welcome(): ReactNode {
  return (
    <section className="tour" data-place="aside" role="dialog" aria-label="Tour">
      <h2>This is Beacon, the sample show</h2>
      <p>Two minutes, 76 people, 20 sets. It is yours to take apart: nothing you do here changes the original.</p>
      <p>Would you like a quick look around? {TOUR_STEPS.length} small things to try, about three minutes.</p>
      <div className="tour-foot">
        <Button look="quiet" onClick={() => go(null)}>Not now</Button>
        <Button look="primary" onClick={() => go(TOUR_START)}>Show me</Button>
      </div>
    </section>
  )
}

function Finish({ undoFrom }: { undoFrom: number }): ReactNode {
  const changed = useStore((s) => s.past.length > undoFrom)
  return (
    <section className="tour" data-place="aside" role="dialog" aria-label="Tour">
      <h2>That is the whole loop</h2>
      <p>Write a set, shape the move, check it, watch it, hand it out. Everything else is on the menus, and Help has the shortcuts.</p>
      {changed && <Button wide icon="undo" onClick={() => {
        const s = useStore.getState()
        s.jumpToHistory(undoFrom)
        s.toast('The sample show is back as it was', 'good')
      }}>Undo what we changed</Button>}
      <div className="tour-foot">
        <Button look="quiet" onClick={() => go(null)}>Keep exploring</Button>
        <Button look="primary" onClick={() => {
          go(null)
          run('file.new')
        }}>Start my own show</Button>
      </div>
    </section>
  )
}

function Step({ at, step }: { at: number; step: TourStep }): ReactNode {
  const [start, setStart] = useState<Store | null>(null)
  const [done, setDone] = useState(false)
  const body = useStore((s) => step.body(s))
  const card = useRef<HTMLElement>(null)
  const ring = useRef<HTMLDivElement>(null)

  useEffect(() => {
    step.begin?.(useStore.getState())
    setStart(useStore.getState())
  }, [step])
  useEffect(() => {
    if (!start || done) return
    const look = (s: Store): void => {
      if (s.show && step.isDone(s, start)) setDone(true)
    }
    return useStore.subscribe(look)
  }, [start, done, step])

  // The window moves under the card: panels open, the chart zooms, the handle is dragged. Follow it.
  useLayoutEffect(() => {
    let last = ''
    const place = (): void => {
      const el = card.current!
      const target = step.target()
      const key = [target?.x, target?.y, target?.width, target?.height, innerWidth, innerHeight, el.offsetHeight].join()
      if (key === last) return
      last = key
      const mark = ring.current!
      mark.hidden = !target
      if (target) Object.assign(mark.style, { left: `${target.x - 4}px`, top: `${target.y - 4}px`, width: `${target.width + 8}px`, height: `${target.height + 8}px`, borderRadius: target.width < 20 ? '50%' : '' })
      const spot = step.card === 'beside' && target ? beside(target, step.clear?.() ?? target, el.offsetWidth, el.offsetHeight) : null
      el.dataset.place = spot ? 'beside' : 'aside'
      Object.assign(el.style, spot ? { left: `${spot.x}px`, top: `${spot.y}px` } : { left: '', top: '' })
    }
    place()
    const timer = window.setInterval(place, 100)
    window.addEventListener('resize', place)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('resize', place)
    }
  }, [step, done, body])

  return (
    <>
      <div ref={ring} className="tour-ring" data-done={done} aria-hidden="true" hidden />
      <section ref={card} className="tour" role="dialog" aria-label="Tour">
        <div className="tour-head">
          <span className="tour-count">{at} of {TOUR_STEPS.length}</span>
          <progress className="tour-bar" max={TOUR_STEPS.length} value={at - (done ? 0 : 1)} aria-label="Tour progress" />
          <IconButton icon="close" label="Leave the tour" keys="Esc" onClick={() => go(null)} />
        </div>
        <h2>{step.title}</h2>
        <div aria-live="polite">
          {done ? <p className="tour-done"><Icon name="check" size={18} />{step.done}</p> : <p>{body}</p>}
        </div>
        <div className="tour-foot">
          <Button look="quiet" disabled={at === TOUR_START} onClick={() => go(at - 1)}>Back</Button>
          {done ? <Button look="primary" onClick={() => go(at + 1)}>{at + 1 === LAST ? 'Finish' : 'Next'}</Button> : <Button onClick={() => go(at + 1)}>Skip</Button>}
        </div>
      </section>
    </>
  )
}

/** The first side with room, never over the thing itself. `clear` is what else to stay off when sitting above or below. */
function beside(t: DOMRect, clear: DOMRect, w: number, h: number): { x: number; y: number } | null {
  const gap = 14
  const edge = 10
  const x = Math.max(edge, Math.min(innerWidth - w - edge, t.x + t.width / 2 - w / 2))
  const y = Math.max(edge, Math.min(innerHeight - h - edge, t.y + t.height / 2 - h / 2))
  const below = clear.bottom + gap
  // Things in the title bar have the whole window under them; to their left is only more title bar.
  if (t.bottom < 48) return { x, y: below }
  if (t.x - gap - w >= edge) return { x: t.x - gap - w, y }
  if (clear.y - gap - h >= edge) return { x, y: clear.y - gap - h }
  if (below + h <= innerHeight - edge) return { x, y: below }
  if (t.right + gap + w <= innerWidth - edge) return { x: t.right + gap, y }
  return null
}
