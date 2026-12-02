/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_ENABLE_NEXUS?: string;
  readonly VITE_ENABLE_WEBSERVER?: string;
  readonly VITE_ENABLE_AVATAR_BATCH?: string;
  readonly VITE_ENABLE_ACCOUNT_GENERATOR?: string;
  readonly VITE_ENABLE_HELP_BUTTON?: string;
  readonly VITE_ENABLE_GROUPS?: string;
  readonly VITE_ENABLE_PYTHON_SCRIPTS?: string;
  /** Alt ID Manager fork: our own versions of the history/drop/reconnect features. */
  readonly VITE_FORK_FEATURES?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
