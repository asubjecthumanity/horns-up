/** Stands in for the desktop when the window runs in a plain browser during development. Never shipped. */
import { useStore } from '@app/state/store'
import type { DeskApi } from '../../preload/api'

const noop = (): void => undefined
const files = new Map<string, Uint8Array>()

const desk: DeskApi = {
  platform: 'darwin',
  version: 'dev',
  openFile: ({ filters }) =>
    new Promise((done) => {
      const input = document.createElement('input')
      input.type = 'file'
      input.accept = filters.flatMap((f) => f.extensions.map((x) => `.${x}`)).join(',')
      input.onchange = async () => {
        const f = input.files?.[0]
        done(f ? { path: f.name, name: f.name, data: new Uint8Array(await f.arrayBuffer()) } : null)
      }
      input.oncancel = () => done(null)
      input.click()
    }),
  readFile: async (path) => ({ path, name: path, data: files.get(path) ?? new Uint8Array() }),
  pathOf: () => '',
  chooseSavePath: async ({ defaultName }) => `/dev/${defaultName}`,
  writeFile: async (path, data) => {
    files.set(path, data)
    ;(window as unknown as { __written: Map<string, Uint8Array> }).__written = files
    console.info(`wrote ${path} (${data.length} bytes)`)
  },
  saveShow: async (path, data) => desk.writeFile(path, data).then(() => true),
  chooseFolder: async () => '/dev',
  reveal: async () => undefined,
  openExternally: async () => undefined,
  recents: async () => [],
  addRecent: async () => undefined,
  forgetRecent: async () => undefined,
  saveRecovery: async () => undefined,
  listRecovery: async () => [],
  readRecovery: async () => new Uint8Array(),
  clearRecovery: async () => undefined,
  listBackups: async () => [],
  readBackup: async () => new Uint8Array(),
  getSettings: async () => JSON.parse(localStorage.getItem('settings') ?? '{}') as Record<string, unknown>,
  setSettings: async (patch) => localStorage.setItem('settings', JSON.stringify({ ...JSON.parse(localStorage.getItem('settings') ?? '{}'), ...patch })),
  setSize: noop,
  setDocumentState: noop,
  ask: async ({ message, buttons }) => (window.confirm(`${message}\n\nOK = ${buttons[0]}`) ? 0 : buttons.length - 1),
  onMenu: () => noop,
  onOpenPath: () => noop,
  onCloseRequest: () => noop,
  answerClose: noop,
  setMenuState: noop,
}

window.desk = desk
Object.assign(window, { store: useStore })
