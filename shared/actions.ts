import {
  MAX_BLOCKS,
  MAX_BPM,
  MAX_CUTOFF,
  MAX_NOTES_PER_CHANNEL,
  MAX_PATTERNS,
  MAX_PATTERN_NAME,
  MIN_BPM,
  MIN_CUTOFF,
  PLAYLIST_LANES,
  STEPS_PER_BAR,
  SYNTH_PRESET_IDS,
  TOTAL_PLAYLIST_BARS,
  emptyPattern,
  type Note,
  type Pattern,
  type Project,
  type SynthChannel,
  type SynthPresetId,
} from './project';

/**
 * Every edit to a project, as data. The same actions run in the browser store
 * and on the jam room server, so they carry any ids they create and never read
 * the clock: applying one is fully determined by the project and the action.
 */
export type ProjectAction =
  | { type: 'setStep'; patternId: string; channelId: string; step: number; on: boolean }
  | { type: 'addNote'; patternId: string; channelId: string; note: Note }
  | { type: 'removeNote'; patternId: string; channelId: string; noteId: string }
  | {
      type: 'updateNote';
      patternId: string;
      channelId: string;
      noteId: string;
      partial: Partial<Omit<Note, 'id'>>;
    }
  | { type: 'createPattern'; id: string; name: string }
  | { type: 'renamePattern'; patternId: string; name: string }
  | { type: 'duplicatePattern'; patternId: string; newId: string }
  | { type: 'deletePattern'; patternId: string; freshId: string }
  | { type: 'clearChannel'; patternId: string; channelId: string }
  | { type: 'addPlaylistBlock'; id: string; patternId: string; lane: number; startBar: number }
  | { type: 'movePlaylistBlock'; blockId: string; lane: number; startBar: number }
  | { type: 'resizePlaylistBlock'; blockId: string; lengthBars: number }
  | { type: 'deletePlaylistBlock'; blockId: string }
  | { type: 'setChannelVolume'; channelId: string; volume: number }
  | { type: 'setChannelMute'; channelId: string; muted: boolean }
  | { type: 'setChannelSolo'; channelId: string; soloed: boolean }
  | { type: 'setSynthPreset'; channelId: string; presetId: SynthPresetId }
  | { type: 'setSynthCutoff'; channelId: string; cutoff: number }
  | { type: 'setSynthReverbWet'; channelId: string; wet: number }
  | { type: 'setBpm'; bpm: number };

const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const RESERVED_IDS = new Set(['__proto__', 'constructor', 'prototype']);

/** True when `id` can be used as an object key without touching the prototype chain. */
export function isSafeId(id: unknown): id is string {
  return typeof id === 'string' && SAFE_ID.test(id) && !RESERVED_IDS.has(id);
}

function isFiniteNumber(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n);
}

