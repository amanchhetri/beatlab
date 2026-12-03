import { useStore } from '../store/singleton';
import type { SynthPresetId } from '../../shared/project';

/**
 * One-bar starting points by genre. Picking one fills the pattern you are on
 * (drums and synth line), and sets the tempo and the synth sound. Other
 * patterns and the playlist are left alone, so each pattern can hold a
 * different genre.
 *
 * They are written for this instrument: one 7-piece kit, one synth, sixteen
 * steps of 4/4. Genres that lean on swing or their own drum sounds are
 * approximations of the feel, not reproductions.
 */
export type GenrePreset = {
  id: string;
  /** Shown in the picker, and used as the pattern's name when it still has a default one. */
  name: string;
  bpm: number;
  synth: SynthPresetId;
  /** Lit steps (0-15) per drum channel id. */
  steps: Record<string, number[]>;
  /** Synth line. Pitches are MIDI notes within the piano roll (48-72). Length is in steps, default 1. */
  notes: Array<{ step: number; pitch: number; length?: number }>;
};

const EIGHTHS = [0, 2, 4, 6, 8, 10, 12, 14];
const OFFBEATS = [2, 6, 10, 14];
const FOUR_ON_THE_FLOOR = [0, 4, 8, 12];
const SIXTEENTHS = Array.from({ length: 16 }, (_, i) => i);

/** The same pitches struck together. */
const chord = (step: number, pitches: number[], length = 1) => pitches.map(pitch => ({ step, pitch, length }));

