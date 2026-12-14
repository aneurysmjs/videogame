import { describe, expect, it } from 'vitest';
import { readApiConfig } from '@/lib/apiConfig';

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
