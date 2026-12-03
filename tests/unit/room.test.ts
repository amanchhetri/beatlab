import { beforeEach, describe, expect, it } from 'vitest';
import { Room, type Conn, type Out } from '../../server/src/room';
import { MAX_PEERS, RATE_BURST, type ClientMessage, type ServerMessage } from '../../shared/protocol';
import { DEFAULT_CHANNELS, DEFAULT_MIXER_SETTINGS, emptyPattern, type Project } from '../../shared/project';
import type { ProjectAction } from '../../shared/actions';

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

let clock = 0;
const now = () => clock;
/** Conns the "Durable Object" would have stored as socket attachments. */
let attached: Map<string, Conn>;

function send(room: Room, connId: string, msg: ClientMessage | Record<string, unknown>): Out[] {
  const res = room.message(connId, JSON.stringify(msg));
  if (res.attach) attached.set(connId, res.attach);
  return res.out;
}

function hello(room: Room, connId: string, clientId: string, mode: 'create' | 'join', seed?: unknown): Out[] {
  room.open(connId);
  return send(room, connId, { t: 'hello', clientId, mode, seed });
}

const step = (n: number, on = true): ProjectAction => ({
  type: 'setStep',
  patternId: 'p1',
  channelId: 'ch-kick',
  step: n,
  on,
});

/** The single message sent to one connection, for the common case. */
function only(out: Out[], connId: string): ServerMessage {
  const mine = out.filter(o => o.to === 'one' && o.connId === connId);
  expect(mine).toHaveLength(1);
  return mine[0].msg;
}

function welcomeOf(out: Out[], connId: string) {
  const msg = only(out, connId);
  if (msg.t !== 'welcome') throw new Error(`expected welcome, got ${JSON.stringify(msg)}`);
  return msg;
}

function errorOf(out: Out[], connId: string) {
  const msg = only(out, connId);
  if (msg.t !== 'error') throw new Error(`expected error, got ${JSON.stringify(msg)}`);
  return msg;
}

function newRoom(): Room {
  return new Room(null, [], now);
}

function roomWithTwo(): Room {
  const room = newRoom();
  hello(room, 'c1', 'alice', 'create', seedProject());
  hello(room, 'c2', 'bob', 'join');
  return room;
}

beforeEach(() => {
  clock = 1_000_000;
  attached = new Map();
});

