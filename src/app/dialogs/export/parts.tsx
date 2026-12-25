/** Pieces shared by the export and share windows: who, which sets, pages and scenes to look at, and saving. */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { SymbolMark } from '@app/people/SymbolMark'
import { useStore } from '@app/state/store'
import { Button, Field, IconButton, Segmented, Select, Switch, Tip } from '@app/ui/kit'
import { compileShow } from '@core/motion'
import { takeRevision } from '@core/ops'
import type { Media, PerformerId, Show } from '@core/types'
import { loadPrintFonts } from '@share/fonts'
import { fileSafe } from '@share/names'
import type { Sheets } from '@share/page'
import { paintPage } from '@share/paint'
import { openScene, type Scene, type SceneOptions } from '@share/scene'
import { sameDrill, suggestVersion } from '@share/versions'

// ───────────────────────── Options

export function Toggle({ label, on, onChange, help, disabled }: { label: string; on: boolean; onChange: (on: boolean) => void; help?: string; disabled?: boolean }): ReactNode {
  return (
    <div className="ex-toggle">
      <span>{label}{help && <small>{help}</small>}</span>
      <Switch label={label} on={on} onChange={onChange} disabled={disabled} />
    </div>
  )
}

export function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string; hint?: string }[]; onChange: (v: T) => void }): ReactNode {
  return (
    <div className="ex-choice">
      <span className="field-label">{label}</span>
      <Segmented label={label} value={value} options={options} onChange={onChange} />
    </div>
  )
}

export type Who = { kind: 'all' | 'chosen' } | { kind: 'sections'; ids: string[] }

export function peopleOf(show: Show, who: Who, selection: readonly PerformerId[]): PerformerId[] {
  if (who.kind === 'all') return show.performers.map((p) => p.id)
  const wanted = who.kind === 'chosen' ? new Set(selection) : null
  const sections = who.kind === 'sections' ? new Set(who.ids) : null
  return show.performers.filter((p) => wanted?.has(p.id) || sections?.has(p.sectionId)).map((p) => p.id)
}

export function WhoPicker({ show, who, onChange, label = 'Who' }: { show: Show; who: Who; onChange: (who: Who) => void; label?: string }): ReactNode {
  const chosen = useStore((s) => s.selection.length)
  const sections = useMemo(() => {
    const count = new Map<string, number>()
    for (const p of show.performers) count.set(p.sectionId, (count.get(p.sectionId) ?? 0) + 1)
    return show.sections.filter((s) => count.has(s.id)).map((s) => ({ ...s, people: count.get(s.id)! }))
  }, [show.performers, show.sections])
  return (
    <>
      <Choice label={label} value={who.kind} onChange={(kind) => onChange(kind === 'sections' ? { kind, ids: sections.slice(0, 1).map((s) => s.id) } : { kind })} options={[
        { value: 'all', label: 'Everyone' },
        { value: 'sections', label: 'Sections' },
        ...(chosen ? [{ value: 'chosen' as const, label: `Selected, ${chosen}`, hint: 'The people selected on the chart' }] : []),
      ]} />
      {who.kind === 'sections' && (
        <div className="ex-sections" role="group" aria-label="Sections">
          {sections.map((s) => {
            const on = who.ids.includes(s.id)
            return (
              <label key={s.id}>
                <input type="checkbox" checked={on} onChange={() => onChange({ kind: 'sections', ids: on ? who.ids.filter((id) => id !== s.id) : [...who.ids, s.id] })} />
                <SymbolMark symbol={s.symbol} color={s.color} />
                <span className="truncate">{s.name}</span>
                <span className="ex-quiet">{s.people}</span>
              </label>
            )
          })}
        </div>
      )}
    </>
  )
}

