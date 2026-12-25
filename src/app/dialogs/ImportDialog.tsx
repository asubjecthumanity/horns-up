import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { APP_NAME } from '@core/brand'
import { ENVISION_STEPS, EXPLAINED, PYWARE_STEPS, READABLE, type Advice } from '@core/import/kinds'
import { plural } from '@core/words'
import { Columns, missing } from '@app/import/Columns'
import { messageOf, readFile, readText, type Source } from '@app/import/read'
import { firstChoices, Review, useResult, type Choices } from '@app/import/Review'
import { settleUnsaved } from '@app/state/documents'
import { useStore } from '@app/state/store'
import { Icon } from '@app/ui/Icon'
import { Button, Dialog } from '@app/ui/kit'
import './ImportDialog.css'

type Step =
  | { at: 'choose'; advice?: Advice; name?: string }
  | { at: 'reading'; name: string; done: number; pages: number }
  | { at: 'columns'; source: Extract<Source, { kind: 'table' }> }
  | { at: 'review'; source: Source; choices: Choices }

const TITLE = 'Bring in a show'

/** Brings in drill from other programs: coordinate sheets, spreadsheets and OpenMarch files. */
export function ImportDialog({ onClose }: { onClose: () => void }): ReactNode {
  const [step, setStep] = useState<Step>({ at: 'choose' })
  const [pasted, setPasted] = useState('')
  const reading = useRef<AbortController | null>(null)
  useEffect(() => () => reading.current?.abort(), [])

  const show = (source: Source): void => setStep(source.kind === 'table' ? { at: 'columns', source } : { at: 'review', source, choices: firstChoices(source) })
  const read = async (name: string, data: Uint8Array): Promise<void> => {
    const work = new AbortController()
    reading.current?.abort()
    reading.current = work
    setStep({ at: 'reading', name, done: 0, pages: 0 })
    // Lets the window show that it is busy before the heavy part starts.
    await new Promise((r) => setTimeout(r, 30))
    try {
      const source = await readFile(name, data, { signal: work.signal, progress: (done, pages) => !work.signal.aborted && setStep({ at: 'reading', name, done, pages }) })
      if (!work.signal.aborted) show(source)
    } catch (e) {
      if (!work.signal.aborted) setStep({ at: 'choose', advice: messageOf(e), name })
    }
  }
  const choose = async (): Promise<void> => {
    try {
      const file = await window.desk.openFile({ title: TITLE, filters: [{ name: 'Coordinate sheets, spreadsheets, OpenMarch', extensions: [...READABLE, ...EXPLAINED] }] })
      if (file) await read(file.name, file.data)
    } catch (e) {
      setStep({ at: 'choose', advice: messageOf(e) })
    }
  }
  const paste = (): void => {
    try {
      show(readText('the pasted table', pasted))
    } catch (e) {
      setStep({ at: 'choose', advice: messageOf(e) })
    }
  }
  const startOver = (): void => setStep({ at: 'choose' })

  if (step.at === 'review') {
    return (
      <ReviewStep
        source={step.source} choices={step.choices} onClose={onClose}
        onChange={(patch) => setStep({ ...step, choices: { ...step.choices, ...patch } })}
        onSource={(source) => setStep({ ...step, source })}
        onBack={step.source.kind === 'table' ? () => setStep({ at: 'columns', source: step.source as Extract<Source, { kind: 'table' }> }) : startOver}
      />
    )
  }
  if (step.at === 'columns') {
    const { source } = step
    const need = missing(source.plan)
    return (
      <Dialog title={TITLE} width={1060} onClose={onClose} foot={(
        <>
          <span className="left"><Button onClick={startOver}>Choose something else</Button></span>
          {need && <span className="imp-need" role="status">{need}</span>}
          <Button look="primary" disabled={!!need} onClick={() => setStep({ at: 'review', source, choices: firstChoices(source) })}>Continue</Button>
        </>
      )}>
        <Columns plan={source.plan} onChange={(plan) => setStep({ at: 'columns', source: { ...source, plan } })} />
      </Dialog>
    )
  }
  if (step.at === 'reading') {
    const cancel = (): void => {
      reading.current?.abort()
      startOver()
    }
    return (
      <Dialog title={TITLE} width={720} onClose={onClose} foot={<Button onClick={cancel}>Stop reading</Button>}>
        <div className="imp-reading" role="status">
          <p className="truncate">Reading {step.name}</p>
          <progress aria-label="Pages read" max={step.pages || 1} value={step.pages ? step.done : undefined} />
          <p className="quiet-text">{step.pages ? `Page ${step.done + 1} of ${step.pages}` : 'Opening the file'}</p>
        </div>
      </Dialog>
    )
  }
  return (
    <Dialog title={TITLE} width={720} onClose={onClose}>
      <Choose advice={step.advice} name={step.name} pasted={pasted} onPasted={setPasted} onChoose={() => void choose()} onPaste={paste} onFile={(f) => void f.arrayBuffer().then((b) => read(f.name, new Uint8Array(b)), (e: unknown) => setStep({ at: 'choose', advice: messageOf(e) }))} />
    </Dialog>
  )
}

