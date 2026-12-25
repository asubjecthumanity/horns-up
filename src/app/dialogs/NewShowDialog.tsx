import type { ReactNode } from 'react'
import { Dialog } from '@app/ui/kit'

export function NewShowDialog({ onClose }: { onClose: () => void }): ReactNode {
  return <Dialog title="NewShowDialog" onClose={onClose}>In progress</Dialog>
}
