import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { showWith } from '../helpers'
import { answerFiles, answerQuestions, clean, launch, readShow, tempFolder, writeShow } from './app'

let home = ''
test.beforeEach(() => (home = tempFolder()))
test.afterEach(() => clean(home))

test('opens a show, moves people, saves it, and keeps the save before', async () => {
  const path = join(home, 'Friday night.hornsup')
  const before = showWith(8).show
  writeShow(path, before)
  const { app, page, errors, menu } = await launch(home, path)
  await expect(page.getByRole('application').first()).toBeVisible()
  await menu('edit.selectAll')
  await expect(page.locator('.sp-who')).toBeVisible()
  await page.keyboard.press('ArrowRight')
  await menu('file.save')
  await expect(page.getByRole('status').getByText('Saved')).toBeVisible()
  const after = readShow(path)
  const moved = before.performers.map((p) => after.sets[0]!.positions[p.id]!.x - before.sets[0]!.positions[p.id]!.x)
  expect(new Set(moved.map((d) => d.toFixed(3))).size).toBe(1)
  expect(moved[0]).toBeGreaterThan(0)
  expect(await page.evaluate((p) => window.desk.listBackups(p), path)).toHaveLength(1)
  expect(errors).toEqual([])
  await app.close()
})

test('asks about unsaved work before the window closes, and Cancel keeps the show', async () => {
  const path = join(home, 'show.hornsup')
  const { show, ids } = showWith(4)
  writeShow(path, show)
  const { app, page, menu } = await launch(home, path)
  await expect(page.getByRole('application').first()).toBeVisible()
  await menu('edit.selectAll')
  await expect(page.locator('.sp-who')).toBeVisible()
  await page.keyboard.press('ArrowUp')
  await answerQuestions(app, 'Cancel')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.close())
  await page.waitForTimeout(400)
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1)
  await answerQuestions(app, 'Save')
  await answerFiles(app, path)
  const closed = page.waitForEvent('close')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.close())
  await closed
  expect(readShow(path).sets[0]!.positions[ids[0]!]!.y).toBeGreaterThan(show.sets[0]!.positions[ids[0]!]!.y)
  await app.close().catch(() => undefined)
})
