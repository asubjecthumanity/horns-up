import type { ReactNode } from 'react'
import { Dialog } from '@app/ui/kit'

export function KeysDialog({ onClose }: { onClose: () => void }): ReactNode {
  return <Dialog title="KeysDialog" onClose={onClose}>In progress</Dialog>
}
