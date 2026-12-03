import type { Focus } from '../../shared/protocol';
import { useJam as jamState } from './jamStore';
import { createFocusSender, noteRemoteEdit } from './presence';
import { createJamSession } from './session';

/** This tab's jam session. Jam rooms are off (and the UI hides them) when VITE_JAM_URL is not set. */
export const jam = createJamSession({ url: import.meta.env.VITE_JAM_URL, onRemoteAct: noteRemoteEdit });

export const jamEnabled = jam.enabled;
export const bootJam = jam.boot;
export const startJam = jam.start;
export const leaveJam = jam.leave;
export const keepAsMine = jam.keepAsMine;
export const sendFocus = jam.sendFocus;

const focusSender = createFocusSender(focus => jam.sendFocus(focus));

/** Called by the editors as the pointer moves: tells the room which cell this person is on. Does nothing unless live. */
export function reportFocus(focus: Focus): void {
  if (jamState.getState().status !== 'live') return;
  focusSender(focus);
}

export { inviteUrl, roomIdFromUrl } from './session';
export { useJam, inRoom, type JamStatus } from './jamStore';
export { usePeerMarks } from './presence';
