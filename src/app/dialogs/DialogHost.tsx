import type { ComponentType, ReactNode } from 'react'
import { useStore } from '@app/state/store'
import { CountSheet } from './CountSheet'
import { ExportDialog } from './ExportDialog'
import { FindDialog } from './FindDialog'
import { ImportDialog } from './ImportDialog'
import { KeysDialog } from './KeysDialog'
import { ManualDialog } from './ManualDialog'
import { NewShowDialog } from './NewShowDialog'
import { Rehearsal } from './Rehearsal'
import { RewriteDialog } from './RewriteDialog'
import { SampleLoader } from './SampleLoader'
import { ScoreDialog } from './ScoreDialog'
import { SettingsDialog } from './SettingsDialog'
import { ShareDialog } from './ShareDialog'
import { Tour } from './Tour'
import { Trouble } from '@app/ui/Trouble'

/** Opened with setUi({ dialog: { kind, props } }). */
const DIALOGS: Record<string, ComponentType<{ onClose: () => void } & Record<string, unknown>>> = {
  newShow: NewShowDialog,
  import: ImportDialog,
  export: ExportDialog,
  share: ShareDialog,
  settings: SettingsDialog,
  find: FindDialog,
  keys: KeysDialog,
  manual: ManualDialog,
  sample: SampleLoader,
  countSheet: CountSheet,
  score: ScoreDialog as ComponentType<{ onClose: () => void } & Record<string, unknown>>,
  rehearsal: Rehearsal,
  rewrite: RewriteDialog,
}

const failed = (): void => {
  const s = useStore.getState()
  s.setUi({ dialog: null })
  s.toast('That did not work, so it was closed. Your show is not affected.', 'bad')
}

export function DialogHost(): ReactNode {
  const dialog = useStore((s) => s.dialog)
  const setUi = useStore((s) => s.setUi)
  const touring = useStore((s) => s.tour !== null && s.screen === 'editor')
  const Content = dialog && DIALOGS[dialog.kind]
  return (
    <>
      {Content && (
        <Trouble key={dialog.kind} onError={failed}>
          <Content {...dialog.props} onClose={() => setUi({ dialog: null })} />
        </Trouble>
      )}
      {touring && <Tour />}
    </>
  )
}
