import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { menus } from '../../src/core/menus'
import { answerFiles, answerQuestions, clean, launch, tempFolder } from './app'

const home = tempFolder()
test.afterAll(() => clean(home))
test.setTimeout(120_000)

/** These leave the show or need a second window, and have tests of their own. */
const APART = ['file.close', 'help.sample']

test('every menu command works on a real show, in both themes and the smallest window', async () => {
  const { app, page, menu, errors } = await launch(home)
  await answerFiles(app, join(home, 'show.coverdown'))
  await menu('help.sample')
  await page.getByRole('button', { name: 'Not now' }).click()
  await app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows()[0]!
    const [width, height] = w.getMinimumSize()
    w.setSize(width!, height!)
  })
  const commands = Object.values(menus(true)).flat().flatMap((item) => (item === 'line' || APART.includes(item[1]) ? [] : [item[1]]))
  const troubles: string[] = []
  /** Anything wider than the window hides something nobody can reach. */
  const look = async (what: string): Promise<void> => {
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1 || document.documentElement.scrollHeight > innerHeight + 1)) troubles.push(`${what}: larger than the window`)
    if (await page.getByText('could not draw this show').isVisible()) troubles.push(`${what}: could not be drawn`)
    troubles.push(...errors.splice(0).map((e) => `${what}: ${e}`))
  }
  for (const theme of ['day', 'parking lot']) {
    for (const command of commands) {
      // Some commands need people, and some need a set to go to.
      await menu('edit.selectAll')
      await menu(command)
      await page.waitForTimeout(150)
      await look(`${theme}, ${command}`)
      for (let i = 0; i < 3 && (await page.locator('dialog[open], .pop').count()); i++) await page.keyboard.press('Escape')
      await expect(page.locator('dialog[open]'), command).toHaveCount(0)
      if (command === 'view.rehearsal') await page.keyboard.press('Escape')
      if (command === 'view.stands') await menu('view.chart')
    }
    for (const tab of await page.getByRole('tab').all()) {
      await tab.click()
      await page.waitForTimeout(150)
      await look(`${theme}, ${await tab.innerText()} tab`)
    }
    const other = page.getByRole('button', { name: 'Switch to parking-lot colors' })
    if (await other.isVisible()) await other.click()
  }
  expect(troubles).toEqual([])
  await answerQuestions(app, 'Don’t save')
  await app.close()
})
