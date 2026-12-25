import { join } from 'node:path'
import { app, BrowserWindow, dialog, ipcMain, nativeTheme, screen, session, shell, type OpenDialogOptions } from 'electron'
import { APP_ID, APP_NAME, FILE_EXT } from '../core/brand'
import * as files from './files'
import { applyMenuState, buildMenu } from './menu'

const LEAST = { width: 960, height: 620 }
const isDev = !!process.env.ELECTRON_RENDERER_URL
// Tests point this at an empty folder so they never touch a real person's shows.
if (process.env.DRILL_USER_DATA) app.setPath('userData', process.env.DRILL_USER_DATA)
app.setName(APP_NAME)
// Without it Windows shows the app twice on the taskbar once it is pinned.
if (process.platform === 'win32') app.setAppUserModelId(APP_ID)

let win: BrowserWindow | null = null
let closeAllowed = false
let quitting = false
let ready = false
let pendingPath: string | null = null

const isShowPath = (p: string): boolean => p.toLowerCase().endsWith(`.${FILE_EXT}`)

function openPath(path: string): void {
  if (win && ready) {
    if (win.isMinimized()) win.restore()
    win.focus()
    win.webContents.send('open-path', path)
  } else pendingPath = path
}

let unheard: NodeJS.Timeout | undefined
let wayOut: AbortController | null = null

/** A window that has stopped answering can still be closed. The question goes away by itself if the window comes back. */
async function offerWayOut(): Promise<void> {
  if (wayOut || !win) return
  const asked = (wayOut = new AbortController())
  const { response } = await dialog.showMessageBox({
    type: 'warning',
    message: `${APP_NAME} has stopped answering`,
    detail: 'You can wait for it, or close it. When you open it again it will offer back your unsaved work, apart from the last few seconds.',
    buttons: ['Keep waiting', 'Close it'],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
    signal: asked.signal,
  })
  wayOut = null
  if (asked.signal.aborted || response !== 1) {
    quitting = false
    return
  }
  closeAllowed = true
  // The page cannot run its own goodbye, so it is not asked to.
  win?.destroy()
  if (quitting) app.quit()
}

function createWindow(): void {
  const area = screen.getPrimaryDisplay().workAreaSize
  closeAllowed = false
  ready = false
  win = new BrowserWindow({
    width: Math.min(1520, area.width),
    height: Math.min(960, area.height),
    minWidth: LEAST.width,
    minHeight: LEAST.height,
    show: false,
    title: APP_NAME,
    // The two grounds from tokens.css, so the window does not flash another color before the page is drawn.
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1d2024' : '#dfe5e1',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    trafficLightPosition: { x: 16, y: 15 },
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      additionalArguments: [`--app-version=${app.getVersion()}`],
    },
  })
  win.once('ready-to-show', () => {
    if (!process.env.DRILL_HIDDEN) win?.show()
  })
  win.on('close', (e) => {
    if (closeAllowed || !ready) return
    e.preventDefault()
    win?.webContents.send('close-request')
    clearTimeout(unheard)
    unheard = setTimeout(() => void offerWayOut(), 5000)
  })
  win.on('closed', () => {
    clearTimeout(unheard)
    win = null
  })
  win.on('unresponsive', () => void offerWayOut())
  win.on('responsive', () => wayOut?.abort())
  win.webContents.on('render-process-gone', (_e, details) => {
    if (details.reason === 'clean-exit') return
    ready = false
    // Unsaved work is in the recovery folder; a fresh window offers it back.
    win?.webContents.reload()
  })
  // The app never leaves its own page.
  win.webContents.on('will-navigate', (e, url) => {
    if (!isDev || !url.startsWith(process.env.ELECTRON_RENDERER_URL!)) e.preventDefault()
  })
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url)
    return { action: 'deny' }
  })
  if (isDev) void win.loadURL(process.env.ELECTRON_RENDERER_URL!)
  else void win.loadFile(join(import.meta.dirname, '../renderer/index.html'))
}

