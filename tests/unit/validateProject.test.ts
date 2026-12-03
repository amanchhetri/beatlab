import { describe, expect, it } from 'vitest';
import { validateProject } from '../../shared/validate';
import { applyAction, type ProjectAction } from '../../shared/actions';
import {
  DEFAULT_CHANNELS,
  DEFAULT_MIXER_SETTINGS,
  MAX_PROJECT_BYTES,
  emptyPattern,
  type Project,
} from '../../shared/project';

function fresh(): Project {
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

function built(): Project {
  const actions: ProjectAction[] = [
    { type: 'setStep', patternId: 'p1', channelId: 'ch-kick', step: 0, on: true },
    {
      type: 'addNote',
      patternId: 'p1',
      channelId: 'ch-synth',
      note: { id: 'n1', step: 3, pitch: 63, length: 2, velocity: 0.8 },
    },
    { type: 'createPattern', id: 'p2', name: 'Demo lift' },
    { type: 'addPlaylistBlock', id: 'b1', patternId: 'p2', lane: 0, startBar: 4 },
    { type: 'resizePlaylistBlock', blockId: 'b1', lengthBars: 4 },
    { type: 'setSynthPreset', channelId: 'ch-synth', presetId: 'pad' },
    { type: 'setSynthCutoff', channelId: 'ch-synth', cutoff: 1200 },
    { type: 'setChannelMute', channelId: 'ch-snare', muted: true },
    { type: 'setBpm', bpm: 92 },
  ];
  return actions.reduce<Project>((p, a) => applyAction(p, a), fresh());
}

/** A JSON round trip, the way a seed actually arrives. */
const wire = (p: unknown) => JSON.parse(JSON.stringify(p));

describe('validateProject', () => {
  it('accepts a fresh project unchanged', () => {
    expect(validateProject(wire(fresh()))).toEqual(fresh());
  });

  it('accepts a project built from real actions unchanged', () => {
    expect(validateProject(wire(built()))).toEqual(wire(built()));
  });

  it('accepts the .beatlab file shape, ignoring schemaVersion', () => {
    expect(validateProject({ schemaVersion: 1, ...wire(built()) })).toEqual(wire(built()));
  });

  it('backfills a missing mixer with defaults', () => {
    const rest = wire(fresh());
    delete rest.mixer;
    const out = validateProject(rest);
    expect(out?.mixer['ch-kick']).toEqual(DEFAULT_MIXER_SETTINGS);
    expect(Object.keys(out!.mixer)).toHaveLength(8);
  });

  it('drops unknown keys instead of copying them', () => {
    const p = wire(fresh());
    p.evil = 'x';
    p.patterns.p1.extra = 1;
    p.channels[0].extra = 1;
    const out = validateProject(p)!;
    expect(out).not.toHaveProperty('evil');
    expect(out.patterns.p1).not.toHaveProperty('extra');
    expect(out.channels[0]).not.toHaveProperty('extra');
  });

  it.each([null, 'x', 42, []])('rejects non-object %#', bad => {
    expect(validateProject(bad)).toBeNull();
  });

  it('rejects a patternOrder that names a missing pattern', () => {
    const p = wire(fresh());
    p.patternOrder = ['p1', 'ghost'];
    expect(validateProject(p)).toBeNull();
  });

  it('rejects a pattern missing from patternOrder, and duplicates in it', () => {
    const p = wire(built());
    p.patternOrder = ['p1'];
    expect(validateProject(p)).toBeNull();
    const q = wire(fresh());
    q.patternOrder = ['p1', 'p1'];
    expect(validateProject(q)).toBeNull();
  });

  it('rejects a project with no patterns', () => {
    const p = wire(fresh());
    p.patterns = {};
    p.patternOrder = [];
    expect(validateProject(p)).toBeNull();
  });

  it('rejects a 17-step row and a non-boolean step', () => {
    const p = wire(fresh());
    p.patterns.p1.drumGrid['ch-kick'].push(false);
    expect(validateProject(p)).toBeNull();
    const q = wire(fresh());
    q.patterns.p1.drumGrid['ch-kick'][0] = 1;
    expect(validateProject(q)).toBeNull();
  });

  it('rejects a pattern whose key and id disagree, and an unsafe pattern id', () => {
    const p = wire(fresh());
    p.patterns.p1.id = 'other';
    expect(validateProject(p)).toBeNull();
    const q = JSON.parse(JSON.stringify(fresh()).replaceAll('p1', '__proto__'));
    expect(validateProject(q)).toBeNull();
  });

  it('rejects an out-of-range note and duplicate note ids', () => {
    const p = wire(built());
    p.patterns.p1.notes['ch-synth'][0].pitch = 300;
    expect(validateProject(p)).toBeNull();
    const q = wire(built());
    q.patterns.p1.notes['ch-synth'].push({ ...q.patterns.p1.notes['ch-synth'][0] });
    expect(validateProject(q)).toBeNull();
  });

  it('rejects a block pointing at a missing pattern or out of range', () => {
    const p = wire(built());
    p.playlist[0].patternId = 'ghost';
    expect(validateProject(p)).toBeNull();
    const q = wire(built());
    q.playlist[0].lane = 7;
    expect(validateProject(q)).toBeNull();
  });

  it('rejects BPM 500', () => {
    expect(validateProject({ ...wire(fresh()), bpm: 500 })).toBeNull();
  });

  it('rejects an extra ninth channel and a renamed drum sample', () => {
    const p = wire(fresh());
    p.channels.push({ id: 'ch-extra', type: 'drum', name: 'Extra', sampleId: 'kick' });
    expect(validateProject(p)).toBeNull();
    const q = wire(fresh());
    q.channels[0].sampleId = 'gong';
    expect(validateProject(q)).toBeNull();
  });

  it('rejects an unknown synth preset and an out-of-range cutoff', () => {
    const p = wire(fresh());
    p.channels[7].presetId = 'organ';
    expect(validateProject(p)).toBeNull();
    const q = wire(fresh());
    q.channels[7].cutoff = 99999;
    expect(validateProject(q)).toBeNull();
  });

  it('rejects a mixer value out of range', () => {
    const p = wire(fresh());
    p.mixer['ch-kick'].volume = 3;
    expect(validateProject(p)).toBeNull();
  });

  it(`rejects a project larger than ${MAX_PROJECT_BYTES} bytes`, () => {
    let p = fresh();
    // 32 patterns x 256 notes is well past the cap while every field stays in range.
    for (let i = 2; i <= 32; i++) p = applyAction(p, { type: 'createPattern', id: `p${i}`, name: `P${i}` });
    for (const pid of p.patternOrder) {
      for (let n = 0; n < 256; n++) {
        p = applyAction(p, {
          type: 'addNote',
          patternId: pid,
          channelId: 'ch-synth',
          note: { id: `${pid}-n${n}`, step: n % 16, pitch: 30 + (n % 90), length: 1, velocity: 1 },
        });
      }
    }
    expect(JSON.stringify(p).length).toBeGreaterThan(MAX_PROJECT_BYTES);
    expect(validateProject(wire(p))).toBeNull();
  });
});