describe('hello', () => {
  it('create seeds an empty room and welcomes the creator', () => {
    const room = newRoom();
    const w = welcomeOf(hello(room, 'c1', 'alice', 'create', seedProject()), 'c1');
    expect(w.seq).toBe(0);
    expect(w.lastOpId).toBe(0);
    expect(w.peers).toEqual([]);
    expect(w.project).toEqual(seedProject());
    expect(w.you.colour).toBe(0);
    expect(w.you.name).toMatch(/^\w+ \w+$/);
    expect(room.state().project).toEqual(seedProject());
    expect(room.dirty).toBe(true);
    expect(room.peerCount).toBe(1);
  });

  it('join on a room with no project says room-not-found and closes', () => {
    const room = newRoom();
    const out = hello(room, 'c1', 'alice', 'join');
    expect(errorOf(out, 'c1').code).toBe('room-not-found');
    expect(out[0]).toMatchObject({ close: true });
    expect(room.state().project).toBeNull();
    expect(room.peerCount).toBe(0);
  });

  it('create on a room that already has a project joins it and ignores the seed', () => {
    const room = newRoom();
    hello(room, 'c1', 'alice', 'create', seedProject());
    send(room, 'c1', { t: 'act', opId: 1, action: step(3) });
    const other = { ...seedProject(), bpm: 77 };
    const w = welcomeOf(hello(room, 'c2', 'bob', 'create', other), 'c2');
    expect(w.project.bpm).toBe(120);
    expect(w.project.patterns.p1.drumGrid['ch-kick'][3]).toBe(true);
  });

  it('an invalid seed is rejected and leaves the room empty', () => {
    const room = newRoom();
    const out = hello(room, 'c1', 'alice', 'create', { ...seedProject(), bpm: 9000 });
    expect(errorOf(out, 'c1').code).toBe('bad-message');
    expect(out[0]).toMatchObject({ close: true });
    expect(room.state().project).toBeNull();
  });

  it('rejects an unsafe clientId', () => {
    const room = newRoom();
    expect(errorOf(hello(room, 'c1', '__proto__', 'create', seedProject()), 'c1').code).toBe('bad-message');
    expect(room.state().project).toBeNull();
  });

  it('tells a joiner who is here, and tells the others someone joined', () => {
    const room = newRoom();
    const first = welcomeOf(hello(room, 'c1', 'alice', 'create', seedProject()), 'c1');
    const out = hello(room, 'c2', 'bob', 'join');
    const second = welcomeOf(out, 'c2');
    expect(second.peers).toEqual([first.you]);
    expect(second.you.colour).toBe(1);
    expect(second.you.id).not.toBe(first.you.id);
    expect(out).toContainEqual({ to: 'others', connId: 'c2', msg: { t: 'peer-join', peer: second.you } });
  });

  it('never exposes a clientId as a peer id', () => {
    const room = newRoom();
    const w = welcomeOf(hello(room, 'c1', 'alice-secret', 'create', seedProject()), 'c1');
    expect(JSON.stringify(w)).not.toContain('alice-secret');
  });

  it(`the ${MAX_PEERS + 1}th person gets room-full`, () => {
    const room = newRoom();
    hello(room, 'c0', 'u0', 'create', seedProject());
    for (let i = 1; i < MAX_PEERS; i++) welcomeOf(hello(room, `c${i}`, `u${i}`, 'join'), `c${i}`);
    const out = hello(room, 'c9', 'u9', 'join');
    expect(errorOf(out, 'c9').code).toBe('room-full');
    expect(out[0]).toMatchObject({ close: true });
    expect(room.peerCount).toBe(MAX_PEERS);
  });

  it('a freed colour is reused by the next person', () => {
    const room = roomWithTwo();
    room.close('c1');
    expect(welcomeOf(hello(room, 'c3', 'carol', 'join'), 'c3').you.colour).toBe(0);
  });

  it('the same client reconnecting replaces its old connection instead of adding a peer', () => {
    const room = roomWithTwo();
    const before = attached.get('c2')!.peer;
    const out = hello(room, 'c2b', 'bob', 'join');
    const w = welcomeOf(out, 'c2b');
    expect(w.you).toEqual(before);
    expect(room.peerCount).toBe(2);
    expect(out.some(o => o.msg.t === 'peer-join')).toBe(false);
    // The stale socket is told to go away.
    expect(out).toContainEqual(expect.objectContaining({ to: 'one', connId: 'c2', close: true }));
  });

  it('anything before hello is rejected and closes', () => {
    const room = newRoom();
    room.open('c1');
    const out = send(room, 'c1', { t: 'act', opId: 1, action: step(0) });
    expect(errorOf(out, 'c1').code).toBe('bad-message');
    expect(out[0]).toMatchObject({ close: true });
  });
});

