/**
 * One flat colour per person in a room, by the `colour` index the server hands
 * out (0-7). `bg` fills an avatar or a mark, `fg` is the text that sits on it,
 * and `line` / `lineDark` are the versions that stay legible as a thin outline
 * on paper and on the dark theme's black ground.
 */
export type PeerColour = { name: string; bg: string; fg: string; line: string; lineDark: string };

export const PEER_COLOURS: PeerColour[] = [
  { name: 'vermilion', bg: '#d43a12', fg: '#ffffff', line: '#c4340f', lineDark: '#ff7347' },
  { name: 'teal', bg: '#0e7d6e', fg: '#ffffff', line: '#0e7d6e', lineDark: '#33bda8' },
  { name: 'plum', bg: '#8a2a6b', fg: '#ffffff', line: '#8a2a6b', lineDark: '#de7fbf' },
  { name: 'cobalt', bg: '#1c3fd0', fg: '#ffffff', line: '#1c3fd0', lineDark: '#7d97ff' },
  { name: 'mustard', bg: '#e8b21c', fg: '#111111', line: '#8a6400', lineDark: '#e8b21c' },
  { name: 'leaf', bg: '#3f8f1f', fg: '#ffffff', line: '#357a1a', lineDark: '#7fd058' },
  { name: 'sky', bg: '#1b8fc4', fg: '#ffffff', line: '#147aa9', lineDark: '#5cc3f0' },
  { name: 'rose', bg: '#d6336c', fg: '#ffffff', line: '#c02a5f', lineDark: '#ff7fa8' },
];

export function peerColour(index: number): PeerColour {
  const n = PEER_COLOURS.length;
  return PEER_COLOURS[Number.isInteger(index) ? ((index % n) + n) % n : 0];
}
