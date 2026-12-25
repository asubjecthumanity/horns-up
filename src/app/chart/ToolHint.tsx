import type { ReactNode } from 'react'
import { FORM_LABELS } from '@core/forms'
import type { FormKind } from '@core/types'
import { useStore } from '@app/state/store'
import { IconButton } from '@app/ui/kit'

const DRAW: Record<FormKind, string> = {
  line: 'Drag from one end to the other. Hold Shift to keep it straight.',
  arc: 'Drag from one end to the other, then pull the middle handle to bend it.',
  curve: 'Click points for the curve to pass through. Double-click to finish.',
  freehand: 'Draw the shape in one stroke.',
  circle: 'Drag from the center out to the rim.',
  ellipse: 'Drag from the center out to a corner.',
  block: 'Drag along the front row.',
  polygon: 'Drag from the center to a corner.',
  star: 'Drag from the center to a point.',
  spiral: 'Drag from the center to the outer end.',
}

/** One line under the top edge saying what the current tool wants next. */
export function ToolHint(): ReactNode {
  const tool = useStore((s) => s.tool)
  const formKind = useStore((s) => s.formKind)
  const n = useStore((s) => s.selection.length)
  const first = useStore((s) => s.setIndex === 0)
  const setUi = useStore((s) => s.setUi)
  if (tool === 'select' || tool === 'hand') return null

  let text: string
  if (tool === 'measure') text = 'Drag between two points, or two performers, to measure.'
  else if (tool === 'ink') text = 'Sketch on this set. Pencil marks never print unless you ask for them.'
  else if (tool === 'prop') text = 'Drag out a rectangle the size of the prop.'
  else if ((tool === 'follow' || tool === 'gate') && first) text = 'This tool moves people into a set. Add a set or go to a later one first.'
  else if (n < (tool === 'gate' ? 1 : 2)) text = `Drag around the performers who will ${tool === 'form' ? `stand on the ${FORM_LABELS[formKind].toLowerCase()}` : 'move together'}.`
  else if (tool === 'form') text = `${DRAW[formKind]} Or press ${window.desk.platform === 'darwin' ? 'Return' : 'Enter'} to place it here.`
  else if (tool === 'follow') text = 'Click the leader, then click along the path. Double-click to finish.'
  else text = 'Click the pivot, then drag around it to swing the line.'

  return (
    <div className="tool-hint" role="status">
      <span>{text}</span>
      <IconButton icon="close" label="Put the tool away" keys="Esc" onClick={() => setUi({ tool: 'select' })} />
    </div>
  )
}