describe('act', () => {
  it('applies, numbers and broadcasts to everyone including the sender', () => {
    const room = roomWithTwo();
    const alice = attached.get('c1')!.peer;
    room.markSaved();
    const out = send(room, 'c1', { t: 'act', opId: 1, action: step(4) });
    expect(out).toEqual([{ to: 'all', msg: { t: 'act', seq: 1, from: alice.id, opId: 1, action: step(4) } }]);
    expect(room.state().project!.patterns.p1.drumGrid['ch-kick'][4]).toBe(true);
    expect(room.dirty).toBe(true);
    room.markSaved();
    expect(room.dirty).toBe(false);
  });

  it('answers a no-op action to the sender alone so it can drop it', () => {
    const room = roomWithTwo();
    const out = send(room, 'c1', { t: 'act', opId: 1, action: step(4, false) });
    expect(errorOf(out, 'c1')).toMatchObject({ code: 'no-change', opId: 1 });
    expect(room.state().seq).toBe(0);
  });

  it('a joiner arriving after three acts continues the sequence', () => {
    const room = newRoom();
    hello(room, 'c1', 'alice', 'create', seedProject());
    for (let i = 1; i <= 3; i++) send(room, 'c1', { t: 'act', opId: i, action: step(i) });
    const w = welcomeOf(hello(room, 'c2', 'bob', 'join'), 'c2');
    expect(w.seq).toBe(3);
    expect(w.project.patterns.p1.drumGrid['ch-kick'].slice(1, 4)).toEqual([true, true, true]);
    const out = send(room, 'c2', { t: 'act', opId: 1, action: step(9) });
    expect(out[0].msg).toMatchObject({ t: 'act', seq: 4 });
  });

  it('drops a re-sent opId without output or effect', () => {
    const room = roomWithTwo();
    send(room, 'c1', { t: 'act', opId: 1, action: step(4) });
    const before = room.state();
    expect(send(room, 'c1', { t: 'act', opId: 1, action: step(4, false) })).toEqual([]);
    expect(room.state()).toEqual(before);
  });

  it('rate limits a flood, then recovers as time passes', () => {
    const room = roomWithTwo();
    // Some of these change nothing; those are answered 'no-change', which still counts as let through.
    const limited_ = (out: Out[]) => out[0].msg.t === 'error' && out[0].msg.code === 'rate-limited';
    let opId = 0;
    for (let i = 0; i < RATE_BURST; i++) {
      const out = send(room, 'c1', { t: 'act', opId: ++opId, action: step(i % 16, i % 2 === 0) });
      expect(limited_(out)).toBe(false);
    }
    const limited = errorOf(send(room, 'c1', { t: 'act', opId: ++opId, action: step(0) }), 'c1');
    expect(limited).toMatchObject({ code: 'rate-limited', opId });
    clock += 1000;
    let ok = 0;
    for (let i = 0; i < 40; i++) {
      const out = send(room, 'c1', { t: 'act', opId: ++opId, action: step(i % 16, i % 2 === 0) });
      if (!limited_(out)) ok++;
    }
    expect(ok).toBe(30);
  });

  it('one person flooding does not limit another', () => {
    const room = roomWithTwo();
    for (let i = 1; i <= RATE_BURST + 5; i++) send(room, 'c1', { t: 'act', opId: i, action: step(0, i % 2 === 1) });
    expect(send(room, 'c2', { t: 'act', opId: 1, action: step(7) })[0].msg.t).toBe('act');
  });

  it('refuses an action that would push the project over the size cap', () => {
    const room = newRoom();
    hello(room, 'c1', 'alice', 'create', seedProject());
    let opId = 0;
    let refused: ServerMessage | null = null;
    outer: for (let p = 2; p <= 32; p++) {
      clock += 60_000;
      send(room, 'c1', { t: 'act', opId: ++opId, action: { type: 'createPattern', id: `p${p}`, name: `P${p}` } });
      for (let n = 0; n < 200; n++) {
        const out = send(room, 'c1', {
          t: 'act',
          opId: ++opId,
          action: {
            type: 'addNote',
            patternId: `p${p}`,
            channelId: 'ch-synth',
            note: { id: `p${p}-n${n}`, step: n % 16, pitch: 30 + (n % 90), length: 1, velocity: 1 },
          },
        });
        if (out[0].msg.t === 'error') {
          refused = out[0].msg;
          break outer;
        }
        if (n % 100 === 99) clock += 60_000;
      }
    }
    expect(refused).toMatchObject({ t: 'error', code: 'too-large', opId });
    expect(JSON.stringify(room.state().project).length).toBeLessThanOrEqual(60_000);
  });
});

describe('hostile and malformed frames', () => {
  it.each([
    ['not json', 'bad-message'],
    ['{"t":"act"}', 'bad-message'],
    ['[]', 'bad-message'],
    ['null', 'bad-message'],
    ['{"t":"act","opId":-1,"action":{}}', 'bad-message'],
    ['{"t":"act","opId":1.5,"action":{}}', 'bad-message'],
    ['{"t":"teleport"}', 'bad-message'],
    ['x'.repeat(70_000), 'too-large'],
  ])('%s → %s, project untouched', (raw, code) => {
    const room = roomWithTwo();
    const before = JSON.stringify(room.state());
    const res = room.message('c1', raw.length > 100 ? raw : raw);
    expect(errorOf(res.out, 'c1').code).toBe(code);
    expect(JSON.stringify(room.state())).toBe(before);
  });

  it('an action aimed at __proto__ is answered as a no-op and changes nothing', () => {
    const room = roomWithTwo();
    const before = JSON.stringify(room.state().project);
    const out = send(room, 'c1', {
      t: 'act',
      opId: 1,
      action: { type: 'setStep', patternId: '__proto__', channelId: 'ch-kick', step: 0, on: true },
    });
    expect(errorOf(out, 'c1').code).toBe('no-change');
    expect(JSON.stringify(room.state().project)).toBe(before);
    expect(({} as Record<string, unknown>).drumGrid).toBeUndefined();
  });

  it('a message from a connection the room has never seen is rejected, not thrown', () => {
    const room = roomWithTwo();
    const res = room.message('ghost', JSON.stringify({ t: 'act', opId: 1, action: step(0) }));
    expect(errorOf(res.out, 'ghost').code).toBe('bad-message');
  });
});

