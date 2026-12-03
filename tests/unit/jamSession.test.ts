import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyAction } from '../../shared/actions';
import { DEFAULT_CHANNELS, DEFAULT_MIXER_SETTINGS, emptyPattern, type Project } from '../../shared/project';
import { fakeJamNetwork, flush, type FakeJamNetwork } from './helpers/fakeJamNetwork';

const PROJECT_KEY = 'beatlab:project';
const BPM_KEY = 'beatlab:bpm';
const KICK = 'ch-kick';
const ROOM = 'abcdefghij';

function project(litStep: number | null, bpm = 120): Project {
  const mixer: Project['mixer'] = {};
  for (const ch of DEFAULT_CHANNELS) mixer[ch.id] = { ...DEFAULT_MIXER_SETTINGS };
  const base: Project = {
    channels: DEFAULT_CHANNELS.map(c => ({ ...c })),
    patterns: { p1: emptyPattern('p1', 'Pattern 1', DEFAULT_CHANNELS) },
    patternOrder: ['p1'],
    playlist: [],
    mixer,
    bpm,
  };
  return litStep === null
    ? base
    : applyAction(base, { type: 'setStep', patternId: 'p1', channelId: KICK, step: litStep, on: true });
}

/** Put project X in localStorage the way the app saves it. */
function saveOwnProject(p: Project): string {
  const { bpm, ...rest } = p;
  const raw = JSON.stringify({ schemaVersion: 1, ...rest });
  localStorage.setItem(PROJECT_KEY, raw);
  localStorage.setItem(BPM_KEY, String(bpm));
  return raw;
}

/** Someone else already made this room on the server, holding project Y. */
function hostRoom(net: FakeJamNetwork, p: Project): void {
  net.room.open('host');
  const { out } = net.room.message('host', JSON.stringify({ t: 'hello', clientId: 'host-tab', mode: 'create', seed: p }));
  if (out[0].msg.t !== 'welcome') throw new Error('host could not create the room');
}

async function loadApp(net: FakeJamNetwork, url = 'ws://jam.test') {
  vi.resetModules();
  const { useStore } = await import('../../src/store/singleton');
  const { useJam } = await import('../../src/jam/jamStore');
  const { createJamSession } = await import('../../src/jam/session');
  const session = createJamSession({ url, WebSocketCtor: net.WebSocketCtor as unknown as typeof WebSocket });
  const kick = () => useStore.getState().patterns[useStore.getState().activePatternId].drumGrid[KICK];
  const toggle = (step: number) => useStore.getState().toggleStep(useStore.getState().activePatternId, KICK, step);
  return { useStore, useJam, session, kick, toggle };
}

/** Run timers long enough for a debounced autosave to have happened. */
const pastDebounce = () => vi.advanceTimersByTimeAsync(1000);
/** Run through the whole reconnect backoff (1+2+4+8+15 s). */
const pastGiveUp = () => vi.advanceTimersByTimeAsync(31_000);

