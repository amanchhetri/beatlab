import type { CSSProperties } from 'react';

/**
 * One flat ink per pattern. `bg` floods a surface, `fg` is the text colour
 * that sits on it, and `line` is the version that stays legible as a thin
 * rule or small text on paper (mustard falls back to black there, vermilion
 * darkens a step). `lineDark` is the same role on the dark theme's black ground.
 */
export type Ink = { name: string; bg: string; fg: string; line: string; lineDark: string };

export const INKS: Ink[] = [
  { name: 'cobalt', bg: '#1c3fd0', fg: '#ffffff', line: '#1c3fd0', lineDark: '#7d97ff' },
  { name: 'vermilion', bg: '#d43a12', fg: '#ffffff', line: '#c4340f', lineDark: '#ff7347' },
  { name: 'mustard', bg: '#e8b21c', fg: '#111111', line: '#111111', lineDark: '#e8b21c' },
  { name: 'teal', bg: '#0e7d6e', fg: '#ffffff', line: '#0e7d6e', lineDark: '#33bda8' },
  { name: 'plum', bg: '#8a2a6b', fg: '#ffffff', line: '#8a2a6b', lineDark: '#de7fbf' },
];

/** A pattern's ink follows its position in the pattern list. */
export function inkForPattern(patternOrder: string[], patternId: string): Ink {
  const index = patternOrder.indexOf(patternId);
  return INKS[(index < 0 ? 0 : index) % INKS.length];
}

export function inkVars(ink: Ink): CSSProperties {
  return {
    '--ink': ink.bg,
    '--ink-fg': ink.fg,
    '--ink-line-light': ink.line,
    '--ink-line-dark': ink.lineDark,
  } as CSSProperties;
}
