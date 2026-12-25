/**
 * Bundles the phone dot book into one page with holes for a show: `npm run dotbook`.
 * Run it after changing anything in this folder, phrases.ts, tokens.css or the coordinate code; a test fails while the
 * committed page.html is out of date. The app imports page.html as text, so dev and packaged builds need no extra step.
 *
 * `--check` builds and compares without writing.
 */
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '../../..')
const read = (path) => readFileSync(resolve(here, path), 'utf8')

const result = await build({
  configFile: false,
  root,
  logLevel: 'warn',
  resolve: { alias: { '@core': resolve(root, 'src/core'), '@app': resolve(root, 'src/app'), '@share': resolve(root, 'src/share') } },
  build: {
    write: false,
    minify: true,
    cssMinify: true,
    // Hand-me-down phones: iOS 13 and Android browsers from 2020.
    target: ['safari13', 'chrome80', 'firefox78'],
    lib: { entry: resolve(here, 'app.ts'), formats: ['iife'], name: 'dotbook', fileName: 'app' },
  },
})
const files = result[0].output
const script = files.find((f) => f.type === 'chunk').code.trim().replace(/<\/script/gi, '<\\/script')
const style = String(files.find((f) => f.fileName.endsWith('.css')).source).trim()
const font = readFileSync(resolve(here, '../fonts/phone-latin.woff2')).toString('base64')

const holes = {
  font: `@font-face{font-family:'Atkinson Hyperlegible Next Variable';font-weight:200 800;font-display:swap;src:url(data:font/woff2;base64,${font})format('woff2')}`,
  style,
  script,
}
const page = read('template.html').replace(/\{\{(\w+)\}\}/g, (whole, name) => holes[name] ?? whole)

// The preview in the app runs this same page, and the window only allows scripts it knows. Tell it about this one.
const hash = `'sha256-${createHash('sha256').update(script).digest('base64')}'`
const windowPath = resolve(root, 'src/app/index.html')
const before = readFileSync(windowPath, 'utf8')
const after = before.replace(/script-src 'self'( 'sha256-[^']+')?/, `script-src 'self' ${hash}`)

if (process.argv.includes('--check')) {
  if (page !== read('page.html') || after !== before) {
    console.error('The phone dot book has changed. Run npm run dotbook.')
    process.exit(1)
  }
} else {
  writeFileSync(resolve(here, 'page.html'), page)
  if (after !== before) writeFileSync(windowPath, after)
  console.log(`page.html ${Math.round(page.length / 1024)} KB (script ${Math.round(script.length / 1024)}, style ${Math.round(style.length / 1024)}, font ${Math.round(font.length / 1024)})`)
}
