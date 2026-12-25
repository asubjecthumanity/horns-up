import { useCallback, useEffect, useState, type CSSProperties, type DragEvent, type ReactNode } from 'react'
import { APP_NAME, FILE_EXT } from '@core/brand'
import { unpackShow } from '@core/package'
import { run } from '@app/state/commands'
import { openShow, recoverShow } from '@app/state/documents'
import { useSettings } from '@app/state/settings'
import { useStore } from '@app/state/store'
import { Button, IconButton } from '@app/ui/kit'
import { OpeningField, type Ground } from './OpeningField'
import { script } from './script'
import { whenInSentence, whenWords } from './when'
import './start.css'

type Recent = Awaited<ReturnType<typeof window.desk.recents>>[number]
type Unsaved = Awaited<ReturnType<typeof window.desk.listRecovery>>[number]

const MOST = 6
const nameOf = (r: Recent): string => r.name.replace(new RegExp(`\\.${FILE_EXT}$`, 'i'), '')
const folderOf = (path: string): string => path.split(/[\\/]/).at(-2) ?? ''

/** The first thing anyone sees: a field, the band on it, and the sideline where the work is waiting. */
export function StartScreen(): ReactNode {
  const [ground, setGround] = useState<Ground | null>(null)
  const [shelf, setShelf] = useState<{ recents: Recent[]; unsaved: Unsaved[] } | null>(null)
  const [over, setOver] = useState(false)
  const [busy, setBusy] = useState(false)
  const theme = useSettings((s) => s.theme)

  const refresh = useCallback(async (): Promise<void> => {
    const [recents, unsaved] = await Promise.all([window.desk.recents().catch(() => []), window.desk.listRecovery().catch(() => [])])
    setShelf({ recents, unsaved: unsaved.slice().sort((a, b) => b.savedAt.localeCompare(a.savedAt)) })
  }, [])
  useEffect(() => void refresh(), [refresh])

  /** Opening can fail, for instance when a file was moved, and then the list has changed. */
  const open = async (work: Promise<void>): Promise<void> => {
    setBusy(true)
    await work
    if (useStore.getState().screen !== 'start') return
    setBusy(false)
    await refresh()
  }
  const forget = async (r: Recent): Promise<void> => {
    await window.desk.forgetRecent(r.path)
    await refresh()
  }
  const discard = async (u: Unsaved): Promise<void> => {
    const answer = await window.desk.ask({ message: `Throw away the unsaved work on “${u.title}”?`, detail: u.path ? 'The last saved file stays as it is.' : 'This show was never saved, so nothing of it will be left.', buttons: ['Throw it away', 'Keep it'], cancelId: 1, destructive: true })
    if (answer !== 0) return
    await window.desk.clearRecovery(u.id)
    await refresh()
  }
  const drop = async (e: DragEvent): Promise<void> => {
    e.preventDefault()
    setOver(false)
    const file = e.dataTransfer.files[0]
    if (!file) return
    const { toast, load } = useStore.getState()
    if (!file.name.toLowerCase().endsWith(`.${FILE_EXT}`)) {
      toast(`${file.name} is not a ${APP_NAME} show. Drill from other programs can be imported.`, 'bad', { label: 'Import…', run: () => run('file.import') })
      return
    }
    const path = window.desk.pathOf(file)
    if (path) return open(openShow(path))
    try {
      load({ ...unpackShow(new Uint8Array(await file.arrayBuffer())), path: null, dirty: true })
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error), 'bad')
    }
  }

  const fresh = shelf && !shelf.recents.length
  return (
    <main
      className="ss"
      data-over={over}
      data-platform={window.desk.platform}
      style={ground ? { '--sideline': `${ground.sideline}px`, '--left': `${ground.left}px`, '--width': `${ground.width}px` } as CSSProperties : undefined}
      onDragOver={(e) => {
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setOver(false)}
      onDrop={(e) => void drop(e)}
    >
      <OpeningField onLayout={setGround} />
      <div className="ss-grip" />
      <h1 className={script() ? 'visually-hidden' : 'ss-name'}>{APP_NAME}</h1>
      {over && <p className="ss-drop">Drop the show anywhere to open it</p>}
      {ground && (
        <div className="ss-side" aria-busy={busy}>
          <div className="ss-do">
            <div className="ss-main">
              <Button look="primary" onClick={() => run('file.new')}>New show</Button>
              <Button onClick={() => void open(openShow())}>Open a show</Button>
            </div>
            <ul className="ss-more">
              {!fresh && <li><button type="button" onClick={() => run('help.sample')}>Open the sample show</button></li>}
              {!fresh && <li><button type="button" onClick={() => run('help.tour')}>Take the tour</button></li>}
              <li><button type="button" onClick={() => run('file.import')}>Import drill from another program</button></li>
            </ul>
          </div>
          {shelf && (
            <div className="ss-shelf">
              {shelf.unsaved.map((u) => (
                <div key={u.id} className="ss-unsaved">
                  <div>
                    <strong>Bring back unsaved work on {u.title || 'an untitled show'}</strong>
                    <p>{APP_NAME} closed before it was saved. Last kept {whenInSentence(u.savedAt)}.</p>
                  </div>
                  <Button look="primary" aria-label={`Bring it back: ${u.title || 'untitled show'}`} onClick={() => void open(recoverShow(u.id, u.path))}>Bring it back</Button>
                  <IconButton icon="trash" label={`Throw away the unsaved work on ${u.title}`} tipSide="top" onClick={() => void discard(u)} />
                </div>
              ))}
              {fresh ? (
                <div className="ss-new">
                  <h2>New to {APP_NAME}?</h2>
                  <p>The sample is a finished show with its own music. Play it, pull it apart, print it. The tour uses it to walk through writing a move, in a few minutes.</p>
                  <div className="line">
                    <Button onClick={() => run('help.sample')}>Open the sample show</Button>
                    <Button onClick={() => run('help.tour')}>Take the tour</Button>
                  </div>
                </div>
              ) : (
                <>
                  <h2>Recent shows</h2>
                  <ul className="ss-recents">
                    {shelf.recents.slice(0, Math.max(3, MOST - shelf.unsaved.length * 2)).map((r) => (
                      <li key={r.path}>
                        <button type="button" className="ss-recent" title={r.path} aria-label={`Open ${nameOf(r)}, in ${folderOf(r.path)}, last opened ${whenInSentence(r.openedAt)}`} onClick={() => void open(openShow(r.path))}>
                          <span className="truncate">{nameOf(r)}</span>
                          <span className="truncate ss-folder">{folderOf(r.path)}</span>
                          <span>{whenWords(r.openedAt)}</span>
                        </button>
                        <IconButton icon="close" label={`Take ${nameOf(r)} off this list`} tipSide="top" onClick={() => void forget(r)} />
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          )}
        </div>
      )}
      <footer className="ss-foot">
        <span>Version {window.desk.version}</span>
        <IconButton icon={theme === 'lot' ? 'sun' : 'moon'} label={theme === 'lot' ? 'Switch to day colors' : 'Switch to parking-lot colors'} tipSide="top" onClick={() => useSettings.getState().set({ theme: theme === 'lot' ? 'day' : 'lot' })} />
      </footer>
    </main>
  )
}
