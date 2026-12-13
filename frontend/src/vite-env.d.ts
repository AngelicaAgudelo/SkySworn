/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
  readonly STATUS_SIMULATOR_ENABLED?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
