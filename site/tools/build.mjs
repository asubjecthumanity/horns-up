/**
 * Builds the landing page into site/public: `npm run site`.
 * `--sets` first works out the drill again (sets.ts), which needs a Chrome from `npx playwright install chromium`,
 * or the path of one in CHROME.
 */
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

const site = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const root = resolve(site, '..')
const out = resolve(site, 'public')

async function bundle(entry) {
  const result = await build({
    configFile: false,
    root: site,
    publicDir: false,
    logLevel: 'warn',
    resolve: { alias: { '@core': resolve(root, 'src/core'), '@app': resolve(root, 'src/app'), '@share': resolve(root, 'src/share') } },
    build: { write: false, minify: true, cssMinify: true, target: ['safari15', 'chrome100', 'firefox100'], lib: { entry: resolve(site, 'src', entry), formats: ['iife'], name: 'page', fileName: 'page' } },
  })
  return result[0].output
}

if (process.argv.includes('--sets')) {
  const { chromium } = await import('@playwright/test')
  const code = (await bundle('sets.ts')).find((f) => f.type === 'chunk').code
  const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {})
  const page = await browser.newPage()
  await page.addScriptTag({ content: code })
  const sets = await page.evaluate(() => window.makeSets())
  await browser.close()
  writeFileSync(resolve(site, 'src/sets.json'), JSON.stringify(sets))
  console.log(`${sets.color.length} people, ${sets.spots.length} pictures`)
}

const files = await bundle('page.ts')
mkdirSync(out, { recursive: true })
writeFileSync(resolve(out, 'page.js'), files.find((f) => f.type === 'chunk').code)
writeFileSync(resolve(out, 'page.css'), files.find((f) => f.fileName.endsWith('.css')).source)
copyFileSync(resolve(root, 'src/share/fonts/phone-latin.woff2'), resolve(out, 'atkinson.woff2'))
copyFileSync(resolve(root, 'resources/icon-small.svg'), resolve(out, 'icon.svg'))
console.log('page.js', readFileSync(resolve(out, 'page.js')).length, 'page.css', readFileSync(resolve(out, 'page.css')).length)
