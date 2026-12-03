// Project data model shared by the browser app and the jam room server.
// Nothing in this folder may import from src/, server/, React, Tone or the DOM.

export const STEPS_PER_BAR = 16;
export const TOTAL_PLAYLIST_BARS = 32;
export const PLAYLIST_LANES = 4;
export const MIN_BPM = 40;
export const MAX_BPM = 240;
export const MIN_CUTOFF = 200;
export const MAX_CUTOFF = 8000;

export const MAX_PATTERN_NAME = 24;
export const MAX_PATTERNS = 32;
export const MAX_NOTES_PER_CHANNEL = 256;
export const MAX_BLOCKS = 128;
export const MAX_PROJECT_BYTES = 60_000;

export const DRUM_SAMPLE_IDS = ['kick', 'snare', 'hat-closed', 'hat-open', 'clap', 'perc', 'crash'] as const;
export type DrumSampleId = (typeof DRUM_SAMPLE_IDS)[number];

export const SYNTH_PRESET_IDS = ['default', 'bass', 'lead', 'pad', 'pluck'] as const;
export type SynthPresetId = (typeof SYNTH_PRESET_IDS)[number];

export type ChannelId = string;
export type PatternId = string;
export type NoteId = string;
export type BlockId = string;

export type DrumChannel = {
  id: ChannelId;
  type: 'drum';
  name: string;
  sampleId: DrumSampleId;
};

export type SynthChannel = {
  id: ChannelId;
  type: 'synth';
  name: string;
  presetId: SynthPresetId;
  // When undefined, fall back to the preset's defaults.
  cutoff?: number;
  reverbWet?: number;
};

export type MixerSettings = {
  volume: number; // 0..1, linear gain
  muted: boolean;
  soloed: boolean;
};

export const DEFAULT_MIXER_SETTINGS: MixerSettings = {
  volume: 0.85,
  muted: false,
  soloed: false,
};

export type Channel = DrumChannel | SynthChannel;

export type Note = {
  id: NoteId;
  step: number;
  pitch: number;
  length: number;
  velocity: number;
};

export type Pattern = {
  id: PatternId;
  name: string;
  drumGrid: Record<ChannelId, boolean[]>;
  notes: Record<ChannelId, Note[]>;
};

export type PlaylistBlock = {
  id: BlockId;
  patternId: PatternId;
  lane: number;
  startBar: number;
  lengthBars: number;
};

/** Everything a jam room shares. Transport and UI state stay local to each person. */
export type Project = {
  channels: Channel[];
  patterns: Record<PatternId, Pattern>;
  patternOrder: PatternId[];
  playlist: PlaylistBlock[];
  mixer: Record<ChannelId, MixerSettings>;
  bpm: number;
};

export const SYNTH_CHANNEL_ID: ChannelId = 'ch-synth';

/** BeatLab's channel set is fixed: seven drums and one synth. */
export const DEFAULT_CHANNELS: Channel[] = [
  { id: 'ch-kick', type: 'drum', name: 'Kick', sampleId: 'kick' },
  { id: 'ch-snare', type: 'drum', name: 'Snare', sampleId: 'snare' },
  { id: 'ch-hat-closed', type: 'drum', name: 'Hat Closed', sampleId: 'hat-closed' },
  { id: 'ch-hat-open', type: 'drum', name: 'Hat Open', sampleId: 'hat-open' },
  { id: 'ch-clap', type: 'drum', name: 'Clap', sampleId: 'clap' },
  { id: 'ch-perc', type: 'drum', name: 'Perc', sampleId: 'perc' },
  { id: 'ch-crash', type: 'drum', name: 'Crash', sampleId: 'crash' },
  { id: SYNTH_CHANNEL_ID, type: 'synth', name: 'Synth', presetId: 'default' },
];

export function emptyPattern(id: PatternId, name: string, channels: Channel[]): Pattern {
  const drumGrid: Record<ChannelId, boolean[]> = {};
  const notes: Record<ChannelId, Note[]> = {};
  for (const ch of channels) {
    if (ch.type === 'drum') {
      drumGrid[ch.id] = new Array(STEPS_PER_BAR).fill(false);
    } else {
      notes[ch.id] = [];
    }
  }
  return { id, name, drumGrid, notes };
}
