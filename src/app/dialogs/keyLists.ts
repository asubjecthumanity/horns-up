/** What each single-key tool in state/commands.ts is called. The test keeps the two lists the same length. */
export const TOOL_NAMES: Record<string, string> = {
  v: 'Select and move',
  h: 'Move around the field',
  l: 'Line',
  a: 'Arc',
  c: 'Curve',
  o: 'Circle',
  b: 'Block',
  f: 'Follow the leader',
  g: 'Gate turn',
  m: 'Measure',
  p: 'Pencil',
}

/** Rehearsal mode's own keys. Clicker remotes send Page Up, Page Down, and B or a full stop for their third button. */
export const REHEARSAL_KEYS: { does: string; keys: string[] }[] = [
  { does: 'Run the move, or stop it', keys: ['Space', 'B', '.'] },
  { does: 'Next set', keys: ['→', 'Page Down'] },
  { does: 'Previous set', keys: ['←', 'Page Up'] },
  { does: 'Slower or faster', keys: ['↓', '↑'] },
  { does: 'Repeat this many times', keys: ['1', '2', '4', '8'] },
  { does: 'Metronome on or off', keys: ['M'] },
  { does: 'Leave', keys: ['Esc'] },
]
