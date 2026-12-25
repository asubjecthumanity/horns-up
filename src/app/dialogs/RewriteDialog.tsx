import type { ReactNode } from 'react'
import { Dialog } from '@app/ui/kit'

export function RewriteDialog({ onClose }: { onClose: () => void }): ReactNode {
  return <Dialog title="RewriteDialog" onClose={onClose}>In progress</Dialog>
}
