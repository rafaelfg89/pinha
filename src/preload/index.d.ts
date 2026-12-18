import type { FolioApi } from '../shared/types'

declare global {
  interface Window {
    folio: FolioApi
  }
}

export {}
