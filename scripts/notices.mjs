/** Writes THIRD-PARTY.txt: the licence of everything that ships inside the app. Run after changing dependencies. */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/** What the app imports; their own dependencies are followed from here. */
const START = ['react', 'react-dom', 'three', 'zustand', 'fflate', 'pdf-lib', '@pdf-lib/fontkit', 'pdfjs-dist', 'mediabunny', '@fontsource-variable/atkinson-hyperlegible-next']
const SOURCE = { mediabunny: 'https://github.com/Vanilagy/mediabunny' }
const MIT = (holder) => `MIT License\n\nCopyright (c) ${holder}\n\nPermission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:\n\nThe above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`
/** Packages that name MIT in package.json but ship no licence file. */
const MISSING = { '@pdf-lib/fontkit': MIT('Devon Govett and the pdf-lib contributors') }

const done = new Map()
function add(name, from = '.') {
  if (done.has(name) || name.startsWith('@types/')) return
  const nested = join(from, 'node_modules', name)
  const dir = existsSync(nested) ? nested : join('node_modules', name)
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
  const file = readdirSync(dir).find((f) => /^(licen[cs]e|copying)/i.test(f))
  const text = file ? readFileSync(join(dir, file), 'utf8').trim() : MISSING[name]
  if (!text) throw new Error(`${name} ships no licence text`)
  done.set(name, { version: pkg.version, licence: pkg.license, text })
  for (const dep of Object.keys(pkg.dependencies ?? {})) add(dep, dir)
}
START.forEach((n) => add(n))

const parts = [...done].sort(([a], [b]) => a.localeCompare(b)).map(([name, p]) =>
  `${'='.repeat(78)}\n${name} ${p.version} (${p.licence})\n${SOURCE[name] ? `Unmodified. Source: ${SOURCE[name]}\n` : ''}${'='.repeat(78)}\n\n${p.text}`)
writeFileSync('THIRD-PARTY.txt', `Coverdown is built with the work below. Electron and Chromium, which run the app, ship\ntheir own notices beside it in LICENSE.electron.txt and LICENSES.chromium.html.\n\n${parts.join('\n\n')}\n`)
console.log([...done].map(([n, p]) => `${n} ${p.version} ${p.licence}`).join('\n'))
