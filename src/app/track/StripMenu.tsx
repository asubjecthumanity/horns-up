import type { ReactNode } from 'react'
import { bakeClock, duplicateSet, setSubset, unpinCount } from '@core/counts'
import { compileShow } from '@core/motion'
import { addMark, countToTime, removeMark } from '@core/music'
import { addSet, deleteSet, splitSet } from '@core/ops'
import type { Music, Show } from '@core/types'
import { run } from '@app/state/commands'
import { useStore } from '@app/state/store'
import { undoThis } from '@app/state/undo'
import { MenuList, Popover, type MenuEntry } from '@app/ui/kit'
import type { CountsJob } from './CountsDialog'
import type { Hit } from './engine'

interface Props {
  x: number
  y: number
  /** The count under the pointer. */
  count: number
  hit: Hit
  onClose: () => void
  onJob: (job: CountsJob) => void
  onRename: (index: number) => void
  onRenameLetter: (count: number) => void
}

export function StripMenu({ x, y, count, hit, onClose, onJob, onRename, onRenameLetter }: Props): ReactNode {
  const { show } = useStore.getState()
  const items =
    hit.kind === 'frame' || hit.kind === 'edge' ? setItems(show, hit.index, count, onJob, onRename) : musicItems(show, count, hit, onJob, onRenameLetter)
  return (
    <Popover anchor={{ x, y }} onClose={onClose} label={hit.kind === 'frame' ? `Set ${show.sets[hit.index]!.name}` : `Count ${count}`}>
      <MenuList items={items} onDone={onClose} />
    </Popover>
  )
}

function setItems(show: Show, index: number, count: number, onJob: Props['onJob'], onRename: Props['onRename']): MenuEntry[] {
  const s = useStore.getState()
  const set = show.sets[index]!
  const span = compileShow(show).spans[index]!
  const local = count - span.start
  const splits = index > 0 && local > 0 && local < set.counts
  // Asked for from the keyboard or on the edge, the middle of the frame is the best guess.
  const at = Math.max(span.start, Math.min(span.end, count))
  const go = (label: string, edit: (show: Show) => Show, then = index): void => {
    s.apply(label, edit)
    useStore.getState().goToSet(then)
  }
  return [
    { label: 'Add a set after this', icon: 'add', keys: 'Mod+Enter', run: () => go('Add set', (sh) => addSet(sh, index, set.counts || 16), index + 1) },
    { label: 'Duplicate', icon: 'copy', run: () => go('Duplicate set', (sh) => duplicateSet(sh, index), index + 1) },
    { label: splits ? `Split here, at count ${local} of ${set.counts}` : 'Split here', icon: 'split', disabled: !splits, run: () => go('Split move', (sh) => splitSet(sh, index, local)) },
    'line',
    { label: 'Insert counts…', run: () => onJob({ kind: 'insert', at }) },
    { label: 'Remove counts…', disabled: compileShow(show).total === 0, run: () => onJob({ kind: 'remove', at }) },
    { label: 'Set the hold…', run: () => onJob({ kind: 'hold', index }) },
    'line',
    { label: 'Rename', keys: 'F2', run: () => onRename(index) },
    set.subset
      ? { label: 'Make it a full set', run: () => go('Make full set', (sh) => setSubset(sh, index, false)) }
      : { label: 'Make it a subset', disabled: index === 0, run: () => go('Make subset', (sh) => setSubset(sh, index, true)) },
    { label: 'Open the count sheet', icon: 'sheet', keys: 'Mod+Shift+C', run: () => run('view.countSheet') },
    'line',
    {
      label: 'Delete set',
      icon: 'trash',
      danger: true,
      disabled: show.sets.length < 2,
      run: () => {
        go('Delete set', (sh) => deleteSet(sh, index), Math.min(index, show.sets.length - 2))
        s.toast(`Deleted set ${set.name}`, 'info', undoThis())
      },
    },
  ]
}

function musicItems(show: Show, count: number, hit: Hit, onJob: Props['onJob'], onRenameLetter: Props['onRenameLetter']): MenuEntry[] {
  const s = useStore.getState()
  const music = (label: string, edit: (m: Music) => Music): void => s.apply(label, (sh) => ({ ...sh, music: edit(sh.music) }))
  const letterAt = hit.kind === 'letter' ? hit.count : count
  const letter = show.music.marks.find((m) => m.count === letterAt)
  const pin = hit.kind === 'pin' ? show.music.anchors[hit.index]! : show.music.anchors.find((a) => a.count === count)
  const { total } = compileShow(show)
  return [
    ...(letter
      ? [
          { label: `Rename letter ${letter.label}`, run: () => onRenameLetter(letter.count) },
          { label: `Remove letter ${letter.label}`, run: () => music('Remove letter', (m) => removeMark(m, letter.count)) },
        ]
      : [{ label: `Add letter ${nextLetter(show.music)} at count ${count}`, run: () => music('Add letter', (m) => addMark(m, count, nextLetter(m))) }]),
    { label: 'New tempo from here…', run: () => onJob({ kind: 'tempo', at: count }) },
    { label: 'New time signature from here…', run: () => onJob({ kind: 'meter', at: count }) },
    ...(show.music.audioId
      ? [
          'line' as const,
          pin
            ? { label: 'Remove this sync point', disabled: show.music.anchors.length === 2, run: () => music('Remove sync point', (m) => unpinCount(m, pin.count)) }
            : { label: `Add a sync point at count ${count}`, run: () => music('Add sync point', (m) => pinHere(m, count, total)) },
        ]
      : []),
    'line',
    { label: 'Insert counts here…', run: () => onJob({ kind: 'insert', at: count }) },
    { label: 'Remove counts here…', disabled: count >= total, run: () => onJob({ kind: 'remove', at: count }) },
  ]
}

/** Pins a count where it already falls, ready to be dragged. */
function pinHere(music: Music, count: number, total: number): Music {
  const baked = bakeClock(music, total)
  const time = countToTime(music, count)
  return { ...baked, anchors: [...baked.anchors.filter((a) => a.count !== count), { count, time }].sort((a, b) => a.count - b.count) }
}

/** A, B, … Z, AA, or the next number for scores that count in numbers. */
export function nextLetter(music: Music): string {
  const last = music.marks.at(-1)?.label.trim() ?? ''
  if (/^\d+$/.test(last)) return String(Number(last) + 1)
  if (/^[A-Y]+$/.test(last) && new Set(last).size === 1) return String.fromCharCode(last.charCodeAt(0) + 1).repeat(last.length)
  if (/^Z+$/.test(last)) return 'A'.repeat(last.length + 1)
  return music.marks.length ? String.fromCharCode(65 + Math.min(25, music.marks.length)) : 'A'
}
