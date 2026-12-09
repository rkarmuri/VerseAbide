/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_KOKORO_BUNDLE_VERSION?: string
}

interface Window {
  fums?: (event: 'trackView', token: string) => void
}
