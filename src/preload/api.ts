/** What the window may ask the main process to do. Answered in main/index.ts, exposed by preload/index.ts as window.desk. */
export interface FileFilter { name: string; extensions: string[] }

export interface OpenedFile { path: string; name: string; data: Uint8Array }

export interface RecoveryInfo { id: string; title: string; path: string | null; savedAt: string }

export type MenuCommand = string

export interface DeskApi {
  platform: 'darwin' | 'win32' | 'linux'
  version: string
  /** Shows an open dialog; null when cancelled. */
  openFile: (opts: { title: string; filters: FileFilter[] }) => Promise<OpenedFile | null>
  /** Reads a file the user already chose: a recent file, or one double-clicked in Finder or Explorer. */
  readFile: (path: string) => Promise<OpenedFile>
  /** Where a file dropped on the window lives on disk; empty when it has no place of its own. */
  pathOf: (file: File) => string
  /** Asks where to save; null when cancelled. */
  chooseSavePath: (opts: { title: string; defaultName: string; filters: FileFilter[] }) => Promise<string | null>
  /** Writes safely: to a temporary file first, then swaps it in. */
  writeFile: (path: string, data: Uint8Array) => Promise<void>
  /**
   * Writes a show, keeping the save before it beside the app's own data. Unless told to replace it, writes nothing and
   * answers false when the file is no longer the one this window opened or last saved.
   */
  saveShow: (path: string, data: Uint8Array, replace: boolean) => Promise<boolean>
  chooseFolder: (title: string) => Promise<string | null>
  /** Shows a finished export in Finder or Explorer. */
  reveal: (path: string) => Promise<void>
  openExternally: (path: string) => Promise<void>
  recents: () => Promise<{ path: string; name: string; openedAt: string }[]>
  addRecent: (path: string) => Promise<void>
  forgetRecent: (path: string) => Promise<void>
  /** Crash safety: the working copy, written every few seconds while there are unsaved changes. */
  saveRecovery: (id: string, info: { title: string; path: string | null }, data: Uint8Array) => Promise<void>
  listRecovery: () => Promise<RecoveryInfo[]>
  readRecovery: (id: string) => Promise<Uint8Array>
  clearRecovery: (id: string) => Promise<void>
  /** Earlier saves of this file, newest first. */
  listBackups: (path: string) => Promise<{ id: string; savedAt: string; size: number }[]>
  readBackup: (path: string, id: string) => Promise<Uint8Array>
  getSettings: () => Promise<Record<string, unknown>>
  setSettings: (patch: Record<string, unknown>) => Promise<void>
  /** 1 is normal. Enlarges the whole interface, and the smallest window with it. */
  setSize: (times: number) => void
  setDocumentState: (state: { title: string; path: string | null; dirty: boolean }) => void
  /** Native yes/no/cancel question. Returns the index of the button pressed. */
  ask: (opts: { message: string; detail?: string; buttons: string[]; cancelId?: number; destructive?: boolean }) => Promise<number>
  onMenu: (handler: (command: MenuCommand) => void) => () => void
  onOpenPath: (handler: (path: string) => void) => () => void
  /** The window wants to close; reply with answerClose once unsaved work is dealt with. */
  onCloseRequest: (handler: () => void) => () => void
  answerClose: (close: boolean) => void
  /** Tells main which menu commands make sense right now. */
  setMenuState: (state: Record<string, boolean>) => void
}

declare global {
  interface Window { desk: DeskApi }
}
