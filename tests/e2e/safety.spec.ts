import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { showWith } from '../helpers'
import { answerFiles, answerQuestions, clean, launch, readShow, tempFolder, writeShow } from './app'

let home = ''
let path = ''
test.beforeEach(() => {
  home = tempFolder()
  path = join(home, 'show.hornsup')
  writeShow(path, showWith(6).show)
})
test.afterEach(() => clean(home))

test('saving takes what is still being typed', async () => {
  const { app, page, menu, errors } = await launch(home, path)
  await menu('file.versions')
  await page.getByRole('tab', { name: 'Notes' }).or(page.getByRole('button', { name: 'Notes', exact: true })).first().click()
  const notes = page.getByRole('textbox', { name: /whole show/i })
  await notes.click()
  await page.keyboard.type('Bring water')
  await menu('file.save')
  await expect(page.getByRole('status').getByText('Saved')).toBeVisible()
  expect(readShow(path).notes).toBe('Bring water')
  await page.keyboard.type(' and hats')
  await answerQuestions(app, 'Save')
  const closed = page.waitForEvent('close')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.close())
  await closed
  expect(readShow(path).notes).toBe('Bring water and hats')
  expect(errors).toEqual([])
  await app.close().catch(() => undefined)
})

test('does not write over a copy someone else saved', async () => {
  const { app, page, menu } = await launch(home, path)
  await expect(page.getByRole('application').first()).toBeVisible()
  writeShow(path, { ...showWith(6).show, title: 'Their work' })
  await menu('edit.selectAll')
  await expect(page.locator('.sp-who')).toBeVisible()
  await page.keyboard.press('ArrowRight')
  await answerQuestions(app, 'Cancel')
  await menu('file.save')
  await page.waitForTimeout(500)
  expect(readShow(path).title).toBe('Their work')
  await answerQuestions(app, 'Replace it')
  await menu('file.save')
  await expect(page.getByRole('status').getByText('Saved')).toBeVisible()
  expect(readShow(path).title).not.toBe('Their work')
  expect(await page.evaluate((p) => window.desk.listBackups(p), path)).toHaveLength(1)
  await app.close().catch(() => undefined)
})

test('keeps the safety copy when someone says Don’t save and then stays', async () => {
  const { app, page, menu } = await launch(home, path)
  await expect(page.getByRole('application').first()).toBeVisible()
  await menu('edit.selectAll')
  await expect(page.locator('.sp-who')).toBeVisible()
  await page.keyboard.press('ArrowRight')
  await expect.poll(() => page.evaluate(() => window.desk.listRecovery().then((r) => r.length)), { timeout: 20_000 }).toBe(1)
  await answerQuestions(app, 'Don’t save')
  await menu('file.new')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeHidden()
  expect(await page.evaluate(() => window.desk.listRecovery().then((r) => r.length))).toBe(1)
  // Really leaving is what throws it away.
  await menu('file.close')
  await expect.poll(() => page.evaluate(() => window.desk.listRecovery().then((r) => r.length))).toBe(0)
  await app.close().catch(() => undefined)
})

test('offers a way out when the window is frozen', async () => {
  const { app, page } = await launch(home, path)
  await expect(page.getByRole('application').first()).toBeVisible()
  await answerQuestions(app, 'Close it')
  void page.evaluate(() => { for (;;); }).catch(() => undefined)
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.close())
  await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), { timeout: 20_000 }).toBe(0)
  await app.close().catch(() => undefined)
})

test('opens a show with parts missing', async () => {
  const { music: _music, limits: _limits, ...rest } = showWith(6).show
  writeShow(path, rest as ReturnType<typeof showWith>['show'])
  const { app, page } = await launch(home, path)
  await expect(page.getByRole('application').first()).toBeVisible()
  await expect(page.getByText('could not draw this show')).toBeHidden()
  await app.close()
})

test('keeps the work when the show cannot be drawn', async () => {
  const { app, page, menu } = await launch(home, path)
  await expect(page.getByRole('application').first()).toBeVisible()
  await menu('set.add')
  await expect(page.getByText('bar 4, beat 4')).toBeVisible()
  // Stands in for a bug nobody has met yet: from here on every new icon fails, even the one in a message about failing.
  await page.evaluate(() => {
    const real = Element.prototype.setAttribute
    Element.prototype.setAttribute = function (name, value) {
      if (name === 'viewBox' && !document.title.includes('fixed')) throw new Error('Cannot draw')
      real.call(this, name, value)
    }
  })
  await menu('file.settings')
  await expect(page.getByRole('heading', { name: 'could not draw this show' })).toBeVisible()

  const copy = join(home, 'copy.hornsup')
  await answerFiles(app, copy)
  await page.getByRole('button', { name: 'Save a copy' }).click()
  await expect.poll(() => existsSync(copy)).toBe(true)
  expect(readShow(copy).sets).toHaveLength(2)

  await page.evaluate(() => (document.title = 'fixed'))
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByRole('application').first()).toBeVisible()
  await app.close()
})
