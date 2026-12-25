import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: { alias: { '@core': resolve('src/core'), '@app': resolve('src/app'), '@share': resolve('src/share') } },
  test: { include: ['tests/**/*.test.ts'] },
})
