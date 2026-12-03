import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_BPM, MIN_BPM, STEPS_PER_BAR, SYNTH_CHANNEL_ID, SYNTH_PRESET_IDS, DEFAULT_CHANNELS } from '../../shared/project';

const KICK = 'ch-kick';

async function loadApp() {
  vi.resetModules();
  localStorage.clear();
  const { useStore } = await import('../../src/store/singleton');
  const presets = await import('../../src/lib/genrePresets');
  return { useStore, ...presets };
}

describe('genre presets: the data', () => {
  it('offers ten genres with unique ids and names', async () => {
    const { GENRE_PRESETS } = await loadApp();
    expect(GENRE_PRESETS).toHaveLength(10);
    expect(new Set(GENRE_PRESETS.map(p => p.id)).size).toBe(10);
    expect(new Set(GENRE_PRESETS.map(p => p.name)).size).toBe(10);
  });

  it('every preset is playable on this instrument: known channels, steps in the bar, notes in the piano roll', async () => {
    const { GENRE_PRESETS } = await loadApp();
    const drumIds = DEFAULT_CHANNELS.filter(c => c.type === 'drum').map(c => c.id);
    for (const p of GENRE_PRESETS) {
      expect(p.name.length, p.id).toBeLessThanOrEqual(24);
      expect(p.bpm, p.id).toBeGreaterThanOrEqual(MIN_BPM);
      expect(p.bpm, p.id).toBeLessThanOrEqual(MAX_BPM);
      expect(SYNTH_PRESET_IDS, p.id).toContain(p.synth);
      expect(p.steps[KICK]?.length, `${p.id} has a kick`).toBeGreaterThan(0);
      for (const [channelId, steps] of Object.entries(p.steps)) {
        expect(drumIds, `${p.id} ${channelId}`).toContain(channelId);
        expect(new Set(steps).size, `${p.id} ${channelId} repeats a step`).toBe(steps.length);
        for (const s of steps) expect(Number.isInteger(s) && s >= 0 && s < STEPS_PER_BAR, `${p.id} ${channelId} ${s}`).toBe(true);
      }
      expect(p.notes.length, `${p.id} has a synth line`).toBeGreaterThan(0);
      const cells = new Set<string>();
      for (const n of p.notes) {
        expect(n.pitch >= 48 && n.pitch <= 72, `${p.id} pitch ${n.pitch}`).toBe(true);
        expect(n.step >= 0 && n.step < STEPS_PER_BAR, `${p.id} step ${n.step}`).toBe(true);
        expect(n.step + (n.length ?? 1), `${p.id} note runs past the bar`).toBeLessThanOrEqual(STEPS_PER_BAR);
        cells.add(`${n.step}:${n.pitch}`);
      }
      expect(cells.size, `${p.id} has two notes in one cell`).toBe(p.notes.length);
    }
  });
});

describe('genre presets: loading one', () => {
  let app: Awaited<ReturnType<typeof loadApp>>;
  beforeEach(async () => {
    app = await loadApp();
  });
  const state = () => app.useStore.getState();
  const active = () => state().patterns[state().activePatternId];
  const lit = (channelId: string) =>
    active().drumGrid[channelId].flatMap((on, i) => (on ? [i] : []));

  it('fills the active pattern exactly, and sets tempo and synth sound', () => {
    for (const preset of app.GENRE_PRESETS) {
      app.loadGenrePreset(preset.id);
      for (const ch of DEFAULT_CHANNELS.filter(c => c.type === 'drum')) {
        expect(lit(ch.id), `${preset.id} ${ch.id}`).toEqual([...(preset.steps[ch.id] ?? [])].sort((a, b) => a - b));
      }
      const notes = active().notes[SYNTH_CHANNEL_ID].map(n => `${n.step}:${n.pitch}:${n.length}`).sort();
      expect(notes, preset.id).toEqual(preset.notes.map(n => `${n.step}:${n.pitch}:${n.length ?? 1}`).sort());
      expect(state().bpm, preset.id).toBe(preset.bpm);
      const synth = state().channels.find(c => c.id === SYNTH_CHANNEL_ID);
      expect(synth && synth.type === 'synth' && synth.presetId, preset.id).toBe(preset.synth);
    }
  });

  it('replaces what was in the pattern rather than adding to it', () => {
    state().toggleStep(state().activePatternId, 'ch-crash', 9);
    state().addNote(state().activePatternId, SYNTH_CHANNEL_ID, { step: 1, pitch: 71, length: 1, velocity: 1 });
    const house = app.GENRE_PRESETS.find(p => p.id === 'house')!;
    app.loadGenrePreset('house');
    expect(lit('ch-crash')).toEqual(house.steps['ch-crash'] ?? []);
    expect(active().notes[SYNTH_CHANNEL_ID].some(n => n.step === 1 && n.pitch === 71)).toBe(false);
  });

  it('touches only the active pattern, and leaves the playlist alone', () => {
    const first = state().activePatternId;
    state().toggleStep(first, KICK, 5);
    state().addPlaylistBlock(first, 0, 0);
    const second = state().createPattern('Second');
    state().setActivePattern(second);
    const before = JSON.stringify(state().patterns[first]);
    app.loadGenrePreset('techno');
    expect(JSON.stringify(state().patterns[first])).toBe(before);
    expect(state().playlist).toHaveLength(1);
    expect(state().patternOrder).toHaveLength(2);
  });

  it('names a pattern still called "Pattern N" (or after another preset) after the genre, but keeps a name I chose', () => {
    app.loadGenrePreset('house');
    expect(active().name).toBe('House');
    app.loadGenrePreset('trap');
    expect(active().name).toBe('Trap');
    state().renamePattern(state().activePatternId, 'My chorus');
    app.loadGenrePreset('techno');
    expect(active().name).toBe('My chorus');
  });

  it('goes through the shared edit path, so a jam room receives it', () => {
    const sent: string[] = [];
    return import('../../src/store/useStore').then(({ routeActions }) => {
      routeActions(app.useStore, action => sent.push((action as { type: string }).type));
      app.loadGenrePreset('lofi');
      routeActions(app.useStore, null);
      expect(sent).toContain('setStep');
      expect(sent).toContain('addNote');
      expect(sent).toContain('setBpm');
      expect(sent).toContain('setSynthPreset');
      expect(sent.length).toBeLessThan(120); // well inside the room's burst allowance of 240
    });
  });

  it('an unknown preset id does nothing', () => {
    const before = JSON.stringify(active());
    app.loadGenrePreset('polka');
    expect(JSON.stringify(active())).toBe(before);
  });
});