export const GENRE_PRESETS: GenrePreset[] = [
  {
    id: 'boom-bap',
    name: 'Boom bap',
    bpm: 90,
    synth: 'bass',
    steps: {
      'ch-kick': [0, 7, 10],
      'ch-snare': [4, 12],
      'ch-hat-closed': EIGHTHS,
      'ch-hat-open': [15],
      'ch-perc': [11],
    },
    notes: [
      { step: 0, pitch: 48, length: 2 },
      { step: 3, pitch: 48 },
      { step: 7, pitch: 55 },
      { step: 10, pitch: 51, length: 2 },
      { step: 14, pitch: 53 },
    ],
  },
  {
    id: 'trap',
    name: 'Trap',
    bpm: 140,
    synth: 'bass',
    steps: {
      'ch-kick': [0, 6, 10],
      'ch-snare': [8],
      'ch-clap': [8],
      'ch-hat-closed': [0, 2, 4, 6, 7, 8, 10, 12, 13, 14, 15],
      'ch-hat-open': [5],
      'ch-perc': [3, 11],
    },
    notes: [
      { step: 0, pitch: 48, length: 4 },
      { step: 6, pitch: 48, length: 2 },
      { step: 10, pitch: 51, length: 3 },
      { step: 14, pitch: 55, length: 2 },
    ],
  },
  {
    id: 'house',
    name: 'House',
    bpm: 124,
    synth: 'pluck',
    steps: {
      'ch-kick': FOUR_ON_THE_FLOOR,
      'ch-clap': [4, 12],
      'ch-hat-open': OFFBEATS,
      'ch-hat-closed': [3, 7, 11, 15],
      'ch-perc': [10],
    },
    notes: [
      ...chord(2, [60, 63, 67]),
      ...chord(5, [60, 63, 67]),
      ...chord(10, [58, 62, 65]),
      ...chord(13, [58, 62, 65]),
    ],
  },
  {
    id: 'techno',
    name: 'Techno',
    bpm: 132,
    synth: 'default',
    steps: {
      'ch-kick': FOUR_ON_THE_FLOOR,
      'ch-clap': [4, 12],
      'ch-hat-closed': [1, 3, 5, 7, 9, 11, 13, 15],
      'ch-hat-open': OFFBEATS,
      'ch-perc': [3, 6, 11, 14],
    },
    notes: [
      { step: 2, pitch: 48 },
      { step: 3, pitch: 48 },
      { step: 6, pitch: 48 },
      { step: 7, pitch: 51 },
      { step: 10, pitch: 48 },
      { step: 11, pitch: 48 },
      { step: 14, pitch: 53 },
      { step: 15, pitch: 51 },
    ],
  },
  {
    id: 'uk-garage',
    name: 'UK garage',
    bpm: 132,
    synth: 'pluck',
    steps: {
      'ch-kick': [0, 10],
      'ch-snare': [4, 12],
      'ch-clap': [12],
      'ch-hat-closed': [2, 3, 6, 10, 11, 14],
      'ch-hat-open': [8],
      'ch-perc': [7, 15],
    },
    notes: [
      { step: 0, pitch: 60 },
      { step: 3, pitch: 63 },
      { step: 6, pitch: 67 },
      { step: 9, pitch: 70 },
      { step: 11, pitch: 65 },
      { step: 14, pitch: 63 },
    ],
  },
  {
    id: 'drum-and-bass',
    name: 'Drum & bass',
    bpm: 174,
    synth: 'bass',
    steps: {
      'ch-kick': [0, 10],
      'ch-snare': [4, 12],
      'ch-hat-closed': EIGHTHS,
      'ch-hat-open': [7],
      'ch-perc': [14, 15],
    },
    notes: [
      { step: 0, pitch: 48, length: 4 },
      { step: 6, pitch: 48, length: 2 },
      { step: 10, pitch: 51, length: 2 },
      { step: 13, pitch: 55 },
      { step: 14, pitch: 53, length: 2 },
    ],
  },
  {
    id: 'reggaeton',
    name: 'Reggaeton',
    bpm: 95,
    synth: 'lead',
    steps: {
      'ch-kick': FOUR_ON_THE_FLOOR,
      'ch-snare': [3, 6, 11, 14],
      'ch-hat-closed': EIGHTHS,
      'ch-perc': [7, 15],
    },
    notes: [
      { step: 0, pitch: 57, length: 2 },
      { step: 3, pitch: 60 },
      { step: 6, pitch: 64, length: 2 },
      { step: 8, pitch: 62, length: 2 },
      { step: 11, pitch: 60 },
      { step: 14, pitch: 59, length: 2 },
    ],
  },
  {
    id: 'afrobeats',
    name: 'Afrobeats',
    bpm: 104,
    synth: 'pluck',
    steps: {
      'ch-kick': [0, 6, 10],
      'ch-clap': [4, 12],
      'ch-snare': [3, 9, 15],
      'ch-hat-closed': EIGHTHS,
      'ch-hat-open': [13],
      'ch-perc': [2, 5, 8, 11, 14],
    },
    notes: [
      { step: 0, pitch: 64 },
      { step: 3, pitch: 67 },
      { step: 6, pitch: 69 },
      { step: 8, pitch: 67 },
      { step: 11, pitch: 64 },
      { step: 14, pitch: 62 },
    ],
  },
  {
    id: 'lofi',
    name: 'Lo-fi',
    bpm: 78,
    synth: 'pad',
    steps: {
      'ch-kick': [0, 5, 10],
      'ch-snare': [4, 12],
      'ch-hat-closed': [2, 6, 8, 10, 14],
      'ch-hat-open': [15],
      'ch-perc': [7],
    },
    notes: [...chord(0, [60, 63, 67, 70], 8), ...chord(8, [58, 62, 65, 69], 8)],
  },
  {
    id: 'synthwave',
    name: 'Synthwave',
    bpm: 100,
    synth: 'lead',
    steps: {
      'ch-kick': [0, 8, 10],
      'ch-snare': [4, 12],
      'ch-clap': [4, 12],
      'ch-hat-closed': SIXTEENTHS.filter(s => s % 2 === 0 || s === 15),
      'ch-crash': [0],
    },
    notes: [
      { step: 0, pitch: 57 },
      { step: 2, pitch: 60 },
      { step: 4, pitch: 64 },
      { step: 6, pitch: 60 },
      { step: 8, pitch: 57 },
      { step: 10, pitch: 60 },
      { step: 12, pitch: 65 },
      { step: 14, pitch: 64 },
    ],
  },
];

const DEFAULT_NAME = /^Pattern \d+$/;

/**
 * Fill the active pattern with a genre preset, replacing its steps and notes.
 * Every change goes through the store's ordinary edits, so in a jam room the
 * others get it too.
 */
export function loadGenrePreset(id: string): void {
  const preset = GENRE_PRESETS.find(p => p.id === id);
  if (!preset) return;
  const s = useStore.getState();
  const patternId = s.activePatternId;
  const name = s.patterns[patternId]?.name ?? '';

  for (const ch of s.channels) {
    s.clearChannel(patternId, ch.id);
    if (ch.type === 'drum') {
      for (const step of preset.steps[ch.id] ?? []) s.toggleStep(patternId, ch.id, step);
    } else {
      for (const n of preset.notes) {
        s.addNote(patternId, ch.id, { step: n.step, pitch: n.pitch, length: n.length ?? 1, velocity: 1 });
      }
      s.setSynthPreset(ch.id, preset.synth);
    }
  }
  s.setBpm(preset.bpm);

  // A pattern nobody has named yet takes the genre's name.
  if (DEFAULT_NAME.test(name) || GENRE_PRESETS.some(p => p.name === name)) s.renamePattern(patternId, preset.name);
}
