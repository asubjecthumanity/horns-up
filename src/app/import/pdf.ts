/**
 * Gets the words out of a PDF, with the place of each. The work happens in a worker so the window stays alive, and
 * nothing is fetched: the worker is part of the app. Loaded only when somebody brings a PDF in.
 */
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist'
import PdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?worker'
import { ImportError } from '@core/import/parsed'
import { placeText, type TextItem } from '@core/import/sheets'

const MOST_PAGES = 3000

export async function readPdf(data: Uint8Array, progress: (done: number, pages: number) => void, signal: AbortSignal): Promise<TextItem[]> {
  const worker = new PdfWorker()
  GlobalWorkerOptions.workerPort = worker
  // pdf.js takes the bytes over, so it gets a copy.
  const task = getDocument({ data: data.slice(), disableFontFace: true, verbosity: 0 })
  const stop = (): void => void task.destroy()
  signal.addEventListener('abort', stop)
  try {
    const pdf = await task.promise
    if (pdf.numPages > MOST_PAGES) throw new ImportError(`This PDF has ${pdf.numPages} pages. The most that can be read is ${MOST_PAGES}. Split it into smaller files.`)
    const items: TextItem[] = []
    for (let n = 1; n <= pdf.numPages; n++) {
      signal.throwIfAborted()
      progress(n - 1, pdf.numPages)
      const page = await pdf.getPage(n)
      const { items: raw } = await page.getTextContent()
      items.push(...placeText(raw.filter((i) => 'str' in i), page.getViewport({ scale: 1 }).transform, n))
      page.cleanup()
    }
    if (!items.length) throw new ImportError('This PDF has no text in it. It is probably a scan or a photo. Print the coordinate sheets to a new PDF from the program they were written in.')
    return items
  } catch (e) {
    signal.throwIfAborted()
    if (e instanceof ImportError) throw e
    const kind = e instanceof Error ? e.name : ''
    if (kind === 'PasswordException') throw new ImportError('This PDF is locked with a password. Open it in another program, print it to a new PDF, and bring that in.')
    throw new ImportError('This PDF is damaged and could not be read. Print the coordinate sheets to a new PDF and try again.')
  } finally {
    signal.removeEventListener('abort', stop)
    await task.destroy()
    worker.terminate()
  }
}
