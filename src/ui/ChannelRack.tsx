import { useEffect, useState } from 'react';
import { useStore } from '../store/singleton';
import { STEPS_PER_BAR } from '../store/types';
import { audio } from '../audio/engine';
import { emitHit, onHit } from '../lib/hits';
import { loadDemoBeat } from '../lib/demo';
import { GENRE_PRESETS, loadGenrePreset } from '../lib/genrePresets';
import { CloseIcon } from './icons';
import { reportFocus, usePeerMarks } from '../jam';
import './ChannelRack.css';

/** Computer-keyboard key that triggers each drum (see src/input/keyboard.ts). */
const DRUM_KEY: Record<string, string> = {
  kick: 'Z',
  snare: 'X',
  'hat-closed': 'C',
  'hat-open': 'V',
  clap: 'B',
  perc: 'N',
  crash: 'M',
};

export function ChannelRack() {
  const peerMark = usePeerMarks();
  const channels = useStore(s => s.channels);
  const mixer = useStore(s => s.mixer);
  const activePatternId = useStore(s => s.activePatternId);
  const patterns = useStore(s => s.patterns);
  const toggleStep = useStore(s => s.toggleStep);
  const clearChannel = useStore(s => s.clearChannel);
  const openPianoRoll = useStore(s => s.openPianoRoll);
  const position = useStore(s => s.position);
  const isPlaying = useStore(s => s.isPlaying);
  const playbackMode = useStore(s => s.playbackMode);
  const setChannelVolume = useStore(s => s.setChannelVolume);
  const toggleChannelMute = useStore(s => s.toggleChannelMute);
  const toggleChannelSolo = useStore(s => s.toggleChannelSolo);

  // Hits played by hand (keyboard or click), counted per channel so each one
  // restarts that row's flash.
  const [handHits, setHandHits] = useState<Record<string, number>>({});
  useEffect(
    () => onHit(channelId => setHandHits(h => ({ ...h, [channelId]: (h[channelId] ?? 0) + 1 }))),
    []
  );

  const pattern = patterns[activePatternId];
  const showPlayhead = isPlaying && playbackMode === 'pattern';

  const isEmpty =
    Object.values(pattern.drumGrid).every(steps => steps.every(on => !on)) &&
    Object.values(pattern.notes).every(notes => notes.length === 0);

  function showPianoRoll(channelId: string) {
    openPianoRoll(channelId);
    document.getElementById('piano-roll')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  return (
    <section className="channel-rack" aria-label="Channel rack">
      <div className="channel-rack__header">
        <h1 className="channel-rack__pattern">{pattern.name}</h1>
        <p className="channel-rack__facts caps">16 steps · 4/4</p>
        {/* Always shows its title: picking a genre is an action, not a setting that sticks. */}
        <select
          className="piano-roll__select channel-rack__presets"
          aria-label="Genre preset"
          title="Fill this pattern with a starting beat. Replaces its steps and notes, and sets the tempo."
          value=""
          onChange={e => loadGenrePreset(e.target.value)}
        >
          <option value="" disabled>
            Genre presets
          </option>
          {GENRE_PRESETS.map(p => (
            <option key={p.id} value={p.id}>
              {p.name} · {p.bpm}
            </option>
          ))}
        </select>
        {isEmpty ? (
          <p className="channel-rack__empty">
            <span>This pattern is empty. Click a step to place a hit, or</span>
            <button type="button" className="btn btn--ink" onClick={loadDemoBeat}>
              Load a demo beat
            </button>
          </p>
        ) : (
          <p className="channel-rack__keys">
            <kbd>Space</kbd> play <kbd>Z</kbd>–<kbd>M</kbd> drums <kbd>A</kbd>–<kbd>L</kbd> synth{' '}
            <kbd>Shift</kbd> record
          </p>
        )}
      </div>

      <div className="channel-rack__grid" onPointerLeave={() => reportFocus(null)}>
        <div className="rack-head" aria-hidden="true">
          <div className="rack-row__steps">
            {Array.from({ length: STEPS_PER_BAR }, (_, i) => (
              <div
                key={i}
                className={`step-label ${i % 4 === 0 ? 'is-beat' : ''} ${showPlayhead && position.step === i ? 'is-playhead' : ''}`}
              >
                {i + 1}
              </div>
            ))}
          </div>
        </div>

        {channels.map(ch => {
          const settings = mixer[ch.id];
          const volume = settings?.volume ?? 1;
          const muted = !!settings?.muted;
          const soloed = !!settings?.soloed;
          const isSynth = ch.type === 'synth';

          const litAt = (i: number) =>
            ch.type === 'drum'
              ? !!pattern.drumGrid[ch.id]?.[i]
              : (pattern.notes[ch.id] ?? []).some(n => n.step === i);

          const struckBySequence = showPlayhead && !muted && litAt(position.step);
          const handHitCount = handHits[ch.id] ?? 0;

          return (
            <div
              key={ch.id}
              className={[
                'rack-row',
                `rack-row--${ch.type}`,
                muted ? 'is-muted' : '',
                soloed ? 'is-soloed' : '',
              ]
                .filter(Boolean)
                .join(' ')}
            >
              <button
                type="button"
                className="rack-row__label"
                title={isSynth ? 'Show the piano roll' : `Play ${ch.name}`}
                onClick={() => {
                  if (ch.type === 'drum') {
                    audio.playDrum(ch.sampleId);
                    emitHit(ch.id);
                  } else {
                    showPianoRoll(ch.id);
                  }
                }}
              >
                {handHitCount > 0 && <span key={`hand-${handHitCount}`} className="rack-row__flash" />}
                {struckBySequence && <span key={`seq-${position.step}`} className="rack-row__flash" />}
                <span className="rack-row__name">{ch.name}</span>
                <kbd className="rack-row__key">{ch.type === 'drum' ? DRUM_KEY[ch.sampleId] : 'A–L'}</kbd>
              </button>

              <button
                type="button"
                className={`rack-row__mix-btn rack-row__mix-btn--mute ${muted ? 'is-active' : ''}`}
                title={muted ? 'Unmute' : 'Mute'}
                aria-label={`${muted ? 'Unmute' : 'Mute'} ${ch.name}`}
                aria-pressed={muted}
                onClick={() => toggleChannelMute(ch.id)}
              >
                M
              </button>
              <button
                type="button"
                className={`rack-row__mix-btn rack-row__mix-btn--solo ${soloed ? 'is-active' : ''}`}
                title={soloed ? 'Unsolo' : 'Solo'}
                aria-label={`${soloed ? 'Unsolo' : 'Solo'} ${ch.name}`}
                aria-pressed={soloed}
                onClick={() => toggleChannelSolo(ch.id)}
              >
                S
              </button>
              <input
                type="range"
                className="rack-row__vol"
                min={0}
                max={1}
                step={0.01}
                value={volume}
                onChange={e => setChannelVolume(ch.id, Number(e.target.value))}
                aria-label={`${ch.name} volume`}
                title={`Volume ${Math.round(volume * 100)}%`}
              />

              {/* Destructive: hidden until the row is hovered or focused, and coloured apart from the mixer. */}
              <button
                type="button"
                className="rack-row__clear"
                title={isSynth ? 'Remove all synth notes from this pattern' : 'Clear all steps in this row'}
                aria-label={`Clear ${ch.name}`}
                onClick={() => clearChannel(activePatternId, ch.id)}
              >
                <CloseIcon size={12} />
              </button>
              <div className="rack-row__steps">
                {Array.from({ length: STEPS_PER_BAR }, (_, i) => {
                  const lit = litAt(i);
                  const onPlayhead = showPlayhead && position.step === i;
                  const mark = peerMark(`rack:${activePatternId}:${ch.id}:${i}`);
                  const focusHere = () =>
                    reportFocus({ view: 'rack', patternId: activePatternId, channelId: ch.id, step: i });
                  return (
                    <button
                      key={i}
                      type="button"
                      style={mark.style}
                      onPointerEnter={focusHere}
                      onFocus={focusHere}
                      aria-label={`${ch.name} step ${i + 1}`}
                      aria-pressed={lit}
                      title={isSynth ? 'Edit notes in the piano roll' : undefined}
                      className={[
                        'step-cell',
                        lit ? 'is-lit' : '',
                        i % 4 === 0 ? 'is-beat' : '',
                        onPlayhead ? 'is-playhead' : '',
                        isSynth ? 'is-synth' : '',
                        mark.className,
                      ]
                        .filter(Boolean)
                        .join(' ')}
                      onClick={() => {
                        if (ch.type === 'drum') {
                          // Placing a hit is audible straight away.
                          if (!lit) {
                            audio.playDrum(ch.sampleId);
                            emitHit(ch.id);
                          }
                          toggleStep(activePatternId, ch.id, i);
                        } else {
                          showPianoRoll(ch.id);
                        }
                      }}
                    />
                  );
                })}
              </div>

            </div>
          );
        })}
      </div>
    </section>
  );
}
