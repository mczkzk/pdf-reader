/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Only set by the end-to-end tests, to use a fake Ollama. */
  readonly VITE_OLLAMA_URL?: string;
}