export interface Range { from: number; to: number }
export function SetsPicker({ show, range, onChange }: { show: Show; range: Range; onChange: (range: Range) => void }): ReactNode {
  const here = useStore((s) => s.setIndex)
  const last = show.sets.length - 1
  const [open, setOpen] = useState(false)
  const kind = open ? 'range' : range.from === 0 && range.to === last ? 'all' : range.from === range.to ? 'one' : 'range'
  const options = show.sets.map((s, i) => ({ value: String(i), label: s.name }))
  return (
    <>
      <Choice label="Sets" value={kind} onChange={(k) => {
        setOpen(k === 'range')
        if (k !== 'range') onChange(k === 'all' ? { from: 0, to: last } : { from: here, to: here })
      }} options={[{ value: 'all', label: 'All' }, { value: 'one', label: `Set ${show.sets[kind === 'one' ? range.from : here]?.name ?? ''}`, hint: 'The set you are on' }, { value: 'range', label: 'From, to' }]} />
      {kind === 'range' && (
        <div className="ex-pair">
          <Field label="From set"><Select value={String(range.from)} options={options} onChange={(v) => onChange({ from: Number(v), to: Math.max(Number(v), range.to) })} /></Field>
          <Field label="To set"><Select value={String(range.to)} options={options} onChange={(v) => onChange({ from: Math.min(Number(v), range.from), to: Number(v) })} /></Field>
        </div>
      )}
    </>
  )
}
export const setsIn = ({ from, to }: Range): number[] => Array.from({ length: to - from + 1 }, (_, i) => from + i)

// ───────────────────────── Previews

/** The real pages. What is drawn here is the same list of shapes and words that goes into the PDF. */
export function PagePreview({ sheets, empty }: { sheets: Sheets; empty: string }): ReactNode {
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [ready, setReady] = useState(false)
  const [at, setAt] = useState(0)
  const [near, setNear] = useState(false)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const index = Math.min(at, Math.max(0, sheets.count - 1))

  useEffect(() => void loadPrintFonts().then(() => setReady(true)), [])
  useEffect(() => {
    const watch = new ResizeObserver(([e]) => setSize({ w: e!.contentRect.width, h: e!.contentRect.height }))
    watch.observe(box.current!)
    return () => watch.disconnect()
  }, [])
  useEffect(() => {
    const el = canvas.current
    if (!el || !ready || !sheets.count || !size.w) return
    // One frame later, so clicking through options stays quick on a big show.
    const frame = requestAnimationFrame(() => {
      const page = sheets.page(index)
      const fit = Math.min((size.w - 24) / page.width, (size.h - 24) / page.height)
      // Up close is about the size it comes out of the printer.
      const scale = near ? Math.max(1.5, fit * 1.8) : fit
      paintPage(el, page, scale * devicePixelRatio)
      el.style.width = `${page.width * scale}px`
      el.style.height = `${page.height * scale}px`
    })
    return () => cancelAnimationFrame(frame)
  }, [sheets, index, ready, near, size])

  return (
    <div className="ex-preview">
      <div className="ex-stage" ref={box} data-near={near}>
        {sheets.count ? <canvas ref={canvas} role="img" aria-label={`Preview of page ${index + 1}`} onClick={() => setNear(!near)} /> : <p className="ex-empty">{empty}</p>}
      </div>
      {sheets.count > 0 && (
        <div className="ex-under">
          <IconButton icon="left" label="Previous page" disabled={index === 0} onClick={() => setAt(index - 1)} />
          <span aria-live="polite">{sheets.count === 1 ? 'One page' : `Page ${index + 1} of ${sheets.count}`}</span>
          <IconButton icon="right" label="Next page" disabled={index >= sheets.count - 1} onClick={() => setAt(index + 1)} />
          <Button look="quiet" className="ex-near" onClick={() => setNear(!near)}>{near ? 'Whole page' : 'Look closer'}</Button>
        </div>
      )}
    </div>
  )
}

