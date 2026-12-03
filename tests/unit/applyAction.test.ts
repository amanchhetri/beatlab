import { describe, expect, it } from 'vitest';
import { applyAction, isSafeId, type ProjectAction } from '../../shared/actions';
import {
  DEFAULT_CHANNELS,
  DEFAULT_MIXER_SETTINGS,
  MAX_BLOCKS,
  MAX_NOTES_PER_CHANNEL,
  MAX_PATTERNS,
  emptyPattern,
  type Project,
  type SynthChannel,
} from '../../shared/project';

const KICK = 'ch-kick';
const SYNTH = 'ch-synth';

function baseProject(): Project {
  const mixer: Project['mixer'] = {};
  for (const ch of DEFAULT_CHANNELS) mixer[ch.id] = { ...DEFAULT_MIXER_SETTINGS };
  return {
    channels: DEFAULT_CHANNELS.map(c => ({ ...c })),
    patterns: { p1: emptyPattern('p1', 'Pattern 1', DEFAULT_CHANNELS) },
    patternOrder: ['p1'],
    playlist: [],
    mixer,
    bpm: 120,
  };
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}

function run(project: Project, ...actions: ProjectAction[]): Project {
  return actions.reduce<Project>((p, a) => applyAction(p, a), project);
}

const note = (id: string, step = 0, pitch = 60) => ({ id, step, pitch, length: 1, velocity: 1 });
const synthOf = (p: Project) => p.channels.find(c => c.id === SYNTH) as SynthChannel;

const base = deepFreeze(baseProject());

describe('applyAction — input safety', () => {
  it('returns the same reference for an unknown action type', () => {
    expect(applyAction(base, { type: 'nope' })).toBe(base);
  });

  it.each([null, 42, 'x', [], { type: 'setStep' }])('ignores malformed input %#', bad => {
    expect(applyAction(base, bad)).toBe(base);
  });

  it.each(['__proto__', 'constructor', 'prototype', '', 'a'.repeat(65), 'a b'])('rejects unsafe id %s', id => {
    expect(applyAction(base, { type: 'createPattern', id, name: 'x' })).toBe(base);
    expect(applyAction(base, { type: 'setStep', patternId: id, channelId: KICK, step: 0, on: true })).toBe(base);
  });

  it('rejects non-finite numbers', () => {
    expect(applyAction(base, { type: 'setBpm', bpm: NaN })).toBe(base);
    expect(applyAction(base, { type: 'setChannelVolume', channelId: KICK, volume: Infinity })).toBe(base);
  });

  it('never mutates its input', () => {
    const actions: ProjectAction[] = [
      { type: 'setStep', patternId: 'p1', channelId: KICK, step: 0, on: true },
      { type: 'addNote', patternId: 'p1', channelId: SYNTH, note: note('n1') },
      { type: 'updateNote', patternId: 'p1', channelId: SYNTH, noteId: 'n1', partial: { pitch: 62 } },
      { type: 'createPattern', id: 'p2', name: 'Two' },
      { type: 'renamePattern', patternId: 'p2', name: 'Deux' },
      { type: 'duplicatePattern', patternId: 'p1', newId: 'p3' },
      { type: 'addPlaylistBlock', id: 'b1', patternId: 'p1', lane: 0, startBar: 0 },
      { type: 'movePlaylistBlock', blockId: 'b1', lane: 1, startBar: 4 },
      { type: 'resizePlaylistBlock', blockId: 'b1', lengthBars: 3 },
      { type: 'setChannelVolume', channelId: KICK, volume: 0.4 },
      { type: 'setChannelMute', channelId: KICK, muted: true },
      { type: 'setChannelSolo', channelId: KICK, soloed: true },
      { type: 'setSynthPreset', channelId: SYNTH, presetId: 'bass' },
      { type: 'setSynthCutoff', channelId: SYNTH, cutoff: 900 },
      { type: 'setSynthReverbWet', channelId: SYNTH, wet: 0.5 },
      { type: 'setBpm', bpm: 100 },
      { type: 'removeNote', patternId: 'p1', channelId: SYNTH, noteId: 'n1' },
      { type: 'clearChannel', patternId: 'p1', channelId: KICK },
      { type: 'deletePlaylistBlock', blockId: 'b1' },
      { type: 'deletePattern', patternId: 'p1', freshId: 'p9' },
    ];
    let p = base;
    expect(() => {
      for (const a of actions) p = deepFreeze(applyAction(p, a));
    }).not.toThrow();
    expect(p).not.toBe(base);
  });

  it('isSafeId accepts the id shapes the app generates', () => {
    expect(isSafeId('pat-k3j2h1ab-m4x9z')).toBe(true);
    expect(isSafeId('ch-hat-closed')).toBe(true);
    expect(isSafeId(12)).toBe(false);
  });
});

