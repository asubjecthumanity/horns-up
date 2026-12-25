import type { ReactNode } from 'react'
import { useStore } from '@app/state/store'
import { run } from '@app/state/commands'
import { IconButton, MenuButton } from '@app/ui/kit'

/** What the chart shows, tucked in its corner. */
export function ViewBar(): ReactNode {
  const o = useStore((s) => s.overlays)
  const snap = useStore((s) => s.snap)
  const { setOverlay, setUi } = useStore.getState()
  return (
    <div className="view-bar">
      <MenuButton
        label="Show on the chart"
        icon="eye"
        items={[
          { label: 'Labels', checked: o.labels, run: () => setOverlay({ labels: !o.labels }) },
          { label: 'Names instead of numbers', checked: o.names, run: () => setOverlay({ names: !o.names }) },
          { label: 'Paths into this set', checked: o.paths, run: () => setOverlay({ paths: !o.paths }) },
          { label: 'Colour paths by step size', checked: o.stepHeat, run: () => setOverlay({ stepHeat: !o.stepHeat, paths: true }) },
          { label: 'Previous set', checked: o.ghostPrev, run: () => setOverlay({ ghostPrev: !o.ghostPrev }) },
          { label: 'Next set', checked: o.ghostNext, run: () => setOverlay({ ghostNext: !o.ghostNext }) },
          'line',
          { label: 'Problems', checked: o.problems, run: () => setOverlay({ problems: !o.problems }) },
          { label: 'Form outlines', checked: o.forms, run: () => setOverlay({ forms: !o.forms }) },
          { label: 'Grid', checked: o.grid, run: () => setOverlay({ grid: !o.grid }) },
          { label: 'Pencil marks', checked: o.ink, run: () => setOverlay({ ink: !o.ink }) },
        ]}
      />
      <MenuButton
        label="Snap to grid"
        icon="snap"
        items={[
          { label: 'Snap to whole steps', checked: snap === 1, run: () => setUi({ snap: 1 }) },
          { label: 'Snap to 2 steps', checked: snap === 2, run: () => setUi({ snap: 2 }) },
          { label: 'Snap to 4 steps', checked: snap === 4, run: () => setUi({ snap: 4 }) },
          { label: 'Snap to half steps', checked: snap === 0.5, run: () => setUi({ snap: 0.5 }) },
          { label: 'Snap to quarter steps', checked: snap === 0.25, run: () => setUi({ snap: 0.25 }) },
          { label: 'Don’t snap', checked: snap === 0, run: () => setUi({ snap: 0 }) },
        ]}
      />
      <hr />
      <IconButton icon="minus" label="Zoom out" keys="Mod+-" tipSide="top" onClick={() => run('view.zoomOut')} />
      <IconButton icon="add" label="Zoom in" keys="Mod+=" tipSide="top" onClick={() => run('view.zoomIn')} />
      <IconButton icon="fit" label="Fit field" keys="Mod+0" tipSide="top" onClick={() => run('view.fit')} />
    </div>
  )
}
