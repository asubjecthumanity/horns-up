import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'

const alias = { '@core': resolve('src/core'), '@app': resolve('src/app'), '@share': resolve('src/share') }

/** Only the development server talks to the window over a socket, so only it may. */
const noSockets = { name: 'no-sockets', apply: 'build' as const, transformIndexHtml: (html: string) => html.replace(' ws:', '') }

export default defineConfig({
  main: { resolve: { alias }, build: { rollupOptions: { input: 'src/main/index.ts' } } },
  preload: { resolve: { alias }, build: { rollupOptions: { input: 'src/preload/index.ts', output: { format: 'cjs', entryFileNames: 'index.cjs' } } } },
  renderer: { root: 'src/app', resolve: { alias }, plugins: [react(), noSockets], worker: { format: 'es' }, build: { rollupOptions: { input: resolve('src/app/index.html') } } },
})
