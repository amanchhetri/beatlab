import { create, type StoreApi, type UseBoundStore } from 'zustand';
import {
  DEFAULT_MIXER_SETTINGS,
  type BlockId,
  type Channel,
  type ChannelId,
  type MixerSettings,
  type Note,
  type NoteId,
  type Pattern,
  type PatternId,
  type PlaybackMode,
  type PlaylistBlock,
  type Project,
  type TransportPosition,
} from './types';
import { DEFAULT_CHANNELS, defaultMixer, emptyPattern } from './defaults';
import type { SynthPresetId } from '../audio/presets';
import { applyAction, type ProjectAction } from '../../shared/actions';

function newId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}-${Date.now().toString(36)}`;
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

export type ProjectSlice = {
  channels: Channel[];
  patterns: Record<PatternId, Pattern>;
  patternOrder: PatternId[];
  playlist: PlaylistBlock[];
  mixer: Record<ChannelId, MixerSettings>;

  /** Every project edit goes through here; the methods below only build actions. */
  dispatch: (action: ProjectAction) => void;

  toggleStep: (patternId: PatternId, channelId: ChannelId, stepIndex: number) => void;
  addNote: (patternId: PatternId, channelId: ChannelId, note: Omit<Note, 'id'>) => NoteId;
  removeNote: (patternId: PatternId, channelId: ChannelId, noteId: NoteId) => void;
  updateNote: (patternId: PatternId, channelId: ChannelId, noteId: NoteId, partial: Partial<Omit<Note, 'id'>>) => void;
  createPattern: (name?: string) => PatternId;
  renamePattern: (patternId: PatternId, name: string) => void;
  duplicatePattern: (patternId: PatternId) => PatternId;
  deletePattern: (patternId: PatternId) => void;
  clearChannel: (patternId: PatternId, channelId: ChannelId) => void;
  addPlaylistBlock: (patternId: PatternId, lane: number, startBar: number) => BlockId;
  movePlaylistBlock: (blockId: BlockId, lane: number, startBar: number) => void;
  resizePlaylistBlock: (blockId: BlockId, lengthBars: number) => void;
  deletePlaylistBlock: (blockId: BlockId) => void;
  captureLiveHit: (channelId: ChannelId, pitch?: number, velocity?: number) => void;
  setChannelVolume: (channelId: ChannelId, volume: number) => void;
  toggleChannelMute: (channelId: ChannelId) => void;
  toggleChannelSolo: (channelId: ChannelId) => void;
  setSynthPreset: (channelId: ChannelId, presetId: SynthPresetId) => void;
  setSynthCutoff: (channelId: ChannelId, cutoff: number) => void;
  setSynthReverbWet: (channelId: ChannelId, wet: number) => void;
};

export type TransportSlice = {
  bpm: number;
  isPlaying: boolean;
  playbackMode: PlaybackMode;
  position: TransportPosition;
  recordArm: boolean;
  activePatternId: PatternId;

  play: () => void;
  stop: () => void;
  setBpm: (bpm: number) => void;
  setPlaybackMode: (mode: PlaybackMode) => void;
  toggleRecordArm: () => void;
  setActivePattern: (patternId: PatternId) => void;
  tick: (bar: number, step: number) => void;
};

export type UiSlice = {
  selectedSynthChannelId: ChannelId | null;
  pianoRollOpen: boolean;

  openPianoRoll: (channelId: ChannelId) => void;
  closePianoRoll: () => void;
};

export type StoreState = ProjectSlice & TransportSlice & UiSlice;

export type BoundStore = UseBoundStore<StoreApi<StoreState>>;

export type StoreSeed = {
  channels: Channel[];
  patterns: Record<PatternId, Pattern>;
  patternOrder: PatternId[];
  playlist: PlaylistBlock[];
  bpm: number;
  mixer?: Record<ChannelId, MixerSettings>;
};

type ActionSink = (action: ProjectAction) => void;

// Where a store's edits go when it is in a jam room. Kept outside store state:
// it is plumbing, not something the UI should re-render on.
const sinks = new WeakMap<object, ActionSink>();

/**
 * Send this store's project edits to `sink` instead of applying them here
 * (a jam room applies them once the server has ordered them). `null` goes back
 * to applying edits locally.
 */
export function routeActions(store: BoundStore, sink: ActionSink | null): void {
  if (sink) sinks.set(store, sink);
  else sinks.delete(store);
}

/** The shared part of the store: what a jam room syncs and a .beatlab file holds. */
export function getProject(store: BoundStore): Project {
  const s = store.getState();
  return {
    channels: s.channels,
    patterns: s.patterns,
    patternOrder: s.patternOrder,
    playlist: s.playlist,
    mixer: s.mixer,
    bpm: s.bpm,
  };
}

/**
 * Replace the project data, leaving transport and UI state alone. If the
 * pattern this person had active no longer exists (someone deleted it), fall
 * back to the first pattern.
 */
export function setProject(store: BoundStore, project: Project): void {
  const current = store.getState();
  const activeGone = !Object.hasOwn(project.patterns, current.activePatternId);
  store.setState({
    channels: project.channels,
    patterns: project.patterns,
    patternOrder: project.patternOrder,
    playlist: project.playlist,
    mixer: project.mixer,
    bpm: project.bpm,
    ...(activeGone ? { activePatternId: project.patternOrder[0] } : {}),
  });
}

export function createStore(seed?: StoreSeed): BoundStore {
  const store: BoundStore = create<StoreState>((set, get) => {
    const seeded = seed ?? null;
    let channels: Channel[];
    let patterns: Record<PatternId, Pattern>;
    let patternOrder: PatternId[];
    let playlist: PlaylistBlock[];
    let bpm: number;
    let mixer: Record<ChannelId, MixerSettings>;

    if (seeded) {
      channels = seeded.channels;
      patterns = seeded.patterns;
      patternOrder = seeded.patternOrder;
      playlist = seeded.playlist;
      bpm = seeded.bpm;
      // Backfill defaults for channels missing mixer entries (loading older files / URLs).
      const seededMixer = seeded.mixer ?? {};
      mixer = {};
      for (const ch of channels) {
        mixer[ch.id] = seededMixer[ch.id] ?? { ...DEFAULT_MIXER_SETTINGS };
      }
    } else {
      const initialPatternId = newId('pat');
      channels = DEFAULT_CHANNELS;
      patterns = { [initialPatternId]: emptyPattern(initialPatternId, 'Pattern 1', DEFAULT_CHANNELS) };
      patternOrder = [initialPatternId];
      playlist = [];
      bpm = 120;
      mixer = defaultMixer(channels);
    }

    const activePatternId = patternOrder[0];

    function dispatch(action: ProjectAction): void {
      const sink = sinks.get(store);
      if (sink) {
        sink(action);
        return;
      }
      const before = getProject(store);
      const after = applyAction(before, action);
      if (after !== before) setProject(store, after);
    }

    return {
      channels,
      patterns,
      patternOrder,
      playlist,
      mixer,

      bpm,
      isPlaying: false,
      playbackMode: 'pattern',
      position: { bar: 0, step: 0 },
      recordArm: false,
      activePatternId,

      selectedSynthChannelId: null,
      pianoRollOpen: false,

      dispatch,

      toggleStep(patternId, channelId, stepIndex) {
        const row = get().patterns[patternId]?.drumGrid[channelId];
        if (!row) return;
        dispatch({ type: 'setStep', patternId, channelId, step: stepIndex, on: !row[stepIndex] });
      },

      addNote(patternId, channelId, note) {
        if (!get().patterns[patternId]) return '';
        const id = newId('note');
        dispatch({ type: 'addNote', patternId, channelId, note: { id, ...note } });
        return id;
      },

      removeNote(patternId, channelId, noteId) {
        dispatch({ type: 'removeNote', patternId, channelId, noteId });
      },

      updateNote(patternId, channelId, noteId, partial) {
        dispatch({ type: 'updateNote', patternId, channelId, noteId, partial });
      },

      createPattern(name) {
        const id = newId('pat');
        dispatch({ type: 'createPattern', id, name: name ?? `Pattern ${get().patternOrder.length + 1}` });
        return id;
      },

      renamePattern(patternId, name) {
        dispatch({ type: 'renamePattern', patternId, name });
      },

      duplicatePattern(patternId) {
        if (!get().patterns[patternId]) return '';
        const newPatternId = newId('pat');
        dispatch({ type: 'duplicatePattern', patternId, newId: newPatternId });
        return newPatternId;
      },

      deletePattern(patternId) {
        if (!get().patterns[patternId]) return;
        // freshId is only used if this is the last pattern: the project then
        // gets a new empty one, so "wipe and restart" never leaves it empty.
        dispatch({ type: 'deletePattern', patternId, freshId: newId('pat') });
      },

      clearChannel(patternId, channelId) {
        dispatch({ type: 'clearChannel', patternId, channelId });
      },

      setChannelVolume(channelId, volume) {
        dispatch({ type: 'setChannelVolume', channelId, volume });
      },

      toggleChannelMute(channelId) {
        const current = get().mixer[channelId];
        if (!current) return;
        dispatch({ type: 'setChannelMute', channelId, muted: !current.muted });
      },

      toggleChannelSolo(channelId) {
        const current = get().mixer[channelId];
        if (!current) return;
        dispatch({ type: 'setChannelSolo', channelId, soloed: !current.soloed });
      },

      setSynthPreset(channelId, presetId) {
        dispatch({ type: 'setSynthPreset', channelId, presetId });
      },

      setSynthCutoff(channelId, cutoff) {
        dispatch({ type: 'setSynthCutoff', channelId, cutoff });
      },

      setSynthReverbWet(channelId, wet) {
        dispatch({ type: 'setSynthReverbWet', channelId, wet });
      },

      addPlaylistBlock(patternId, lane, startBar) {
        const id = newId('blk');
        dispatch({ type: 'addPlaylistBlock', id, patternId, lane, startBar });
        return id;
      },

      movePlaylistBlock(blockId, lane, startBar) {
        dispatch({ type: 'movePlaylistBlock', blockId, lane, startBar });
      },

      resizePlaylistBlock(blockId, lengthBars) {
        dispatch({ type: 'resizePlaylistBlock', blockId, lengthBars });
      },

      deletePlaylistBlock(blockId) {
        dispatch({ type: 'deletePlaylistBlock', blockId });
      },

      captureLiveHit(channelId, pitch, velocity = 1) {
        // Resolve "what I just played" into a concrete edit here, using this
        // person's own playhead, so everyone else applies the same thing.
        const { activePatternId: patternId, position, patterns: all, channels: chans } = get();
        const pattern = all[patternId];
        if (!pattern) return;
        const channel = chans.find(c => c.id === channelId);
        if (!channel) return;
        const step = clamp(Math.round(position.step), 0, 15);

        if (channel.type === 'drum' && pattern.drumGrid[channelId]) {
          if (pattern.drumGrid[channelId][step]) return; // never toggles a hit off
          dispatch({ type: 'setStep', patternId, channelId, step, on: true });
          return;
        }

        if (channel.type === 'synth' && typeof pitch === 'number') {
          dispatch({
            type: 'addNote',
            patternId,
            channelId,
            note: { id: newId('note'), step, pitch, length: 1, velocity },
          });
        }
      },

      play() {
        set({ isPlaying: true });
      },

      stop() {
        set({ isPlaying: false, position: { bar: 0, step: 0 } });
      },

      setBpm(nextBpm) {
        dispatch({ type: 'setBpm', bpm: nextBpm });
      },

      setPlaybackMode(mode) {
        set({ playbackMode: mode });
      },

      toggleRecordArm() {
        set({ recordArm: !get().recordArm });
      },

      setActivePattern(patternId) {
        if (!get().patterns[patternId]) return;
        set({ activePatternId: patternId });
      },

      tick(bar, step) {
        set({ position: { bar, step } });
      },

      openPianoRoll(channelId) {
        set({ selectedSynthChannelId: channelId, pianoRollOpen: true });
      },

      closePianoRoll() {
        set({ pianoRollOpen: false });
      },
    };
  });
  return store;
}

export function createFreshStore(): BoundStore {
  return createStore();
}

export { SYNTH_CHANNEL_ID } from './defaults';
