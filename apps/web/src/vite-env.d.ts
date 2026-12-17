/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** The server's address. Empty: same origin (through the dev proxy). */
  readonly VITE_API_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
