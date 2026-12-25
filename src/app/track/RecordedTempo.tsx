import type { ReactNode } from 'react'
import { clearAudioMap } from '@core/music'
import { useStore } from '@app/state/store'
import { undoThis } from '@app/state/undo'
import { Button } from '@app/ui/kit'

/** Stands where a tempo could be typed while the recording's beats decide it, so no edit is ever quietly ignored. */
export function RecordedTempo({ onDone }: { onDone?: () => void }): ReactNode {
  const use = (): void => {
    const s = useStore.getState()
    s.apply('Use the tempo list', (show) => ({ ...show, music: clearAudioMap(show.music) }))
    s.toast('The counts follow the tempo list now', 'info', undoThis())
    onDone?.()
  }
  return (
    <div className="recorded-tempo">
      <p>The recording sets the tempo, because its beats are lined up with the counts. To type your own tempo, stop following those beats. The recording stays.</p>
      <Button onClick={use}>Use my own tempo</Button>
    </div>
  )
}
