import { describe, expect, it } from 'vitest';
import { normalizeMultiplayerBaseUrl } from '../src/client/engine/remoteMultiplayer';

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
