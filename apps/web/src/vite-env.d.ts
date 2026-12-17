/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** The server's address. Empty: same origin (through the dev proxy). */
  readonly VITE_API_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

/** The web app's version from package.json, defined at build time (the cache buster). */
declare const __APP_VERSION__: string;
