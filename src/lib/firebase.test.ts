import { describe, expect, it } from 'vitest';
import { readFirebaseConfig } from '@/lib/firebase';

const env = {
  VITE_FIREBASE_API_KEY: 'key',
  VITE_FIREBASE_AUTH_DOMAIN: 'demo.firebaseapp.com',
  VITE_FIREBASE_PROJECT_ID: 'demo',
  VITE_FIREBASE_STORAGE_BUCKET: 'demo.firebasestorage.app',
  VITE_FIREBASE_MESSAGING_SENDER_ID: '123',
  VITE_FIREBASE_APP_ID: '1:123:web:abc',
};

describe('readFirebaseConfig', () => {
  it('maps the env variables to the Firebase config', () => {
    expect(readFirebaseConfig({ ...env, VITE_FIREBASE_MEASUREMENT_ID: 'G-1' })).toEqual({
      ok: true,
      config: {
        apiKey: 'key',
        authDomain: 'demo.firebaseapp.com',
        projectId: 'demo',
        storageBucket: 'demo.firebasestorage.app',
        messagingSenderId: '123',
        appId: '1:123:web:abc',
        measurementId: 'G-1',
      },
    });
  });

  it('leaves the measurement id out when it is missing or empty', () => {
    for (const measurementId of [undefined, '', '  ']) {
      const result = readFirebaseConfig({ ...env, VITE_FIREBASE_MEASUREMENT_ID: measurementId });

      expect(result.ok && 'measurementId' in result.config).toBe(false);
    }
  });

  it('names every required variable that is missing or blank', () => {
    expect(
      readFirebaseConfig({ ...env, VITE_FIREBASE_API_KEY: ' ', VITE_FIREBASE_APP_ID: undefined }),
    ).toEqual({ ok: false, missing: ['VITE_FIREBASE_API_KEY', 'VITE_FIREBASE_APP_ID'] });
    expect(readFirebaseConfig({})).toMatchObject({
      ok: false,
      missing: expect.arrayContaining(Object.keys(env)),
    });
  });
});
