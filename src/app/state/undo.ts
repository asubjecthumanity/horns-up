import { useStore } from './store'

/** The Undo button for a message about the edit just made. The message can outlive that edit, so it never undoes a newer one. */
export function undoThis(): { label: string; run: () => void } {
  const after = useStore.getState().show
  return {
    label: 'Undo',
    run: () => {
      const s = useStore.getState()
      if (s.show === after) return s.undo()
      s.setUi({ panel: 'versions', panelOpen: true })
      s.toast('You have made other edits since. Pick the step to go back to in the undo list.')
    },
  }
}
