import type { ReactNode } from 'react'
import * as ops from '@core/ops'
import { labelWords } from '@core/words'
import { run } from '@app/state/commands'
import { useStore } from '@app/state/store'
import { MenuList, Popover, type MenuEntry } from '@app/ui/kit'

export function ChartMenu({ at, onClose }: { at: { x: number; y: number }; onClose: () => void }): ReactNode {
  const s = useStore.getState()
  const n = s.selection.length
  const later = s.show.sets.length - 1 - s.setIndex
  const items: MenuEntry[] = n
    ? [
        ...(n === 2 ? [{ label: 'Swap these two', icon: 'swap', run: () => run('arrange.swap') } as const] : []),
        ...(n <= 8 ? [{ label: `${labelWords(s.show, s.selection)} left the band…`, icon: 'people', run: () => s.setUi({ dialog: { kind: 'rewrite', props: { mode: 'leave', performerIds: s.selection } } }) } as const] : []),
        { label: 'Select their sections', icon: 'people', run: () => run('edit.selectSection') },
        'line',
        { label: 'Snap to grid', icon: 'snap', keys: 'Mod+G', run: () => run('arrange.snap') },
        { label: 'Cover and dress', icon: 'block', keys: 'Mod+D', disabled: n < 2, run: () => run('arrange.cover') },
        { label: 'Spread evenly', icon: 'spread', keys: 'Mod+E', disabled: n < 3, run: () => run('arrange.distribute') },
        { label: 'Mirror across the 50', icon: 'mirror', keys: 'Mod+Shift+M', run: () => run('arrange.mirror') },
        { label: 'Find the easiest paths', icon: 'shuffle', keys: 'Mod+Shift+A', disabled: s.setIndex === 0 || n < 2, run: () => run('arrange.assign') },
        'line',
        { label: 'Go back to where they were last set', icon: 'undo', disabled: s.setIndex === 0, run: () => s.apply('Hold from last set', (show) => ops.copyPositionsTo(show, s.setIndex - 1, [s.setIndex], s.selection)) },
        { label: 'Stand here in every later set', icon: 'lock', disabled: later === 0, run: () => s.apply('Hold through the end', (show) => ops.copyPositionsTo(show, s.setIndex, Array.from({ length: later }, (_, i) => s.setIndex + 1 + i), s.selection)) },
      ]
    : [
        { label: 'Add set after this one', icon: 'add', keys: 'Mod+Enter', run: () => run('set.add') },
        { label: 'Select everyone', icon: 'people', keys: 'Mod+A', run: () => run('edit.selectAll') },
        { label: 'Fit field', icon: 'fit', keys: 'Mod+0', run: () => run('view.fit') },
        ...(s.show.sets[s.setIndex]!.ink?.length
          ? ['line' as const, { label: 'Erase pencil on this set', icon: 'trash', run: () => s.apply('Erase pencil', (show) => ops.updateSet(show, s.setIndex, { ink: [] })) } as const]
          : []),
      ]
  return <Popover anchor={at} onClose={onClose} label="Chart actions"><MenuList items={items} onDone={onClose} /></Popover>
}
