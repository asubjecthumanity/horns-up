import type { ReactNode } from 'react'
import { Dialog } from '@app/ui/kit'

export function Tour({ onClose }: { onClose: () => void }): ReactNode {
  return <Dialog title="Tour" onClose={onClose}>In progress</Dialog>
}
