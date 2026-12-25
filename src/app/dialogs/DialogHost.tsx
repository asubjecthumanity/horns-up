import type { ComponentType, ReactNode } from 'react'
import { useStore } from '@app/state/store'
import { ExportDialog } from './ExportDialog'
import { FindDialog } from './FindDialog'
import { ImportDialog } from './ImportDialog'
import { KeysDialog } from './KeysDialog'
import { NewShowDialog } from './NewShowDialog'
import { Rehearsal } from './Rehearsal'
import { RewriteDialog } from './RewriteDialog'
import { SampleLoader } from './SampleLoader'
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
  tour: Tour,
  sample: SampleLoader,
  rehearsal: Rehearsal,
  rewrite: RewriteDialog,
}

export function DialogHost(): ReactNode {
  const dialog = useStore((s) => s.dialog)
  const setUi = useStore((s) => s.setUi)
  const Content = dialog && DIALOGS[dialog.kind]
  return Content ? <Content key={dialog.kind} {...dialog.props} onClose={() => setUi({ dialog: null })} /> : null
}