describe('setStep', () => {
  it('lights and clears a step', () => {
    const on = applyAction(base, { type: 'setStep', patternId: 'p1', channelId: KICK, step: 3, on: true });
    expect(on.patterns.p1.drumGrid[KICK][3]).toBe(true);
    const off = applyAction(on, { type: 'setStep', patternId: 'p1', channelId: KICK, step: 3, on: false });
    expect(off.patterns.p1.drumGrid[KICK][3]).toBe(false);
  });

  it('is idempotent', () => {
    const a = { type: 'setStep', patternId: 'p1', channelId: KICK, step: 3, on: true } as const;
    const once = applyAction(base, a);
    expect(applyAction(once, a).patterns.p1.drumGrid[KICK]).toEqual(once.patterns.p1.drumGrid[KICK]);
  });

  it.each([-1, 16, 1.5])('rejects step %s', step => {
    expect(applyAction(base, { type: 'setStep', patternId: 'p1', channelId: KICK, step, on: true })).toBe(base);
  });

  it('rejects a missing pattern, a missing row and a non-boolean value', () => {
    expect(applyAction(base, { type: 'setStep', patternId: 'nope', channelId: KICK, step: 0, on: true })).toBe(base);
    expect(applyAction(base, { type: 'setStep', patternId: 'p1', channelId: SYNTH, step: 0, on: true })).toBe(base);
    expect(applyAction(base, { type: 'setStep', patternId: 'p1', channelId: KICK, step: 0, on: 'yes' })).toBe(base);
  });
});

