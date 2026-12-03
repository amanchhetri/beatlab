import { applyAction, isSafeId, normalizeAction } from '../../shared/actions';
import { MAX_PROJECT_BYTES, type Project } from '../../shared/project';
import {
  MAX_MESSAGE_BYTES,
  MAX_PEERS,
  PRESENCE_MIN_INTERVAL_MS,
  RATE_BURST,
  RATE_PER_SECOND,
  cleanFocus,
  type ErrorCode,
  type Peer,
  type ServerMessage,
} from '../../shared/protocol';
import { validateProject } from '../../shared/validate';

// One jam room. Everything a room decides lives here, with no Cloudflare
// imports, so it runs under plain unit tests. The Durable Object around it only
// moves bytes: it feeds in frames, delivers what comes back, and stores state().

/** What must survive the server sleeping: the beat, and where everyone's edits got to. */
export type RoomState = {
  project: Project | null;
  /** Count of edits applied so far; every broadcast edit carries the next number. */
  seq: number;
  /** Highest opId applied per clientId, so a re-sent edit is never applied twice. */
  lastOpIds: Record<string, number>;
};

/** A person who has said hello. Stored on their socket so it survives hibernation. */
export type Conn = { connId: string; clientId: string; peer: Peer };

export type Out =
  | { to: 'one'; connId: string; msg: ServerMessage; close?: boolean }
  | { to: 'all'; msg: ServerMessage }
  | { to: 'others'; connId: string; msg: ServerMessage };

type Bucket = { tokens: number; at: number };

const MAX_REMEMBERED_CLIENTS = 64;

const ADJECTIVES = ['Violet', 'Amber', 'Cobalt', 'Coral', 'Jade', 'Scarlet', 'Silver', 'Indigo', 'Golden', 'Mint'];
const ANIMALS = ['Fox', 'Otter', 'Heron', 'Lynx', 'Wren', 'Panda', 'Koala', 'Finch', 'Tiger', 'Whale'];

function pick<T>(list: T[]): T {
  return list[Math.floor(Math.random() * list.length)];
}

export class Room {
  private project: Project | null;
  private seq: number;
  private lastOpIds: Record<string, number>;
  /** Sockets that are open; the value is null until that socket says hello. */
  private conns = new Map<string, Conn | null>();
  private buckets = new Map<string, Bucket>();
  private lastPresenceAt = new Map<string, number>();
  private unsaved = false;
  private readonly now: () => number;

  constructor(state: RoomState | null, conns: Conn[], now: () => number = Date.now) {
    this.project = state?.project ?? null;
    this.seq = state?.seq ?? 0;
    this.lastOpIds = { ...(state?.lastOpIds ?? {}) };
    this.now = now;
    for (const conn of conns) this.conns.set(conn.connId, conn);
  }

  /** People who have joined (sockets that have not said hello yet do not count). */
  get peerCount(): number {
    return this.joined().length;
  }

  /** True when state() has changed since markSaved(). */
  get dirty(): boolean {
    return this.unsaved;
  }

  markSaved(): void {
    this.unsaved = false;
  }

  state(): RoomState {
    return { project: this.project, seq: this.seq, lastOpIds: { ...this.lastOpIds } };
  }

  /** A socket opened. Nothing is sent until it says hello. */
  open(connId: string): void {
    if (!this.conns.has(connId)) this.conns.set(connId, null);
  }

  /** One inbound text frame. Returns what to send, and the Conn to store on the socket after a hello. */
  message(connId: string, raw: string): { out: Out[]; attach?: Conn } {
    if (!this.conns.has(connId)) return { out: [this.error(connId, 'bad-message', 'Unknown connection', true)] };
    if (raw.length > MAX_MESSAGE_BYTES) return { out: [this.error(connId, 'too-large', 'Message too large')] };

    let msg: unknown;
    try {
      msg = JSON.parse(raw);
    } catch {
      return { out: [this.error(connId, 'bad-message', 'Not JSON')] };
    }
    if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
      return { out: [this.error(connId, 'bad-message', 'Not a message')] };
    }
    const m = msg as Record<string, unknown>;
    const conn = this.conns.get(connId) ?? null;

