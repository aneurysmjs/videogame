import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadEnv } from 'vite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readApiConfig } from '@/lib/apiConfig';

/** The repo's root, where package.json and the env files are (Vitest runs from it). */
const ROOT = process.cwd();

describe('readApiConfig', () => {
  it('takes an http or https URL, without its trailing slash', () => {
    expect(readApiConfig({ VITE_API_URL: 'http://localhost:4001' })).toEqual({
      ok: true,
      baseUrl: 'http://localhost:4001',
    });
    expect(readApiConfig({ VITE_API_URL: ' https://api.example.com/ ' })).toEqual({
      ok: true,
      baseUrl: 'https://api.example.com',
    });
  });

  it('is unset when missing or blank: the API is then not called', () => {
    for (const VITE_API_URL of [undefined, '', '  ']) {
      expect(readApiConfig({ VITE_API_URL })).toEqual({ ok: false, reason: 'unset' });
    }
  });

  it('refuses what is not an http(s) URL', () => {
    for (const VITE_API_URL of ['localhost:4001', 'ftp://api.example.com', 'not a url']) {
      expect(readApiConfig({ VITE_API_URL })).toEqual({ ok: false, reason: 'invalid' });
    }
  });
});

describe('pnpm dev:local', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  /** The script as package.json has it. */
  function devLocal(): string {
    const { scripts } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as {
      scripts: Record<string, string>;
    };

    return scripts['dev:local'];
  }

  it('runs in any shell: no `NAME=value` before the command, which only POSIX shells take', () => {
    expect(devLocal()).not.toMatch(/^\s*[A-Za-z_]\w*=/);
  });

  it('points the game at the API run on this machine, on its default port', () => {
    // A VITE_API_URL in the shell would win over the mode's file, as it does for Vite itself.
    vi.stubEnv('VITE_API_URL', undefined);
    const mode = /--mode[= ](\S+)/.exec(devLocal())?.[1];

    expect(mode).toBeDefined();
    expect(readApiConfig(loadEnv(mode ?? '', ROOT, 'VITE_'))).toEqual({
      ok: true,
      baseUrl: 'http://localhost:4001',
    });
  });
});
