/** Runs the window in a plain browser with a stand-in for the desktop: `npx vite -c vite.web.config.ts --port 5320`. */
import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  root: 'src/app',
  cacheDir: resolve('node_modules/.vite-web', process.env.PORT_TAG ?? 'main'),
  resolve: { alias: { '@core': resolve('src/core'), '@app': resolve('src/app'), '@share': resolve('src/share') } },
  plugins: [react()],
  worker: { format: 'es' },
  build: { target: 'esnext' },
})
