import { beforeEach, describe, expect, it } from 'vitest';
import { JamSync } from '../../src/jam/sync';
import { Room, type Out } from '../../server/src/room';
import type { ClientMessage, ServerMessage } from '../../shared/protocol';
import type { ProjectAction } from '../../shared/actions';
import { DEFAULT_CHANNELS, DEFAULT_MIXER_SETTINGS, emptyPattern, type Project } from '../../shared/project';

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

type Client = {
  connId: string;
  myId: string;
  sync: JamSync;
  /** Messages the client has sent that the server has not processed yet. */
  outbox: ClientMessage[];
  /** Messages the server has sent that the client has not processed yet. */
  inbox: ServerMessage[];
  views: Project[];
  remote: Array<{ from: string; action: ProjectAction }>;
  /** When false, sends are lost (the socket is down). */
  online: boolean;
};

/** Two JamSyncs and a real Room, joined by queues the test flushes by hand. */
class Net {
  clock = 1_000_000;
  room = new Room(null, [], () => this.clock);
  clients = new Map<string, Client>();

  join(name: string, mode: 'create' | 'join'): Client {
    const client: Client = {
      connId: `conn-${name}-${this.clients.size}`,
      myId: '',
      outbox: [],
      inbox: [],
      views: [],
      remote: [],
      online: true,
      sync: new JamSync({
        send: m => {
          if (client.online) client.outbox.push(m);
        },
        onView: p => client.views.push(p),
        onRemoteAct: (from, action) => client.remote.push({ from, action }),
      }),
    };
    this.clients.set(name, client);
    this.connect(name, mode);
    return client;
  }

  /** Open a (new) socket for this client and complete the hello. */
  connect(name: string, mode: 'create' | 'join'): void {
    const client = this.clients.get(name)!;
    client.connId = `conn-${name}-${Math.random()}`;
    client.online = true;
    client.outbox = [];
    client.inbox = [];
    this.room.open(client.connId);
    const { out } = this.room.message(
      client.connId,
      JSON.stringify({ t: 'hello', clientId: `client-${name}`, mode, seed: mode === 'create' ? seedProject() : undefined }),
    );
    this.route(out);
    const welcome = client.inbox.shift();
    if (welcome?.t !== 'welcome') throw new Error(`no welcome for ${name}: ${JSON.stringify(welcome)}`);
    client.myId = welcome.you.id;
    client.sync.reset(welcome.project, welcome.lastOpId);
  }

  private route(out: Out[]): void {
    for (const o of out) {
      for (const c of this.clients.values()) {
        if (!c.online) continue;
        if (o.to === 'one' && o.connId !== c.connId) continue;
        if (o.to === 'others' && o.connId === c.connId) continue;
        c.inbox.push(o.msg);
      }
    }
  }

  /** The server processes up to `count` of this client's queued messages. */
  toServer(name: string, count = Infinity): void {
    const client = this.clients.get(name)!;
    while (client.outbox.length && count-- > 0) {
      const msg = client.outbox.shift()!;
      this.route(this.room.message(client.connId, JSON.stringify(msg)).out);
    }
  }

  /** This client processes everything the server has sent it. */
  toClient(name: string): void {
    const client = this.clients.get(name)!;
    while (client.inbox.length) {
      const msg = client.inbox.shift()!;
      if (msg.t === 'act' || msg.t === 'error') client.sync.receive(msg, client.myId);
    }
  }

  settle(): void {
    for (let i = 0; i < 5; i++) {
      for (const name of this.clients.keys()) this.toServer(name);
      for (const name of this.clients.keys()) this.toClient(name);
    }
  }

  get serverProject(): Project {
    return this.room.state().project!;
  }
}

const step = (n: number, on = true): ProjectAction => ({ type: 'setStep', patternId: 'p1', channelId: 'ch-kick', step: n, on });
const kickRow = (p: Project) => p.patterns.p1.drumGrid['ch-kick'];

let net: Net;
let a: Client;
let b: Client;

