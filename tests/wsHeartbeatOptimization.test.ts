import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const ROOT = resolve(import.meta.dirname, '..');

class FakeWebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  static instances: FakeWebSocket[] = [];

  readonly url: string;
  readyState = FakeWebSocket.OPEN;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onclose: ((ev: { code: number }) => void) | null = null;

  constructor(url: string) {
    this.url = url;
    FakeWebSocket.instances.push(this);
  }

  send(data: string) {
    this.sent.push(data);
  }

  close(code = 1000) {
    this.readyState = FakeWebSocket.CLOSED;
    this.onclose?.({ code });
  }
}

describe('WebSocket-first heartbeat & room polling optimization', () => {
  const originalFetch = globalThis.fetch;
  const originalWs = globalThis.WebSocket;

  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv('VITE_MULTIPLAYER_URL', 'https://atoz-1v1.streamlaughs.workers.dev');
    FakeWebSocket.instances = [];
    vi.stubGlobal('WebSocket', FakeWebSocket);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ token: 'tok_test_123', expiresAt: Date.now() + 3_600_000 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      )
    );
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.stubGlobal('fetch', originalFetch);
    vi.stubGlobal('WebSocket', originalWs);
    vi.restoreAllMocks();
  });

  it('tracks Room WebSocket auth lifecycle and clears state on close/unsubscribe', async () => {
    const rm = await import('../src/client/engine/remoteMultiplayer');
    expect(rm.getMultiplayerServerUrl()).toBe('https://atoz-1v1.streamlaughs.workers.dev');
    const unsub = rm.subscribeRemoteRoom(
      'AB234',
      { userId: 'u_test_1', username: 'Tester', rating: 1000 },
      { onMatched: vi.fn() }
    );
    await vi.waitFor(() => expect(FakeWebSocket.instances.length).toBe(1));

    const ws = FakeWebSocket.instances[0]!;
    expect(rm.isRoomSocketConnected('AB234')).toBe(false);

    ws.onopen?.();
    expect(ws.sent).toContain(JSON.stringify({ type: 'auth', token: 'tok_test_123' }));
    expect(rm.isRoomSocketConnected('AB234')).toBe(false);

    ws.onmessage?.({ data: JSON.stringify({ type: 'authed', userId: 'u_test_1', serverNow: Date.now() }) });
    expect(rm.isRoomSocketConnected('ab234')).toBe(true);

    unsub();
    expect(rm.isRoomSocketConnected('AB234')).toBe(false);
  });

  it('sends lightweight WS ping when Match WebSocket is open and returns false once closed', async () => {
    const rm = await import('../src/client/engine/remoteMultiplayer');
    const matchId = 'qm_test_match_01';
    const unsub = rm.subscribeRemoteMatch(
      matchId,
      { userId: 'u_test_1', username: 'Tester', rating: 1000 },
      { onMatch: vi.fn() }
    );
    await vi.waitFor(() => expect(FakeWebSocket.instances.length).toBe(1));

    const ws = FakeWebSocket.instances[0]!;
    expect(rm.isMatchSocketConnected(matchId)).toBe(false);
    expect(rm.trySendWsPing(matchId)).toBe(false);

    ws.onopen?.();
    ws.onmessage?.({ data: JSON.stringify({ type: 'authed', userId: 'u_test_1', serverNow: Date.now() }) });
    expect(rm.isMatchSocketConnected(matchId)).toBe(true);

    expect(rm.trySendWsPing(matchId)).toBe(true);
    expect(ws.sent[ws.sent.length - 1]).toBe(JSON.stringify({ type: 'ping' }));

    unsub();
    expect(rm.isMatchSocketConnected(matchId)).toBe(false);
    expect(rm.trySendWsPing(matchId)).toBe(false);
  });

  it('wires WS-first heartbeat fallback in ArenaView, room polling in QueueAndFriendModal, and MatchDO ping presence', () => {
    const arena = readFileSync(resolve(ROOT, 'src/client/views/ArenaView.tsx'), 'utf8');
    expect(arena).toContain('apiClient.isMatchRealtimeConnected(matchId)');
    expect(arena).toContain('apiClient.trySendMatchWsPing(matchId)');

    const modal = readFileSync(resolve(ROOT, 'src/client/components/QueueAndFriendModal.tsx'), 'utf8');
    expect(modal).toContain('apiClient.isRoomRealtimeConnected(room.code)');

    const matchDo = readFileSync(resolve(ROOT, 'server/src/MatchDO.ts'), 'utf8');
    expect(matchDo).toContain('current.lastHeartbeatAt[meta.userId] = now;');
    expect(matchDo).toContain("match.status = 'racing';");
  });
});