/** Any moment of the video, or with `stills` each picture that will be saved. */
export function ScenePreview({ show, media, look, range, stills }: { show: Show; media: Media; look: SceneOptions; range: { from: number; to: number }; stills?: number[] }): ReactNode {
  const host = useRef<HTMLDivElement>(null)
  const scene = useRef<Scene | null>(null)
  const [problem, setProblem] = useState('')
  const [part, setPart] = useState(0.3)
  const [at, setAt] = useState(0)
  const index = Math.min(at, (stills?.length ?? 1) - 1)
  const set = stills?.[index]
  const count = set === undefined ? range.from + (range.to - range.from) * part : compileShow(show).spans[set]!.arrive
  const moment = useRef({ count, set })
  moment.current = { count, set }
  // Options arrive as a fresh object on every render; only a real difference is worth a new scene.
  const key = JSON.stringify(look)

  useEffect(() => {
    let gone = false
    setProblem('')
    void openScene(show, media, { ...look, width: 1280, height: 720 }).then(
      (made) => {
        if (gone) return made.dispose()
        scene.current?.dispose()
        scene.current = made
        host.current!.replaceChildren(made.canvas)
        made.draw(moment.current.count, moment.current.set)
      },
      (error: unknown) => !gone && setProblem(error instanceof Error ? error.message : 'The preview could not be drawn.'),
    )
    return () => void (gone = true)
  }, [show, media, key])
  useEffect(() => () => {
    scene.current?.dispose()
    scene.current = null
  }, [])
  useEffect(() => scene.current?.draw(count, set), [count, set])

  return (
    <div className="ex-preview">
      <div className="ex-stage ex-scene">
        <div ref={host} role="img" aria-label="Preview" hidden={!!problem} />
        {problem && <p className="ex-empty">{problem}</p>}
      </div>
      {set === undefined && (
        <div className="ex-under">
          <input type="range" className="ex-slider" min={0} max={0.9999} step={0.001} value={part} aria-label="Look at another moment" onChange={(e) => setPart(Number(e.target.value))} />
        </div>
      )}
      {stills && stills.length > 1 && (
        <div className="ex-under">
          <IconButton icon="left" label="Previous picture" disabled={index === 0} onClick={() => setAt(index - 1)} />
          <span aria-live="polite">Picture {index + 1} of {stills.length}</span>
          <IconButton icon="right" label="Next picture" disabled={index >= stills.length - 1} onClick={() => setAt(index + 1)} />
        </div>
      )}
    </div>
  )
}

// ───────────────────────── Saving

export interface Job {
  title: string
  fileName: string
  kind: { name: string; extension: string }
  /** `report` takes 0 to 1. A different extension than asked for may come back, when this computer cannot make the usual one. */
  make: (report: (done: number) => void, signal: AbortSignal) => Promise<Uint8Array | { bytes: Uint8Array; extension: string }>
}
interface Working { done: number; started: number; stop: AbortController }
interface Saved { path: string; name: string; size: number }

