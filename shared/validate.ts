import { cleanNote, cleanPatternName, isSafeId } from './actions';
import {
  DEFAULT_CHANNELS,
  DEFAULT_MIXER_SETTINGS,
  MAX_BLOCKS,
  MAX_BPM,
  MAX_CUTOFF,
  MAX_NOTES_PER_CHANNEL,
  MAX_PATTERNS,
  MAX_PROJECT_BYTES,
  MIN_BPM,
  MIN_CUTOFF,
  PLAYLIST_LANES,
  STEPS_PER_BAR,
  SYNTH_PRESET_IDS,
  TOTAL_PLAYLIST_BARS,
  type Channel,
  type MixerSettings,
  type Note,
  type Pattern,
  type PlaylistBlock,
  type Project,
  type SynthPresetId,
} from './project';

type Dict = Record<string, unknown>;

function isDict(v: unknown): v is Dict {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function isIntIn(n: unknown, lo: number, hi: number): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= lo && n <= hi;
}

function isNumberIn(n: unknown, lo: number, hi: number): n is number {
  return typeof n === 'number' && Number.isFinite(n) && n >= lo && n <= hi;
}

/** BeatLab's channels are fixed; only the synth's sound settings may differ. */
function validateChannels(input: unknown): Channel[] | null {
  if (!Array.isArray(input) || input.length !== DEFAULT_CHANNELS.length) return null;
  const out: Channel[] = [];
  for (let i = 0; i < DEFAULT_CHANNELS.length; i++) {
    const expected = DEFAULT_CHANNELS[i];
    const got = input[i];
    if (!isDict(got) || got.id !== expected.id || got.type !== expected.type || got.name !== expected.name) return null;
    if (expected.type === 'drum') {
      if (got.sampleId !== expected.sampleId) return null;
      out.push({ ...expected });
      continue;
    }
    if (!SYNTH_PRESET_IDS.includes(got.presetId as SynthPresetId)) return null;
    const channel: Channel = { ...expected, presetId: got.presetId as SynthPresetId };
    if (got.cutoff !== undefined && got.cutoff !== null) {
      if (!isIntIn(got.cutoff, MIN_CUTOFF, MAX_CUTOFF)) return null;
      channel.cutoff = got.cutoff;
    }
    if (got.reverbWet !== undefined && got.reverbWet !== null) {
      if (!isNumberIn(got.reverbWet, 0, 1)) return null;
      channel.reverbWet = got.reverbWet;
    }
    out.push(channel);
  }
  return out;
}

function validatePattern(id: string, input: unknown, channels: Channel[]): Pattern | null {
  if (!isDict(input) || input.id !== id) return null;
  const name = cleanPatternName(input.name);
  if (!name || name !== input.name) return null;
  if (!isDict(input.drumGrid) || !isDict(input.notes)) return null;

  const drumGrid: Pattern['drumGrid'] = {};
  const notes: Pattern['notes'] = {};
  for (const ch of channels) {
    if (ch.type === 'drum') {
      const row = Object.hasOwn(input.drumGrid, ch.id) ? input.drumGrid[ch.id] : null;
      if (!Array.isArray(row) || row.length !== STEPS_PER_BAR) return null;
      if (!row.every(cell => typeof cell === 'boolean')) return null;
      drumGrid[ch.id] = row.slice() as boolean[];
    } else {
      const list = Object.hasOwn(input.notes, ch.id) ? input.notes[ch.id] : null;
      if (!Array.isArray(list) || list.length > MAX_NOTES_PER_CHANNEL) return null;
      const seen = new Set<string>();
      const clean: Note[] = [];
      for (const raw of list) {
        const note = cleanNote(raw);
        if (!note || seen.has(note.id)) return null;
        if (!isDict(raw) || raw.velocity !== note.velocity) return null; // out-of-range velocity
        seen.add(note.id);
        clean.push(note);
      }
      notes[ch.id] = clean;
    }
  }
  return { id, name, drumGrid, notes };
}

function validateMixer(input: unknown, channels: Channel[]): Record<string, MixerSettings> | null {
  if (input !== undefined && input !== null && !isDict(input)) return null;
  const source: Dict = isDict(input) ? input : {};
  const mixer: Record<string, MixerSettings> = {};
  for (const ch of channels) {
    const got = Object.hasOwn(source, ch.id) ? source[ch.id] : undefined;
    if (got === undefined) {
      mixer[ch.id] = { ...DEFAULT_MIXER_SETTINGS };
      continue;
    }
    if (!isDict(got) || !isNumberIn(got.volume, 0, 1)) return null;
    if (typeof got.muted !== 'boolean' || typeof got.soloed !== 'boolean') return null;
    mixer[ch.id] = { volume: got.volume, muted: got.muted, soloed: got.soloed };
  }
  return mixer;
}

/**
 * Check an untrusted project (a jam room seed) against everything the reducer
 * guarantees, and return a clean copy holding only known fields. Returns null
 * if anything is out of shape, out of range or too large.
 */
export function validateProject(input: unknown): Project | null {
  if (!isDict(input)) return null;

  const channels = validateChannels(input.channels);
  if (!channels) return null;

  const order = input.patternOrder;
  if (!Array.isArray(order) || order.length < 1 || order.length > MAX_PATTERNS) return null;
  if (!order.every(isSafeId) || new Set(order).size !== order.length) return null;
  if (!isDict(input.patterns) || Object.keys(input.patterns).length !== order.length) return null;

  const patterns: Project['patterns'] = {};
  for (const id of order as string[]) {
    if (!Object.hasOwn(input.patterns, id)) return null;
    const pattern = validatePattern(id, input.patterns[id], channels);
    if (!pattern) return null;
    patterns[id] = pattern;
  }

  if (!Array.isArray(input.playlist) || input.playlist.length > MAX_BLOCKS) return null;
  const playlist: PlaylistBlock[] = [];
  const blockIds = new Set<string>();
  for (const raw of input.playlist) {
    if (!isDict(raw) || !isSafeId(raw.id) || blockIds.has(raw.id)) return null;
    if (!isSafeId(raw.patternId) || !Object.hasOwn(patterns, raw.patternId)) return null;
    if (!isIntIn(raw.lane, 0, PLAYLIST_LANES - 1)) return null;
    if (!isIntIn(raw.startBar, 0, TOTAL_PLAYLIST_BARS - 1)) return null;
    if (!isIntIn(raw.lengthBars, 1, TOTAL_PLAYLIST_BARS)) return null;
    blockIds.add(raw.id);
    playlist.push({
      id: raw.id,
      patternId: raw.patternId,
      lane: raw.lane,
      startBar: raw.startBar,
      lengthBars: raw.lengthBars,
    });
  }

  const mixer = validateMixer(input.mixer, channels);
  if (!mixer) return null;

  if (!isIntIn(input.bpm, MIN_BPM, MAX_BPM)) return null;

  const project: Project = { channels, patterns, patternOrder: [...(order as string[])], playlist, mixer, bpm: input.bpm };
  if (JSON.stringify(project).length > MAX_PROJECT_BYTES) return null;
  return project;
}