beforeEach(() => {
  net = new Net();
  a = net.join('a', 'create');
  b = net.join('b', 'join');
  a.inbox = []; // drop the peer-join notice
});

describe('local edits', () => {
  it('show immediately, before the server has confirmed them', () => {
    a.sync.dispatchLocal(step(2));
    expect(kickRow(a.sync.view)[2]).toBe(true);
    expect(kickRow(a.sync.confirmed)[2]).toBe(false);
    expect(a.sync.pendingCount).toBe(1);
    expect(kickRow(a.views.at(-1)!)[2]).toBe(true);

    net.settle();
    expect(kickRow(a.sync.confirmed)[2]).toBe(true);
    expect(a.sync.pendingCount).toBe(0);
    expect(kickRow(b.sync.view)[2]).toBe(true);
  });

  it('numbers its edits 1, 2, 3', () => {
    a.sync.dispatchLocal(step(1));
    a.sync.dispatchLocal(step(2));
    a.sync.dispatchLocal(step(3));
    expect(a.outbox.map(m => (m.t === 'act' ? m.opId : null))).toEqual([1, 2, 3]);
  });

  it('a local edit that changes nothing is still acknowledged and dropped', () => {
    a.sync.dispatchLocal(step(2, false));
    net.settle();
    expect(a.sync.pendingCount).toBe(0);
  });
});

describe('convergence', () => {
  function expectConverged() {
    expect(a.sync.pendingCount).toBe(0);
    expect(b.sync.pendingCount).toBe(0);
    expect(a.sync.view).toEqual(net.serverProject);
    expect(b.sync.view).toEqual(net.serverProject);
  }

  it('two people set the same volume at once: the last to reach the server wins everywhere', () => {
    a.sync.dispatchLocal({ type: 'setChannelVolume', channelId: 'ch-kick', volume: 0.5 });
    b.sync.dispatchLocal({ type: 'setChannelVolume', channelId: 'ch-kick', volume: 0.7 });
    // Each sees their own value first.
    expect(a.sync.view.mixer['ch-kick'].volume).toBe(0.5);
    expect(b.sync.view.mixer['ch-kick'].volume).toBe(0.7);

    net.toServer('a');
    net.toServer('b');
    net.toClient('a');
    net.toClient('b');

    expectConverged();
    expect(net.serverProject.mixer['ch-kick'].volume).toBe(0.7);
  });

  it('the same race in the other arrival order', () => {
    a.sync.dispatchLocal({ type: 'setChannelVolume', channelId: 'ch-kick', volume: 0.5 });
    b.sync.dispatchLocal({ type: 'setChannelVolume', channelId: 'ch-kick', volume: 0.7 });
    net.toServer('b');
    net.toClient('a'); // a hears b's edit while its own is still pending
    expect(a.sync.view.mixer['ch-kick'].volume).toBe(0.5); // a's pending edit still shows on top
    net.toServer('a');
    net.settle();
    expectConverged();
    expect(net.serverProject.mixer['ch-kick'].volume).toBe(0.5);
  });

  it('two people light the same step at once', () => {
    a.sync.dispatchLocal(step(6));
    b.sync.dispatchLocal(step(6));
    net.settle();
    expectConverged();
    expect(kickRow(net.serverProject)[6]).toBe(true);
  });

  it('one deletes a pattern while the other adds a note to it', () => {
    a.sync.dispatchLocal({ type: 'createPattern', id: 'p2', name: 'Two' });
    net.settle();

    a.sync.dispatchLocal({ type: 'deletePattern', patternId: 'p2', freshId: 'unused' });
    b.sync.dispatchLocal({
      type: 'addNote',
      patternId: 'p2',
      channelId: 'ch-synth',
      note: { id: 'n1', step: 0, pitch: 60, length: 1, velocity: 1 },
    });
    expect(b.sync.view.patterns.p2.notes['ch-synth']).toHaveLength(1);

    net.toServer('a');
    net.toServer('b');
    net.settle();

    expectConverged();
    expect(b.sync.view.patterns.p2).toBeUndefined();
  });

  it('interleaved bursts from both sides end identical', () => {
    for (let i = 0; i < 16; i++) {
      a.sync.dispatchLocal(step(i, i % 2 === 0));
      b.sync.dispatchLocal(step(15 - i, i % 3 === 0));
      if (i % 4 === 0) net.toServer('b', 2);
      if (i % 5 === 0) net.toClient('a');
    }
    net.settle();
    expectConverged();
  });
});

