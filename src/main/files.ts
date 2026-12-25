import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { app } from 'electron'
import type { OpenedFile, RecoveryInfo } from '../preload/api'

const data = (...parts: string[]): string => join(app.getPath('userData'), ...parts)

/** On Windows a virus scanner or OneDrive can hold a file for a moment just after it changes. Wait it out. */
async function swapIn(temp: string, path: string): Promise<void> {
  for (let tries = 0; ; tries++) {
    try {
      return await fs.rename(temp, path)
    } catch (error) {
      const busy = ['EPERM', 'EACCES', 'EBUSY'].includes((error as NodeJS.ErrnoException).code ?? '')
      if (!busy || process.platform !== 'win32' || tries >= 9) throw error
      await new Promise((done) => setTimeout(done, 50 * (tries + 1)))
    }
  }
}

const turns = new Map<string, Promise<unknown>>()
/** One job at a time for each file, in the order they were asked for. */
function inTurn<T>(path: string, job: () => Promise<T>): Promise<T> {
  const turn = (turns.get(path) ?? Promise.resolve()).catch(() => undefined).then(job)
  turns.set(path, turn)
  const done = (): void => {
    if (turns.get(path) === turn) turns.delete(path)
  }
  turn.then(done, done)
  return turn
}

/** Writes beside the target, flushes to disk, then swaps. A crash mid-save leaves the old file whole. */
export const writeSafely = (path: string, bytes: Uint8Array): Promise<void> => inTurn(path, () => writeNow(path, bytes))

async function writeNow(path: string, bytes: Uint8Array): Promise<void> {
  const temp = join(dirname(path), `.${basename(path)}.${process.pid}.tmp`)
  try {
    const handle = await fs.open(temp, 'w')
    try {
      await handle.writeFile(bytes)
      await handle.sync()
    } finally {
      await handle.close()
    }
    await swapIn(temp, path)
  } catch (error) {
    await fs.rm(temp, { force: true })
    throw error
  }
}

const printOf = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex')
/** What each show looked like on disk when this app last read or wrote it. */
const known = new Map<string, string>()

export async function readOpened(path: string): Promise<OpenedFile> {
  const data = await fs.readFile(path)
  known.set(path, printOf(data))
  return { path, name: basename(path), data }
}

/** False when the file has changed under us and `replace` was not asked for. Compares contents: syncing alone touches dates. */
export const saveShow = (path: string, bytes: Uint8Array, replace: boolean): Promise<boolean> =>
  inTurn(path, async () => {
    const current = await fs.readFile(path).catch(() => null)
    if (current && !replace && known.has(path) && known.get(path) !== printOf(current)) return false
    if (current) await backUp(path, current)
    await writeNow(path, bytes)
    known.set(path, printOf(bytes))
    return true
  })

// ───────────────────────── Earlier saves

const backupDir = (path: string): string => data('backups', createHash('sha256').update(path).digest('hex').slice(0, 16))

/** The last ten saves, and before those the last save of each day for thirty days with one. */
export function backupsToKeep(ids: string[]): Set<string> {
  const newest = ids.slice().sort((a, b) => parseInt(b, 10) - parseInt(a, 10))
  const keep = new Set(newest.slice(0, 10))
  const days = new Map<string, string>()
  for (const id of newest) {
    const day = new Date(parseInt(id, 10)).toDateString()
    if (!days.has(day)) days.set(day, id)
  }
  for (const id of [...days.values()].slice(0, 30)) keep.add(id)
  return keep
}

async function backUp(path: string, current: Uint8Array): Promise<void> {
  const dir = backupDir(path)
  await fs.mkdir(dir, { recursive: true })
  await fs.writeFile(join(dir, `${Date.now()}.bak`), current)
  const names = (await fs.readdir(dir)).filter((n) => /^\d+\.bak$/.test(n))
  const keep = backupsToKeep(names)
  for (const old of names) if (!keep.has(old)) await fs.rm(join(dir, old), { force: true })
}

