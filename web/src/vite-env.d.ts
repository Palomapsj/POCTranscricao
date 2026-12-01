/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** URL base da API (sem /api). Vazio = mesma origem, com o proxy do Vite no dev. */
  readonly VITE_API_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