function register(): void {
  const handle = <A extends unknown[], R>(channel: string, fn: (...args: A) => R | Promise<R>): void =>
    ipcMain.handle(channel, (event, ...args) => {
      if (event.sender !== win?.webContents) throw new Error('Unknown sender')
      return fn(...(args as A))
    })

  handle('file:open', async (opts: { title: string; filters: Electron.FileFilter[] }) => {
    const options: OpenDialogOptions = { title: opts.title, filters: opts.filters, properties: ['openFile'] }
    const r = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    return r.canceled || !r.filePaths[0] ? null : files.readOpened(r.filePaths[0])
  })
  handle('file:read', files.readOpened)
  handle('file:choose-save', async (opts: { title: string; defaultName: string; filters: Electron.FileFilter[] }) => {
    const options = { title: opts.title, defaultPath: opts.defaultName, filters: opts.filters }
    const r = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options)
    return r.canceled || !r.filePath ? null : r.filePath
  })
  handle('file:write', files.writeSafely)
  handle('file:save-show', files.saveShow)
  handle('file:choose-folder', async (title: string) => {
    const options: OpenDialogOptions = { title, properties: ['openDirectory', 'createDirectory'] }
    const r = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    return r.canceled || !r.filePaths[0] ? null : r.filePaths[0]
  })
  handle('file:reveal', (path: string) => shell.showItemInFolder(path))
  handle('file:open-externally', async (path: string) => {
    // Only documents this app writes; never programs.
    if (!/\.(pdf|csv|html|mp4|webm|png|zip)$/i.test(path)) throw new Error('Not a document')
    await shell.openPath(path)
  })
  handle('recent:list', files.recents)
  handle('recent:add', files.addRecent)
  handle('recent:forget', files.forgetRecent)
  handle('recovery:save', files.saveRecovery)
  handle('recovery:list', files.listRecovery)
  handle('recovery:read', files.readRecovery)
  handle('recovery:clear', files.clearRecovery)
  handle('backup:list', files.listBackups)
  handle('backup:read', files.readBackup)
  handle('settings:get', files.getSettings)
  handle('settings:set', files.setSettings)
  handle('dialog:ask', async (opts: { message: string; detail?: string; buttons: string[]; cancelId?: number; destructive?: boolean }) => {
    const options = { type: 'question' as const, message: opts.message, detail: opts.detail, buttons: opts.buttons, defaultId: 0, cancelId: opts.cancelId ?? opts.buttons.length - 1, noLink: true }
    return (win ? await dialog.showMessageBox(win, options) : await dialog.showMessageBox(options)).response
  })

  ipcMain.on('window:document', (_e, state: { title: string; path: string | null; dirty: boolean }) => {
    if (!win) return
    win.setTitle(state.title ? `${state.title}${process.platform === 'darwin' ? '' : state.dirty ? ' (unsaved)' : ''}` : APP_NAME)
    win.setDocumentEdited(state.dirty)
    if (process.platform === 'darwin') win.setRepresentedFilename(state.path ?? '')
    // The window is listening by the time it reports its document.
    if (!ready) {
      ready = true
      if (pendingPath) {
        const path = pendingPath
        pendingPath = null
        win.webContents.send('open-path', path)
      }
    }
  })
  ipcMain.on('window:size', (_e, times: number) => {
    if (!win || !(times >= 1 && times <= 1.5)) return
    win.webContents.setZoomFactor(times)
    const area = screen.getDisplayMatching(win.getBounds()).workAreaSize
    const [width, height] = win.getSize() as [number, number]
    const least = { width: Math.min(area.width, Math.round(LEAST.width * times)), height: Math.min(area.height, Math.round(LEAST.height * times)) }
    win.setMinimumSize(least.width, least.height)
    if (width < least.width || height < least.height) win.setSize(Math.max(width, least.width), Math.max(height, least.height))
  })
  ipcMain.on('window:heard-close', () => {
    clearTimeout(unheard)
    wayOut?.abort()
  })
  ipcMain.on('window:answer-close', (_e, close: boolean) => {
    if (!close) {
      quitting = false
      return
    }
    closeAllowed = true
    if (quitting) app.quit()
    else win?.close()
  })
  ipcMain.on('menu:state', (_e, state: Record<string, boolean>) => applyMenuState(state))
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', (_e, argv) => {
    const path = argv.slice(1).find(isShowPath)
    if (path) openPath(path)
    else if (win) {
      if (win.isMinimized()) win.restore()
      win.focus()
    }
  })
  app.on('open-file', (e, path) => {
    e.preventDefault()
    openPath(path)
    if (!win && app.isReady()) createWindow()
  })
  void app.whenReady().then(() => {
    // Nothing in the app needs a camera, a location or a microphone.
    session.defaultSession.setPermissionRequestHandler((_wc, _permission, done) => done(false))
    register()
    buildMenu((command) => win?.webContents.send('menu', command), isDev)
    pendingPath ??= process.argv.slice(1).find(isShowPath) ?? null
    createWindow()
    app.on('activate', () => {
      if (!BrowserWindow.getAllWindows().length) createWindow()
    })
  })
  app.on('before-quit', () => (quitting = true))
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
