// The project data model lives in shared/ so the jam room server can use it too.
export {
  STEPS_PER_BAR,
  TOTAL_PLAYLIST_BARS,
  PLAYLIST_LANES,
  MIN_BPM,
  MAX_BPM,
  DEFAULT_MIXER_SETTINGS,
} from '../../shared/project';
export type {
  ChannelId,
  PatternId,
  NoteId,
  BlockId,
  DrumChannel,
  SynthChannel,
  MixerSettings,
  Channel,
  Note,
  Pattern,
  PlaylistBlock,
  Project,
} from '../../shared/project';

export type PlaybackMode = 'pattern' | 'playlist';
export type RecState = 'idle' | 'armed';

export type TransportPosition = {
  bar: number;
  step: number;
};
