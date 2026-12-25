/** Starts the real app in an empty home folder, with file dialogs answered by the test. */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron, type ElectronApplication, type Page } from '@playwright/test'
import { packShow, unpackShow } from '../../src/core/package'
import type { Media, Show } from '../../src/core/types'

export const tempFolder = (): string => mkdtempSync(join(tmpdir(), 'hornsup-test-'))

export interface Running {
  app: ElectronApplication
  page: Page
  /** What the window logged as an error. Should stay empty. */
  errors: string[]
  /** False on a computer with no 3D graphics, such as some of GitHub's. The app has to cope there too. */
  threeD: boolean
  menu: (id: string) => Promise<void>
}

/** Set HORNSUP_APP to a packaged program to run the same tests against it. */
export async function launch(home: string, open?: string): Promise<Running> {
  const packaged = process.env.HORNSUP_APP
  const app = await _electron.launch({
    ...(packaged ? { executablePath: packaged } : {}),
    args: [...(packaged ? [] : ['.']), ...(open ? [open] : [])],
    env: { ...(process.env as Record<string, string>), DRILL_USER_DATA: join(home, 'data'), DRILL_HIDDEN: '1' },
  })
  const page = await app.firstWindow()
  const errors: string[] = []
  const threeD = await page.evaluate(() => !!document.createElement('canvas').getContext('webgl2'))
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error' && (threeD || !m.text().startsWith('THREE.WebGLRenderer'))) errors.push(m.text())
  })
  await page.locator('#root > *').first().waitFor()
  return {
    app, page, errors, threeD,
    menu: (id) => app.evaluate(({ Menu }, item) => Menu.getApplicationMenu()!.getMenuItemById(item)!.click(), id),
  }
}

/** The next save dialog answers with this path; the next open dialog too. */
export const answerFiles = (app: ElectronApplication, path: string): Promise<void> =>
  app.evaluate(({ dialog }, p) => {
    dialog.showSaveDialog = () => Promise.resolve({ canceled: false, filePath: p })
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [p] })
  }, path)

/** Presses this button in every question the app asks from now on. */
export const answerQuestions = (app: ElectronApplication, button: string): Promise<void> =>
  app.evaluate(({ dialog }, label) => {
    const answer = (...args: unknown[]): Promise<{ response: number; checkboxChecked: boolean }> => {
      const { buttons } = args.at(-1) as { buttons: string[] }
      const response = buttons.indexOf(label)
      if (response < 0) throw new Error(`No button called ${label} in ${buttons.join(', ')}`)
      return Promise.resolve({ response, checkboxChecked: false })
    }
    dialog.showMessageBox = answer as typeof dialog.showMessageBox
  }, button)

export const readShow = (path: string): Show => unpackShow(readFileSync(path)).show
export const writeShow = (path: string, show: Show, media: Media = {}): void => writeFileSync(path, packShow(show, media))
export const clean = (home: string): void => rmSync(home, { recursive: true, force: true, maxRetries: 5 })
