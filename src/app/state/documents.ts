/** Opening, saving, recovering. Every way a show gets in or out of the window goes through here. */
import { APP_NAME, FILE_EXT } from '@core/brand'
import { packShow, unpackShow } from '@core/package'
import type { Media, Show } from '@core/types'
import { isDirty, useStore } from './store'

const FILTER = [{ name: `${APP_NAME} show`, extensions: [FILE_EXT] }]
/** What the disk said, in words that suggest what to do. */
const DISK: [RegExp, string][] = [
  [/\b(EACCES|EPERM|EROFS)\b/, 'This folder does not let the app change its files, or another program has the file open.'],
  [/\bEBUSY\b/, 'Another program has the file open.'],
  [/\bENOSPC\b/, 'The disk is full.'],
  [/\bENOENT\b/, 'The folder is no longer there.'],
  [/\b(EIO|ENXIO|ENODEV|ETIMEDOUT|EHOSTDOWN)\b/, 'The drive stopped answering. It may have been unplugged.'],
]
export function message(e: unknown): string {
  const text = e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e)
  return DISK.find(([code]) => code.test(text))?.[1] ?? text
}
const fileSafe = (s: string): string => s.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Untitled show'

/** Returns true when it is fine to let go of the current show. */
export async function settleUnsaved(): Promise<boolean> {
  const s = useStore.getState()
  if (s.screen !== 'editor' || !isDirty(s)) return true
  const pressed = await window.desk.ask({
    message: `Save changes to “${s.show.title}”?`,
    detail: 'Your changes will be lost if you don’t save them.',
    buttons: ['Save', 'Don’t save', 'Cancel'],
    cancelId: 2,
  })
  if (pressed === 2) return false
  if (pressed === 0) return saveShow()
  await window.desk.clearRecovery(s.recoveryId)
  return true
}

export async function saveShow(asNew = false): Promise<boolean> {
  const { show, media, path, recoveryId, toast, markSaved } = useStore.getState()
  if (!show) return false
  let target = asNew ? null : path
  if (!target) {
    target = await window.desk.chooseSavePath({ title: 'Save show', defaultName: `${fileSafe(show.title)}.${FILE_EXT}`, filters: FILTER })
    if (!target) return false
  }
  try {
    await window.desk.writeFile(target, packShow(show, usedMedia(show, media)))
  } catch (e) {
    toast(`The show is not saved. ${message(e)} Try again, or save it somewhere else.`, 'bad', { label: 'Save as…', run: () => void saveShow(true) })
    return false
  }
  markSaved(target, show)
  await window.desk.addRecent(target)
  // Edits made while the file was being written still need their safety copy.
  if (!isDirty(useStore.getState())) await window.desk.clearRecovery(recoveryId)
  return true
}

/** Leaves out audio and images nothing points at any more. */
function usedMedia(show: Show, media: Media): Media {
  const used = new Set([show.music.audioId, ...show.props.map((p) => p.imageId)])
  return Object.fromEntries(Object.entries(media).filter(([id]) => used.has(id)))
}

export async function openShow(path?: string): Promise<void> {
  const { toast } = useStore.getState()
  try {
    const file = path ? await window.desk.readFile(path) : await window.desk.openFile({ title: 'Open show', filters: FILTER })
    if (!file) return
    const doc = unpackShow(file.data)
    if (!(await settleUnsaved())) return
    useStore.getState().load({ ...doc, path: file.path })
    await window.desk.addRecent(file.path)
  } catch (e) {
    if (path && /ENOENT/.test(String(e))) toast('That show is not where it was. It may have been moved, renamed or deleted.', 'bad', { label: 'Look for it…', run: () => void openShow() })
    else toast(message(e), 'bad')
    if (path) await window.desk.forgetRecent(path)
  }
}

