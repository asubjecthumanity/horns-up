import type { ReactNode } from 'react'
import { Dialog } from '@app/ui/kit'

export function ExportDialog({ onClose }: { onClose: () => void }): ReactNode {
  return <Dialog title="ExportDialog" onClose={onClose}>In progress</Dialog>
}
