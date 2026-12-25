import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { unpackShow } from '../../src/core/package'
import { labelOf } from '../../src/core/ops'
import type { Show } from '../../src/core/types'
import { answerFiles, answerQuestions, clean, launch, tempFolder, type Running } from './app'

test.setTimeout(600_000)
let home = ''
let running: Running
let sample: Show
test.beforeAll(async () => {
  home = tempFolder()
  running = await launch(home)
  await running.menu('help.sample')
  await running.page.getByRole('button', { name: 'Not now' }).click()
  const copy = join(home, 'sample.hornsup')
  await answerFiles(running.app, copy)
  await running.menu('file.saveAs')
  await expect.poll(() => existsSync(copy)).toBe(true)
  sample = unpackShow(readFileSync(copy)).show
})
test.afterAll(async () => {
  expect(running.errors).toEqual([])
  await running.app.close()
  clean(home)
})
test.afterEach(() => running.page.keyboard.press('Escape'))

/** Opens Print on one of its pages, sets it up, saves, and gives back where the file went. */
async function print(tab: string, name: string, prepare?: (page: Page) => Promise<void>): Promise<string> {
  const { app, page, menu } = running
  const path = join(home, name)
  await answerFiles(app, path)
  await menu('file.export')
  await page.getByRole('tab', { name: tab }).click()
  await prepare?.(page)
  await page.getByRole('button', { name: /^Save/ }).click()
  await expect(page.getByText('is saved')).toBeVisible({ timeout: 500_000 })
  return path
}

async function wordsIn(path: string): Promise<string[]> {
  const reading = getDocument({ data: new Uint8Array(readFileSync(path)), verbosity: 0 })
  const pdf = await reading.promise
  const pages = await Promise.all(Array.from({ length: pdf.numPages }, async (_, i) => (await (await pdf.getPage(i + 1)).getTextContent()).items.map((t) => ('str' in t ? t.str : '')).join(' ')))
  await reading.destroy()
  return pages
}

test('prints every kind of page, with everyone and every set on it', async () => {
  const cards = (await wordsIn(await print('Dot cards', 'cards.pdf'))).join(' ')
  for (const p of sample.performers.filter((p) => !p.vacant)) expect(cards).toContain(labelOf(sample, p))
  const charts = await wordsIn(await print('Drill charts', 'charts.pdf'))
  expect(charts).toHaveLength(sample.sets.length)
  sample.sets.forEach((set, i) => expect(charts[i]).toContain(set.name))
  expect((await wordsIn(await print('Storyboard', 'story.pdf'))).length).toBeGreaterThan(0)
  const counts = (await wordsIn(await print('Count sheet', 'counts.pdf'))).join(' ')
  for (const set of sample.sets) expect(counts).toContain(set.name)
})

test('saves a spreadsheet with a row for every dot', async () => {
  const rows = readFileSync(await print('Data', 'dots.csv'), 'utf8').trim().split(/\r?\n/)
  expect(rows.length).toBeGreaterThan(sample.performers.length)
})

test('saves pictures and a short video of the stands', async () => {
  const picture = readFileSync(await print('Pictures', 'set.png'))
  expect(picture.subarray(1, 4).toString()).toBe('PNG')
  // One set, because a computer with no graphics card takes twenty minutes over the whole show.
  const video = await print('Video', 'show.mp4', async (page) => {
    await page.getByText('Set 1', { exact: true }).last().click()
    await page.getByText('The stands', { exact: true }).click()
    if (running.threeD) return
    await page.getByRole('button', { name: /^Save/ }).click()
    await expect(page.getByRole('dialog').getByText('could not start the 3D view')).toBeVisible()
    await page.getByText('The chart', { exact: true }).click()
  })
  expect(readFileSync(video).subarray(4, 8).toString()).toBe('ftyp')
  expect(statSync(video).size).toBeGreaterThan(2e5)
})

test('makes a phone page that works with no network', async () => {
  const { app, page, menu } = running
  const path = join(home, 'dots.html')
  await answerFiles(app, path)
  await menu('file.share')
  await page.getByRole('button', { name: 'Save dot book' }).click()
  await expect(page.getByText('is saved')).toBeVisible({ timeout: 60_000 })

  // A bare window with nothing of the app in it, the size of a phone.
  const opened = app.waitForEvent('window')
  await app.evaluate(({ BrowserWindow }, file) => void new BrowserWindow({ show: false, width: 390, height: 844, webPreferences: { sandbox: true, partition: 'phone' } }).loadFile(file), path)
  const phone = await opened
  const asked: string[] = []
  const errors: string[] = []
  phone.on('request', (r) => !/^(file|data|blob):/.test(r.url()) && asked.push(r.url()))
  phone.on('pageerror', (e) => errors.push(e.message))
  await phone.reload()
  const who = sample.performers.find((p) => !p.vacant)!
  await phone.getByText(labelOf(sample, who), { exact: true }).first().click()
  await expect(phone.getByText(/steps|On /).first()).toBeVisible()
  expect(asked).toEqual([])
  expect(errors).toEqual([])
  await phone.close()
})

/** Brings a file in through the window and gives back the show it made. */
async function bringIn(file: string, name: string): Promise<Show> {
  const { app, page, menu } = running
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeHidden()
  await answerFiles(app, file)
  await answerQuestions(app, 'Don’t save')
  await menu('file.import')
  await page.getByRole('button', { name: 'Choose a file' }).click()
  const last = page.getByRole('button', { name: 'Import as a new show' })
  const columns = page.getByRole('button', { name: 'Continue' })
  await expect(last.or(columns)).toBeVisible({ timeout: 120_000 })
  if (await columns.isVisible()) await columns.click()
  await last.click()
  await expect(last).toBeHidden()
  const path = join(home, name)
  await answerFiles(app, path)
  await menu('file.saveAs')
  await expect.poll(() => existsSync(path)).toBe(true)
  return unpackShow(readFileSync(path)).show
}

function sameDots(show: Show, off: number): void {
  expect(show.sets.map((s) => [s.name, s.counts, s.hold])).toEqual(sample.sets.map((s) => [s.name, s.counts, s.hold]))
  const people = new Map(show.performers.map((p) => [labelOf(show, p), p.id]))
  for (const p of sample.performers) {
    const id = people.get(labelOf(sample, p))
    expect(id, labelOf(sample, p)).toBeTruthy()
    sample.sets.forEach((set, i) => {
      const [a, b] = [set.positions[p.id]!, show.sets[i]!.positions[id!]!]
      expect(Math.hypot(a.x - b.x, a.y - b.y), `${labelOf(sample, p)} in set ${set.name}`).toBeLessThan(off)
    })
  }
}

test('reads its own cards and spreadsheet back, dot for dot', async () => {
  const [cards, sheet] = [await print('Dot cards', 'back.pdf'), await print('Data', 'back.csv')]
  // Paper is rounded to a quarter step, and finding the lines and arcs again may use up as much once more.
  sameDots(await bringIn(cards, 'from-cards.hornsup'), 0.36)
  sameDots(await bringIn(sheet, 'from-sheet.hornsup'), 0.36)
  expect(running.errors).toEqual([])
})