let net: FakeJamNetwork;

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  window.history.replaceState({}, '', '/');
  net = fakeJamNetwork();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('starting a jam', () => {
  it('seeds the room with my project, puts the room in the address bar, and sends my edits', async () => {
    saveOwnProject(project(2));
    const app = await loadApp(net);
    expect(app.useJam.getState().status).toBe('off');

    app.session.start();
    expect(app.useJam.getState().status).toBe('connecting');
    await flush();

    const jam = app.useJam.getState();
    expect(jam.status).toBe('live');
    expect(jam.roomId).toMatch(/^[a-z0-9]{10}$/);
    expect(window.location.search).toBe(`?room=${jam.roomId}`);
    expect(net.sockets[0].url).toBe(`ws://jam.test/room/${jam.roomId}`);
    expect(jam.me?.name).toBeTruthy();
    expect(jam.peers).toEqual([]);
    expect(net.room.state().project!.patterns.p1.drumGrid[KICK][2]).toBe(true);

    app.toggle(5);
    expect(app.kick()[5]).toBe(true);
    expect(net.room.state().project!.patterns.p1.drumGrid[KICK][5]).toBe(true);
  });

  it('does nothing when the jam server is not configured', async () => {
    const app = await loadApp(net, '');
    expect(app.session.enabled).toBe(false);
    app.session.start();
    app.session.boot();
    await flush();
    expect(net.sockets).toHaveLength(0);
    expect(app.useJam.getState().status).toBe('off');
  });

  it('with the server unreachable: says unavailable, leaves the address bar, and I keep editing and saving solo', async () => {
    saveOwnProject(project(2));
    net.down = true;
    const app = await loadApp(net);
    app.session.start();
    await pastGiveUp();

    expect(app.useJam.getState().status).toBe('unavailable');
    expect(app.useJam.getState().roomId).toBeNull();
    expect(window.location.search).toBe('');
    expect(app.kick()[2]).toBe(true);

    app.toggle(7);
    expect(app.kick()[7]).toBe(true);
    await pastDebounce();
    expect(JSON.parse(localStorage.getItem(PROJECT_KEY)!).patterns.p1.drumGrid[KICK][7]).toBe(true);
  });

  it('edits made while still connecting are not lost', async () => {
    const app = await loadApp(net);
    app.session.start();
    app.toggle(1); // before the welcome arrives
    await flush();
    expect(app.useJam.getState().status).toBe('live');
    expect(app.kick()[1]).toBe(true);
    expect(net.room.state().project!.patterns[app.useStore.getState().activePatternId].drumGrid[KICK][1]).toBe(true);
  });
});

describe('joining by invite link', () => {
  it("loads the room's project and never touches my saved one", async () => {
    const mine = saveOwnProject(project(2, 100));
    hostRoom(net, project(9, 140));
    window.history.replaceState({}, '', `/?room=${ROOM}`);

    const app = await loadApp(net);
    app.session.boot();
    expect(app.useJam.getState()).toMatchObject({ status: 'connecting', roomId: ROOM });
    expect(app.kick()[2]).toBe(true); // still my own project until the room answers
    await flush();

    expect(app.useJam.getState().status).toBe('live');
    expect(app.useJam.getState().peers).toHaveLength(1);
    expect(app.kick()[9]).toBe(true);
    expect(app.kick()[2]).toBe(false);
    expect(app.useStore.getState().bpm).toBe(140);

    app.toggle(11);
    app.useStore.getState().setBpm(150);
    await pastDebounce();
    expect(net.room.state().project!.patterns.p1.drumGrid[KICK][11]).toBe(true);
    expect(localStorage.getItem(PROJECT_KEY)).toBe(mine);
    expect(localStorage.getItem(BPM_KEY)).toBe('100');

    app.session.leave();
    await flush();
    expect(app.useJam.getState().status).toBe('off');
    expect(window.location.search).toBe('');
    expect(app.kick()[2]).toBe(true);
    expect(app.kick()[9]).toBe(false);
    expect(app.useStore.getState().bpm).toBe(100);
    expect(net.openCount).toBe(0);

    // Back in solo mode: edits apply locally and are saved again.
    app.toggle(3);
    expect(app.kick()[3]).toBe(true);
    await pastDebounce();
    expect(JSON.parse(localStorage.getItem(PROJECT_KEY)!).patterns.p1.drumGrid[KICK][3]).toBe(true);
    expect(net.room.state().project!.patterns.p1.drumGrid[KICK][3]).toBe(false);
  });

  it('an edit I made just before the room answered is saved to my project, not lost', async () => {
    saveOwnProject(project(2));
    hostRoom(net, project(9));
    window.history.replaceState({}, '', `/?room=${ROOM}`);
    const app = await loadApp(net);
    app.session.boot();
    app.toggle(4); // on my own project, autosave still pending
    await flush(); // welcome arrives and swaps in the room's project
    expect(app.kick()[9]).toBe(true);
    await pastDebounce();
    const saved = JSON.parse(localStorage.getItem(PROJECT_KEY)!).patterns.p1.drumGrid[KICK];
    expect(saved[4]).toBe(true);
    expect(saved[9]).toBe(false);
  });

  it('closing the tab in a room and opening BeatLab again shows my own project', async () => {
    const mine = saveOwnProject(project(2));
    hostRoom(net, project(9));
    window.history.replaceState({}, '', `/?room=${ROOM}`);
    const first = await loadApp(net);
    first.session.boot();
    await flush();
    first.toggle(12);
    await pastDebounce();

    // The tab goes away without leaving; a new visit has no ?room=.
    window.history.replaceState({}, '', '/');
    const second = await loadApp(net);
    second.session.boot();
    await flush();
    expect(second.useJam.getState().status).toBe('off');
    expect(second.kick()[2]).toBe(true);
    expect(second.kick()[9]).toBe(false);
    expect(localStorage.getItem(PROJECT_KEY)).toBe(mine);
  });

  it('a link to a room that does not exist: jam has ended, address bar cleaned, my project intact and saving', async () => {
    saveOwnProject(project(2));
    window.history.replaceState({}, '', `/?room=${ROOM}`);
    const app = await loadApp(net);
    app.session.boot();
    await flush();

    expect(app.useJam.getState().status).toBe('ended');
    expect(window.location.search).toBe('');
    expect(app.kick()[2]).toBe(true);
    expect(net.room.state().project).toBeNull();
    await pastGiveUp();
    expect(net.sockets).toHaveLength(1); // no reconnect attempts

    app.toggle(6);
    await pastDebounce();
    expect(JSON.parse(localStorage.getItem(PROJECT_KEY)!).patterns.p1.drumGrid[KICK][6]).toBe(true);

    app.session.leave(); // dismissing the notice
    expect(app.useJam.getState().status).toBe('off');
    expect(app.kick()[6]).toBe(true);
  });

  it('an invalid ?room= value is ignored', async () => {
    window.history.replaceState({}, '', '/?room=NOT-VALID');
    const app = await loadApp(net);
    app.session.boot();
    await flush();
    expect(net.sockets).toHaveLength(0);
    expect(app.useJam.getState().status).toBe('off');
  });

  it('?room= wins over ?p= when both are present', async () => {
    saveOwnProject(project(2));
    hostRoom(net, project(9));
    const shared = btoa(JSON.stringify({ schemaVersion: 1, ...project(14) }));
    vi.stubEnv('VITE_JAM_URL', 'ws://jam.test');
    window.history.replaceState({}, '', `/?room=${ROOM}&p=${shared}`);
    const app = await loadApp(net);
    expect(app.kick()[14]).toBe(false); // the shared snapshot was not loaded
    expect(app.kick()[2]).toBe(true);
    app.session.boot();
    await flush();
    expect(app.kick()[9]).toBe(true);
    vi.unstubAllEnvs();
  });
});