function isIntIn(n: unknown, lo: number, hi: number): n is number {
  return isFiniteNumber(n) && Number.isInteger(n) && n >= lo && n <= hi;
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

function own<T>(record: Record<string, T>, key: string): T | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

/** Trimmed and cut to the name limit; null when nothing is left. */
export function cleanPatternName(name: unknown): string | null {
  if (typeof name !== 'string') return null;
  const cleaned = name.trim().slice(0, MAX_PATTERN_NAME).trim();
  return cleaned.length > 0 ? cleaned : null;
}

/** A note with every field in range (velocity clamped), or null. */
export function cleanNote(input: unknown): Note | null {
  if (!input || typeof input !== 'object') return null;
  const n = input as Record<string, unknown>;
  if (!isSafeId(n.id)) return null;
  if (!isIntIn(n.step, 0, STEPS_PER_BAR - 1)) return null;
  if (!isIntIn(n.pitch, 0, 127)) return null;
  if (!isIntIn(n.length, 1, STEPS_PER_BAR)) return null;
  if (!isFiniteNumber(n.velocity)) return null;
  return { id: n.id, step: n.step, pitch: n.pitch, length: n.length, velocity: clamp(n.velocity, 0, 1) };
}

const ACTION_FIELDS: Record<ProjectAction['type'], readonly string[]> = {
  setStep: ['patternId', 'channelId', 'step', 'on'],
  addNote: ['patternId', 'channelId', 'note'],
  removeNote: ['patternId', 'channelId', 'noteId'],
  updateNote: ['patternId', 'channelId', 'noteId', 'partial'],
  createPattern: ['id', 'name'],
  renamePattern: ['patternId', 'name'],
  duplicatePattern: ['patternId', 'newId'],
  deletePattern: ['patternId', 'freshId'],
  clearChannel: ['patternId', 'channelId'],
  addPlaylistBlock: ['id', 'patternId', 'lane', 'startBar'],
  movePlaylistBlock: ['blockId', 'lane', 'startBar'],
  resizePlaylistBlock: ['blockId', 'lengthBars'],
  deletePlaylistBlock: ['blockId'],
  setChannelVolume: ['channelId', 'volume'],
  setChannelMute: ['channelId', 'muted'],
  setChannelSolo: ['channelId', 'soloed'],
  setSynthPreset: ['channelId', 'presetId'],
  setSynthCutoff: ['channelId', 'cutoff'],
  setSynthReverbWet: ['channelId', 'wet'],
  setBpm: ['bpm'],
};

const NOTE_PARTIAL_FIELDS = ['step', 'pitch', 'length', 'velocity'] as const;

/**
 * A copy of an action holding only the fields its type defines, with nested
 * values cleaned (a note, a note partial, a pattern name). The room server
 * relays this instead of what a client sent, so nothing but the edit itself
 * travels between people. Null for anything that is not a known action.
 *
 * This does not decide whether the action is valid for a given project;
 * applyAction does. An action that applyAction accepted keeps its effect.
 */
export function normalizeAction(action: unknown): ProjectAction | null {
  if (!action || typeof action !== 'object' || Array.isArray(action)) return null;
  const a = action as Record<string, unknown>;
  if (typeof a.type !== 'string' || !Object.hasOwn(ACTION_FIELDS, a.type)) return null;

  const out: Record<string, unknown> = { type: a.type };
  for (const field of ACTION_FIELDS[a.type as ProjectAction['type']]) {
    const value = a[field];
    if (field === 'note') {
      const note = cleanNote(value);
      if (!note) return null;
      out.note = note;
    } else if (field === 'partial') {
      if (!value || typeof value !== 'object') return null;
      const partial: Record<string, number> = {};
      for (const key of NOTE_PARTIAL_FIELDS) {
        const n = (value as Record<string, unknown>)[key];
        if (isFiniteNumber(n)) partial[key] = n;
      }
      out.partial = partial;
    } else if (field === 'name') {
      const name = cleanPatternName(value);
      if (!name) return null;
      out.name = name;
    } else if (typeof value === 'string' || typeof value === 'boolean' || isFiniteNumber(value)) {
      // Everything else is an id, a number or a flag. Ids are at most 64 characters when valid.
      out[field] = typeof value === 'string' ? value.slice(0, 64) : value;
    } else {
      return null;
    }
  }
  return out as ProjectAction;
}

function withPattern(project: Project, pattern: Pattern): Project {
  return { ...project, patterns: { ...project.patterns, [pattern.id]: pattern } };
}

function clonePattern(src: Pattern, id: string, name: string): Pattern {
  const drumGrid: Pattern['drumGrid'] = {};
  const notes: Pattern['notes'] = {};
  for (const [chId, row] of Object.entries(src.drumGrid)) drumGrid[chId] = [...row];
  for (const [chId, list] of Object.entries(src.notes)) notes[chId] = list.map(n => ({ ...n }));
  return { id, name, drumGrid, notes };
}

function updateSynth(
  project: Project,
  channelId: unknown,
  change: (channel: SynthChannel) => SynthChannel,
): Project {
  if (!isSafeId(channelId)) return project;
  const channel = project.channels.find(c => c.id === channelId);
  if (!channel || channel.type !== 'synth') return project;
  const updated = change(channel);
  return { ...project, channels: project.channels.map(c => (c.id === channelId ? updated : c)) };
}

function snapLane(lane: number): number {
  return clamp(Math.round(lane), 0, PLAYLIST_LANES - 1);
}

function snapBar(bar: number): number {
  return clamp(Math.round(bar), 0, TOTAL_PLAYLIST_BARS - 1);
}

/**
 * Apply one action. Pure. An action that is malformed, out of range, refers to
 * something that no longer exists, or changes nothing returns the SAME project
 * object, so callers can tell "nothing happened" by reference. This is also the
 * validation layer for actions arriving from other people.
 */
export function applyAction(project: Project, action: unknown): Project {
  if (!action || typeof action !== 'object' || Array.isArray(action)) return project;
  const a = action as Record<string, unknown>;

  switch (a.type) {
    case 'setStep': {
      if (!isSafeId(a.patternId) || !isSafeId(a.channelId)) return project;
      if (!isIntIn(a.step, 0, STEPS_PER_BAR - 1) || typeof a.on !== 'boolean') return project;
      const pattern = own(project.patterns, a.patternId);
      const row = pattern && own(pattern.drumGrid, a.channelId);
      if (!pattern || !row || row[a.step] === a.on) return project;
      const next = row.slice();
      next[a.step] = a.on;
      return withPattern(project, { ...pattern, drumGrid: { ...pattern.drumGrid, [a.channelId]: next } });
    }

    case 'addNote': {
      if (!isSafeId(a.patternId) || !isSafeId(a.channelId)) return project;
      const note = cleanNote(a.note);
      const pattern = own(project.patterns, a.patternId);
      const list = pattern && own(pattern.notes, a.channelId);
      if (!note || !pattern || !list) return project;
      if (list.length >= MAX_NOTES_PER_CHANNEL || list.some(n => n.id === note.id)) return project;
      return withPattern(project, { ...pattern, notes: { ...pattern.notes, [a.channelId]: [...list, note] } });
    }

    case 'removeNote': {
      if (!isSafeId(a.patternId) || !isSafeId(a.channelId) || !isSafeId(a.noteId)) return project;
      const pattern = own(project.patterns, a.patternId);
      const list = pattern && own(pattern.notes, a.channelId);
      if (!pattern || !list || !list.some(n => n.id === a.noteId)) return project;
      return withPattern(project, {
        ...pattern,
        notes: { ...pattern.notes, [a.channelId]: list.filter(n => n.id !== a.noteId) },
      });
    }

    case 'updateNote': {
      if (!isSafeId(a.patternId) || !isSafeId(a.channelId) || !isSafeId(a.noteId)) return project;
      if (!a.partial || typeof a.partial !== 'object') return project;
      const pattern = own(project.patterns, a.patternId);
      const list = pattern && own(pattern.notes, a.channelId);
      const current = list?.find(n => n.id === a.noteId);
      if (!pattern || !list || !current) return project;
      const partial = a.partial as Record<string, unknown>;
      const merged = cleanNote({
        id: current.id,
        step: partial.step ?? current.step,
        pitch: partial.pitch ?? current.pitch,
        length: partial.length ?? current.length,
        velocity: partial.velocity ?? current.velocity,
      });
      if (!merged) return project;
      return withPattern(project, {
        ...pattern,
        notes: { ...pattern.notes, [a.channelId]: list.map(n => (n.id === a.noteId ? merged : n)) },
      });
    }

    case 'createPattern': {
      const name = cleanPatternName(a.name);
      if (!isSafeId(a.id) || !name) return project;
      if (own(project.patterns, a.id) || project.patternOrder.length >= MAX_PATTERNS) return project;
      return {
        ...project,
        patterns: { ...project.patterns, [a.id]: emptyPattern(a.id, name, project.channels) },
        patternOrder: [...project.patternOrder, a.id],
      };
    }

    case 'renamePattern': {
      const name = cleanPatternName(a.name);
      if (!isSafeId(a.patternId) || !name) return project;
      const pattern = own(project.patterns, a.patternId);
      if (!pattern || pattern.name === name) return project;
      return withPattern(project, { ...pattern, name });
    }

    case 'duplicatePattern': {
      if (!isSafeId(a.patternId) || !isSafeId(a.newId)) return project;
      const src = own(project.patterns, a.patternId);
      if (!src || own(project.patterns, a.newId) || project.patternOrder.length >= MAX_PATTERNS) return project;
      const name = cleanPatternName(`${src.name} (copy)`) ?? 'Copy';
      const order = [...project.patternOrder];
      order.splice(order.indexOf(a.patternId) + 1, 0, a.newId);
      return {
        ...project,
        patterns: { ...project.patterns, [a.newId]: clonePattern(src, a.newId, name) },
        patternOrder: order,
      };
    }

    case 'deletePattern': {
      if (!isSafeId(a.patternId) || !isSafeId(a.freshId)) return project;
      if (!own(project.patterns, a.patternId)) return project;
      const playlist = project.playlist.filter(b => b.patternId !== a.patternId);
      // Deleting the only pattern swaps in an empty one, so a project always has a pattern.
      if (project.patternOrder.length <= 1) {
        if (a.freshId === a.patternId) return project;
        return {
          ...project,
          patterns: { [a.freshId]: emptyPattern(a.freshId, 'Pattern 1', project.channels) },
          patternOrder: [a.freshId],
          playlist,
        };
      }
      const patterns = { ...project.patterns };
      delete patterns[a.patternId];
      return {
        ...project,
        patterns,
        patternOrder: project.patternOrder.filter(id => id !== a.patternId),
        playlist,
      };
    }

    case 'clearChannel': {
      if (!isSafeId(a.patternId) || !isSafeId(a.channelId)) return project;
      const pattern = own(project.patterns, a.patternId);
      if (!pattern) return project;
      const row = own(pattern.drumGrid, a.channelId);
      if (row) {
        if (!row.some(Boolean)) return project;
        return withPattern(project, {
          ...pattern,
          drumGrid: { ...pattern.drumGrid, [a.channelId]: new Array(row.length).fill(false) },
        });
      }
      const list = own(pattern.notes, a.channelId);
      if (!list || list.length === 0) return project;
      return withPattern(project, { ...pattern, notes: { ...pattern.notes, [a.channelId]: [] } });
    }

    case 'addPlaylistBlock': {
      if (!isSafeId(a.id) || !isSafeId(a.patternId)) return project;
      if (!isFiniteNumber(a.lane) || !isFiniteNumber(a.startBar)) return project;
      if (!own(project.patterns, a.patternId)) return project;
      if (project.playlist.length >= MAX_BLOCKS || project.playlist.some(b => b.id === a.id)) return project;
      return {
        ...project,
        playlist: [
          ...project.playlist,
          { id: a.id, patternId: a.patternId, lane: snapLane(a.lane), startBar: snapBar(a.startBar), lengthBars: 1 },
        ],
      };
    }

    case 'movePlaylistBlock': {
      if (!isSafeId(a.blockId) || !isFiniteNumber(a.lane) || !isFiniteNumber(a.startBar)) return project;
      const block = project.playlist.find(b => b.id === a.blockId);
      if (!block) return project;
      const lane = snapLane(a.lane);
      const startBar = snapBar(a.startBar);
      if (block.lane === lane && block.startBar === startBar) return project;
      return {
        ...project,
        playlist: project.playlist.map(b => (b.id === a.blockId ? { ...b, lane, startBar } : b)),
      };
    }

    case 'resizePlaylistBlock': {
      if (!isSafeId(a.blockId) || !isFiniteNumber(a.lengthBars)) return project;
      const block = project.playlist.find(b => b.id === a.blockId);
      if (!block) return project;
      const lengthBars = clamp(Math.round(a.lengthBars), 1, TOTAL_PLAYLIST_BARS);
      if (block.lengthBars === lengthBars) return project;
      return {
        ...project,
        playlist: project.playlist.map(b => (b.id === a.blockId ? { ...b, lengthBars } : b)),
      };
    }

    case 'deletePlaylistBlock': {
      if (!isSafeId(a.blockId) || !project.playlist.some(b => b.id === a.blockId)) return project;
      return { ...project, playlist: project.playlist.filter(b => b.id !== a.blockId) };
    }

    case 'setChannelVolume': {
      if (!isSafeId(a.channelId) || !isFiniteNumber(a.volume)) return project;
      const current = own(project.mixer, a.channelId);
      const volume = clamp(a.volume, 0, 1);
      if (!current || current.volume === volume) return project;
      return { ...project, mixer: { ...project.mixer, [a.channelId]: { ...current, volume } } };
    }

    case 'setChannelMute': {
      if (!isSafeId(a.channelId) || typeof a.muted !== 'boolean') return project;
      const current = own(project.mixer, a.channelId);
      if (!current || current.muted === a.muted) return project;
      return { ...project, mixer: { ...project.mixer, [a.channelId]: { ...current, muted: a.muted } } };
    }

    case 'setChannelSolo': {
      if (!isSafeId(a.channelId) || typeof a.soloed !== 'boolean') return project;
      const current = own(project.mixer, a.channelId);
      if (!current || current.soloed === a.soloed) return project;
      return { ...project, mixer: { ...project.mixer, [a.channelId]: { ...current, soloed: a.soloed } } };
    }

    case 'setSynthPreset': {
      const presetId = a.presetId as SynthPresetId;
      if (!SYNTH_PRESET_IDS.includes(presetId)) return project;
      // Switching presets drops the cutoff/reverb overrides so the new preset's defaults apply.
      return updateSynth(project, a.channelId, ch => ({ ...ch, presetId, cutoff: undefined, reverbWet: undefined }));
    }

    case 'setSynthCutoff': {
      if (!isFiniteNumber(a.cutoff)) return project;
      const cutoff = clamp(Math.round(a.cutoff), MIN_CUTOFF, MAX_CUTOFF);
      return updateSynth(project, a.channelId, ch => ({ ...ch, cutoff }));
    }

    case 'setSynthReverbWet': {
      if (!isFiniteNumber(a.wet)) return project;
      const reverbWet = clamp(a.wet, 0, 1);
      return updateSynth(project, a.channelId, ch => ({ ...ch, reverbWet }));
    }

    case 'setBpm': {
      if (!isFiniteNumber(a.bpm)) return project;
      const bpm = clamp(Math.round(a.bpm), MIN_BPM, MAX_BPM);
      return bpm === project.bpm ? project : { ...project, bpm };
    }

    default:
      return project;
  }
}
