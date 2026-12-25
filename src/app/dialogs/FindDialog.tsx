import type { ReactNode } from 'react'
import { Dialog } from '@app/ui/kit'

export function FindDialog({ onClose }: { onClose: () => void }): ReactNode {
  return <Dialog title="FindDialog" onClose={onClose}>In progress</Dialog>
}
