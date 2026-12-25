import { memo, type KeyboardEvent, type ReactNode } from 'react'
import { useStore, type Panel } from '@app/state/store'
import { useProblems } from './actions'
import { CheckPanel } from './CheckPanel'
import { MusicPanel } from './MusicPanel'
import { NotesPanel } from './NotesPanel'
import { PeoplePanel } from './PeoplePanel'
import { SetPanel } from './SetPanel'
import { VersionsPanel } from './VersionsPanel'
import './panels.css'

const TABS: { id: Panel; label: string; Body: () => ReactNode }[] = [
  { id: 'set', label: 'Set', Body: SetPanel },
  { id: 'people', label: 'People', Body: PeoplePanel },
  { id: 'check', label: 'Check', Body: CheckPanel },
  { id: 'music', label: 'Music', Body: MusicPanel },
  { id: 'notes', label: 'Notes', Body: NotesPanel },
  { id: 'versions', label: 'Versions', Body: VersionsPanel },
]

export function SidePanel(): ReactNode {
  const panel = useStore((s) => s.panel)
  const setUi = useStore((s) => s.setUi)
  const current = TABS.find((t) => t.id === panel) ?? TABS[0]!
  const onKey = (e: KeyboardEvent<HTMLDivElement>): void => {
    const i = TABS.indexOf(current)
    const to = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : null
    if (to === null) return
    e.preventDefault()
    // Arrow keys elsewhere move people on the field.
    e.stopPropagation()
    const next = TABS[(to + TABS.length) % TABS.length]!
    setUi({ panel: next.id })
    document.getElementById(`sp-tab-${next.id}`)?.focus()
  }
  return (
    <aside className="side-panel sp" aria-label="Details">
      <div className="sp-tabs" role="tablist" aria-label="Details" onKeyDown={onKey}>
        {TABS.map((t) => (
          <button key={t.id} id={`sp-tab-${t.id}`} type="button" role="tab" aria-selected={t === current} aria-controls="sp-body" tabIndex={t === current ? 0 : -1} onClick={() => setUi({ panel: t.id })}>
            {t.label}
            {t.id === 'check' && <ProblemCount />}
          </button>
        ))}
      </div>
      <div key={current.id} id="sp-body" className="sp-body" role="tabpanel" aria-labelledby={`sp-tab-${current.id}`}>
        <current.Body />
      </div>
    </aside>
  )
}

const ProblemCount = memo(function ProblemCount(): ReactNode {
  const { problems } = useProblems()
  if (!problems.length) return null
  const stops = problems.some((p) => p.level === 'stop')
  return (
    <span className="sp-count" data-level={stops ? 'stop' : 'look'}>
      {problems.length > 99 ? '99+' : problems.length}
      <span className="visually-hidden">{problems.length === 1 ? ' problem' : ' problems'}</span>
    </span>
  )
})
