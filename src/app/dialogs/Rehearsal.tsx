import type { ReactNode } from 'react'
import { Dialog } from '@app/ui/kit'

export function Rehearsal({ onClose }: { onClose: () => void }): ReactNode {
  return <Dialog title="Rehearsal" onClose={onClose}>In progress</Dialog>
}
