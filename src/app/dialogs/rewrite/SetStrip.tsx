import { useEffect, useRef, type ReactNode } from 'react'
import type { Show } from '@core/types'
import type { RewritePlan } from '@core/rewrite'
import { plural } from '@core/words'
import { Tip } from '@app/ui/kit'

/** Every set in the show as a bar: how many dots change in it, and whether it needs a look. */
export function SetStrip({ show, plan, at, onGo, changed }: { show: Show; plan: RewritePlan; at: number; onGo: (index: number) => void; changed: ReadonlySet<string> }): ReactNode {
  const strip = useRef<HTMLDivElement>(null)
  const most = Math.max(4, ...plan.sets.map((s) => s.changed))
  useEffect(() => {
    strip.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [at])
  return (
    <div
      ref={strip}
      className="rw-strip"
      role="group"
      aria-label="Sets"
      onKeyDown={(e) => {
        const by = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
        if (!by) return
        e.preventDefault()
        const to = Math.max(0, Math.min(plan.sets.length - 1, at + by))
        onGo(to)
        ;(strip.current!.querySelectorAll('button')[to] as HTMLElement).focus()
      }}
    >
      {plan.sets.map((s, i) => {
        const facts = [
          s.changed ? `${plural(s.changed, 'dot')} change${s.changed === 1 ? 's' : ''}` : 'Nobody moves',
          s.gaps.length && 'the gap shows',
          s.introduced.length && plural(s.introduced.length, 'new problem'),
          changed.has(s.setId) && 'handled its own way',
        ].filter(Boolean)
        return (
          <Tip key={s.setId} text={`Set ${show.sets[i]!.name}: ${facts.join(', ')}`} side="top">
            <button type="button" className="rw-set" aria-current={i === at} tabIndex={i === at ? 0 : -1} aria-label={`Set ${show.sets[i]!.name}. ${facts.join(', ')}`} onClick={() => onGo(i)} data-own={changed.has(s.setId)}>
              <span className="rw-bar"><i style={{ height: s.changed ? `${Math.max(8, (s.changed / most) * 100)}%` : 0 }} /></span>
              <span className="rw-marks">
                {s.gaps.length > 0 && <i className="rw-gap" />}
                {s.introduced.length > 0 && <i className="rw-flag" />}
              </span>
              <span className="rw-set-name">{show.sets[i]!.name}</span>
            </button>
          </Tip>
        )
      })}
    </div>
  )
}
