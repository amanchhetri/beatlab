import { createJamSession } from './session';

/** This tab's jam session. Jam rooms are off (and the UI hides them) when VITE_JAM_URL is not set. */
export const jam = createJamSession({ url: import.meta.env.VITE_JAM_URL });

export const jamEnabled = jam.enabled;
export const bootJam = jam.boot;
export const startJam = jam.start;
export const leaveJam = jam.leave;
export const keepAsMine = jam.keepAsMine;
export const sendFocus = jam.sendFocus;

export { inviteUrl, roomIdFromUrl } from './session';
export { useJam, inRoom, type JamStatus } from './jamStore';
