import type { SynthOptions } from 'tone';
import type { RecursivePartial } from 'tone/build/esm/core/util/Interface';

import { SYNTH_PRESET_IDS as SHARED_PRESET_IDS, type SynthPresetId } from '../../shared/project';

export type { SynthPresetId };
export { MIN_CUTOFF, MAX_CUTOFF } from '../../shared/project';

export type SynthPreset = {
  id: SynthPresetId;
  label: string;
  synthOptions: RecursivePartial<SynthOptions>;
  filterCutoff: number;
  reverbDecay: number;
  reverbWet: number;
};

export const SYNTH_PRESETS = {
  default: {
    id: 'default',
    label: 'Saw',
    synthOptions: {
      oscillator: { type: 'sawtooth' },
      envelope: { attack: 0.005, decay: 0.1, sustain: 0.7, release: 0.3 },
    },
    filterCutoff: 1500,
    reverbDecay: 1.2,
    reverbWet: 0.15,
  },
  bass: {
    id: 'bass',
    label: 'Bass',
    synthOptions: {
      oscillator: { type: 'square' },
      envelope: { attack: 0.01, decay: 0.15, sustain: 0.8, release: 0.2 },
    },
    filterCutoff: 600,
    reverbDecay: 0.8,
    reverbWet: 0.05,
  },
  lead: {
    id: 'lead',
    label: 'Lead',
    synthOptions: {
      oscillator: { type: 'sawtooth' },
      envelope: { attack: 0.005, decay: 0.05, sustain: 0.6, release: 0.15 },
    },
    filterCutoff: 3500,
    reverbDecay: 1.5,
    reverbWet: 0.25,
  },
  pad: {
    id: 'pad',
    label: 'Pad',
    synthOptions: {
      oscillator: { type: 'triangle' },
      envelope: { attack: 0.5, decay: 0.3, sustain: 0.85, release: 1.2 },
    },
    filterCutoff: 1200,
    reverbDecay: 2.5,
    reverbWet: 0.5,
  },
  pluck: {
    id: 'pluck',
    label: 'Pluck',
    synthOptions: {
      oscillator: { type: 'triangle' },
      envelope: { attack: 0.001, decay: 0.18, sustain: 0.0, release: 0.18 },
    },
    filterCutoff: 2500,
    reverbDecay: 1.0,
    reverbWet: 0.2,
  },
} satisfies Record<SynthPresetId, SynthPreset> as Record<SynthPresetId, SynthPreset>;

export const SYNTH_PRESET_IDS: SynthPresetId[] = [...SHARED_PRESET_IDS];