describe('other people', () => {
  it('tracks who joins, where they are, and who leaves', async () => {
    const app = await loadApp(net);
    app.session.start();
    await flush();

    net.room.open('guest');
    const { out } = net.room.message('guest', JSON.stringify({ t: 'hello', clientId: 'guest-tab', mode: 'join' }));
    const peerJoin = out.find(o => o.msg.t === 'peer-join')!;
    net.sockets[0].onmessage?.({ data: JSON.stringify(peerJoin.msg) });
    const guest = app.useJam.getState().peers[0];
    expect(guest.colour).toBe(1);

    const focus = { view: 'rack', patternId: 'p1', channelId: KICK, step: 6 } as const;
    net.sockets[0].onmessage?.({ data: JSON.stringify({ t: 'presence', id: guest.id, focus }) });
    expect(app.useJam.getState().focus[guest.id]).toEqual(focus);

    net.sockets[0].onmessage?.({ data: JSON.stringify({ t: 'peer-leave', id: guest.id }) });
    expect(app.useJam.getState().peers).toEqual([]);
    expect(app.useJam.getState().focus[guest.id]).toBeUndefined();
  });

  it("someone else's edit shows up here", async () => {
    const app = await loadApp(net);
    app.session.start();
    await flush();
    const pid = app.useStore.getState().activePatternId;
    net.room.open('guest');
    net.room.message('guest', JSON.stringify({ t: 'hello', clientId: 'guest-tab', mode: 'join' }));
    const { out } = net.room.message(
      'guest',
      JSON.stringify({ t: 'act', opId: 1, action: { type: 'setStep', patternId: pid, channelId: KICK, step: 8, on: true } }),
    );
    net.sockets[0].onmessage?.({ data: JSON.stringify(out[0].msg) });
    expect(app.kick()[8]).toBe(true);
  });

  it('sendFocus only sends while live', async () => {
    const app = await loadApp(net);
    app.session.sendFocus({ view: 'playlist', lane: 0, bar: 0 });
    app.session.start();
    await flush();
    const before = net.sockets[0].sent.length;
    app.session.sendFocus({ view: 'playlist', lane: 0, bar: 0 });
    expect(net.sockets[0].sent).toHaveLength(before + 1);
    expect(JSON.parse(net.sockets[0].sent.at(-1)!)).toEqual({ t: 'presence', focus: { view: 'playlist', lane: 0, bar: 0 } });
  });
});

