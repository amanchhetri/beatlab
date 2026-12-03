import {
  MIN_BPM,
  MAX_BPM,
  type Channel,
  type ChannelId,
  type MixerSettings,
  type Pattern,
  type PatternId,
  type PlaylistBlock,
} from './types';
import { DEFAULT_CHANNELS, defaultMixer, emptyPattern } from './defaults';
import type { BoundStore, StoreState } from './useStore';
import { decodeProjectFromUrlParam } from '../lib/projectIO';
import { ROOM_ID_RE } from '../../shared/protocol';

const PROJECT_KEY = 'beatlab:project';
const BPM_KEY = 'beatlab:bpm';
const DEBOUNCE_MS = 300;

export type SerializedProject = {
  schemaVersion: 1;
  channels: Channel[];
  patterns: Record<PatternId, Pattern>;
  patternOrder: PatternId[];
  playlist: PlaylistBlock[];
  // Added after v1 shipped — optional for backward compat with older saves.
  mixer?: Record<ChannelId, MixerSettings>;
};

function freshProject(): SerializedProject {
  const id = `pat-${Math.random().toString(36).slice(2, 10)}-${Date.now().toString(36)}`;
  return {
    schemaVersion: 1,
    channels: DEFAULT_CHANNELS,
    patterns: { [id]: emptyPattern(id, 'Pattern 1', DEFAULT_CHANNELS) },
    patternOrder: [id],
    playlist: [],
    mixer: defaultMixer(DEFAULT_CHANNELS),
  };
}

type HydrationResult = SerializedProject & { source: 'url' | 'storage' | 'fresh'; sharedBpm?: number };

export function loadInitialProject(): SerializedProject {
  return loadInitialProjectWithSource();
}

/** True when the page was opened on a jam invite link and jam rooms are configured. */
function openedOnRoomLink(params: URLSearchParams): boolean {
  const room = params.get('room');
  return !!import.meta.env.VITE_JAM_URL && !!room && ROOM_ID_RE.test(room);
}

function loadFromStorage(): HydrationResult {
  if (typeof localStorage === 'undefined') return { source: 'fresh', ...freshProject() };
  try {
    const raw = localStorage.getItem(PROJECT_KEY);
    if (!raw) return { source: 'fresh', ...freshProject() };
    const parsed = JSON.parse(raw);
    if (parsed?.schemaVersion !== 1) return { source: 'fresh', ...freshProject() };
    return { source: 'storage', ...(parsed as SerializedProject) };
  } catch {
    console.warn('beatlab: project autoload failed, starting fresh');
    return { source: 'fresh', ...freshProject() };
  }
}

export function loadInitialProjectWithSource(): HydrationResult {
  // URL takes priority — opening a shared link should show that project.
  // A jam invite link outranks it: the room's project is about to replace this one anyway.
  if (typeof window !== 'undefined') {
    try {
      const params = new URLSearchParams(window.location.search);
      const encoded = params.get('p');
      if (encoded && !openedOnRoomLink(params)) {
        const payload = decodeProjectFromUrlParam(encoded);
        if (payload && payload.schemaVersion === 1) {
          // Clear the param so subsequent edits don't keep the user "on" the shared snapshot.
          try {
            window.history.replaceState({}, '', window.location.pathname);
          } catch {
            /* noop */
          }
          return {
            source: 'url',
            sharedBpm: payload.bpm,
            schemaVersion: 1,
            channels: payload.channels,
            patterns: payload.patterns,
            patternOrder: payload.patternOrder,
            playlist: payload.playlist,
            mixer: payload.mixer,
          };
        }
      }
    } catch {
      /* fall through */
    }
  }

  return loadFromStorage();
}

export function loadInitialBpm(): number {
  try {
    if (typeof localStorage === 'undefined') return 120;
    const raw = localStorage.getItem(BPM_KEY);
    const n = raw ? Number(raw) : NaN;
    return Number.isFinite(n) && n >= MIN_BPM && n <= MAX_BPM ? n : 120;
  } catch {
    return 120;
  }
}

/** The visitor's own saved project and tempo (or a fresh one). Never reads the URL. */
export function loadSavedProject(): { project: SerializedProject; bpm: number } {
  const loaded = loadFromStorage();
  const project: SerializedProject = {
    schemaVersion: 1,
    channels: loaded.channels,
    patterns: loaded.patterns,
    patternOrder: loaded.patternOrder,
    playlist: loaded.playlist,
    mixer: loaded.mixer,
  };
  return { project, bpm: loadInitialBpm() };
}

function serialize(state: StoreState): SerializedProject {
  return {
    schemaVersion: 1,
    channels: state.channels,
    patterns: state.patterns,
    patternOrder: state.patternOrder,
    playlist: state.playlist,
    mixer: state.mixer,
  };
}

function writeProject(state: StoreState): void {
  try {
    localStorage.setItem(PROJECT_KEY, JSON.stringify(serialize(state)));
  } catch (e) {
    console.warn('beatlab: project autosave failed', e);
  }
}

function writeBpm(state: StoreState): void {
  try {
    localStorage.setItem(BPM_KEY, String(state.bpm));
  } catch (e) {
    console.warn('beatlab: bpm autosave failed', e);
  }
}

// While someone is in a jam room the store holds the ROOM's project, which must
// never be autosaved over their own. Suspending stops both autosaves.
let suspended = false;
const flushers = new Set<() => void>();

/**
 * Pause or resume autosave. Pausing first writes any edit that was still
 * waiting out the debounce, so the visitor's own last change is not lost when
 * the store is about to be handed over to a room. Resuming writes nothing by
 * itself; the next edit is saved as usual.
 */
export function setPersistenceSuspended(next: boolean): void {
  if (next && !suspended) for (const flush of flushers) flush();
  suspended = next;
}

/** Save the store's current project and tempo right now, even while suspended. */
export function saveProjectNow(store: BoundStore): void {
  writeProject(store.getState());
  writeBpm(store.getState());
}

export function attachPersistence(store: BoundStore): () => void {
  let timer: number | null = null;

  const flush = () => {
    if (timer === null) return;
    window.clearTimeout(timer);
    timer = null;
    writeProject(store.getState());
  };
  flushers.add(flush);

  const unsubProject = store.subscribe((state, prev) => {
    if (suspended) return;
    if (
      state.channels === prev.channels &&
      state.patterns === prev.patterns &&
      state.patternOrder === prev.patternOrder &&
      state.playlist === prev.playlist &&
      state.mixer === prev.mixer
    ) {
      return;
    }
    if (timer !== null) window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      timer = null;
      writeProject(state);
    }, DEBOUNCE_MS);
  });

  const unsubBpm = store.subscribe((state, prev) => {
    if (suspended) return;
    if (state.bpm === prev.bpm) return;
    writeBpm(state);
  });

  return () => {
    unsubProject();
    unsubBpm();
    flushers.delete(flush);
    if (timer !== null) window.clearTimeout(timer);
  };
}

export const PERSISTENCE_KEYS = { PROJECT_KEY, BPM_KEY };
