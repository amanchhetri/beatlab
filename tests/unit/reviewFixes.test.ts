import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyAction, normalizeAction, type ProjectAction } from '../../shared/actions';
import { MAX_PEERS } from '../../shared/protocol';
import { DEFAULT_CHANNELS, DEFAULT_MIXER_SETTINGS, SYNTH_CHANNEL_ID, emptyPattern, type Project } from '../../shared/project';
import { Room, type Out } from '../../server/src/room';
import { fakeJamNetwork, flush, type FakeJamNetwork } from './helpers/fakeJamNetwork';

// Cases found by the final review of the jam rooms branch.

const PROJECT_KEY = 'beatlab:project';
const KICK = 'ch-kick';
const ROOM = 'abcdefghij';

function project(litStep: number | null = null): Project {
  const mixer: Project['mixer'] = {};
  for (const ch of DEFAULT_CHANNELS) mixer[ch.id] = { ...DEFAULT_MIXER_SETTINGS };
  const base: Project = {
    channels: DEFAULT_CHANNELS.map(c => ({ ...c })),
    patterns: { p1: emptyPattern('p1', 'Pattern 1', DEFAULT_CHANNELS) },
    patternOrder: ['p1'],
    playlist: [],
    mixer,
    bpm: 120,
  };
  return litStep === null
    ? base
    : applyAction(base, { type: 'setStep', patternId: 'p1', channelId: KICK, step: litStep, on: true });
}

function saveOwnProject(p: Project): void {
  const { bpm, ...rest } = p;
  localStorage.setItem(PROJECT_KEY, JSON.stringify({ schemaVersion: 1, ...rest }));
  localStorage.setItem('beatlab:bpm', String(bpm));
}

describe('normalizeAction', () => {
  it('keeps only the fields the action type defines', () => {
    const dirty = { type: 'setStep', patternId: 'p1', channelId: KICK, step: 3, on: true, junk: 'x'.repeat(5000) };
    expect(normalizeAction(dirty)).toEqual({ type: 'setStep', patternId: 'p1', channelId: KICK, step: 3, on: true });
  });
  it('cleans a note and drops extra fields inside it', () => {
    const note = { id: 'n1', step: 2, pitch: 60, length: 1, velocity: 5, lyric: 'hello' };
    expect(normalizeAction({ type: 'addNote', patternId: 'p1', channelId: SYNTH_CHANNEL_ID, note })).toEqual({
      type: 'addNote',
      patternId: 'p1',
      channelId: SYNTH_CHANNEL_ID,
      note: { id: 'n1', step: 2, pitch: 60, length: 1, velocity: 1 },
    });
  });
  it('keeps only known numeric fields of an updateNote partial', () => {
    const action = {
      type: 'updateNote',
      patternId: 'p1',
      channelId: SYNTH_CHANNEL_ID,
      noteId: 'n1',
      partial: { step: 4, text: 'free text', id: 'other' },
    };
    expect(normalizeAction(action)).toEqual({
      type: 'updateNote',
      patternId: 'p1',
      channelId: SYNTH_CHANNEL_ID,
      noteId: 'n1',
      partial: { step: 4 },
    });
  });
  it('trims and caps a pattern name', () => {
    const out = normalizeAction({ type: 'renamePattern', patternId: 'p1', name: `  ${'a'.repeat(100)}  ` });
    expect(out).toEqual({ type: 'renamePattern', patternId: 'p1', name: 'a'.repeat(24) });
  });
  it('is null for an unknown type or a non-object', () => {
    expect(normalizeAction({ type: 'launchMissiles' })).toBeNull();
    expect(normalizeAction('setBpm')).toBeNull();
    expect(normalizeAction(null)).toBeNull();
  });
  it('a normalised action has the same effect as the original', () => {
    const actions: ProjectAction[] = [
      { type: 'setStep', patternId: 'p1', channelId: KICK, step: 3, on: true },
      { type: 'createPattern', id: 'p2', name: 'Verse' },
      { type: 'addPlaylistBlock', id: 'b1', patternId: 'p2', lane: 1, startBar: 4 },
      { type: 'movePlaylistBlock', blockId: 'b1', lane: 2, startBar: 8 },
      { type: 'setChannelVolume', channelId: KICK, volume: 0.4 },
      { type: 'setSynthCutoff', channelId: SYNTH_CHANNEL_ID, cutoff: 900 },
      { type: 'setBpm', bpm: 97 },
      { type: 'deletePattern', patternId: 'p1', freshId: 'p9' },
    ];
    let raw = project();
    let clean = project();
    for (const a of actions) {
      raw = applyAction(raw, a);
      clean = applyAction(clean, normalizeAction(a));
    }
    expect(clean).toEqual(raw);
    expect(raw.bpm).toBe(97);
  });
});

