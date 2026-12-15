/// <reference types="vite/client" />

interface ImportMetaEnv {
  // Declare `VITE_*` variables here so `import.meta.env` stays typed. Read each by name, never the
  // whole `import.meta.env`: Vite then writes every `VITE_*` variable set at build time into the
  // bundle, read or not.
  // Firebase (see .env.example and src/lib/firebase.ts, which validates them).
  readonly VITE_FIREBASE_API_KEY?: string;
  readonly VITE_FIREBASE_AUTH_DOMAIN?: string;
  readonly VITE_FIREBASE_PROJECT_ID?: string;
  readonly VITE_FIREBASE_STORAGE_BUCKET?: string;
  readonly VITE_FIREBASE_MESSAGING_SENDER_ID?: string;
  readonly VITE_FIREBASE_APP_ID?: string;
  readonly VITE_FIREBASE_MEASUREMENT_ID?: string;
  // The videogame API (src/lib/apiConfig.ts). Unset: it is not called.
  readonly VITE_API_URL?: string;
}