describe('notes', () => {
  const withNote = run(base, { type: 'addNote', patternId: 'p1', channelId: SYNTH, note: note('n1', 4, 64) });

  it('adds a note with the id it was given', () => {
    expect(withNote.patterns.p1.notes[SYNTH]).toEqual([{ id: 'n1', step: 4, pitch: 64, length: 1, velocity: 1 }]);
  });

  it('rejects a duplicate note id', () => {
    expect(applyAction(withNote, { type: 'addNote', patternId: 'p1', channelId: SYNTH, note: note('n1') })).toBe(withNote);
  });

  it.each([
    { step: 16 },
    { step: -1 },
    { pitch: 128 },
    { pitch: 60.5 },
    { length: 0 },
    { length: 17 },
    { velocity: NaN },
  ])('rejects out-of-range note %o', bad => {
    const n = { ...note('n2'), ...bad };
    expect(applyAction(base, { type: 'addNote', patternId: 'p1', channelId: SYNTH, note: n })).toBe(base);
  });

  it('clamps velocity to 0..1', () => {
    const p = applyAction(base, { type: 'addNote', patternId: 'p1', channelId: SYNTH, note: { ...note('n2'), velocity: 4 } });
    expect(p.patterns.p1.notes[SYNTH][0].velocity).toBe(1);
  });

  it('rejects adding notes to a drum channel', () => {
    expect(applyAction(base, { type: 'addNote', patternId: 'p1', channelId: KICK, note: note('n2') })).toBe(base);
  });

  it(`holds at most ${MAX_NOTES_PER_CHANNEL} notes per channel`, () => {
    let p: Project = base;
    for (let i = 0; i < MAX_NOTES_PER_CHANNEL; i++) {
      p = applyAction(p, { type: 'addNote', patternId: 'p1', channelId: SYNTH, note: note(`n${i}`, i % 16, 40 + (i % 60)) });
    }
    expect(p.patterns.p1.notes[SYNTH]).toHaveLength(MAX_NOTES_PER_CHANNEL);
    expect(applyAction(p, { type: 'addNote', patternId: 'p1', channelId: SYNTH, note: note('over') })).toBe(p);
  });

  it('updates only the allowed fields of a note', () => {
    const p = applyAction(withNote, {
      type: 'updateNote',
      patternId: 'p1',
      channelId: SYNTH,
      noteId: 'n1',
      partial: { pitch: 70, length: 4, id: 'hacked' },
    });
    expect(p.patterns.p1.notes[SYNTH][0]).toEqual({ id: 'n1', step: 4, pitch: 70, length: 4, velocity: 1 });
  });

  it('rejects an update that leaves the note out of range, or names a missing note', () => {
    expect(
      applyAction(withNote, { type: 'updateNote', patternId: 'p1', channelId: SYNTH, noteId: 'n1', partial: { step: 99 } }),
    ).toBe(withNote);
    expect(
      applyAction(withNote, { type: 'updateNote', patternId: 'p1', channelId: SYNTH, noteId: 'zz', partial: { step: 1 } }),
    ).toBe(withNote);
  });

  it('removes a note, and ignores a missing one', () => {
    const p = applyAction(withNote, { type: 'removeNote', patternId: 'p1', channelId: SYNTH, noteId: 'n1' });
    expect(p.patterns.p1.notes[SYNTH]).toEqual([]);
    expect(applyAction(p, { type: 'removeNote', patternId: 'p1', channelId: SYNTH, noteId: 'n1' })).toBe(p);
  });
});