describe('losing the room mid-session', () => {
  async function liveThenLost() {
    const mine = saveOwnProject(project(2));
    hostRoom(net, project(9));
    window.history.replaceState({}, '', `/?room=${ROOM}`);
    const app = await loadApp(net);
    app.session.boot();
    await flush();
    net.down = true;
    net.dropAll();
    expect(app.useJam.getState().status).toBe('reconnecting');
    await pastGiveUp();
    return { app, mine };
  }

  it('keeps the beat on screen as an editable copy that is not autosaved', async () => {
    const { app, mine } = await liveThenLost();
    expect(app.useJam.getState().status).toBe('disconnected');
    expect(app.kick()[9]).toBe(true);

    app.toggle(13);
    expect(app.kick()[13]).toBe(true);
    await pastDebounce();
    expect(localStorage.getItem(PROJECT_KEY)).toBe(mine);
  });

  it('"Keep as my project" saves the copy and returns to solo', async () => {
    const { app } = await liveThenLost();
    app.toggle(13);
    app.session.keepAsMine();
    expect(app.useJam.getState().status).toBe('off');
    expect(window.location.search).toBe('');
    const saved = JSON.parse(localStorage.getItem(PROJECT_KEY)!).patterns.p1.drumGrid[KICK];
    expect(saved[9]).toBe(true);
    expect(saved[13]).toBe(true);

    app.toggle(14);
    await pastDebounce();
    expect(JSON.parse(localStorage.getItem(PROJECT_KEY)!).patterns.p1.drumGrid[KICK][14]).toBe(true);
  });

  it('"Back to my project" discards the copy', async () => {
    const { app, mine } = await liveThenLost();
    app.toggle(13);
    app.session.leave();
    expect(app.useJam.getState().status).toBe('off');
    expect(app.kick()[2]).toBe(true);
    expect(app.kick()[9]).toBe(false);
    expect(localStorage.getItem(PROJECT_KEY)).toBe(mine);
  });

  it('a short drop reconnects, keeps my unsent edit, and stays live', async () => {
    hostRoom(net, project(9));
    window.history.replaceState({}, '', `/?room=${ROOM}`);
    const app = await loadApp(net);
    app.session.boot();
    await flush();

    net.dropAll();
    app.toggle(10); // made while offline
    expect(app.kick()[10]).toBe(true);
    await vi.advanceTimersByTimeAsync(1000);

    expect(app.useJam.getState().status).toBe('live');
    expect(app.kick()[10]).toBe(true);
    expect(net.room.state().project!.patterns.p1.drumGrid[KICK][10]).toBe(true);
    expect(app.useJam.getState().peers).toHaveLength(1);
  });

  it('reconnecting to find the room gone counts as disconnected, not ended', async () => {
    hostRoom(net, project(9));
    window.history.replaceState({}, '', `/?room=${ROOM}`);
    const app = await loadApp(net);
    app.session.boot();
    await flush();

    net.dropAll();
    net.wipeServer();
    await vi.advanceTimersByTimeAsync(1000);
    expect(app.useJam.getState().status).toBe('disconnected');
    expect(app.kick()[9]).toBe(true);
    app.toggle(1);
    expect(app.kick()[1]).toBe(true);
  });
});
