import type { ReactNode } from 'react'
import { Dialog } from '@app/ui/kit'

export function SampleLoader({ onClose }: { onClose: () => void }): ReactNode {
  return <Dialog title="SampleLoader" onClose={onClose}>In progress</Dialog>
}
