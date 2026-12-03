import { describe, expect, it } from 'vitest';
import { createFreshStore, getProject, routeActions, setProject } from '../../src/store/useStore';
import { applyAction, type ProjectAction } from '../../shared/actions';

const KICK = 'ch-kick';
const SYNTH = 'ch-synth';

function withSink() {
  const store = createFreshStore();
  const seen: ProjectAction[] = [];
  routeActions(store, a => seen.push(a));
  return { store, seen, pid: store.getState().activePatternId };
}

describe('routeActions', () => {
  it('routes actions to a sink instead of applying them', () => {
    const { store, seen, pid } = withSink();
    store.getState().toggleStep(pid, KICK, 0);
    expect(seen).toEqual([{ type: 'setStep', patternId: pid, channelId: KICK, step: 0, on: true }]);
    expect(store.getState().patterns[pid].drumGrid[KICK][0]).toBe(false);
  });

  it('routeActions(store, null) restores local apply', () => {
    const { store, seen, pid } = withSink();
    routeActions(store, null);
    store.getState().toggleStep(pid, KICK, 0);
    expect(seen).toEqual([]);
    expect(store.getState().patterns[pid].drumGrid[KICK][0]).toBe(true);
  });

  it('only routes the store it was called for', () => {
    const { seen } = withSink();
    const other = createFreshStore();
    const pid = other.getState().activePatternId;
    other.getState().toggleStep(pid, KICK, 0);
    expect(seen).toEqual([]);
    expect(other.getState().patterns[pid].drumGrid[KICK][0]).toBe(true);
  });
});

describe('store methods build explicit actions', () => {
  it('addNote returns the id it put in the action', () => {
    const { store, seen, pid } = withSink();
    const id = store.getState().addNote(pid, SYNTH, { step: 2, pitch: 64, length: 1, velocity: 1 });
    expect(id).toBeTruthy();
    expect(seen).toEqual([
      { type: 'addNote', patternId: pid, channelId: SYNTH, note: { id, step: 2, pitch: 64, length: 1, velocity: 1 } },
    ]);
  });

  it('createPattern, duplicatePattern and addPlaylistBlock return the ids they sent', () => {
    const { store, seen, pid } = withSink();
    const created = store.getState().createPattern();
    const copy = store.getState().duplicatePattern(pid);
    const block = store.getState().addPlaylistBlock(pid, 1, 2);
    expect(seen).toEqual([
      { type: 'createPattern', id: created, name: 'Pattern 2' },
      { type: 'duplicatePattern', patternId: pid, newId: copy },
      { type: 'addPlaylistBlock', id: block, patternId: pid, lane: 1, startBar: 2 },
    ]);
  });

  it('toggles send the value they want, not "flip"', () => {
    const { store, seen } = withSink();
    store.getState().toggleChannelMute(KICK);
    store.getState().toggleChannelSolo(KICK);
    expect(seen).toEqual([
      { type: 'setChannelMute', channelId: KICK, muted: true },
      { type: 'setChannelSolo', channelId: KICK, soloed: true },
    ]);
  });

  it('deletePattern carries a fresh id for the last-pattern case', () => {
    const { store, seen, pid } = withSink();
    store.getState().deletePattern(pid);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ type: 'deletePattern', patternId: pid });
    const action = seen[0] as Extract<ProjectAction, { type: 'deletePattern' }>;
    expect(action.freshId).not.toBe(pid);
    expect(action.freshId).toMatch(/^pat-/);
  });

  it('captureLiveHit dispatches a concrete setStep at the playhead', () => {
    const { store, seen, pid } = withSink();
    store.getState().tick(0, 5);
    store.getState().captureLiveHit(KICK);
    expect(seen).toEqual([{ type: 'setStep', patternId: pid, channelId: KICK, step: 5, on: true }]);
  });

  it('captureLiveHit sends nothing when the step is already lit', () => {
    const store = createFreshStore();
    const pid = store.getState().activePatternId;
    store.getState().toggleStep(pid, KICK, 5);
    const seen: ProjectAction[] = [];
    routeActions(store, a => seen.push(a));
    store.getState().tick(0, 5);
    store.getState().captureLiveHit(KICK);
    expect(seen).toEqual([]);
  });

  it('captureLiveHit on the synth dispatches an addNote at the playhead', () => {
    const { store, seen, pid } = withSink();
    store.getState().tick(0, 9);
    store.getState().captureLiveHit(SYNTH, 67, 0.5);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({
      type: 'addNote',
      patternId: pid,
      channelId: SYNTH,
      note: { step: 9, pitch: 67, length: 1, velocity: 0.5 },
    });
  });

  it('setBpm is a project action', () => {
    const { store, seen } = withSink();
    store.getState().setBpm(140);
    expect(seen).toEqual([{ type: 'setBpm', bpm: 140 }]);
    expect(store.getState().bpm).toBe(120);
  });

  it('transport and UI actions are never routed', () => {
    const { store, seen } = withSink();
    const s = store.getState();
    s.play();
    s.setPlaybackMode('playlist');
    s.toggleRecordArm();
    s.openPianoRoll(SYNTH);
    s.tick(1, 2);
    expect(seen).toEqual([]);
    expect(store.getState().isPlaying).toBe(true);
  });
});

describe('getProject / setProject', () => {
  it('getProject returns exactly the six shared fields', () => {
    const store = createFreshStore();
    expect(Object.keys(getProject(store)).sort()).toEqual(
      ['bpm', 'channels', 'mixer', 'patternOrder', 'patterns', 'playlist'].sort(),
    );
  });

  it('setProject replaces project data and leaves transport and UI state alone', () => {
    const store = createFreshStore();
    const s = store.getState();
    s.play();
    s.openPianoRoll(SYNTH);
    const pid = s.activePatternId;
    setProject(store, applyAction(getProject(store), { type: 'setStep', patternId: pid, channelId: KICK, step: 1, on: true }));
    const after = store.getState();
    expect(after.patterns[pid].drumGrid[KICK][1]).toBe(true);
    expect(after.isPlaying).toBe(true);
    expect(after.pianoRollOpen).toBe(true);
    expect(after.activePatternId).toBe(pid);
  });

  it('setProject falls back to the first pattern when the active one is gone', () => {
    const store = createFreshStore();
    const s = store.getState();
    const second = s.createPattern();
    s.setActivePattern(second);
    s.openPianoRoll(SYNTH);
    const p = getProject(store);
    setProject(store, applyAction(p, { type: 'deletePattern', patternId: second, freshId: 'x1' }));
    expect(store.getState().activePatternId).toBe(store.getState().patternOrder[0]);
    expect(store.getState().pianoRollOpen).toBe(true);
    expect(store.getState().patterns[store.getState().activePatternId]).toBeDefined();
  });
});