describe('room server: what gets relayed', () => {
  function roomWithTwo() {
    const room = new Room(null, []);
    const say = (connId: string, msg: unknown): Out[] => room.message(connId, JSON.stringify(msg)).out;
    room.open('c1');
    say('c1', { t: 'hello', clientId: 'alice', mode: 'create', seed: project() });
    room.open('c2');
    say('c2', { t: 'hello', clientId: 'bob', mode: 'join' });
    return { room, say };
  }

  it('broadcasts the action without any extra fields a sender attached', () => {
    const { say } = roomWithTwo();
    const junk = 'x'.repeat(20_000);
    const out = say('c1', {
      t: 'act',
      opId: 1,
      action: { type: 'setStep', patternId: 'p1', channelId: KICK, step: 3, on: true, junk },
    });
    expect(out).toHaveLength(1);
    expect(out[0].to).toBe('all');
    expect(JSON.stringify(out[0].msg)).not.toContain('xxxx');
    expect(out[0].msg).toMatchObject({ t: 'act', seq: 1, opId: 1, action: { type: 'setStep', step: 3, on: true } });
  });

  it('an action that changes nothing is answered to the sender only, and the sequence does not move', () => {
    const { room, say } = roomWithTwo();
    const out = say('c1', {
      t: 'act',
      opId: 1,
      action: { type: 'whatever', blob: 'y'.repeat(20_000) },
    });
    expect(out).toEqual([
      { to: 'one', connId: 'c1', msg: { t: 'error', code: 'no-change', message: expect.any(String), opId: 1 } },
    ]);
    expect(room.state().seq).toBe(0);
    // The op is remembered, so a re-send after a reconnect is dropped silently.
    expect(say('c1', { t: 'act', opId: 1, action: { type: 'setBpm', bpm: 90 } })).toEqual([]);
  });
});

