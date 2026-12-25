import { useCallback, useRef, useState, type ReactNode } from 'react'
import { FORM_LABELS } from '@core/forms'
import type { FormKind } from '@core/types'
import { useStore, type Tool } from '@app/state/store'
import { Icon, type IconName } from '@app/ui/Icon'
import { IconButton, Popover, Tip } from '@app/ui/kit'

const FORMS: { kind: FormKind; key?: string }[] = [
  { kind: 'line', key: 'L' }, { kind: 'arc', key: 'A' }, { kind: 'curve', key: 'C' }, { kind: 'circle', key: 'O' }, { kind: 'block', key: 'B' },
  { kind: 'ellipse' }, { kind: 'polygon' }, { kind: 'star' }, { kind: 'spiral' }, { kind: 'freehand' },
]
const COMMON = FORMS.slice(0, 5)
const REST = FORMS.slice(5)

export function ToolRail(): ReactNode {
  const tool = useStore((s) => s.tool)
  const formKind = useStore((s) => s.formKind)
  const setUi = useStore((s) => s.setUi)
  const pick = (t: Tool): void => setUi({ tool: tool === t && t !== 'select' ? 'select' : t })
  const button = (t: Tool, icon: IconName, label: string, keys: string): ReactNode => (
    <IconButton icon={icon} label={label} keys={keys} tipSide="right" pressed={tool === t} onClick={() => pick(t)} />
  )
  const more = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  const extra = REST.find((f) => f.kind === formKind)
  const form = (kind: FormKind, key?: string): ReactNode => (
    <IconButton key={kind} icon={kind} label={FORM_LABELS[kind]} keys={key} tipSide="right" pressed={tool === 'form' && formKind === kind} onClick={() => setUi(tool === 'form' && formKind === kind ? { tool: 'select' } : { tool: 'form', formKind: kind })} />
  )
  return (
    <nav className="tool-rail" aria-label="Tools">
      {button('select', 'select', 'Select and move', 'V')}
      {button('hand', 'hand', 'Move around the field', 'H')}
      <hr />
      {COMMON.map((f) => form(f.kind, f.key))}
      {tool === 'form' && extra && form(extra.kind)}
      <Tip text="More shapes" side="right">
        <button ref={more} type="button" className="icon-btn" aria-label="More shapes" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="more" /></button>
      </Tip>
      <hr />
      {button('follow', 'follow', 'Follow the leader', 'F')}
      {button('gate', 'gate', 'Gate turn', 'G')}
      <hr />
      {button('prop', 'prop', 'Add a prop', '')}
      {button('measure', 'measure', 'Measure', 'M')}
      {button('ink', 'pencil', 'Pencil', 'P')}
      {open && (
        <Popover anchor={more} onClose={close} label="More shapes">
          {REST.map((f) => (
            <button key={f.kind} type="button" className="menu-item" role="menuitem" onClick={() => {
              setUi({ tool: 'form', formKind: f.kind })
              close()
            }}>
              <Icon name={f.kind} size={16} />
              {FORM_LABELS[f.kind]}
            </button>
          ))}
        </Popover>
      )}
    </nav>
  )
}