    if (m.t === 'hello') return this.hello(connId, m);
    if (!conn) return { out: [this.error(connId, 'bad-message', 'Say hello first', true)] };
    if (m.t === 'act') return { out: this.act(conn, m) };
    if (m.t === 'presence') return { out: this.presence(conn, m) };
    return { out: [this.error(connId, 'bad-message', 'Unknown message type')] };
  }

  /** A socket closed. Tells everyone still here, if that person had joined. */
  close(connId: string): Out[] {
    const conn = this.conns.get(connId);
    this.conns.delete(connId);
    this.buckets.delete(connId);
    this.lastPresenceAt.delete(connId);
    if (!conn) return [];
    return [{ to: 'all', msg: { t: 'peer-leave', id: conn.peer.id } }];
  }

  private joined(): Conn[] {
    return [...this.conns.values()].filter((c): c is Conn => c !== null);
  }

  private error(connId: string, code: ErrorCode, message: string, close = false, opId?: number): Out {
    const msg: ServerMessage = { t: 'error', code, message, ...(opId === undefined ? {} : { opId }) };
    return close ? { to: 'one', connId, msg, close: true } : { to: 'one', connId, msg };
  }

  private hello(connId: string, m: Record<string, unknown>): { out: Out[]; attach?: Conn } {
    if (this.conns.get(connId)) return { out: [this.error(connId, 'bad-message', 'Already joined')] };
    if (!isSafeId(m.clientId) || (m.mode !== 'create' && m.mode !== 'join')) {
      return { out: [this.error(connId, 'bad-message', 'Bad hello', true)] };
    }
    const clientId = m.clientId;

    // The same tab coming back (its old socket died without the server noticing)
    // takes over its previous place rather than appearing as a second person.
    const previous = this.joined().find(c => c.clientId === clientId);
    if (!previous && this.peerCount >= MAX_PEERS) {
      return { out: [this.error(connId, 'room-full', 'This jam is full', true)] };
    }

    if (!this.project) {
      if (m.mode === 'join') return { out: [this.error(connId, 'room-not-found', 'This jam has ended', true)] };
      const seed = validateProject(m.seed);
      if (!seed) return { out: [this.error(connId, 'bad-message', 'Invalid project', true)] };
      this.project = seed;
      this.unsaved = true;
    }

    const out: Out[] = [];
    let peer: Peer;
    if (previous) {
      peer = previous.peer;
      this.conns.delete(previous.connId);
      this.buckets.delete(previous.connId);
      this.lastPresenceAt.delete(previous.connId);
      out.push(this.error(previous.connId, 'replaced', 'Reconnected from the same tab', true));
    } else {
      peer = this.newPeer();
    }

    const conn: Conn = { connId, clientId, peer };
    const peers = this.joined().map(c => c.peer);
    this.conns.set(connId, conn);

    out.unshift({
      to: 'one',
      connId,
      msg: {
        t: 'welcome',
        you: peer,
        peers,
        project: this.project,
        seq: this.seq,
        lastOpId: Object.hasOwn(this.lastOpIds, clientId) ? this.lastOpIds[clientId] : 0,
      },
    });
    if (!previous) out.push({ to: 'others', connId, msg: { t: 'peer-join', peer } });
    return { out, attach: conn };
  }

  private newPeer(): Peer {
    const taken = this.joined().map(c => c.peer);
    let colour = 0;
    while (taken.some(p => p.colour === colour)) colour++;
    let name = `${pick(ADJECTIVES)} ${pick(ANIMALS)}`;
    for (let i = 0; i < 20 && taken.some(p => p.name === name); i++) name = `${pick(ADJECTIVES)} ${pick(ANIMALS)}`;
    let id = '';
    do {
      id = `peer-${Math.random().toString(36).slice(2, 10)}`;
    } while (taken.some(p => p.id === id));
    return { id, name, colour };
  }

  /** Token bucket: RATE_BURST edits at once, refilled at RATE_PER_SECOND. */
  private allow(connId: string): boolean {
    const t = this.now();
    const bucket = this.buckets.get(connId) ?? { tokens: RATE_BURST, at: t };
    bucket.tokens = Math.min(RATE_BURST, bucket.tokens + ((t - bucket.at) / 1000) * RATE_PER_SECOND);
    bucket.at = t;
    this.buckets.set(connId, bucket);
    if (bucket.tokens < 1) return false;
    bucket.tokens -= 1;
    return true;
  }

  private act(conn: Conn, m: Record<string, unknown>): Out[] {
    const { connId, clientId, peer } = conn;
    const opId = m.opId;
    if (typeof opId !== 'number' || !Number.isInteger(opId) || opId < 1) {
      return [this.error(connId, 'bad-message', 'Bad opId')];
    }
    if (!m.action || typeof m.action !== 'object' || Array.isArray(m.action)) {
      return [this.error(connId, 'bad-message', 'Bad action', false, opId)];
    }
    const last = Object.hasOwn(this.lastOpIds, clientId) ? this.lastOpIds[clientId] : 0;
    if (opId <= last) return []; // already applied; a reconnect re-sent it
    if (!this.allow(connId)) return [this.error(connId, 'rate-limited', 'Slow down', false, opId)];
    if (!this.project) return [this.error(connId, 'room-not-found', 'This jam has ended', true)];

    const next = applyAction(this.project, m.action);
    if (next !== this.project && JSON.stringify(next).length > MAX_PROJECT_BYTES) {
      return [this.error(connId, 'too-large', 'This jam is full of notes', false, opId)];
    }

    this.rememberOp(clientId, opId);
    this.unsaved = true;
    // Relay a copy rebuilt from the fields the action type defines, never the
    // object a client sent: nothing but the edit travels between people.
    const action = next === this.project ? null : normalizeAction(m.action);
    if (!action) {
      // Nothing changed (already so, or not a valid edit here). Only the sender
      // needs to hear, so it can drop the edit from its pending list.
      return [this.error(connId, 'no-change', 'Nothing changed', false, opId)];
    }
    this.project = next;
    this.seq += 1;
    return [{ to: 'all', msg: { t: 'act', seq: this.seq, from: peer.id, opId, action } }];
  }

  private rememberOp(clientId: string, opId: number): void {
    delete this.lastOpIds[clientId]; // re-insert so the most recent client is last
    this.lastOpIds[clientId] = opId;
    const ids = Object.keys(this.lastOpIds);
    if (ids.length > MAX_REMEMBERED_CLIENTS) delete this.lastOpIds[ids[0]];
  }

  private presence(conn: Conn, m: Record<string, unknown>): Out[] {
    const focus = cleanFocus(m.focus);
    if (focus === undefined) return [this.error(conn.connId, 'bad-message', 'Bad focus')];
    const t = this.now();
    const last = this.lastPresenceAt.get(conn.connId);
    // Half the client interval, to allow for network jitter bunching two sends.
    if (last !== undefined && t - last < PRESENCE_MIN_INTERVAL_MS / 2) return [];
    this.lastPresenceAt.set(conn.connId, t);
    return [{ to: 'others', connId: conn.connId, msg: { t: 'presence', id: conn.peer.id, focus } }];
  }
}
