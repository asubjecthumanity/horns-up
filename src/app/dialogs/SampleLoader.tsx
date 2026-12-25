import { useEffect, useRef, type ReactNode } from 'react'
import { SAMPLE_AUDIO } from '@core/sample/music'
import type { Media } from '@core/types'
import { settleUnsaved } from '@app/state/documents'
import { useSettings } from '@app/state/settings'
import { useStore } from '@app/state/store'
import { TOUR_START, TOUR_WELCOME } from './tourSteps'
import musicUrl from '../../../resources/sample/beacon.m4a?url'

/** Opens the sample show as an unsaved copy. Runs once and leaves; there is nothing to look at but a line of text. */
export function SampleLoader({ onClose, tour = false }: { onClose: () => void; tour?: boolean }): ReactNode {
  const started = useRef(false)
  useEffect(() => {
    if (started.current) return
    started.current = true
    void open(tour).finally(() => {
      if (useStore.getState().dialog?.kind === 'sample') onClose()
    })
  }, [tour, onClose])
  return <p className="tour-opening" role="status">Opening the sample show…</p>
}

async function open(tour: boolean): Promise<void> {
  const s = useStore.getState()
  // Already looking at it: the tour can start right here, on whatever they have made of it.
  if (tour && s.screen === 'editor' && s.show.music.audioId === SAMPLE_AUDIO) return s.setUi({ tour: TOUR_START })
  if (!(await settleUnsaved())) return
  const [{ sampleShow }, audio] = await Promise.all([import('@core/sample'), readMusic()])
  const media: Media = audio ? { [SAMPLE_AUDIO]: { name: 'beacon.m4a', type: 'audio/mp4', data: audio } } : {}
  s.load({ show: sampleShow(), media })
  if (!audio) s.toast('The sample’s music could not be read, so it plays without it.', 'bad')
  const settings = useSettings.getState()
  if (tour) s.setUi({ tour: TOUR_START })
  else if (!settings.toured) s.setUi({ tour: TOUR_WELCOME })
  if (!settings.toured) settings.set({ toured: true })
}

const readMusic = async (): Promise<Uint8Array | null> => {
  try {
    const answer = await fetch(musicUrl)
    return new Uint8Array(await answer.arrayBuffer())
  } catch (e) {
    console.error('Sample music', e)
    return null
  }
}