describe('presence', () => {
  it('relays focus to the others only, and never dirties the room', () => {
    const room = roomWithTwo();
    room.markSaved();
    const bob = attached.get('c2')!.peer;
    const focus = { view: 'rack', patternId: 'p1', channelId: 'ch-kick', step: 6 } as const;
    expect(send(room, 'c2', { t: 'presence', focus })).toEqual([
      { to: 'others', connId: 'c2', msg: { t: 'presence', id: bob.id, focus } },
    ]);
    expect(room.dirty).toBe(false);
  });

  it('accepts null, roll and playlist focus', () => {
    const room = roomWithTwo();
    clock += 500;
    expect(send(room, 'c2', { t: 'presence', focus: null })[0].msg).toMatchObject({ focus: null });
    clock += 500;
    expect(
      send(room, 'c2', { t: 'presence', focus: { view: 'roll', patternId: 'p1', pitch: 60, step: 2 } })[0].msg.t,
    ).toBe('presence');
    clock += 500;
    expect(send(room, 'c2', { t: 'presence', focus: { view: 'playlist', lane: 3, bar: 31 } })[0].msg.t).toBe('presence');
  });

  it.each([
    { view: 'rack', patternId: '__proto__', channelId: 'ch-kick', step: 0 },
    { view: 'rack', patternId: 'p1', channelId: 'ch-kick', step: 99 },
    { view: 'playlist', lane: 9, bar: 0 },
    { view: 'moon' },
    'x',
  ])('rejects malformed focus %#', focus => {
    const room = roomWithTwo();
    expect(errorOf(send(room, 'c2', { t: 'presence', focus }), 'c2').code).toBe('bad-message');
  });

  it('drops presence sent faster than the allowed rate, without an error', () => {
    const room = roomWithTwo();
    const focus = (s: number) => ({ view: 'rack', patternId: 'p1', channelId: 'ch-kick', step: s }) as const;
    expect(send(room, 'c2', { t: 'presence', focus: focus(1) })).toHaveLength(1);
    clock += 10;
    expect(send(room, 'c2', { t: 'presence', focus: focus(2) })).toEqual([]);
    clock += 100;
    expect(send(room, 'c2', { t: 'presence', focus: focus(3) })).toHaveLength(1);
  });
});

describe('close', () => {
  it('tells the others who left', () => {
    const room = roomWithTwo();
    const bob = attached.get('c2')!.peer;
    expect(room.close('c2')).toEqual([{ to: 'all', msg: { t: 'peer-leave', id: bob.id } }]);
    expect(room.peerCount).toBe(1);
  });

  it('closing a connection that never said hello says nothing', () => {
    const room = roomWithTwo();
    room.open('c3');
    expect(room.close('c3')).toEqual([]);
    expect(room.close('never-seen')).toEqual([]);
  });
});

describe('rebuilt from storage after hibernation', () => {
  it('keeps peers, sequence and per-client op ids', () => {
    const first = roomWithTwo();
    send(first, 'c1', { t: 'act', opId: 1, action: step(1) });
    send(first, 'c1', { t: 'act', opId: 2, action: step(2) });
    send(first, 'c2', { t: 'act', opId: 1, action: step(3) });

    const saved = JSON.parse(JSON.stringify(first.state()));
    const room = new Room(saved, [...attached.values()], now);
    expect(room.peerCount).toBe(2);
    expect(room.dirty).toBe(false);

    // A further edit reaches everyone and continues the sequence.
    const out = send(room, 'c2', { t: 'act', opId: 2, action: step(5) });
    expect(out).toEqual([
      { to: 'all', msg: { t: 'act', seq: 4, from: attached.get('c2')!.peer.id, opId: 2, action: step(5) } },
    ]);

    // An old opId re-sent after the rebuild is still dropped.
    expect(send(room, 'c1', { t: 'act', opId: 2, action: step(2, false) })).toEqual([]);
    expect(room.state().project!.patterns.p1.drumGrid['ch-kick'][2]).toBe(true);

    // A reconnecting client learns which of its ops the server already has.
    const w = welcomeOf(hello(room, 'c1b', 'alice', 'join'), 'c1b');
    expect(w.lastOpId).toBe(2);
    expect(w.seq).toBe(4);
    expect(w.you).toEqual(attached.get('c1')!.peer);
  });

  it('a new joiner after a rebuild does not collide with existing colours', () => {
    const first = roomWithTwo();
    const room = new Room(first.state(), [...attached.values()], now);
    expect(welcomeOf(hello(room, 'c3', 'carol', 'join'), 'c3').you.colour).toBe(2);
  });
});