const OPENABLE = new Set(['pdf', 'csv', 'html', 'mp4', 'webm', 'png', 'zip'])
export const fileSize = (bytes: number): string => (bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1000))} KB` : `${(bytes / 1e6).toFixed(bytes < 1e7 ? 1 : 0)} MB`)

function timeLeft({ done, started }: Working): string {
  const spent = (performance.now() - started) / 1000
  if (done < 0.02 || spent < 2) return ''
  const left = (spent * (1 - done)) / done
  return left < 8 ? 'A few seconds left' : left < 90 ? `About ${Math.ceil(left / 10) * 10} seconds left` : `About ${Math.round(left / 60)} minutes left`
}

export function useSaving(): { working: Working | null; saved: Saved | null; save: (job: Job) => Promise<boolean>; stop: () => void; forget: () => void } {
  const [working, setWorking] = useState<Working | null>(null)
  const [saved, setSaved] = useState<Saved | null>(null)
  const running = useRef<AbortController | null>(null)
  // Closing the window is the same as pressing cancel.
  useEffect(() => () => running.current?.abort(), [])

  const save = async (job: Job): Promise<boolean> => {
    const { toast } = useStore.getState()
    const { extension } = job.kind
    const chosen = await window.desk.chooseSavePath({ title: job.title, defaultName: `${fileSafe(job.fileName)}.${extension}`, filters: [{ name: job.kind.name, extensions: [extension] }] })
    if (!chosen) return false
    const stop = new AbortController()
    running.current = stop
    setSaved(null)
    setWorking({ done: 0, started: performance.now(), stop })
    try {
      // Lets the progress bar appear before the work begins.
      await new Promise((resume) => setTimeout(resume, 30))
      const made = await job.make((done) => !stop.signal.aborted && setWorking((w) => w && { ...w, done }), stop.signal)
      if (stop.signal.aborted) return false
      const file = made instanceof Uint8Array ? { bytes: made, extension } : made
      const path = file.extension === extension ? chosen : chosen.replace(/\.[^.\\/]*$/, '') + `.${file.extension}`
      await window.desk.writeFile(path, file.bytes)
      setSaved({ path, name: path.split(/[\\/]/).pop()!, size: file.bytes.length })
      return true
    } catch (error) {
      if (!stop.signal.aborted) toast(error instanceof Error && error.message ? error.message : 'The file could not be saved. Try another folder.', 'bad')
      return false
    } finally {
      running.current = null
      setWorking(null)
    }
  }
  return { working, saved, save, stop: () => running.current?.abort(), forget: () => setSaved(null) }
}

/** The bottom of the window: what will be saved, how far along it is, and where it went. */
export function SaveBar({ saving, facts, action, disabled, onSave, handout }: { saving: ReturnType<typeof useSaving>; facts: string; action: string; disabled: boolean; onSave: () => void; /** Given when the file is for students: offers to remember what they now hold. */ handout?: Show }): ReactNode {
  const { working, saved, stop } = saving
  if (working)
    return (
      <>
        <div className="left ex-progress">
          <progress value={working.done || undefined} max={1} aria-label="Progress" />
          <span>{working.done ? `${Math.round(working.done * 100)}%` : 'Starting'}</span>
          <span className="ex-quiet">{timeLeft(working)}</span>
        </div>
        <Button big onClick={stop}>Cancel</Button>
      </>
    )
  const show = window.desk.platform === 'darwin' ? 'Show in Finder' : window.desk.platform === 'win32' ? 'Show in Explorer' : 'Show in folder'
  return (
    <>
      {saved ? (
        <div className="left ex-saved" role="status">
          <span className="truncate"><strong>{saved.name}</strong> is saved, {fileSize(saved.size)}</span>
          <Button look="quiet" icon="folder" onClick={() => void window.desk.reveal(saved.path)}>{show}</Button>
          {OPENABLE.has(saved.path.split('.').pop()!) && <Button look="quiet" onClick={() => void window.desk.openExternally(saved.path)}>Open</Button>}
          {handout && !sameDrill(handout) && <Tip text="Next time you can print only what changed" side="top"><Button look="quiet" icon="history" onClick={() => keepVersion(suggestVersion(handout))}>Keep as {suggestVersion(handout)}</Button></Tip>}
        </div>
      ) : (
        <span className="left ex-quiet">{facts}</span>
      )}
      <Button look={saved ? 'plain' : 'primary'} big disabled={disabled} onClick={onSave}>{action}</Button>
    </>
  )
}

// ───────────────────────── Versions

/** Offered next to anything that is handed out, because the point of a version is knowing what people already hold. */
export function VersionField({ show, name, onName }: { show: Show; name: string | null; onName: (name: string | null) => void }): ReactNode {
  const same = sameDrill(show)
  if (same) return <p className="ex-note">This is {same.name}, with nothing changed since you kept it.</p>
  return (
    <>
      <Toggle label="Keep this as a version" help="Next time you can print only what changed." on={name !== null} onChange={(on) => onName(on ? suggestVersion(show) : null)} />
      {name !== null && <Field label="Version name"><input className="input" value={name} maxLength={40} onChange={(e) => onName(e.target.value)} /></Field>}
    </>
  )
}
/** Call after a file with a version name on it has been saved. */
export function keepVersion(name: string | null): void {
  const { show, apply } = useStore.getState()
  if (name === null || !show || sameDrill(show)) return
  apply(`Keep ${name.trim() || suggestVersion(show)}`, (s) => takeRevision(s, name.trim() || suggestVersion(s)))
}

export const countsOf = (show: Show, range: Range): { from: number; to: number } => {
  const { spans } = compileShow(show)
  // From one set to another begins standing in the first. A single set shows the way into it.
  const from = range.from === 0 ? 0 : range.from === range.to ? spans[range.from]!.start : spans[range.from]!.arrive
  return { from, to: spans[range.to]!.end }
}