export async function listBackups(path: string): Promise<{ id: string; savedAt: string; size: number }[]> {
  const dir = backupDir(path)
  const names = await fs.readdir(dir).catch(() => [] as string[])
  const out = []
  for (const name of names.filter((n) => /^\d+\.bak$/.test(n))) {
    const stat = await fs.stat(join(dir, name))
    out.push({ id: name, savedAt: new Date(Number(name.slice(0, -4))).toISOString(), size: stat.size })
  }
  return out.sort((a, b) => b.savedAt.localeCompare(a.savedAt))
}

export async function readBackup(path: string, id: string): Promise<Uint8Array> {
  if (!/^\d+\.bak$/.test(id)) throw new Error('Unknown backup')
  return fs.readFile(join(backupDir(path), id))
}

// ───────────────────────── Crash recovery

const safeId = (id: string): string => {
  if (!/^[\w-]{1,80}$/.test(id)) throw new Error('Bad recovery id')
  return id
}

export async function saveRecovery(id: string, info: { title: string; path: string | null }, bytes: Uint8Array): Promise<void> {
  await fs.mkdir(data('recovery'), { recursive: true })
  await writeSafely(data('recovery', `${safeId(id)}.show`), bytes)
  const meta: RecoveryInfo = { id, title: info.title, path: info.path, savedAt: new Date().toISOString() }
  await writeSafely(data('recovery', `${safeId(id)}.json`), Buffer.from(JSON.stringify(meta)))
}

export async function listRecovery(): Promise<RecoveryInfo[]> {
  const names = await fs.readdir(data('recovery')).catch(() => [] as string[])
  const out: RecoveryInfo[] = []
  for (const name of names.filter((n) => n.endsWith('.json'))) {
    try {
      out.push(JSON.parse(await fs.readFile(data('recovery', name), 'utf8')) as RecoveryInfo)
    } catch {
      // A half-written note about a recovery file is not worth stopping for.
    }
  }
  return out.sort((a, b) => b.savedAt.localeCompare(a.savedAt))
}

export const readRecovery = (id: string): Promise<Uint8Array> => fs.readFile(data('recovery', `${safeId(id)}.show`))

export async function clearRecovery(id: string): Promise<void> {
  await fs.rm(data('recovery', `${safeId(id)}.show`), { force: true })
  await fs.rm(data('recovery', `${safeId(id)}.json`), { force: true })
}

// ───────────────────────── Settings and recent files

interface Stored { recents: { path: string; name: string; openedAt: string }[]; settings: Record<string, unknown> }
let cache: Stored | null = null

async function stored(): Promise<Stored> {
  if (cache) return cache
  try {
    cache = { recents: [], settings: {}, ...(JSON.parse(await fs.readFile(data('state.json'), 'utf8')) as Partial<Stored>) }
  } catch {
    cache = { recents: [], settings: {} }
  }
  return cache
}
const persist = (): Promise<void> => writeSafely(data('state.json'), Buffer.from(JSON.stringify(cache)))

export async function recents(): Promise<Stored['recents']> {
  const s = await stored()
  const alive = await Promise.all(s.recents.map((r) => fs.access(r.path).then(() => true, () => false)))
  return s.recents.filter((_, i) => alive[i])
}
export async function addRecent(path: string): Promise<void> {
  const s = await stored()
  s.recents = [{ path, name: basename(path), openedAt: new Date().toISOString() }, ...s.recents.filter((r) => r.path !== path)].slice(0, 12)
  app.addRecentDocument(path)
  await persist()
}
export async function forgetRecent(path: string): Promise<void> {
  const s = await stored()
  s.recents = s.recents.filter((r) => r.path !== path)
  await persist()
}
export const getSettings = async (): Promise<Record<string, unknown>> => (await stored()).settings
export async function setSettings(patch: Record<string, unknown>): Promise<void> {
  const s = await stored()
  s.settings = { ...s.settings, ...patch }
  await persist()
}
