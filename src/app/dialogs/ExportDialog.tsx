import { useEffect, useState, type KeyboardEvent, type ReactNode } from 'react'
import { useStore } from '@app/state/store'
import { Icon, type IconName } from '@app/ui/Icon'
import { Dialog } from '@app/ui/kit'
import type { Show } from '@core/types'
import { loadChoices, useChoices, type What } from './export/choices'
import { DataOptions, DataPreview, useDataPlan } from './export/DataJob'
import { PaperOptions, usePaperPlan, type PaperKind, type PaperState } from './export/PaperJob'
import { keepVersion, PagePreview, SaveBar, ScenePreview, useSaving, VersionField, type Range } from './export/parts'
import { SceneChoices, useEyes, useScenePlan } from './export/SceneJob'
import './export/export.css'

const KINDS: { what: What; label: string; about: string; icon: IconName }[] = [
  { what: 'cards', label: 'Dot cards', about: 'One for each performer', icon: 'people' },
  { what: 'charts', label: 'Drill charts', about: 'A page for each set', icon: 'chart' },
  { what: 'storyboard', label: 'Storyboard', about: 'The show on a few pages', icon: 'block' },
  { what: 'countsheet', label: 'Count sheet', about: 'Sets, counts and bars', icon: 'sheet' },
  { what: 'video', label: 'Video', about: 'Chart or stands, with music', icon: 'film' },
  { what: 'pictures', label: 'Pictures', about: 'For slides and messages', icon: 'eye' },
  { what: 'data', label: 'Data', about: 'Spreadsheet or OpenMarch', icon: 'push' },
]
const isPaper = (what: What): what is PaperKind => what === 'cards' || what === 'charts' || what === 'storyboard' || what === 'countsheet'

export function ExportDialog(props: { onClose: () => void; what?: unknown; changedSince?: unknown }): ReactNode {
  const show = useStore((s) => s.show)
  const loaded = useChoices((s) => s.loaded)
  useEffect(() => void loadChoices(), [])
  return show && loaded ? <Exporting show={show} {...props} /> : null
}

function Exporting({ show, onClose, what: asked, changedSince }: { show: Show; onClose: () => void; what?: unknown; changedSince?: unknown }): ReactNode {
  const media = useStore((s) => s.media)
  const here = useStore((s) => s.setIndex)
  const { page, choose } = useChoices()
  const since = show.revisions.some((r) => r.id === changedSince) ? (changedSince as string) : ''
  const [what, setWhat] = useState<What>(() => KINDS.find((k) => k.what === asked)?.what ?? (since ? 'cards' : page.what))
  const [paper, setPaper] = useState<PaperState>(() => ({ who: { kind: 'all' }, range: { from: 0, to: show.sets.length - 1 }, since, version: null, privateNotes: false }))
  // A picture is nearly always of the set on screen; everything else is nearly always the whole show.
  const [still, setStill] = useState<Range>({ from: here, to: here })
  const [eyes, setEyes] = useEyes(show)
  const patch = (p: Partial<PaperState>): void => setPaper((s) => ({ ...s, ...p }))
  const saving = useSaving()

  const range = what === 'pictures' ? still : paper.range
  const paperPlan = usePaperPlan(isPaper(what) ? what : null, show, paper)
  const scenePlan = useScenePlan(what === 'video' || what === 'pictures' ? what : null, show, media, range, eyes)
  const dataPlan = useDataPlan(what === 'data', show, paper)
  const plan = paperPlan ?? scenePlan ?? dataPlan
  const ready = paperPlan ? paperPlan.sheets.count > 0 : !!plan

  const go = (next: What): void => {
    setWhat(next)
    saving.forget()
    choose('page', { what: next })
  }
  const keys = (e: KeyboardEvent): void => {
    const by = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
    if (!by) return
    e.preventDefault()
    const i = (KINDS.findIndex((k) => k.what === what) + by + KINDS.length) % KINDS.length
    go(KINDS[i]!.what)
    ;(e.currentTarget.children[i] as HTMLElement).focus()
  }
  const save = async (): Promise<void> => {
    const version = isPaper(what) ? paper.version : null
    if (!plan || !(await saving.save(plan.job))) return
    keepVersion(version)
    patch({ version: null })
  }
  const busy = !!saving.working

  return (
    <Dialog
      title="Print and export"
      onClose={onClose}
      width={1100}
      foot={<SaveBar saving={saving} facts={plan?.facts ?? ''} action={plan?.action ?? 'Save'} disabled={!ready} onSave={() => void save()} handout={what === 'cards' || what === 'charts' ? show : undefined} />}
    >
      <div className="ex">
        <div className="ex-kinds" role="tablist" aria-orientation="vertical" aria-label="What to make" onKeyDown={keys}>
          {KINDS.map((k) => (
            <button key={k.what} type="button" role="tab" id={`ex-${k.what}`} aria-selected={k.what === what} aria-controls="ex-panel" tabIndex={k.what === what ? 0 : -1} disabled={busy} onClick={() => go(k.what)}>
              <Icon name={k.icon} />
              <span>{k.label}<small>{k.about}</small></span>
            </button>
          ))}
        </div>
        <fieldset className="ex-options" id="ex-panel" role="tabpanel" aria-labelledby={`ex-${what}`} disabled={busy}>
          {isPaper(what) && <PaperOptions key={what} kind={what} show={show} state={paper} onState={patch} />}
          {(what === 'video' || what === 'pictures') && <SceneChoices key={what} kind={what} show={show} range={range} onRange={what === 'pictures' ? setStill : (r) => patch({ range: r })} eyes={eyes} onEyes={setEyes} />}
          {what === 'data' && <DataOptions show={show} state={paper} onState={patch} />}
          {(what === 'cards' || what === 'charts') && ready && <VersionField show={show} name={paper.version} onName={(version) => patch({ version })} />}
        </fieldset>
        {paperPlan && <PagePreview key={what} sheets={paperPlan.sheets} empty={paperPlan.empty} />}
        {scenePlan && <ScenePreview key={what} show={show} media={media} look={scenePlan.look} range={scenePlan.counts} stills={scenePlan.stills} />}
        {dataPlan && <DataPreview plan={dataPlan} />}
        {!plan && <div className="ex-preview"><div className="ex-stage"><p className="ex-empty">Add people to the show first.</p></div></div>}
      </div>
    </Dialog>
  )
}
