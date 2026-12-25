import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useSettings } from '@app/state/settings'
import { useStore } from '@app/state/store'
import { Icon } from '@app/ui/Icon'
import { Dialog, Field, Select } from '@app/ui/kit'
import { labelOf } from '@core/ops'
import type { Show } from '@core/types'
import { plural } from '@core/words'
import { makeDotBook, type BookMusic } from '@share/dotbook'
import { stampOf } from '@share/versions'
import { changedSince, makeSheet } from '@share/words'
import { loadChoices, useChoices } from './export/choices'
import { fileSize, keepVersion, peopleOf, SaveBar, Toggle, useSaving, VersionField, WhoPicker, type Who } from './export/parts'
import './export/export.css'

/** School mail servers start refusing attachments at about this size. */
const HARD_TO_EMAIL = 18e6

export function ShareDialog(props: { onClose: () => void; changedSince?: unknown }): ReactNode {
  const show = useStore((s) => s.show)
  const loaded = useChoices((s) => s.loaded)
  useEffect(() => void loadChoices(), [])
  return show && loaded ? <Sharing show={show} {...props} /> : null
}

function Sharing({ show, onClose, changedSince: asked }: { show: Show; onClose: () => void; changedSince?: unknown }): ReactNode {
  const media = useStore((s) => s.media)
  const selection = useStore((s) => s.selection)
  const rounding = useSettings((s) => s.rounding)
  const { book, choose } = useChoices()
  const [who, setWho] = useState<Who>({ kind: 'all' })
  const [since, setSince] = useState(() => (show.revisions.some((r) => r.id === asked) ? (asked as string) : ''))
  const [version, setVersion] = useState<string | null>(null)
  const saving = useSaving()
  const music = show.music.audioId ? media[show.music.audioId] : undefined
  const people = useMemo(() => peopleOf(show, who, selection), [show, who, selection])
  const named = show.performers.some((p) => p.name?.trim())
  const anyNotes = show.sets.some((s) => s.notes.length)
  const sendsNotes = anyNotes && book.notes

  const make = useCallback((sound?: BookMusic): string => {
    const sheet = makeSheet(show, rounding)
    const revision = show.revisions.find((r) => r.id === since)
    return makeDotBook(sheet, { people, names: book.names, notes: book.notes, stamp: stampOf(show, version), changes: revision && changedSince(sheet, revision) }, sound)
  }, [show, rounding, people, since, version, book.names, book.notes])
  // The preview goes without the music, which would make every change of an option slow.
  const page = useMemo(() => (people.length ? make() : ''), [make, people])
  const withMusic = book.music && !!music
  const size = page.length + (withMusic ? music.data.length * 1.34 : 0)

  const save = async (): Promise<void> => {
    const ok = await saving.save({
      title: 'Save phone dot book',
      fileName: `${show.title.trim() || 'Show'} dot book`,
      kind: { name: 'Web page', extension: 'html' },
      make: async () => new TextEncoder().encode(make(withMusic ? { type: music.type || 'audio/mpeg', data: music.data } : undefined)),
    })
    if (!ok) return
    keepVersion(version)
    setVersion(null)
  }

  return (
    <Dialog
      title="Send to performers"
      onClose={onClose}
      width={880}
      foot={<SaveBar saving={saving} facts={people.length ? `One file, ${fileSize(size)}, for ${plural(people.length, 'person', 'people')}` : ''} action="Save dot book" disabled={!page} onSave={() => void save()} handout={show} />}
    >
      <div className="sh">
        <div className="sh-options">
          <p>Everyone’s dots in one file that opens in any phone’s browser. It needs no app, no account and no signal on the practice field.</p>
          <ol className="sh-steps">
            <li><strong>Save the file</strong>Pick what goes in it here, then save.</li>
            <li><strong>Send it</strong>Post it on your class page, email it to the band, or AirDrop it. The same file works for everyone.</li>
            <li><strong>They find their name</strong>The phone remembers it, along with any notes they write.</li>
          </ol>
          <WhoPicker label="Who is in it" show={show} who={who} onChange={setWho} />
          {named && <Toggle label="Names" help="Turn off to list labels only, such as T4" on={book.names} onChange={(names) => choose('book', { names })} />}
          <p>{named && book.names
            ? <><strong>This one file holds the name{sendsNotes ? ', dots and notes' : ' and dots'} of everyone in it.</strong> Anyone who gets it can open anyone’s page, so post it where only the band can see it.</>
            : <>Anyone who gets this file can open anyone’s page{named ? ', but sees labels, not names' : ''}.</>}</p>
          {anyNotes && <Toggle label="Set notes" help={`Each page shows the notes for that person, but all of them are in the file${sendsNotes && named && !book.names ? ', with any names you wrote in them' : ''}`} on={book.notes} onChange={(on) => choose('book', { notes: on })} />}
          {music && <Toggle label="Music" help={`So they can march to the recording. Adds ${fileSize(music.data.length * 1.34)}`} on={book.music} onChange={(on) => choose('book', { music: on })} />}
          {withMusic && size > HARD_TO_EMAIL && <p className="sh-warn"><Icon name="flag" size={16} /><span>This file is too big for most school email. Post it on a class page, or leave the music out.</span></p>}
          {show.revisions.length > 0 && (
            <Field label="Mark changes">
              <Select value={since || 'none'} onChange={(v) => setSince(v === 'none' ? '' : v)} options={[{ value: 'none', label: 'No marks' }, ...[...show.revisions].reverse().map((r) => ({ value: r.id, label: `Since ${r.name}` }))]} />
            </Field>
          )}
          <VersionField show={show} name={version} onName={setVersion} />
        </div>
        <Phone page={page} empty={show.performers.length ? 'Nobody is chosen.' : 'Add people to the show first.'} label={people.length ? labelOf(show, show.performers.find((p) => p.id === (selection.find((id) => people.includes(id)) ?? people[0]))!) : ''} />
      </div>
    </Dialog>
  )
}

/** The real file, running in a frame that can reach nothing else. */
function Phone({ page, empty, label }: { page: string; empty: string; label: string }): ReactNode {
  const box = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(0.8)
  useEffect(() => {
    const watch = new ResizeObserver(([e]) => setScale(e!.contentRect.width / 390))
    watch.observe(box.current!)
    return () => watch.disconnect()
  }, [])
  // The frame has no address to put "#T4" in, so the page is told who to open with.
  const opened = useMemo(() => page.replace('<div id="app"', `<div id="app" data-open="${encodeURIComponent(label)}"`), [page, label])
  return (
    <div className="sh-phone" ref={box}>
      {page ? <iframe title="Preview of the dot book" sandbox="allow-scripts" srcDoc={opened} style={{ transform: `scale(${scale})`, height: `${100 / scale}%` }} /> : <p className="ex-empty">{empty}</p>}
    </div>
  )
}