/** A file dropped on the window. */
export async function openDropped(file: File): Promise<void> {
  const { toast } = useStore.getState()
  if (!file.name.toLowerCase().endsWith(`.${FILE_EXT}`)) {
    toast(`${file.name} is not a ${APP_NAME} show. Drill from other programs can be imported.`, 'info', { label: 'Import…', run: () => useStore.getState().setUi({ dialog: { kind: 'import' } }) })
    return
  }
  const path = window.desk.pathOf(file)
  if (path) return openShow(path)
  try {
    const doc = unpackShow(new Uint8Array(await file.arrayBuffer()))
    if (await settleUnsaved()) useStore.getState().load({ ...doc, path: null, dirty: true })
  } catch (e) {
    toast(message(e), 'bad')
  }
}

export async function closeShow(): Promise<void> {
  if (await settleUnsaved()) useStore.getState().closeShow()
}

export async function recoverShow(id: string, path: string | null): Promise<void> {
  try {
    const doc = unpackShow(await window.desk.readRecovery(id))
    useStore.getState().load({ ...doc, path, recoveryId: id, dirty: true })
  } catch (e) {
    useStore.getState().toast(message(e), 'bad')
  }
}

export async function openBackup(path: string, id: string): Promise<void> {
  try {
    const doc = unpackShow(await window.desk.readBackup(path, id))
    if (!(await settleUnsaved())) return
    // Opened as unsaved work so looking at an old save can never overwrite the current one by accident.
    useStore.getState().load({ ...doc, path: null, dirty: true })
  } catch (e) {
    useStore.getState().toast(message(e), 'bad')
  }
}

/** Keeps the crash copy fresh, the window title right, takes dropped files, and answers close requests. Returns a stop function. */
export function startDocumentServices(): () => void {
  let timer = 0
  let written: Show | null = null
  let writing = false
  const writeRecovery = async (): Promise<void> => {
    timer = 0
    const s = useStore.getState()
    if (!s.show || !isDirty(s) || s.show === written || writing) return
    if (s.gesture || s.playing) return schedule(2000)
    writing = true
    try {
      const show = s.show
      await window.desk.saveRecovery(s.recoveryId, { title: show.title, path: s.path }, packShow(show, usedMedia(show, s.media)))
      written = show
    } catch (e) {
      console.error('Recovery copy failed', e)
    } finally {
      writing = false
    }
    if (useStore.getState().show !== written) schedule(4000)
  }
  const schedule = (ms: number): void => {
    if (!timer) timer = window.setTimeout(() => void writeRecovery(), ms)
  }

  let last = ''
  const report = (): void => {
    const s = useStore.getState()
    const state = { title: s.show?.title ?? '', path: s.path, dirty: isDirty(s) }
    const key = JSON.stringify(state)
    if (key === last) return
    last = key
    window.desk.setDocumentState(state)
  }
  report()
  // Panels and dialogs that want a file take it first. Anything else dropped on the window is meant to be opened.
  const over = (e: DragEvent): void => {
    if (!e.defaultPrevented && e.dataTransfer?.types.includes('Files')) e.preventDefault()
  }
  const drop = (e: DragEvent): void => {
    const file = e.dataTransfer?.files[0]
    if (e.defaultPrevented || !file) return
    e.preventDefault()
    if (!document.querySelector('dialog[open]')) void openDropped(file)
  }
  window.addEventListener('dragover', over)
  window.addEventListener('drop', drop)
  const stops = [
    useStore.subscribe((s, before) => {
      if (s.show !== before.show && s.show) schedule(3000)
      if (s.show !== before.show || s.path !== before.path || s.savedShow !== before.savedShow) report()
    }),
    window.desk.onOpenPath((path) => void openShow(path)),
    window.desk.onCloseRequest(async () => window.desk.answerClose(await settleUnsaved())),
  ]
  return () => {
    window.clearTimeout(timer)
    window.removeEventListener('dragover', over)
    window.removeEventListener('drop', drop)
    stops.forEach((stop) => stop())
  }
}
