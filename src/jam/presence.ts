import type { CSSProperties } from 'react';
import type { ProjectAction } from '../../shared/actions';
import type { Project } from '../../shared/project';
import { PRESENCE_MIN_INTERVAL_MS, type Focus, type Peer } from '../../shared/protocol';
import { peerColour } from './colours';
import { useJam } from './jamStore';

// Presence: where the other people in a room are (an outline on the cell under
// their pointer) and what they just changed (a short flash on that cell).
// Nothing here is saved or ordered; it is all thrown away when the room is left.

export { PEER_COLOURS } from './colours';

/** How long a cell stays marked after someone else edits it. */
export const FLASH_MS = 600;

/** 'rack:<patternId>:<channelId>:<step>' | 'roll:<patternId>:<pitch>:<step>' | 'playlist:<lane>:<bar>' */
export function focusKey(focus: Focus): string | null {
  if (!focus) return null;
  switch (focus.view) {
    case 'rack':
      return `rack:${focus.patternId}:${focus.channelId}:${focus.step}`;
    case 'roll':
      return `roll:${focus.patternId}:${focus.pitch}:${focus.step}`;
    case 'playlist':
      return `playlist:${focus.lane}:${focus.bar}`;
    default:
      return null;
  }
}

/**
 * The cell an action changed, or null for actions with no single cell (mixer,
 * tempo, pattern operations). `project` is the project BEFORE the action, so a
 * note or block the action removes can still be found.
 */
export function cellKeyForAction(action: ProjectAction, project: Project): string | null {
  try {
    switch (action?.type) {
      case 'setStep':
        return `rack:${action.patternId}:${action.channelId}:${action.step}`;
      case 'addNote':
        return `roll:${action.patternId}:${action.note.pitch}:${action.note.step}`;
      case 'removeNote':
      case 'updateNote': {
        const note = project.patterns[action.patternId]?.notes[action.channelId]?.find(n => n.id === action.noteId);
        return note ? `roll:${action.patternId}:${note.pitch}:${note.step}` : null;
      }
      case 'addPlaylistBlock':
      case 'movePlaylistBlock':
        return `playlist:${action.lane}:${action.startBar}`;
      case 'resizePlaylistBlock':
      case 'deletePlaylistBlock': {
        const block = project.playlist.find(b => b.id === action.blockId);
        return block ? `playlist:${block.lane}:${block.startBar}` : null;
      }
      default:
        return null;
    }
  } catch {
    // A malformed action from the wire must never break the editor.
    return null;
  }
}

/**
 * Throttled sender: forwards a focus only when its cell differs from the last
 * one sent, at most once per 100 ms. Changes that arrive sooner are held, and
 * only the latest is sent when the wait is over.
 */
export function createFocusSender(
  send: (focus: Focus) => void,
  now: () => number = () => Date.now(),
  setTimer: typeof setTimeout = setTimeout,
): (focus: Focus) => void {
  let sentKey: string | null = null;
  let sentAt = -Infinity;
  let held: Focus = null;
  let waiting = false;

  const emit = (focus: Focus) => {
    sentKey = focusKey(focus);
    sentAt = now();
    send(focus);
  };

  return focus => {
    if (waiting) {
      held = focus;
      return;
    }
    if (focusKey(focus) === sentKey) return;
    const since = now() - sentAt;
    if (since >= PRESENCE_MIN_INTERVAL_MS) {
      emit(focus);
      return;
    }
    held = focus;
    waiting = true;
    setTimer(() => {
      waiting = false;
      if (focusKey(held) !== sentKey) emit(held);
    }, PRESENCE_MIN_INTERVAL_MS - since);
  };
}

/** Cell key → colour index of a person focused on that cell. People who have left are ignored. */
export function peerMarks(peers: Peer[], focus: Record<string, Focus>): Record<string, number> {
  const marks: Record<string, number> = {};
  for (const peer of peers) {
    const key = focusKey(focus[peer.id] ?? null);
    if (key) marks[key] = peer.colour;
  }
  return marks;
}

let flashClock = 0;

/** Someone else's edit was applied: flash its cell in their colour. `before` is the project before the edit. */
export function noteRemoteEdit(peerId: string, action: ProjectAction, before: Project): void {
  const { status, peers } = useJam.getState();
  if (status !== 'live') return;
  const peer = peers.find(p => p.id === peerId);
  if (!peer) return;
  const key = cellKeyForAction(action, before);
  if (!key) return;

  // Strictly increasing, so a later flash on the same cell is never cleared by an earlier one's timer.
  const at = (flashClock = Math.max(Date.now(), flashClock + 1));
  useJam.setState({ flashes: { ...useJam.getState().flashes, [key]: { colour: peer.colour, at } } });
  setTimeout(() => {
    const flashes = useJam.getState().flashes;
    if (flashes[key]?.at !== at) return;
    const rest = { ...flashes };
    delete rest[key];
    useJam.setState({ flashes: rest });
  }, FLASH_MS);
}

const NO_MARKS: Record<string, number> = {};
let memoPeers: Peer[] | null = null;
let memoFocus: Record<string, Focus> | null = null;
let memoMarks: Record<string, number> = NO_MARKS;

function marksOf(peers: Peer[], focus: Record<string, Focus>): Record<string, number> {
  if (peers !== memoPeers || focus !== memoFocus) {
    memoPeers = peers;
    memoFocus = focus;
    memoMarks = peerMarks(peers, focus);
  }
  return memoMarks;
}

export type PeerMark = {
  /** 'has-peer' and/or 'peer-flash', or ''. */
  className: string;
  style: CSSProperties | undefined;
};

const NO_MARK: PeerMark = { className: '', style: undefined };

/**
 * Hook for an editor: returns a lookup from cell key to the classes and colour
 * variables that cell should carry. Everything is empty unless the room is live.
 */
export function usePeerMarks(): (key: string) => PeerMark {
  const marks = useJam(s => (s.status === 'live' ? marksOf(s.peers, s.focus) : NO_MARKS));
  const flashes = useJam(s => s.flashes);

  return key => {
    const focus = marks[key];
    const flash = flashes[key];
    if (focus === undefined && !flash) return NO_MARK;
    const style: Record<string, string> = {};
    const classes: string[] = [];
    if (focus !== undefined) {
      const c = peerColour(focus);
      classes.push('has-peer');
      style['--peer-light'] = c.line;
      style['--peer-dark'] = c.lineDark;
    }
    if (flash) {
      const c = peerColour(flash.colour);
      classes.push('peer-flash');
      style['--flash-light'] = c.line;
      style['--flash-dark'] = c.lineDark;
    }
    return { className: classes.join(' '), style: style as CSSProperties };
  };
}
