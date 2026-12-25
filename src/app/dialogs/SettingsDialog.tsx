import type { ReactNode } from 'react'
import { Dialog } from '@app/ui/kit'

export function SettingsDialog({ onClose }: { onClose: () => void }): ReactNode {
  return <Dialog title="SettingsDialog" onClose={onClose}>In progress</Dialog>
}
