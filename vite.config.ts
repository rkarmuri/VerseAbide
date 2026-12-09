import { defineConfig } from 'vitest/config'
import { loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { createBibleHandler } from './api/bible.js'
import { createEsvHandler } from './api/esv.js'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '')
  const bibleHandler = createBibleHandler(
    () => env.API_BIBLE_KEY,
    'API_BIBLE_KEY is missing from .env.local. Add your API.Bible key, then restart the dev server.',
  )
  const esvHandler = createEsvHandler(() => env.ESV_API_KEY)

  return {
    plugins: [
      react(),
      {
        name: 'verseabide-bible-api',
        configureServer(server) {
          server.middlewares.use((request, response, next) => {
            const requestUrl = Reflect.get(request, 'url')
            if (typeof requestUrl !== 'string' ||
                (!requestUrl.startsWith('/api/bible') && !requestUrl.startsWith('/api/esv'))) {
              next()
              return
            }
            const method = Reflect.get(request, 'method')
            const handler = requestUrl.startsWith('/api/esv') ? esvHandler : bibleHandler
            void handler(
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
        include: ['src/App.tsx', 'src/apiBible.ts', 'src/audioStorage.ts', 'src/esv.ts', 'api/bible.js', 'api/esv.js'],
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
