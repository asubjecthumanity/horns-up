import { useState, type ReactNode } from 'react'
import { withScore, type ScoreImport } from '@core/import/score'
import { measureLines } from '@core/music'
import type { Music } from '@core/types'
import { plural } from '@core/words'
import { useStore } from '@app/state/store'
import { Button, Dialog, Switch } from '@app/ui/kit'
import './score.css'

type Part = 'bars' | 'letters' | 'tempo' | 'title'

/** What a MusicXML or MIDI file brings, before any of it is taken. */
export function ScoreDialog({ name, score, onClose }: { name: string; score: ScoreImport; onClose: () => void }): ReactNode {
  const music = useStore((s) => s.show.music)
  const recorded = music.anchors.length > 1
  const [take, setTake] = useState<Record<Part, boolean>>({ bars: true, letters: score.marks.length > 0, tempo: true, title: !!(score.title || score.composer) })
  const bars = barsIn(score)
  const tempos = [...new Set(score.tempo.map((t) => Math.round(t.bpm)))]
  const signatures = [...new Set(score.meters.filter((m) => m.measure > 0).map((m) => `${m.beats}/${m.unit}`))]
  const rows: { part: Part; title: string; detail: string; none?: boolean }[] = [
    { part: 'bars', title: plural(bars, 'bar'), detail: `${signatures.slice(0, 5).join(', ')}${signatures.length > 5 ? ' and more' : ''}. ${plural(score.totalCounts, 'count')}.` },
    { part: 'letters', title: score.marks.length ? plural(score.marks.length, 'rehearsal letter') : 'No rehearsal letters', detail: score.marks.slice(0, 10).map((m) => m.label).join(', ') + (score.marks.length > 10 ? '…' : ''), none: !score.marks.length },
    {
      part: 'tempo',
      title: tempos.length === 1 ? `Tempo ${tempos[0]}` : `Tempo ${Math.min(...tempos)} to ${Math.max(...tempos)}`,
      detail: recorded ? 'Your recording keeps setting the tempo. This is used only without its beats.' : tempos.length > 1 ? plural(score.tempo.length, 'tempo mark') : '',
    },
    ...(score.title || score.composer ? [{ part: 'title' as const, title: score.title || 'Composer', detail: score.composer }] : []),
  ]
  const apply = (): void => {
    const s = useStore.getState()
    s.apply('Import score', (show) => {
      const all = withScore(show.music, score)
      const next: Music = {
        ...show.music,
        ...(take.bars && { meters: all.meters }),
        ...(take.letters && { marks: all.marks }),
        ...(take.tempo && { tempo: all.tempo }),
        ...(take.title && { title: all.title, composer: all.composer }),
      }
      return { ...show, music: next }
    })
    s.toast('Score imported. The bars and letters are under your sets.', 'good')
    onClose()
  }
  return (
    <Dialog title={`Take from ${name}`} width={460} onClose={onClose} foot={<><Button onClick={onClose}>Cancel</Button><Button look="primary" disabled={!Object.values(take).some(Boolean)} onClick={apply}>Import</Button></>}>
      <ul className="score-parts">
        {rows.map((r) => (
          <li key={r.part}>
            <Switch label={r.title} on={take[r.part]} disabled={r.none} onChange={(on) => setTake({ ...take, [r.part]: on })} />
            <span className="score-words"><strong>{r.title}</strong>{r.detail && <span className="quiet-text">{r.detail}</span>}</span>
          </li>
        ))}
      </ul>
      <p className="quiet-text">{music.marks.length || music.meters.length > 1 ? 'These replace the bars, letters and tempo you have now. ' : ''}Notes and parts are left out. Your sets keep their counts.</p>
      {score.warnings.length > 0 && (
        <div className="score-skipped">
          <h3>Check these</h3>
          <ul className="selectable">{score.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
        </div>
      )}
    </Dialog>
  )
}

function barsIn(score: ScoreImport): number {
  const { meters, tempo, marks, totalCounts } = score
  return measureLines({ title: '', composer: '', anchors: [], meters, tempo, marks }, totalCounts).filter((l) => l.measure > 0 && l.count < totalCounts - 1e-6).length
}
