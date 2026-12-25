import { join } from 'node:path'
import { app, Menu, shell, type BrowserWindow, type MenuItemConstructorOptions } from 'electron'
import { APP_NAME } from '../core/brand'
import { menus, type MenuItem } from '../core/menus'

const MENUS = menus(process.platform === 'darwin')

/** Alt with the first letter opens a menu on Windows. A Mac would show the mark itself. */
const top = (label: string): string => (process.platform === 'darwin' ? label : `&${label}`)

const EDIT: MenuItemConstructorOptions[] = []

export function buildMenu(send: (command: string) => void, isDev: boolean): void {
  const item = (i: MenuItem): MenuItemConstructorOptions =>
    i === 'line' ? { type: 'separator' } : { id: i[1], label: i[0], accelerator: i[2], click: () => send(i[1]) }
  const at = MENUS.Edit.indexOf('line')

  // Text fields keep their own cut, copy, paste and undo; the window decides which applies.
  EDIT.splice(
    0,
    EDIT.length,
    ...MENUS.Edit.slice(0, at).map(item),
    { type: 'separator' },
    { role: 'cut' },
    { role: 'copy' },
    { role: 'paste' },
    ...MENUS.Edit.slice(at).map(item),
  )

  const mac: MenuItemConstructorOptions[] =
    process.platform === 'darwin'
      ? [
          {
            label: APP_NAME,
            submenu: [
              { role: 'about' },
              { type: 'separator' },
              { role: 'services' },
              { type: 'separator' },
              { role: 'hide' },
              { role: 'hideOthers' },
              { role: 'unhide' },
              { type: 'separator' },
              { role: 'quit' },
            ],
          },
        ]
      : []

  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...mac,
      { label: top('File'), submenu: [...MENUS.File.map(item), ...(process.platform === 'darwin' ? [] : [{ type: 'separator' } as const, { role: 'quit' } as const])] },
      { label: top('Edit'), submenu: EDIT },
      { label: top('Set'), submenu: MENUS.Set.map(item) },
      { label: top('Arrange'), submenu: MENUS.Arrange.map(item) },
      { label: top('View'), submenu: [...MENUS.View.map(item), { type: 'separator' }, { role: 'togglefullscreen' }, ...(isDev ? [{ role: 'toggleDevTools' } as const, { role: 'reload' } as const] : [])] },
      { role: 'windowMenu' },
      {
        label: top('Help'),
        submenu: [...MENUS.Help.map(item), { type: 'separator' }, { label: 'Licenses', click: () => void shell.openPath(join(app.isPackaged ? process.resourcesPath : app.getAppPath(), 'THIRD-PARTY.txt')) }, ...(process.platform === 'darwin' ? [] : [{ role: 'about' } as const])],
      },
    ]),
  )
}

export function applyMenuState(_window: BrowserWindow | null, state: Record<string, boolean>): void {
  const menu = Menu.getApplicationMenu()
  if (!menu) return
  for (const [id, enabled] of Object.entries(state)) {
    const found = menu.getMenuItemById(id)
    if (found) found.enabled = enabled
  }
}

