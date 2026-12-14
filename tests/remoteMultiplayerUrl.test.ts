import { describe, expect, it } from 'vitest';
import {
  normalizeMultiplayerBaseUrl,
  resolveMultiplayerServerUrl,
} from '../src/client/engine/remoteMultiplayer';

describe('normalizeMultiplayerBaseUrl', () => {
  it('normalizes wss:// and ws:// URLs to https:// and http:// for HTTP calls', () => {
    expect(
      normalizeMultiplayerBaseUrl('wss://atoz-1v1-multiplayer.streamlaughs.workers.dev/')
    ).toBe('https://atoz-1v1-multiplayer.streamlaughs.workers.dev');
    expect(normalizeMultiplayerBaseUrl('ws://localhost:8787///')).toBe('http://localhost:8787');
  });

  it('preserves https:// and http:// URLs and strips trailing slashes', () => {
    expect(
      normalizeMultiplayerBaseUrl('  https://atoz-1v1-multiplayer.streamlaughs.workers.dev/  ')
    ).toBe('https://atoz-1v1-multiplayer.streamlaughs.workers.dev');
    expect(normalizeMultiplayerBaseUrl('http://127.0.0.1:8787/')).toBe('http://127.0.0.1:8787');
  });

  it('returns empty string for empty or unsupported schemes', () => {
    expect(normalizeMultiplayerBaseUrl('')).toBe('');
    expect(normalizeMultiplayerBaseUrl('   ')).toBe('');
    expect(normalizeMultiplayerBaseUrl('ftp://example.com')).toBe('');
    expect(normalizeMultiplayerBaseUrl('atoz-1v1-multiplayer.workers.dev')).toBe('');
  });
});

describe('resolveMultiplayerServerUrl', () => {
  it('prefers explicit normalized VITE_MULTIPLAYER_URL over origin', () => {
    expect(
      resolveMultiplayerServerUrl({
        rawEnvUrl: 'wss://atoz-1v1-multiplayer.streamlaughs.workers.dev/',
        isProd: true,
        isVitest: false,
        locationOrigin: 'https://atoz-1v1.streamlaughs.workers.dev',
      })
    ).toBe('https://atoz-1v1-multiplayer.streamlaughs.workers.dev');
  });

  it('falls back to same-origin location in non-Vitest production builds when env URL is empty', () => {
    expect(
      resolveMultiplayerServerUrl({
        rawEnvUrl: '',
        isProd: true,
        isVitest: false,
        locationOrigin: 'https://atoz-1v1.streamlaughs.workers.dev/',
      })
    ).toBe('https://atoz-1v1.streamlaughs.workers.dev');
  });

  it('routes Cloudflare Pages production origin to the dedicated API Worker', () => {
    expect(
      resolveMultiplayerServerUrl({
        rawEnvUrl: '',
        isProd: true,
        isVitest: false,
        locationOrigin: 'https://atoz-1v1.pages.dev',
      })
    ).toBe('https://atoz-1v1.streamlaughs.workers.dev');
  });

  it('stays empty in Vitest or non-prod dev builds when env URL is unset', () => {
    expect(
      resolveMultiplayerServerUrl({
        rawEnvUrl: '',
        isProd: true,
        isVitest: true,
        locationOrigin: 'https://atoz-1v1.streamlaughs.workers.dev',
      })
    ).toBe('');
    expect(
      resolveMultiplayerServerUrl({
        rawEnvUrl: '',
        isProd: false,
        isVitest: false,
        locationOrigin: 'http://localhost:5173',
      })
    ).toBe('');
  });
});
