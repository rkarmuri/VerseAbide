import { defineConfig } from 'vitest/config'
import { loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { createBibleHandler } from './api/bible.js'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '')
  const bibleHandler = createBibleHandler(
    () => env.API_BIBLE_KEY,
    'API_BIBLE_KEY is missing from .env.local. Add your API.Bible key, then restart the dev server.',
  )

  return {
    plugins: [
      react(),
      {
        name: 'versewell-bible-api',
        configureServer(server) {
          server.middlewares.use((request, response, next) => {
            const requestUrl = Reflect.get(request, 'url')
            if (typeof requestUrl !== 'string' || !requestUrl.startsWith('/api/bible')) {
              next()
              return
            }
            const method = Reflect.get(request, 'method')
            void bibleHandler(
              { method: typeof method === 'string' ? method : undefined, url: requestUrl },
              response,
            )
          })
        },
      },
    ],
    test: {
      environment: 'jsdom',
      setupFiles: './src/test/setup.ts',
      clearMocks: true,
      restoreMocks: true,
      coverage: {
        provider: 'v8',
        reporter: ['text', 'html', 'lcov'],
        include: ['src/App.tsx', 'src/apiBible.ts', 'src/audioStorage.ts', 'api/bible.js'],
        exclude: ['src/**/*.test.{ts,tsx}', 'src/test/**'],
        thresholds: {
          statements: 95,
          branches: 95,
          functions: 90,
          lines: 95,
        },
      },
    },
  }
})
