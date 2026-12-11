import '@testing-library/jest-dom/vitest'
import 'fake-indexeddb/auto'

if (typeof HTMLMediaElement !== 'undefined') {
  Object.defineProperty(HTMLMediaElement.prototype, 'play', { configurable: true, value: () => Promise.resolve() })
}
