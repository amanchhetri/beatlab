import { create } from 'zustand';
import type { Focus, Peer } from '../../shared/protocol';

/**
 * off          — solo, no room
 * connecting   — starting or joining a room, no answer yet
 * live         — in a room
 * reconnecting — was live, the line dropped, retrying
 * ended        — the invite link pointed at a room that no longer exists
 * full         — the room already has its eight people
 * unavailable  — the jam server could not be reached
 * unshareable  — this beat cannot be put in a room (too big, or not a valid project)
 * disconnected — was live, then lost for good; the beat stays as a local copy
 */
export type JamStatus =
  | 'off'
  | 'connecting'
  | 'live'
  | 'reconnecting'
  | 'ended'
  | 'full'
  | 'unavailable'
  | 'unshareable'
  | 'disconnected';

export type JamState = {
  status: JamStatus;
  roomId: string | null;
  me: Peer | null;
  /** Everyone else in the room. */
  peers: Peer[];
  /** Where each other person is, by peer id. */
  focus: Record<string, Focus>;
  /** Cells someone else just edited, by cell key: who (colour) and when. */
  flashes: Record<string, { colour: number; at: number }>;
};

export const JAM_OFF: JamState = {
  status: 'off',
  roomId: null,
  me: null,
  peers: [],
  focus: {},
  flashes: {},
};

export const useJam = create<JamState>(() => ({ ...JAM_OFF }));

/** True while the store holds a room's project rather than the visitor's own. */
export function inRoom(status: JamStatus): boolean {
  return status === 'live' || status === 'reconnecting' || status === 'disconnected';
}
