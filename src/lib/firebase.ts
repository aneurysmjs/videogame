import {
  type FirebaseApp,
  type FirebaseOptions,
  getApp,
  getApps,
  initializeApp,
} from 'firebase/app';
import { type Auth, getAuth } from 'firebase/auth';
import * as z from 'zod';

/**
 * The Firebase web config, from `VITE_FIREBASE_*` variables (`.env.local`, see `.env.example`).
 * Vite inlines them into the bundle: Firebase's web config is public by design, and what protects
 * the project is Auth, its authorized domains and security rules, not keeping these secret.
 */
const required = z.string().trim().min(1);

const firebaseEnvSchema = z.object({
  VITE_FIREBASE_API_KEY: required,
  VITE_FIREBASE_AUTH_DOMAIN: required,
  VITE_FIREBASE_PROJECT_ID: required,
  VITE_FIREBASE_STORAGE_BUCKET: required,
  VITE_FIREBASE_MESSAGING_SENDER_ID: required,
  VITE_FIREBASE_APP_ID: required,
  VITE_FIREBASE_MEASUREMENT_ID: z
    .string()
    .trim()
    .optional()
    .transform((id) => id || undefined),
});

/**
 * The variables `readFirebaseConfig` reads, each by name, never `import.meta.env` whole: Vite would
 * then write every `VITE_*` variable set at build time into the bundle, read or not.
 */
function firebaseEnv(): Record<string, unknown> {
  return {
    VITE_FIREBASE_API_KEY: import.meta.env.VITE_FIREBASE_API_KEY,
    VITE_FIREBASE_AUTH_DOMAIN: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
    VITE_FIREBASE_PROJECT_ID: import.meta.env.VITE_FIREBASE_PROJECT_ID,
    VITE_FIREBASE_STORAGE_BUCKET: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
    VITE_FIREBASE_MESSAGING_SENDER_ID: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    VITE_FIREBASE_APP_ID: import.meta.env.VITE_FIREBASE_APP_ID,
    VITE_FIREBASE_MEASUREMENT_ID: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID,
  };
}

export type FirebaseConfigResult =
  | { ok: true; config: FirebaseOptions }
  | { ok: false; missing: string[] };

/** Reads the config from an env object. Pure: `firebaseEnv()` in the app, a plain object in tests. */
export function readFirebaseConfig(env: Record<string, unknown>): FirebaseConfigResult {
  const parsed = firebaseEnvSchema.safeParse(env);

  if (!parsed.success) {
    return { ok: false, missing: [...new Set(parsed.error.issues.map((i) => String(i.path[0])))] };
  }

  const e = parsed.data;

  return {
    ok: true,
    config: {
      apiKey: e.VITE_FIREBASE_API_KEY,
      authDomain: e.VITE_FIREBASE_AUTH_DOMAIN,
      projectId: e.VITE_FIREBASE_PROJECT_ID,
      storageBucket: e.VITE_FIREBASE_STORAGE_BUCKET,
      messagingSenderId: e.VITE_FIREBASE_MESSAGING_SENDER_ID,
      appId: e.VITE_FIREBASE_APP_ID,
      ...(e.VITE_FIREBASE_MEASUREMENT_ID && { measurementId: e.VITE_FIREBASE_MEASUREMENT_ID }),
    },
  };
}

/**
 * The app, created on first use (not at import, so importing this file never touches the
 * network or throws). Reuses the existing app across Vite HMR re-evaluations.
 */
export function getFirebaseApp(): FirebaseApp {
  if (getApps().length > 0) {
    return getApp();
  }

  const result = readFirebaseConfig(firebaseEnv());

  if (!result.ok) {
    throw new Error(
      `Firebase is not configured: set ${result.missing.join(', ')} in .env.local (see .env.example).`,
    );
  }

  return initializeApp(result.config);
}

/** Firebase Auth for the app. Browser only: call it from effects and event handlers. */
export function getFirebaseAuth(): Auth {
  return getAuth(getFirebaseApp());
}
