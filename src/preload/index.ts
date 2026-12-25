import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { DeskApi } from './api'

const call = <T>(channel: string) => (...args: unknown[]): Promise<T> => ipcRenderer.invoke(channel, ...args) as Promise<T>
const listen = <A extends unknown[]>(channel: string) => (handler: (...args: A) => void): (() => void) => {
  const fn = (_: unknown, ...args: unknown[]): void => handler(...(args as A))
  ipcRenderer.on(channel, fn)
  return () => ipcRenderer.removeListener(channel, fn)
}

const api: DeskApi = {
  platform: process.platform as DeskApi['platform'],
  version: process.argv.find((a) => a.startsWith('--app-version='))?.slice(14) ?? '',
  openFile: call('file:open'),
  readFile: call('file:read'),
  pathOf: (file) => webUtils.getPathForFile(file),
  chooseSavePath: call('file:choose-save'),
  writeFile: call('file:write'),
  chooseFolder: call('file:choose-folder'),
  reveal: call('file:reveal'),
  openExternally: call('file:open-externally'),
  recents: call('recent:list'),
  addRecent: call('recent:add'),
  forgetRecent: call('recent:forget'),
  saveRecovery: call('recovery:save'),
  listRecovery: call('recovery:list'),
  readRecovery: call('recovery:read'),
  clearRecovery: call('recovery:clear'),
  listBackups: call('backup:list'),
  readBackup: call('backup:read'),
  getSettings: call('settings:get'),
  setSettings: call('settings:set'),
  setSize: (times) => ipcRenderer.send('window:size', times),
  setDocumentState: (state) => ipcRenderer.send('window:document', state),
  ask: call('dialog:ask'),
  onMenu: listen<[string]>('menu'),
  onOpenPath: listen<[string]>('open-path'),
  onCloseRequest: listen<[]>('close-request'),
  answerClose: (close) => ipcRenderer.send('window:answer-close', close),
  setMenuState: (state) => ipcRenderer.send('menu:state', state),
}

contextBridge.exposeInMainWorld('desk', api)