function ReviewStep({ source, choices, onChange, onSource, onBack, onClose }: { source: Source; choices: Choices; onChange: (patch: Partial<Choices>) => void; onSource: (source: Source) => void; onBack: () => void; onClose: () => void }): ReactNode {
  const result = useResult(source, choices)
  const back = <span className="left"><Button onClick={onBack}>{source.kind === 'table' ? 'Back to the columns' : 'Choose something else'}</Button></span>
  if ('problem' in result) return <Dialog title={TITLE} width={720} onClose={onClose} foot={back}><AdviceBox advice={{ title: 'This cannot be brought in', text: result.problem }} /></Dialog>
  const bring = async (): Promise<void> => {
    if (!(await settleUnsaved())) return
    const show = { ...result.show, title: choices.title?.trim() || result.show.title }
    const { load, toast } = useStore.getState()
    load({ show, dirty: true })
    toast(`Brought in ${plural(show.performers.length, 'performer')} and ${plural(show.sets.length, 'set')}. Save the show to keep it.`, 'good')
  }
  return (
    <Dialog title={TITLE} width={1100} onClose={onClose} foot={(
      <>
        {back}
        <span className="imp-from quiet-text truncate">From {source.name}</span>
        <Button onClick={onClose}>Cancel</Button>
        <Button look="primary" onClick={() => void bring()}>Import as a new show</Button>
      </>
    )}>
      <Review source={source} result={result} choices={choices} onChange={onChange} onSource={onSource} />
    </Dialog>
  )
}

function Choose({ advice, name, pasted, onPasted, onChoose, onPaste, onFile }: { advice?: Advice; name?: string; pasted: string; onPasted: (v: string) => void; onChoose: () => void; onPaste: () => void; onFile: (file: File) => void }): ReactNode {
  const [over, setOver] = useState(false)
  const drag = (on: boolean) => (e: DragEvent): void => {
    e.preventDefault()
    setOver(on)
  }
  return (
    <div className="imp-choose">
      {advice && <AdviceBox advice={advice} name={name} />}
      <div className={`imp-drop ${over ? 'over' : ''}`} onDragEnter={drag(true)} onDragOver={drag(true)} onDragLeave={drag(false)} onDrop={(e) => {
        drag(false)(e)
        const file = e.dataTransfer.files[0]
        if (file) onFile(file)
      }}>
        <Icon name="sheet" size={28} />
        <p><strong>Drop a file here</strong></p>
        <Button look="primary" big onClick={onChoose}>Choose a file</Button>
        <p className="quiet-text">Coordinate sheets as a PDF, a spreadsheet saved as CSV, or an OpenMarch .om file</p>
      </div>

      <section>
        <h3>Or paste a table</h3>
        <textarea className="input" rows={3} aria-label="Pasted table" value={pasted} spellCheck={false} placeholder="Copy the cells in your spreadsheet and paste them here" onChange={(e) => onPasted(e.target.value)} />
        <Button disabled={!pasted.trim()} onClick={onPaste}>Read this table</Button>
      </section>

      <section>
        <h3>Where to get the PDF</h3>
        <div className="imp-how">
          <Steps title="Pyware" steps={PYWARE_STEPS} />
          <Steps title="EnVision" steps={ENVISION_STEPS} />
        </div>
        <p className="quiet-text">Every program lays out its sheets a little differently. {APP_NAME} shows you what it read before anything is brought in, so compare a few dots with the paper. Paths between sets, props and music are not on coordinate sheets.</p>
      </section>
    </div>
  )
}

const Steps = ({ title, steps }: { title: string; steps: string[] }): ReactNode => (
  <div>
    <h4>From {title}</h4>
    <ol>{steps.map((s) => <li key={s}>{s}</li>)}</ol>
  </div>
)

const AdviceBox = ({ advice, name }: { advice: Advice; name?: string }): ReactNode => (
  <div className="imp-advice" role="alert">
    <h3>{advice.title}</h3>
    {name && <p className="truncate">{name}</p>}
    <p>{advice.text}</p>
    {advice.steps && <ol>{advice.steps.map((s) => <li key={s}>{s}</li>)}</ol>}
  </div>
)
