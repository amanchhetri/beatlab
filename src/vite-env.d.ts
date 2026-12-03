/// <reference types="vite/client" />

declare module '*.wav' {
  const src: string;
  export default src;
}

interface ImportMetaEnv {
  /** Address of the jam room server, e.g. wss://beatlab-jam.example.workers.dev. Unset = jam rooms off. */
  readonly VITE_JAM_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
