import { join } from 'node:path'
import { app, Menu, shell, type BrowserWindow, type MenuItemConstructorOptions } from 'electron'
import { APP_NAME } from '../core/brand'

/** Every command id here is handled in app/state/commands.ts. Ids double as keys for menu state. */
type Item = [label: string, command: string, accelerator?: string] | 'line'

const MENUS: Record<string, Item[]> = {
  File: [
    ['New show…', 'file.new', 'CmdOrCtrl+N'],
    ['Open…', 'file.open', 'CmdOrCtrl+O'],
    ['Import…', 'file.import'],
    'line',
    ['Save', 'file.save', 'CmdOrCtrl+S'],
    ['Save as…', 'file.saveAs', 'CmdOrCtrl+Shift+S'],
    ['Earlier versions…', 'file.versions'],
    'line',
    ['Print and export…', 'file.export', 'CmdOrCtrl+P'],
    ['Send to performers…', 'file.share', 'CmdOrCtrl+Shift+E'],
    'line',
    ['Show settings…', 'file.settings', 'CmdOrCtrl+,'],
    ['Close show', 'file.close'],
  ],
  Set: [
    ['Add set after this one', 'set.add', 'CmdOrCtrl+Return'],
    ['Split this move at the playhead', 'set.split', 'CmdOrCtrl+Shift+Return'],
    ['Delete set', 'set.delete', 'CmdOrCtrl+Backspace'],
    'line',
    ['Next set', 'set.next', 'PageDown'],
    ['Previous set', 'set.prev', 'PageUp'],
    'line',
    ['Renumber sets', 'set.renumber'],
  ],
  Arrange: [
    ['Snap to grid', 'arrange.snap', 'CmdOrCtrl+G'],
    ['Cover and dress', 'arrange.cover', 'CmdOrCtrl+D'],
    ['Spread evenly', 'arrange.distribute', 'CmdOrCtrl+E'],
    ['Line up front to back', 'arrange.alignX'],
    ['Line up side to side', 'arrange.alignY'],
    ['Mirror across the 50', 'arrange.mirror', 'CmdOrCtrl+M'],
    'line',
    ['Turn 90° right', 'arrange.rotateRight'],
    ['Turn 90° left', 'arrange.rotateLeft'],
    'line',
    ['Swap two performers', 'arrange.swap', 'CmdOrCtrl+Shift+X'],
    ['Find the shortest paths', 'arrange.assign', 'CmdOrCtrl+Shift+A'],
    ['Release form', 'arrange.releaseForm'],
  ],
  View: [
    ['Chart', 'view.chart', 'CmdOrCtrl+1'],
    ['Stands', 'view.stands', 'CmdOrCtrl+2'],
    ['Both', 'view.both', 'CmdOrCtrl+3'],
    'line',
    ['Fit field', 'view.fit', 'CmdOrCtrl+0'],
    ['Zoom in', 'view.zoomIn', 'CmdOrCtrl+='],
    ['Zoom out', 'view.zoomOut', 'CmdOrCtrl+-'],
    'line',
    ['Labels', 'view.labels'],
    ['Paths', 'view.paths'],
    ['Previous set', 'view.ghostPrev'],
    ['Next set', 'view.ghostNext'],
    'line',
    ['Count sheet', 'view.countSheet', 'CmdOrCtrl+Shift+C'],
    ['Rehearsal mode', 'view.rehearsal', 'CmdOrCtrl+Shift+R'],
  ],
}

const EDIT: MenuItemConstructorOptions[] = []

export function buildMenu(send: (command: string) => void, isDev: boolean): void {
  const item = (i: Item): MenuItemConstructorOptions =>
    i === 'line' ? { type: 'separator' } : { id: i[1], label: i[0], accelerator: i[2], click: () => send(i[1]) }
  const cmd = (label: string, command: string, accelerator?: string): MenuItemConstructorOptions => item([label, command, accelerator])

  // Text fields keep their own cut, copy, paste and undo; the window decides which applies.
  EDIT.splice(
    0,
    EDIT.length,
    cmd('Undo', 'edit.undo', 'CmdOrCtrl+Z'),
    cmd('Redo', 'edit.redo', process.platform === 'darwin' ? 'CmdOrCtrl+Shift+Z' : 'CmdOrCtrl+Y'),
    { type: 'separator' },
    { role: 'cut' },
    { role: 'copy' },
    { role: 'paste' },
    { type: 'separator' },
    cmd('Select everyone', 'edit.selectAll', 'CmdOrCtrl+A'),
    cmd('Select section', 'edit.selectSection', 'CmdOrCtrl+Alt+A'),
    cmd('Invert selection', 'edit.invert', 'CmdOrCtrl+I'),
    cmd('Find performer…', 'edit.find', 'CmdOrCtrl+F'),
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
      { label: 'File', submenu: [...MENUS.File!.map(item), ...(process.platform === 'darwin' ? [] : [{ type: 'separator' } as const, { role: 'quit' } as const])] },
      { label: 'Edit', submenu: EDIT },
      { label: 'Set', submenu: MENUS.Set!.map(item) },
      { label: 'Arrange', submenu: MENUS.Arrange!.map(item) },
      { label: 'View', submenu: [...MENUS.View!.map(item), { type: 'separator' }, { role: 'togglefullscreen' }, ...(isDev ? [{ role: 'toggleDevTools' } as const, { role: 'reload' } as const] : [])] },
      { role: 'windowMenu' },
      {
        label: 'Help',
        submenu: [cmd('Learn the basics', 'help.tour'), cmd('Keyboard shortcuts', 'help.keys', 'CmdOrCtrl+/'), cmd('Open the sample show', 'help.sample'), { type: 'separator' }, { label: 'Licences', click: () => void shell.openPath(join(app.isPackaged ? process.resourcesPath : app.getAppPath(), 'THIRD-PARTY.txt')) }, ...(process.platform === 'darwin' ? [] : [{ role: 'about' } as const])],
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

