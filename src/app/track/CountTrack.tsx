import type { ReactNode } from 'react'
import { NowBlock } from './NowBlock'
import { Strip } from './Strip'
import './track.css'

/** Storyboard, timeline and count sheet in one strip, with the set you are on beside it. */
export function CountTrack(): ReactNode {
  return (
    <section className="track" aria-label="Count track">
      <NowBlock />
      <Strip />
    </section>
  )
}
