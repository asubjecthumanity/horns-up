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

export function DialogHost(): ReactNode {
  const dialog = useStore((s) => s.dialog)
  const setUi = useStore((s) => s.setUi)
  const touring = useStore((s) => s.tour !== null && s.screen === 'editor')
  const Content = dialog && DIALOGS[dialog.kind]
  return (
    <>
      {Content && <Content key={dialog.kind} {...dialog.props} onClose={() => setUi({ dialog: null })} />}
      {touring && <Tour />}
    </>
  )
}