describe('patterns', () => {
  it('creates a pattern at the end of the order', () => {
    const p = applyAction(base, { type: 'createPattern', id: 'p2', name: 'Two' });
    expect(p.patternOrder).toEqual(['p1', 'p2']);
    expect(p.patterns.p2.name).toBe('Two');
    expect(p.patterns.p2.drumGrid[KICK]).toHaveLength(16);
  });

  it('rejects an existing id and an empty name', () => {
    expect(applyAction(base, { type: 'createPattern', id: 'p1', name: 'x' })).toBe(base);
    expect(applyAction(base, { type: 'createPattern', id: 'p2', name: '   ' })).toBe(base);
  });

  it(`holds at most ${MAX_PATTERNS} patterns`, () => {
    let p: Project = base;
    for (let i = 2; i <= MAX_PATTERNS; i++) p = applyAction(p, { type: 'createPattern', id: `p${i}`, name: `P${i}` });
    expect(p.patternOrder).toHaveLength(MAX_PATTERNS);
    expect(applyAction(p, { type: 'createPattern', id: 'extra', name: 'x' })).toBe(p);
    expect(applyAction(p, { type: 'duplicatePattern', patternId: 'p1', newId: 'extra' })).toBe(p);
  });

  it('caps pattern names at 24 characters and trims', () => {
    const next = applyAction(base, { type: 'renamePattern', patternId: 'p1', name: '  ' + 'x'.repeat(40) });
    expect(next.patterns.p1.name).toBe('x'.repeat(24));
  });

  it('rejects an empty or non-string rename', () => {
    expect(applyAction(base, { type: 'renamePattern', patternId: 'p1', name: '  ' })).toBe(base);
    expect(applyAction(base, { type: 'renamePattern', patternId: 'p1', name: 7 })).toBe(base);
  });

  it('duplicates a pattern right after its source, as an independent copy', () => {
    const src = run(
      base,
      { type: 'setStep', patternId: 'p1', channelId: KICK, step: 0, on: true },
      { type: 'createPattern', id: 'p2', name: 'Two' },
      { type: 'duplicatePattern', patternId: 'p1', newId: 'p3' },
    );
    expect(src.patternOrder).toEqual(['p1', 'p3', 'p2']);
    expect(src.patterns.p3.name).toBe('Pattern 1 (copy)');
    expect(src.patterns.p3.drumGrid[KICK][0]).toBe(true);
    const edited = applyAction(src, { type: 'setStep', patternId: 'p3', channelId: KICK, step: 0, on: false });
    expect(edited.patterns.p1.drumGrid[KICK][0]).toBe(true);
  });

  it('cuts a duplicate name to 24 characters', () => {
    const p = run(
      base,
      { type: 'renamePattern', patternId: 'p1', name: 'x'.repeat(24) },
      { type: 'duplicatePattern', patternId: 'p1', newId: 'p2' },
    );
    expect(p.patterns.p2.name).toHaveLength(24);
  });

  it('deleting the last pattern swaps in freshId', () => {
    const next = applyAction(base, { type: 'deletePattern', patternId: 'p1', freshId: 'p2' });
    expect(next.patternOrder).toEqual(['p2']);
    expect(next.patterns.p2.name).toBe('Pattern 1');
    expect(next.patterns.p1).toBeUndefined();
  });

  it('deleting a pattern drops the playlist blocks that used it', () => {
    const p = run(
      base,
      { type: 'createPattern', id: 'p2', name: 'Two' },
      { type: 'addPlaylistBlock', id: 'b1', patternId: 'p1', lane: 0, startBar: 0 },
      { type: 'addPlaylistBlock', id: 'b2', patternId: 'p2', lane: 1, startBar: 0 },
      { type: 'deletePattern', patternId: 'p1', freshId: 'unused' },
    );
    expect(p.patternOrder).toEqual(['p2']);
    expect(p.playlist.map(b => b.id)).toEqual(['b2']);
    expect(p.patterns.unused).toBeUndefined();
  });

  it('ignores deleting a pattern that is already gone', () => {
    expect(applyAction(base, { type: 'deletePattern', patternId: 'gone', freshId: 'p2' })).toBe(base);
  });

  it('clears a drum row and a synth channel', () => {
    const p = run(
      base,
      { type: 'setStep', patternId: 'p1', channelId: KICK, step: 2, on: true },
      { type: 'addNote', patternId: 'p1', channelId: SYNTH, note: note('n1') },
      { type: 'clearChannel', patternId: 'p1', channelId: KICK },
      { type: 'clearChannel', patternId: 'p1', channelId: SYNTH },
    );
    expect(p.patterns.p1.drumGrid[KICK].some(Boolean)).toBe(false);
    expect(p.patterns.p1.notes[SYNTH]).toEqual([]);
  });
});

