import type { ReactNode } from 'react'
import { Dialog } from '@app/ui/kit'

export function ShareDialog({ onClose }: { onClose: () => void }): ReactNode {
  return <Dialog title="ShareDialog" onClose={onClose}>In progress</Dialog>
}
