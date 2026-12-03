import { isSafeId, type ProjectAction } from './actions';
import { PLAYLIST_LANES, STEPS_PER_BAR, TOTAL_PLAYLIST_BARS, type Project } from './project';

// The jam room wire protocol: JSON text frames over one WebSocket per person.

export const MAX_PEERS = 8;
export const MAX_MESSAGE_BYTES = 65_536;
/** Clients send presence at most this often; the server drops anything much faster. */
export const PRESENCE_MIN_INTERVAL_MS = 100;
/** Per-connection edit allowance: a burst this large, refilled at RATE_PER_SECOND. */
export const RATE_BURST = 240;
export const RATE_PER_SECOND = 30;
/** A room is deleted this long after the last person leaves. */
export const ROOM_TTL_MS = 86_400_000;
export const ROOM_ID_RE = /^[a-z0-9]{10}$/;

/** `colour` is an index 0..7 into the client's peer palette. */
export type Peer = { id: string; name: string; colour: number };

/** The cell a person is on. Presence is cell-level, not a pixel cursor. */
export type Focus =
  | { view: 'rack'; patternId: string; channelId: string; step: number }
  | { view: 'roll'; patternId: string; pitch: number; step: number }
  | { view: 'playlist'; lane: number; bar: number }
  | null;

export type ErrorCode =
  | 'room-not-found'
  | 'room-full'
  | 'bad-message'
  | 'too-large'
  | 'rate-limited'
  /** The edit changed nothing (already so, or not valid here). Always carries the opId; the sender drops it. */
  | 'no-change'
  /** The same browser tab connected again; this older socket is being retired. */
  | 'replaced';

export type ClientMessage =
  /**
   * First message. `clientId` is made once per browser tab and survives
   * reconnects. `create` seeds the room if it has no project yet; `join` never does.
   */
  | { t: 'hello'; clientId: string; mode: 'create' | 'join'; seed?: unknown }
  /** One edit. `opId` counts up from 1 per clientId. */
  | { t: 'act'; opId: number; action: ProjectAction }
  | { t: 'presence'; focus: Focus };

export type ServerMessage =
  /** `lastOpId` is the highest opId the room has already applied for this clientId. */
  | { t: 'welcome'; you: Peer; peers: Peer[]; project: Project; seq: number; lastOpId: number }
  /** Sent to everyone, including the sender, whose copy is the acknowledgement. */
  | { t: 'act'; seq: number; from: string; opId: number; action: ProjectAction }
  | { t: 'peer-join'; peer: Peer }
  | { t: 'peer-leave'; id: string }
  | { t: 'presence'; id: string; focus: Focus }
  /** With `opId`, the error rejects that edit and the sender rolls it back. */
  | { t: 'error'; code: ErrorCode; message: string; opId?: number };

function isIntIn(n: unknown, lo: number, hi: number): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= lo && n <= hi;
}

/** A well-formed Focus, or `undefined` if the input is not one. */
export function cleanFocus(input: unknown): Focus | undefined {
  if (input === null) return null;
  if (!input || typeof input !== 'object') return undefined;
  const f = input as Record<string, unknown>;
  switch (f.view) {
    case 'rack':
      if (!isSafeId(f.patternId) || !isSafeId(f.channelId) || !isIntIn(f.step, 0, STEPS_PER_BAR - 1)) return undefined;
      return { view: 'rack', patternId: f.patternId, channelId: f.channelId, step: f.step };
    case 'roll':
      if (!isSafeId(f.patternId) || !isIntIn(f.pitch, 0, 127) || !isIntIn(f.step, 0, STEPS_PER_BAR - 1)) return undefined;
      return { view: 'roll', patternId: f.patternId, pitch: f.pitch, step: f.step };
    case 'playlist':
      if (!isIntIn(f.lane, 0, PLAYLIST_LANES - 1) || !isIntIn(f.bar, 0, TOTAL_PLAYLIST_BARS - 1)) return undefined;
      return { view: 'playlist', lane: f.lane, bar: f.bar };
    default:
      return undefined;
  }
}
