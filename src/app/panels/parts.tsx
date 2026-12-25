import { useState, type ReactNode } from 'react'
import type { Section } from '@core/types'
import { Icon } from '@app/ui/Icon'

/** Which folds the person has opened or closed, kept while the app runs. */
const folds = new Map<string, boolean>()

/** A titled block. With `fold` it opens and closes, and `aside` still tells the story while it is closed. */
export function Block({ title, aside, fold, startOpen = false, children }: { title: string; aside?: ReactNode; fold?: boolean; startOpen?: boolean; children: ReactNode | (() => ReactNode) }): ReactNode {
  const [open, setOpen] = useState(() => !fold || (folds.get(title) ?? startOpen))
  const toggle = (): void => {
    folds.set(title, !open)
    setOpen(!open)
  }
  return (
    <section className="section sp-block" data-open={open}>
      {fold ? (
        <h3 className="sp-fold">
          <button type="button" aria-expanded={open} onClick={toggle}>
            <Icon name={open ? 'down' : 'right'} size={14} />
            <span>{title}</span>
            {aside && <span className="sp-aside">{aside}</span>}
          </button>
        </h3>
      ) : (
        <header>
          <h3>{title}</h3>
          {aside && <span className="sp-aside">{aside}</span>}
        </header>
      )}
      {open && (typeof children === 'function' ? children() : children)}
    </section>
  )
}

/** A section's colour next to its people. Decorative: the words beside it say the same. */
export const Swatch = ({ section }: { section: Section | undefined }): ReactNode => <span className="sp-swatch" aria-hidden="true" style={{ background: section?.color ?? 'var(--ink-3)' }} />

/** Short facts, one per line: a name and its value. */
export function Facts({ items }: { items: [string, ReactNode][] }): ReactNode {
  return (
    <dl className="sp-facts">
      {items.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
    </dl>
  )
}
