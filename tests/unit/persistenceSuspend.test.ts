import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PERSISTENCE_KEYS,
  attachPersistence,
  loadInitialProjectWithSource,
  loadSavedProject,
  saveProjectNow,
  setPersistenceSuspended,
} from '../../src/store/persistence';
import { createStore, type BoundStore } from '../../src/store/useStore';

const { PROJECT_KEY, BPM_KEY } = PERSISTENCE_KEYS;
const KICK = 'ch-kick';

let store: BoundStore;
let detach: () => void;

const toggle = (step: number) => store.getState().toggleStep(store.getState().activePatternId, KICK, step);
const savedKick = () => {
  const raw = localStorage.getItem(PROJECT_KEY);
  if (!raw) return null;
  const p = JSON.parse(raw);
  return p.patterns[p.patternOrder[0]].drumGrid[KICK] as boolean[];
};

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  window.history.replaceState({}, '', '/');
  setPersistenceSuspended(false);
  store = createStore();
  detach = attachPersistence(store);
});

afterEach(() => {
  detach();
  setPersistenceSuspended(false);
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('suspending autosave', () => {
  it('writes nothing for the project or the BPM while suspended', () => {
    toggle(0);
    vi.advanceTimersByTime(1000);
    store.getState().setBpm(100);
    const projectBefore = localStorage.getItem(PROJECT_KEY);

    setPersistenceSuspended(true);
    toggle(5);
    store.getState().setBpm(180);
    vi.advanceTimersByTime(5000);

    expect(localStorage.getItem(PROJECT_KEY)).toBe(projectBefore);
    expect(localStorage.getItem(BPM_KEY)).toBe('100');
  });

  it('suspending writes an edit that was still waiting to be saved, then stops', () => {
    toggle(3); // debounce timer running, nothing written yet
    expect(savedKick()).toBeNull();
    setPersistenceSuspended(true);
    expect(savedKick()![3]).toBe(true);

    toggle(4);
    vi.advanceTimersByTime(5000);
    expect(savedKick()![4]).toBe(false);
  });

  it('resuming does not write by itself, but the next edit is saved', () => {
    setPersistenceSuspended(true);
    toggle(5);
    setPersistenceSuspended(false);
    vi.advanceTimersByTime(5000);
    expect(savedKick()).toBeNull();

    toggle(6);
    vi.advanceTimersByTime(1000);
    expect(savedKick()![6]).toBe(true);
  });

  it('saveProjectNow writes both keys immediately, even while suspended', () => {
    setPersistenceSuspended(true);
    toggle(7);
    store.getState().setBpm(133);
    saveProjectNow(store);
    expect(savedKick()![7]).toBe(true);
    expect(localStorage.getItem(BPM_KEY)).toBe('133');
    expect(JSON.parse(localStorage.getItem(PROJECT_KEY)!).schemaVersion).toBe(1);
  });
});

describe('loadSavedProject', () => {
  it('returns what is in storage, with its BPM', () => {
    toggle(2);
    store.getState().setBpm(97);
    vi.advanceTimersByTime(1000);
    const { project, bpm } = loadSavedProject();
    expect(project.patterns[project.patternOrder[0]].drumGrid[KICK][2]).toBe(true);
    expect(bpm).toBe(97);
  });

  it('returns a fresh project when nothing is saved', () => {
    const { project, bpm } = loadSavedProject();
    expect(project.patternOrder).toHaveLength(1);
    expect(bpm).toBe(120);
  });

  it('never reads a shared ?p= link', () => {
    const shared = btoa(JSON.stringify({ schemaVersion: 1, ...store.getState(), bpm: 77, patternOrder: ['zz'] }));
    window.history.replaceState({}, '', `/?p=${shared}`);
    expect(loadSavedProject().project.patternOrder).not.toEqual(['zz']);
    expect(window.location.search).toContain('p=');
  });
});

describe('initial load with a room link', () => {
  function sharedLink(): string {
    const s = store.getState();
    const payload = {
      schemaVersion: 1,
      channels: s.channels,
      patterns: { shared1: { ...s.patterns[s.patternOrder[0]], id: 'shared1' } },
      patternOrder: ['shared1'],
      playlist: [],
      bpm: 77,
    };
    return btoa(JSON.stringify(payload));
  }

  it('a ?p= link alone still loads the shared project', () => {
    window.history.replaceState({}, '', `/?p=${sharedLink()}`);
    expect(loadInitialProjectWithSource().source).toBe('url');
  });

  it('?room= takes priority over ?p= when jam rooms are configured', () => {
    vi.stubEnv('VITE_JAM_URL', 'ws://jam.test');
    window.history.replaceState({}, '', `/?room=abcdefghij&p=${sharedLink()}`);
    expect(loadInitialProjectWithSource().source).not.toBe('url');
  });

  it('an invalid ?room= does not block ?p=, nor does a room link when jam rooms are off', () => {
    vi.stubEnv('VITE_JAM_URL', 'ws://jam.test');
    window.history.replaceState({}, '', `/?room=NOPE&p=${sharedLink()}`);
    expect(loadInitialProjectWithSource().source).toBe('url');

    vi.stubEnv('VITE_JAM_URL', '');
    window.history.replaceState({}, '', `/?room=abcdefghij&p=${sharedLink()}`);
    expect(loadInitialProjectWithSource().source).toBe('url');
  });
});
