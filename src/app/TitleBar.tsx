import type { ReactNode } from 'react'
import { run } from './state/commands'
import { useSettings } from './state/settings'
import { isDirty, useStore, type View } from './state/store'
import { Button, IconButton, Segmented, TextInput } from './ui/kit'

export function TitleBar(): ReactNode {
  const title = useStore((s) => s.show.title)
  const dirty = useStore(isDirty)
  const path = useStore((s) => s.path)
  const view = useStore((s) => s.view)
  const undo = useStore((s) => s.past.at(-1)?.label)
  const redo = useStore((s) => s.future[0]?.label)
  const panelOpen = useStore((s) => s.panelOpen)
  const { setUi, apply } = useStore.getState()
  const theme = useSettings((s) => s.theme)
  return (
    <header className="title-bar" data-platform={window.desk.platform}>
      <div className="title-left">
        <span className="title-name"><TextInput label="Show title" value={title} onCommit={(v) => v.trim() && apply('Rename show', (show) => ({ ...show, title: v.trim() }))} /></span>
        <span className="title-state quiet-text">{dirty ? (path ? 'Unsaved changes' : 'Not saved yet') : 'Saved'}</span>
        <IconButton icon="undo" label={undo ? `Undo ${undo.toLowerCase()}` : 'Nothing to undo'} keys="Mod+Z" disabled={!undo} onClick={() => run('edit.undo')} />
        <IconButton icon="redo" label={redo ? `Redo ${redo.toLowerCase()}` : 'Nothing to redo'} keys={window.desk.platform === 'darwin' ? 'Mod+Shift+Z' : 'Mod+Y'} disabled={!redo} onClick={() => run('edit.redo')} />
      </div>
      <Segmented<View>
        label="View"
        value={view}
        onChange={(v) => setUi({ view: v })}
        options={[
          { value: 'chart', label: 'Chart', icon: 'chart' },
          { value: 'both', label: 'Both', icon: 'both' },
          { value: 'stands', label: 'Stands', icon: 'stands' },
        ]}
      />
      <div className="title-right">
        <IconButton icon={theme === 'lot' ? 'sun' : 'moon'} label={theme === 'lot' ? 'Switch to day colours' : 'Switch to parking-lot colours'} onClick={() => useSettings.getState().set({ theme: theme === 'lot' ? 'day' : 'lot' })} />
        <IconButton icon="help" label="Keyboard shortcuts" keys="Mod+/" onClick={() => run('help.keys')} />
        <Button icon="phone" onClick={() => run('file.share')}>Send to performers</Button>
        <Button icon="print" onClick={() => run('file.export')}>Print</Button>
        <IconButton icon={panelOpen ? 'right' : 'left'} label={panelOpen ? 'Hide the side panel' : 'Show the side panel'} onClick={() => setUi({ panelOpen: !panelOpen })} />
      </div>
    </header>
  )
}
