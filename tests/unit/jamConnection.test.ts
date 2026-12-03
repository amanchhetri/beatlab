import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JamConnection, type ConnStatus } from '../../src/jam/connection';
import type { ServerMessage } from '../../shared/protocol';
import { DEFAULT_CHANNELS, DEFAULT_MIXER_SETTINGS, emptyPattern, type Project } from '../../shared/project';
import { fakeJamNetwork, type FakeJamNetwork } from './helpers/fakeJamNetwork';

function seedProject(): Project {
  const mixer: Project['mixer'] = {};
  for (const ch of DEFAULT_CHANNELS) mixer[ch.id] = { ...DEFAULT_MIXER_SETTINGS };
  return {
    channels: DEFAULT_CHANNELS.map(c => ({ ...c })),
    patterns: { p1: emptyPattern('p1', 'Pattern 1', DEFAULT_CHANNELS) },
    patternOrder: ['p1'],
    playlist: [],
    mixer,
    bpm: 120,
  };
}

let net: FakeJamNetwork;
let messages: ServerMessage[];
let statuses: ConnStatus[];
let gaveUp: number;

function connect(clientId = 'tab-1') {
  return new JamConnection({
    url: 'ws://jam.test/room/abcdefghij',
    hello: () => ({ t: 'hello', clientId, mode: 'create', seed: seedProject() }),
    onMessage: m => messages.push(m),
    onStatus: s => statuses.push(s),
    onGiveUp: () => gaveUp++,
    WebSocketCtor: net.WebSocketCtor as unknown as typeof WebSocket,
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  net = fakeJamNetwork();
  messages = [];
  statuses = [];
  gaveUp = 0;
});

afterEach(() => {
  vi.useRealTimers();
});

describe('JamConnection', () => {
  it('says hello when the socket opens and goes live on the welcome', async () => {
    connect();
    expect(statuses).toEqual(['connecting']);
    await vi.advanceTimersByTimeAsync(0);
    expect(net.sockets[0].url).toBe('ws://jam.test/room/abcdefghij');
    expect(JSON.parse(net.sockets[0].sent[0])).toMatchObject({ t: 'hello', clientId: 'tab-1', mode: 'create' });
    expect(messages[0].t).toBe('welcome');
    expect(statuses).toEqual(['connecting', 'live']);
  });

  it('sends only while open, and never throws', async () => {
    const conn = connect();
    expect(() => conn.send({ t: 'presence', focus: null })).not.toThrow();
    await vi.advanceTimersByTimeAsync(0);
    conn.send({ t: 'presence', focus: null });
    expect(net.sockets[0].sent).toHaveLength(2);
    conn.close();
    expect(() => conn.send({ t: 'presence', focus: null })).not.toThrow();
    expect(net.sockets[0].sent).toHaveLength(2);
  });

  it('retries at 1, 2, 4, 8 and 15 seconds, then gives up once', async () => {
    net.down = true;
    connect();
    await vi.advanceTimersByTimeAsync(0);
    expect(net.sockets).toHaveLength(1);

    const waits = [1000, 2000, 4000, 8000, 15000];
    for (let i = 0; i < waits.length; i++) {
      await vi.advanceTimersByTimeAsync(waits[i] - 1);
      expect(net.sockets).toHaveLength(i + 1); // not yet
      await vi.advanceTimersByTimeAsync(1);
      expect(net.sockets).toHaveLength(i + 2);
    }
    expect(gaveUp).toBe(1);
    expect(statuses.at(-1)).toBe('closed');

    await vi.advanceTimersByTimeAsync(60_000);
    expect(net.sockets).toHaveLength(6);
    expect(gaveUp).toBe(1);
  });

  it('reconnects after a drop and says hello again', async () => {
    connect();
    await vi.advanceTimersByTimeAsync(0);
    net.dropAll();
    expect(statuses.at(-1)).toBe('reconnecting');
    await vi.advanceTimersByTimeAsync(1000);
    expect(net.sockets).toHaveLength(2);
    expect(JSON.parse(net.sockets[1].sent[0]).t).toBe('hello');
    expect(statuses.at(-1)).toBe('live');
    expect(messages.filter(m => m.t === 'welcome')).toHaveLength(2);
  });

  it('a welcome resets the backoff', async () => {
    connect();
    await vi.advanceTimersByTimeAsync(0);
    // Fail twice (1 s, 2 s), then recover.
    net.down = true;
    net.dropAll();
    await vi.advanceTimersByTimeAsync(1000);
    await vi.advanceTimersByTimeAsync(1999);
    net.down = false;
    await vi.advanceTimersByTimeAsync(1);
    expect(statuses.at(-1)).toBe('live');

    // The next drop starts again from 1 s, not 4 s.
    const before = net.sockets.length;
    net.dropAll();
    await vi.advanceTimersByTimeAsync(1000);
    expect(net.sockets).toHaveLength(before + 1);
    expect(gaveUp).toBe(0);
  });

  it('close() stops reconnecting and silences the socket', async () => {
    const conn = connect();
    await vi.advanceTimersByTimeAsync(0);
    conn.close();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(net.sockets).toHaveLength(1);
    expect(net.openCount).toBe(0);
    expect(gaveUp).toBe(0);
    expect(statuses.at(-1)).toBe('closed');
  });

  it('close() during a backoff wait cancels the retry', async () => {
    net.down = true;
    const conn = connect();
    await vi.advanceTimersByTimeAsync(500);
    conn.close();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(net.sockets).toHaveLength(1);
    expect(gaveUp).toBe(0);
  });

  it('ignores frames that are not JSON', async () => {
    connect();
    await vi.advanceTimersByTimeAsync(0);
    const before = messages.length;
    expect(() => net.sockets[0].onmessage?.({ data: 'not json' })).not.toThrow();
    expect(messages).toHaveLength(before);
  });
});
