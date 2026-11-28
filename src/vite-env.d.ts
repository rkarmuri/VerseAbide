/// <reference types="vite/client" />

interface Window {
  fums?: (event: 'trackView', token: string) => void
}
