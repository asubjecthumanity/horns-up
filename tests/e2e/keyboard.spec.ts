import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { showWith } from '../helpers'
import { answerFiles, clean, launch, readShow, tempFolder, writeShow } from './app'

test.setTimeout(240_000)
let home = ''
test.beforeEach(() => (home = tempFolder()))
test.afterEach(() => clean(home))

test('without a mouse: menus keep the arrow keys, dialogs give focus back, Enter places a shape', async () => {
  const path = join(home, 'keys.hornsup')
  const { show } = showWith(9)
  writeShow(path, show)
  const { app, page, errors, menu } = await launch(home, path)
  const chart = page.getByRole('application').first()
  await expect(chart).toBeVisible()
  await menu('edit.selectAll')
  await expect(page.getByRole('status').getByText('and 6 others selected')).toBeAttached()

  // Arrow keys in an open menu choose from it. They used to walk the band across the field behind it.
  const box = (await chart.boundingBox())!
  await page.mouse.click(box.x + 40, box.y + 60, { button: 'right' })
  await expect(page.getByRole('menuitem').first()).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Nothing to undo' })).toBeDisabled()

  const help = page.getByRole('button', { name: 'Manual' })
  await help.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog', { name: 'Manual' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(help).toBeFocused()

  await chart.focus()
  await page.keyboard.press('l')
  await page.keyboard.press('Enter')
  await answerFiles(app, path)
  await menu('file.save')
  await expect(page.getByRole('status').getByText('Saved')).toBeVisible()
  const line = readShow(path).sets[0]!
  expect(line.forms.at(-1)).toMatchObject({ kind: 'line', slots: expect.arrayContaining(show.performers.map((p) => p.id)) })
  expect(new Set(Object.values(line.positions).map((p) => p.y.toFixed(3))).size).toBe(1)

  await page.evaluate(() => window.desk.setSize(1.5))
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  // Less room than a 1366 by 768 screen leaves once the taskbar and the title bar are taken off.
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]!
    win.setMinimumSize(300, 300)
    win.setContentSize(1024, 640)
  })
  for (const name of ['Arc', 'Circle', 'Pencil']) {
    const tool = page.getByRole('navigation', { name: 'Tools' }).getByRole('button', { name })
    await expect(tool).toBeInViewport({ ratio: 1 })
  }
  expect(errors).toEqual([])
  await app.close()
})
