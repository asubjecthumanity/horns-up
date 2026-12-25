import type { ReactNode } from 'react'
import { Dialog } from '@app/ui/kit'

export function ImportDialog({ onClose }: { onClose: () => void }): ReactNode {
  return <Dialog title="ImportDialog" onClose={onClose}>In progress</Dialog>
}