describe('rejected edits', () => {
  it('a rate-limited edit is rolled back in the view', () => {
    a.sync.dispatchLocal(step(4));
    expect(kickRow(a.sync.view)[4]).toBe(true);
    a.sync.receive({ t: 'error', code: 'rate-limited', message: 'Slow down', opId: 1 }, a.myId);
    expect(kickRow(a.sync.view)[4]).toBe(false);
    expect(a.sync.pendingCount).toBe(0);
    expect(kickRow(a.views.at(-1)!)[4]).toBe(false);
  });

  it('an error without an opId changes nothing', () => {
    a.sync.dispatchLocal(step(4));
    a.sync.receive({ t: 'error', code: 'bad-message', message: 'x' }, a.myId);
    expect(a.sync.pendingCount).toBe(1);
    expect(kickRow(a.sync.view)[4]).toBe(true);
  });
});

describe('reconnect', () => {
  it('keeps unconfirmed edits, drops the ones the server already has, and re-sends the rest in order', () => {
    a.sync.dispatchLocal(step(1));
    a.sync.dispatchLocal(step(2));
    a.sync.dispatchLocal(step(3));
    net.toServer('a', 1); // the server got only the first
    a.online = false; // the socket dies; the ack and the other two sends are lost

    // Meanwhile b keeps editing.
    b.sync.dispatchLocal(step(9));
    net.toServer('b');

    net.connect('a', 'join'); // welcome says lastOpId 1
    expect(a.sync.pendingCount).toBe(2);
    expect(a.outbox.map(m => (m.t === 'act' ? m.opId : null))).toEqual([2, 3]);
    // The view already shows everything: server state plus the two still pending.
    expect(kickRow(a.sync.view).slice(1, 4)).toEqual([true, true, true]);
    expect(kickRow(a.sync.view)[9]).toBe(true);

    net.settle();
    expect(a.sync.pendingCount).toBe(0);
    expect(a.sync.view).toEqual(net.serverProject);
    expect(b.sync.view).toEqual(net.serverProject);
  });

  it('edits made while offline are queued and delivered after reconnecting', () => {
    a.online = false;
    a.sync.dispatchLocal(step(5));
    expect(kickRow(a.sync.view)[5]).toBe(true);
    net.connect('a', 'join');
    net.settle();
    expect(kickRow(net.serverProject)[5]).toBe(true);
    expect(a.sync.pendingCount).toBe(0);
  });

  it('op ids keep counting up across a reconnect', () => {
    a.sync.dispatchLocal(step(1));
    net.settle();
    net.connect('a', 'join');
    a.sync.dispatchLocal(step(2));
    expect(a.outbox.map(m => (m.t === 'act' ? m.opId : null))).toEqual([2]);
  });

  it('a send that throws does not lose the edit', () => {
    const sent: ClientMessage[] = [];
    let broken = true;
    const sync = new JamSync({
      send: m => {
        if (broken) throw new Error('socket closed');
        sent.push(m);
      },
      onView: () => {},
    });
    sync.reset(seedProject(), 0);
    expect(() => sync.dispatchLocal(step(1))).not.toThrow();
    expect(sync.pendingCount).toBe(1);
    broken = false;
    sync.reset(seedProject(), 0);
    expect(sent).toEqual([{ t: 'act', opId: 1, action: step(1) }]);
  });
});

describe('onRemoteAct', () => {
  it("fires for the other person's edits and not for one's own", () => {
    a.sync.dispatchLocal(step(1));
    b.sync.dispatchLocal(step(2));
    net.settle();
    expect(a.remote).toEqual([{ from: b.myId, action: step(2) }]);
    expect(b.remote).toEqual([{ from: a.myId, action: step(1) }]);
  });
});