describe('playlist', () => {
  const withBlock = run(base, { type: 'addPlaylistBlock', id: 'b1', patternId: 'p1', lane: 1, startBar: 4 });

  it('adds a one-bar block', () => {
    expect(withBlock.playlist).toEqual([{ id: 'b1', patternId: 'p1', lane: 1, startBar: 4, lengthBars: 1 }]);
  });

  it('snaps lane and bar into range', () => {
    const p = applyAction(base, { type: 'addPlaylistBlock', id: 'b2', patternId: 'p1', lane: 9, startBar: 40.4 });
    expect(p.playlist[0]).toMatchObject({ lane: 3, startBar: 31 });
    const moved = applyAction(withBlock, { type: 'movePlaylistBlock', blockId: 'b1', lane: -2, startBar: 2.6 });
    expect(moved.playlist[0]).toMatchObject({ lane: 0, startBar: 3 });
  });

  it('rejects a block for a missing pattern or a reused id', () => {
    expect(applyAction(base, { type: 'addPlaylistBlock', id: 'b2', patternId: 'nope', lane: 0, startBar: 0 })).toBe(base);
    expect(applyAction(withBlock, { type: 'addPlaylistBlock', id: 'b1', patternId: 'p1', lane: 0, startBar: 0 })).toBe(
      withBlock,
    );
  });

  it(`holds at most ${MAX_BLOCKS} blocks`, () => {
    let p: Project = base;
    for (let i = 0; i < MAX_BLOCKS; i++) {
      p = applyAction(p, { type: 'addPlaylistBlock', id: `b${i}`, patternId: 'p1', lane: i % 4, startBar: i % 32 });
    }
    expect(p.playlist).toHaveLength(MAX_BLOCKS);
    expect(applyAction(p, { type: 'addPlaylistBlock', id: 'over', patternId: 'p1', lane: 0, startBar: 0 })).toBe(p);
  });

  it('clamps block length to 1..32 bars', () => {
    const long = applyAction(withBlock, { type: 'resizePlaylistBlock', blockId: 'b1', lengthBars: 99 });
    expect(long.playlist[0].lengthBars).toBe(32);
    const short = applyAction(withBlock, { type: 'resizePlaylistBlock', blockId: 'b1', lengthBars: 0 });
    expect(short.playlist[0].lengthBars).toBe(1);
  });

  it('deletes a block and ignores a missing one', () => {
    const p = applyAction(withBlock, { type: 'deletePlaylistBlock', blockId: 'b1' });
    expect(p.playlist).toEqual([]);
    expect(applyAction(p, { type: 'deletePlaylistBlock', blockId: 'b1' })).toBe(p);
    expect(applyAction(p, { type: 'movePlaylistBlock', blockId: 'b1', lane: 0, startBar: 0 })).toBe(p);
  });
});

describe('mixer, synth and tempo', () => {
  it('clamps volume and sets mute and solo explicitly', () => {
    const p = run(
      base,
      { type: 'setChannelVolume', channelId: KICK, volume: 1.7 },
      { type: 'setChannelMute', channelId: KICK, muted: true },
      { type: 'setChannelSolo', channelId: KICK, soloed: true },
    );
    expect(p.mixer[KICK]).toEqual({ volume: 1, muted: true, soloed: true });
    expect(applyAction(p, { type: 'setChannelMute', channelId: KICK, muted: true })).toBe(p);
    expect(applyAction(p, { type: 'setChannelMute', channelId: 'ch-nope', muted: true })).toBe(p);
  });

  it('switching preset clears cutoff and reverb overrides', () => {
    const p = run(
      base,
      { type: 'setSynthCutoff', channelId: SYNTH, cutoff: 900.4 },
      { type: 'setSynthReverbWet', channelId: SYNTH, wet: 2 },
    );
    expect(synthOf(p)).toMatchObject({ cutoff: 900, reverbWet: 1 });
    const switched = applyAction(p, { type: 'setSynthPreset', channelId: SYNTH, presetId: 'pad' });
    expect(synthOf(switched).presetId).toBe('pad');
    expect(synthOf(switched).cutoff).toBeUndefined();
    expect(synthOf(switched).reverbWet).toBeUndefined();
  });

  it('clamps cutoff to 200..8000 and rejects unknown presets and drum channels', () => {
    expect(synthOf(applyAction(base, { type: 'setSynthCutoff', channelId: SYNTH, cutoff: 5 })).cutoff).toBe(200);
    expect(synthOf(applyAction(base, { type: 'setSynthCutoff', channelId: SYNTH, cutoff: 99999 })).cutoff).toBe(8000);
    expect(applyAction(base, { type: 'setSynthPreset', channelId: SYNTH, presetId: 'organ' })).toBe(base);
    expect(applyAction(base, { type: 'setSynthCutoff', channelId: KICK, cutoff: 900 })).toBe(base);
  });

  it('rounds and clamps BPM to 40..240', () => {
    expect(applyAction(base, { type: 'setBpm', bpm: 91.6 }).bpm).toBe(92);
    expect(applyAction(base, { type: 'setBpm', bpm: 5 }).bpm).toBe(40);
    expect(applyAction(base, { type: 'setBpm', bpm: 999 }).bpm).toBe(240);
    expect(applyAction(base, { type: 'setBpm', bpm: 120 })).toBe(base);
  });
});
