import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { answerFiles, answerQuestions, clean, launch, readShow, tempFolder } from './app'

test.setTimeout(240_000)
let home = ''
test.beforeEach(() => (home = tempFolder()))
test.afterEach(() => clean(home))

const chart = (page: Page) => page.getByRole('application').first()

test('a season: new show, an arc, a save, someone leaves, print', async () => {
  const { app, page, errors, menu } = await launch(home)
  await page.getByRole('button', { name: 'New show' }).click()
  await page.getByLabel('Show title').fill('Lighthouse')
  await page.getByLabel('Sets to start with').fill('4')
  await page.getByRole('button', { name: 'Create show' }).click()
  await expect(chart(page)).toBeVisible()

  await menu('set.next')
  await menu('edit.selectAll')
  await expect(page.locator('.sp-who')).toBeVisible()
  await page.keyboard.press('a')
  const box = (await chart(page).boundingBox())!
  const at = (x: number, y: number): [number, number] => [box.x + box.width * x, box.y + box.height * y]
  await page.mouse.move(...at(0.25, 0.4))
  await page.mouse.down()
  await page.mouse.move(...at(0.5, 0.5), { steps: 4 })
  await page.mouse.move(...at(0.75, 0.4), { steps: 4 })
  await page.mouse.up()

  const path = join(home, 'Lighthouse.hornsup')
  await answerFiles(app, path)
  await menu('file.save')
  await expect(page.getByRole('status').getByText('Saved')).toBeVisible()
  const written = readShow(path)
  expect(written.title).toBe('Lighthouse')
  expect(written.sets).toHaveLength(4)
  expect(written.sets[1]!.forms.map((f) => f.kind)).toEqual(['arc'])

  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await page.getByRole('tab', { name: 'People' }).click()
  await page.getByRole('button', { name: 'Someone left' }).click()
  await page.getByRole('combobox', { name: 'Who left' }).fill(`${written.sections[0]!.code}1`)
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Apply to the show' }).click()
  await page.getByRole('button', { name: 'Done' }).click()
  await menu('file.save')
  await expect.poll(() => readShow(path).performers.length).toBe(written.performers.length - 1)

  const pdf = join(home, 'cards.pdf')
  await answerFiles(app, pdf)
  await menu('file.export')
  await page.getByRole('button', { name: /^Save/ }).click()
  await expect.poll(() => readdirSync(home), { timeout: 60_000 }).toContain('cards.pdf')
  expect(readFileSync(pdf).subarray(0, 5).toString()).toBe('%PDF-')
  expect(errors).toEqual([])
  await app.close()
})

test('gives unsaved work back after the app is killed', async () => {
  const first = await launch(home)
  await first.page.getByRole('button', { name: 'New show' }).click()
  await first.page.getByLabel('Show title').fill('Storm warning')
  await first.page.getByRole('button', { name: 'Create show' }).click()
  await expect(chart(first.page)).toBeVisible()
  await first.menu('edit.selectAll')
  await expect(first.page.locator('.sp-who')).toBeVisible()
  await first.page.keyboard.press('ArrowUp')
  await expect.poll(() => first.page.evaluate(() => window.desk.listRecovery().then((r) => r.length)), { timeout: 60_000 }).toBe(1)
  const gone = new Promise((done) => first.app.process().once('exit', done))
  // On Windows `app.process()` is the shell Playwright starts the app in, so ask the app which process it is.
  process.kill(await first.app.evaluate(() => process.pid), 'SIGKILL')
  await gone

  const { app, page, errors } = await launch(home)
  await page.getByRole('button', { name: 'Bring it back: Storm warning' }).click()
  await expect(chart(page)).toBeVisible()
  await expect(page.getByLabel('Show title')).toHaveValue('Storm warning')
  expect(errors).toEqual([])
  await answerQuestions(app, 'Don’t save')
  await app.close()
})