describe('jam session: paths the first test pass missed', () => {
  let net: FakeJamNetwork;

  async function loadApp() {
    vi.resetModules();
    const { useStore } = await import('../../src/store/singleton');
    const { useJam } = await import('../../src/jam/jamStore');
    const { createJamSession } = await import('../../src/jam/session');
    const session = createJamSession({
      url: 'ws://jam.test',
      WebSocketCtor: net.WebSocketCtor as unknown as typeof WebSocket,
    });
    const kick = () => useStore.getState().patterns[useStore.getState().activePatternId].drumGrid[KICK];
    const toggle = (step: number) => useStore.getState().toggleStep(useStore.getState().activePatternId, KICK, step);
    return { useStore, useJam, session, kick, toggle };
  }
  const savedKick = () => JSON.parse(localStorage.getItem(PROJECT_KEY)!).patterns.p1.drumGrid[KICK] as boolean[];

  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    window.history.replaceState({}, '', '/');
    net = fakeJamNetwork();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('a beat saved with an over-long pattern name can still start a jam; the name is trimmed', async () => {
    const p = project(2);
    p.patterns.p1 = { ...p.patterns.p1, name: `  ${'Long name '.repeat(6)}` };
    saveOwnProject(p);
    const app = await loadApp();
    app.session.start();
    await flush();
    expect(app.useJam.getState().status).toBe('live');
    expect(net.room.state().project!.patterns.p1.name).toBe('Long name Long name Long');
    expect(app.useStore.getState().patterns.p1.name).toBe('Long name Long name Long');
    expect(app.kick()[2]).toBe(true);
  });

  it('a beat the room cannot hold says so at once, without opening a connection', async () => {
    const p = project(2);
    p.patterns.p1.notes[SYNTH_CHANNEL_ID] = Array.from({ length: 300 }, (_, i) => ({
      id: `n${i}`,
      step: i % 16,
      pitch: 48 + (i % 24),
      length: 1,
      velocity: 0.8,
    }));
    saveOwnProject(p);
    const app = await loadApp();
    app.session.start();
    await flush();
    expect(app.useJam.getState().status).toBe('unshareable');
    expect(net.sockets).toHaveLength(0);
    expect(window.location.search).toBe('');
    // Still my project, still editable and saved; dismissing returns to solo.
    app.toggle(5);
    await vi.advanceTimersByTimeAsync(1000);
    expect(savedKick()[5]).toBe(true);
    expect(app.useStore.getState().patterns.p1.notes[SYNTH_CHANNEL_ID]).toHaveLength(300);
    app.session.leave();
    expect(app.useJam.getState().status).toBe('off');
    expect(app.kick()[5]).toBe(true);
  });

  it('when the server refuses the seed, it stops at once instead of retrying for 30 seconds', async () => {
    saveOwnProject(project(2));
    const app = await loadApp();
    vi.spyOn(net.room, 'message').mockImplementationOnce(connId => ({
      out: [{ to: 'one', connId, msg: { t: 'error', code: 'bad-message', message: 'Invalid project' }, close: true }],
    }));
    app.session.start();
    await flush();
    expect(app.useJam.getState().status).toBe('unshareable');
    await vi.advanceTimersByTimeAsync(31_000);
    expect(net.sockets).toHaveLength(1);
    expect(app.useJam.getState().status).toBe('unshareable');
    expect(app.kick()[2]).toBe(true);
  });

  it('cancelling while still connecting returns to solo with every edit kept and saved', async () => {
    saveOwnProject(project(2));
    net.down = true;
    const app = await loadApp();
    app.session.start();
    await flush();
    app.toggle(5);
    app.session.leave();
    expect(app.useJam.getState().status).toBe('off');
    expect(app.kick()[2]).toBe(true);
    expect(app.kick()[5]).toBe(true);
    const attempts = net.sockets.length;
    await vi.advanceTimersByTimeAsync(31_000);
    expect(net.sockets).toHaveLength(attempts);
    expect(app.useJam.getState().status).toBe('off');
    expect(savedKick()[5]).toBe(true);
    app.toggle(7);
    await vi.advanceTimersByTimeAsync(1000);
    expect(savedKick()[7]).toBe(true);
  });

  it('a new jam whose first connection fails is created on the retry, with edits made meanwhile', async () => {
    saveOwnProject(project(2));
    net.down = true;
    const app = await loadApp();
    app.session.start();
    await flush();
    app.toggle(5);
    expect(app.useJam.getState().status).toBe('connecting');
    net.down = false;
    await vi.advanceTimersByTimeAsync(1100);
    await flush();
    expect(app.useJam.getState().status).toBe('live');
    const serverKick = net.room.state().project!.patterns.p1.drumGrid[KICK];
    expect(serverKick[2]).toBe(true);
    expect(serverKick[5]).toBe(true);
    expect(app.kick()[5]).toBe(true);
  });

  it('a full room: says full, my project is untouched and still saving', async () => {
    saveOwnProject(project(2));
    for (let i = 0; i < MAX_PEERS; i++) {
      net.room.open(`h${i}`);
      net.room.message(`h${i}`, JSON.stringify({ t: 'hello', clientId: `host-${i}`, mode: i ? 'join' : 'create', seed: project(9) }));
    }
    window.history.replaceState({}, '', `/?room=${ROOM}`);
    const app = await loadApp();
    app.session.boot();
    await flush();
    expect(app.useJam.getState().status).toBe('full');
    expect(window.location.search).toBe('');
    expect(app.kick()[2]).toBe(true);
    expect(app.kick()[9]).toBe(false);
    await vi.advanceTimersByTimeAsync(31_000);
    expect(net.sockets).toHaveLength(1);
    app.toggle(5);
    await vi.advanceTimersByTimeAsync(1000);
    expect(savedKick()[5]).toBe(true);
  });

  it('being replaced by another connection of the same tab ends the session as disconnected, saving nothing', async () => {
    saveOwnProject(project(2));
    const app = await loadApp();
    app.session.start();
    await flush();
    app.toggle(5);
    const { clientId } = JSON.parse(net.sockets[0].sent[0]);
    net.inject('dup', { t: 'hello', clientId, mode: 'join' });
    await flush();
    expect(app.useJam.getState().status).toBe('disconnected');
    await vi.advanceTimersByTimeAsync(31_000);
    expect(net.sockets).toHaveLength(1);
    expect(app.kick()[5]).toBe(true);
    expect(savedKick()[5]).toBe(false);
    app.session.leave();
    expect(app.kick()[5]).toBe(false);
    expect(app.kick()[2]).toBe(true);
  });
});
