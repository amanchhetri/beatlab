import { DEFAULT_MIXER_SETTINGS } from './types';
import type { Channel, ChannelId, MixerSettings } from './types';

export { DEFAULT_CHANNELS, SYNTH_CHANNEL_ID, emptyPattern } from '../../shared/project';

export function defaultMixer(channels: Channel[]): Record<ChannelId, MixerSettings> {
  const mixer: Record<ChannelId, MixerSettings> = {};
  for (const ch of channels) {
    mixer[ch.id] = { ...DEFAULT_MIXER_SETTINGS };
  }
  return mixer;
}
