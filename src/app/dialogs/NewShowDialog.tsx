import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { SECTION_LIBRARY } from '@core/create'
import { FIELD_PRESETS } from '@core/field'
import { BANDS, headcount, PICTURES, sectionsFrom, startShow, type Instrumentation, type Picture, type StartOptions } from '@core/starts'
import type { Section, Show } from '@core/types'
import { plural } from '@core/words'
import { chartTheme } from '@app/chart/theme'
import { RosterReader, type Reading } from '@app/people/RosterReader'
import { ShowPicture } from '@app/people/ShowPicture'
import { SymbolMark } from '@app/people/SymbolMark'
import { useSettings } from '@app/state/settings'
import { useStore } from '@app/state/store'
import { pictureAspect, pictureOf } from '@app/track/picture'
import { Button, Dialog, Field, NumberInput, Segmented, Select } from '@app/ui/kit'
import { FIELD_HINTS, FIELD_OPTIONS, type PresetId } from './fields'
import './new-show.css'

/** A new show has no sections yet. One array for good, so the reader doesn't start over on every render. */
const NONE: Section[] = []
const medium = BANDS.find((b) => b.id === 'medium')!

/** Everything a new show needs, on one screen, with the opening set drawn while you choose. */
export function NewShowDialog({ onClose }: { onClose: () => void }): ReactNode {
  const [title, setTitle] = useState('')
  const [ensemble, setEnsemble] = useState('')
  const [preset, setPreset] = useState<PresetId>('highSchool')
  const [source, setSource] = useState<'counts' | 'roster'>('counts')
  const [counts, setCounts] = useState<Instrumentation>(medium.counts)
  const [reading, setReading] = useState<Reading>({ entries: [], map: {} })
  const [picture, setPicture] = useState<Picture>('arcs')
  const [bpm, setBpm] = useState(144)
  const [sets, setSets] = useState(8)
  const [each, setEach] = useState(16)

  const sections = useMemo(() => (source === 'counts' ? sectionsFrom(counts) : sectionsOf(reading)), [source, counts, reading])
  const total = sections.reduce((n, s) => n + s.count, 0)
  const lost = source === 'roster' ? reading.entries.length - total : 0
  const base = useMemo((): Omit<StartOptions, 'picture'> => ({ title: '', ensemble: '', field: FIELD_PRESETS[preset], bpm: 144, sections, sets: 1, countsPerSet: 16 }), [preset, sections])
  // Drawing the pictures may lag behind fast typing; the numbers never do.
  const late = useDeferredValue(base)
  const shows = useMemo(() => new Map(PICTURES.map((p) => [p.id, startShow({ ...late, picture: p.id })])), [late])
  const seconds = Math.round(((sets - 1) * each * 60) / bpm)

  const take = (id: string): void => {
    const band = BANDS.find((b) => b.id === id)!
    setSource('counts')
    setCounts(band.counts)
    setPreset(band.field ?? (preset === 'floor' ? 'highSchool' : preset))
    if (band.picture) setPicture(band.picture)
  }
  const create = (): void => {
    const show = startShow({ title, ensemble, field: FIELD_PRESETS[preset], bpm, sections, picture, sets, countsPerSet: each })
    // Nothing of it is on disk yet, so the safety copy should start right away.
    useStore.getState().load({ show, dirty: true })
  }
  const same = (c: Instrumentation): boolean => SECTION_LIBRARY.every((s) => (counts[s.code] ?? 0) === (c[s.code] ?? 0))

  return (
    <Dialog
      title="New show"
      onClose={onClose}
      width="min(94vw, 1100px)"
      foot={
        <>
          <span className="left quiet-text" role="status">
            {total ? `${plural(total, 'person', 'people')}, ${plural(sets, 'set')}${sets > 1 ? `, about ${seconds < 90 ? plural(seconds, 'second') : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`} of music` : ''}.` : 'You can add people later.'}
            {' All of this can change later.'}
          </span>
          <Button onClick={onClose}>Cancel</Button>
          <Button look="primary" onClick={create}>Create show</Button>
        </>
      }
    >
      <form className="ns" onSubmit={(e) => {
        e.preventDefault()
        create()
      }}>
        <div className="ns-side">
          <div className="pair">
            <Field label="Show title"><input className="input" data-autofocus value={title} maxLength={120} placeholder="Untitled show" onChange={(e) => setTitle(e.target.value)} /></Field>
            <Field label="Band or ensemble"><input className="input" value={ensemble} maxLength={120} placeholder="Can stay empty" onChange={(e) => setEnsemble(e.target.value)} /></Field>
          </div>
          <div className="ns-who">
            <h3>{source === 'counts' ? `${total} ${total === 1 ? 'person' : 'people'}` : total ? `${plural(total, 'person', 'people')} from the roster` : 'From a roster'}</h3>
            <Segmented label="Who is marching" value={source} onChange={setSource} options={[{ value: 'counts', label: 'Count sections' }, { value: 'roster', label: 'Paste a roster' }]} />
          </div>
          {source === 'counts' ? (
            <>
              <div className="ns-bands" role="group" aria-label="Start from a typical band">
                {BANDS.map((b) => (
                  <button key={b.id} type="button" aria-pressed={same(b.counts)} onClick={() => take(b.id)}>{b.name}<span>{headcount(b.counts)}</span></button>
                ))}
              </div>
              <div className="ns-grid">
                {SECTION_LIBRARY.map((s) => (
                  <label key={s.code} data-none={!counts[s.code]}>
                    <SymbolMark symbol={s.symbol} color={s.color} />
                    <span className="truncate">{s.name}</span>
                    <NumberInput label={`How many ${s.name}`} value={counts[s.code] ?? 0} min={0} max={99} onChange={(n) => setCounts((c) => ({ ...c, [s.code]: n }))} />
                  </label>
                ))}
              </div>
            </>
          ) : (
            <div className="ns-roster">
              <RosterReader sections={NONE} onRead={setReading} />
              {lost > 0 && <p className="quiet-text">{plural(lost, 'person', 'people')} will be left out until their section is matched.</p>}
            </div>
          )}
        </div>
        <div className="ns-main">
          <ShowPicture show={shows.get(picture)!} label={`The opening set: ${PICTURES.find((p) => p.id === picture)!.name}`} />
          <div className="ns-pictures" role="radiogroup" aria-label="Opening set">
            {PICTURES.map((p) => (
              <label key={p.id}>
                <input type="radio" name="picture" checked={picture === p.id} onChange={() => setPicture(p.id)} aria-describedby={`ns-${p.id}`} />
                <Thumb show={shows.get(p.id)!} />
                <strong>{p.name}</strong>
                <span className="visually-hidden" id={`ns-${p.id}`}>{p.hint}</span>
              </label>
            ))}
          </div>
          <div className="ns-rest">
            <Field label="Field" help={FIELD_HINTS[preset]}><Select<PresetId> label="Field" value={preset} options={FIELD_OPTIONS} onChange={setPreset} /></Field>
            <Field label="Tempo"><NumberInput label="Tempo" value={bpm} min={30} max={300} unit="bpm" onChange={setBpm} /></Field>
            <Field label="Sets"><NumberInput label="Sets to start with" value={sets} min={1} max={99} onChange={setSets} /></Field>
            <Field label="Counts each"><NumberInput label="Counts in each set" value={each} min={1} max={128} onChange={setEach} /></Field>
          </div>
        </div>
        <button type="submit" hidden />
      </form>
    </Dialog>
  )
}

/** Names grouped under the sections they were matched to, in score order. */
function sectionsOf({ entries, map }: Reading): StartOptions['sections'] {
  const names = new Map<string, string[]>()
  for (const e of entries) {
    const code = map[e.section]?.replace(/^new:/, '')
    if (code) names.set(code, [...(names.get(code) ?? []), e.name])
  }
  return SECTION_LIBRARY.filter((s) => names.has(s.code)).map((section) => ({ section, count: names.get(section.code)!.length, names: names.get(section.code) }))
}

function Thumb({ show }: { show: Show }): ReactNode {
  const host = useRef<HTMLSpanElement>(null)
  const theme = useSettings((s) => s.theme)
  useEffect(() => {
    // The page swaps its colours after React has rendered.
    const width = Math.min(124, 76 * pictureAspect(show.field))
    const t = window.setTimeout(() => host.current?.replaceChildren(pictureOf(show, show.sets[0]!, width, width / pictureAspect(show.field), chartTheme())), 0)
    return () => window.clearTimeout(t)
  }, [show, theme])
  return <span ref={host} className="ns-thumb" aria-hidden="true" />
}
