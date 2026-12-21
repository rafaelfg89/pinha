interface ImportMetaEnv {
  readonly MAIN_VITE_API_URL?: string
  readonly MAIN_VITE_GOOGLE_CLIENT_ID?: string
  readonly MAIN_VITE_APPLE_SIGN_IN?: string
}
interface ImportMeta {
  readonly env: ImportMetaEnv
}
