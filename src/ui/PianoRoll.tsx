import { useEffect, useRef } from 'react';
import { useStore } from '../store/singleton';
import { STEPS_PER_BAR } from '../store/types';
import { audio } from '../audio/engine';
import { emitHit } from '../lib/hits';
import { MIN_CUTOFF, MAX_CUTOFF, SYNTH_PRESETS, SYNTH_PRESET_IDS, type SynthPresetId } from '../audio/presets';
import { reportFocus, usePeerMarks } from '../jam';
import './PianoRoll.css';

const LOW_MIDI = 48; // C3
const HIGH_MIDI = 72; // C5 inclusive → 25 rows
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const HOME_PITCHES = [60, 72]; // with no notes yet, open on the octave the keyboard plays

function midiToLabel(midi: number): string {
  const octave = Math.floor(midi / 12) - 1;
  return `${NOTE_NAMES[midi % 12]}${octave}`;
}

function isBlackKey(midi: number): boolean {
  const class_ = midi % 12;
  return class_ === 1 || class_ === 3 || class_ === 6 || class_ === 8 || class_ === 10;
}

const PITCHES: number[] = [];
for (let p = HIGH_MIDI; p >= LOW_MIDI; p--) PITCHES.push(p);

/** The synth's piano roll. Always on screen under the channel rack. */
export function PianoRoll() {
  const peerMark = usePeerMarks();
  const selectedChannelId = useStore(s => s.selectedSynthChannelId);
  const activePatternId = useStore(s => s.activePatternId);
  const patterns = useStore(s => s.patterns);
  const channels = useStore(s => s.channels);
  const addNote = useStore(s => s.addNote);
  const removeNote = useStore(s => s.removeNote);
  const position = useStore(s => s.position);
  const isPlaying = useStore(s => s.isPlaying);
  const playbackMode = useStore(s => s.playbackMode);
  const setSynthPreset = useStore(s => s.setSynthPreset);
  const setSynthCutoff = useStore(s => s.setSynthCutoff);
  const setSynthReverbWet = useStore(s => s.setSynthReverbWet);

  const viewportRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const channel =
    channels.find(c => c.id === selectedChannelId && c.type === 'synth') ?? channels.find(c => c.type === 'synth');
  const channelId = channel?.id ?? '';
  const notes = patterns[activePatternId].notes[channelId] ?? [];

  // On wide screens the roll fills the space left under the rack. Size it to a
  // whole number of rows so the bottom edge never cuts a key in half.
  useEffect(() => {
    const viewport = viewportRef.current;
    const scroll = scrollRef.current;
    if (!viewport || !scroll) return;
    const fit = () => {
      if (getComputedStyle(scroll).position !== 'absolute') {
        scroll.style.height = '';
        scroll.style.paddingRight = '';
        return;
      }
      // The roll reaches into the page margin to make room for its scrollbar.
      // Pad whatever the scrollbar does not take (nothing, where scrollbars
      // overlay), so the cells always line up with the rack's steps.
      const reach = scroll.offsetWidth - viewport.clientWidth;
      const bar = scroll.offsetWidth - scroll.clientWidth;
      scroll.style.paddingRight = `${Math.max(0, reach - bar)}px`;
      const row = scroll.querySelector<HTMLElement>('.pr-row');
      if (!row) return;
      const gap = parseFloat(getComputedStyle(row).marginBottom) || 0;
      const pitch = row.offsetHeight + gap;
      const rows = Math.max(1, Math.floor((viewport.clientHeight + gap) / pitch));
      scroll.style.height = `${rows * pitch - gap}px`;
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, []);

  // Keep the pattern's notes in view: when the pattern changes, or notes arrive
  // from somewhere other than a click in the roll (the demo, live recording),
  // scroll to them. Notes already on screen leave the roll where it is.
  const noteCount = notes.length;
  const highest = noteCount ? Math.max(...notes.map(n => n.pitch)) : HOME_PITCHES[1];
  const lowest = noteCount ? Math.min(...notes.map(n => n.pitch)) : HOME_PITCHES[0];
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const top = el.querySelector<HTMLElement>(`[data-pitch="${highest}"]`);
    const bottom = el.querySelector<HTMLElement>(`[data-pitch="${lowest}"]`);
    if (!top || !bottom) return;
    const first = top.offsetTop;
    const last = bottom.offsetTop + bottom.offsetHeight;
    if (first >= el.scrollTop && last <= el.scrollTop + el.clientHeight) return;
    const pitch = top.offsetHeight + (parseFloat(getComputedStyle(top).marginBottom) || 0);
    const spare = Math.max(0, el.clientHeight - (last - first));
    // Centre the notes, landing on a row boundary; a taller spread starts at its top note.
    el.scrollTop = Math.max(0, first - Math.floor(spare / 2 / pitch) * pitch);
  }, [activePatternId, noteCount, highest, lowest]);

  if (!channel || channel.type !== 'synth') return null;

  const preset = SYNTH_PRESETS[channel.presetId];
  const cutoff = channel.cutoff ?? preset.filterCutoff;
  const reverbWet = channel.reverbWet ?? preset.reverbWet;
  const showPlayhead = isPlaying && playbackMode === 'pattern';

  function handleCellClick(step: number, pitch: number) {
    const existing = notes.find(n => n.step === step && n.pitch === pitch);
    if (existing) {
      removeNote(activePatternId, channelId, existing.id);
    } else {
      // Placing a note is audible straight away.
      audio.playSynth(pitch);
      emitHit(channelId);
      addNote(activePatternId, channelId, { step, pitch, length: 1, velocity: 1 });
    }
  }

  return (
    <section id="piano-roll" className="piano-roll" aria-label="Piano roll">
      <div className="piano-roll__side">
        <h2 className="piano-roll__title">Piano roll</h2>

        <label className="piano-roll__field">
          <span className="caps">Preset</span>
          <select
            className="piano-roll__select"
            value={channel.presetId}
            onChange={e => setSynthPreset(channelId, e.target.value as SynthPresetId)}
          >
            {SYNTH_PRESET_IDS.map(id => (
              <option key={id} value={id}>
                {SYNTH_PRESETS[id].label}
              </option>
            ))}
          </select>
        </label>
        <label className="piano-roll__field">
          <span className="caps">Cutoff</span>
          <input
            type="range"
            min={MIN_CUTOFF}
            max={MAX_CUTOFF}
            step={50}
            value={cutoff}
            onChange={e => setSynthCutoff(channelId, Number(e.target.value))}
            title={`${Math.round(cutoff)} Hz`}
          />
        </label>
        <label className="piano-roll__field">
          <span className="caps">Reverb</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={reverbWet}
            onChange={e => setSynthReverbWet(channelId, Number(e.target.value))}
            title={`${Math.round(reverbWet * 100)}%`}
          />
        </label>

        <p className="piano-roll__hint">Click a cell to add or remove a note.</p>
      </div>

      <div className="piano-roll__viewport" ref={viewportRef}>
      <div className="piano-roll__scroll" ref={scrollRef} onPointerLeave={() => reportFocus(null)}>
        {PITCHES.map(p => (
          <div
            key={p}
            data-pitch={p}
            className={`pr-row ${isBlackKey(p) ? 'is-black' : ''} ${p % 12 === 0 ? 'is-c' : ''}`}
          >
            <div className="pr-row__label">{midiToLabel(p)}</div>
            <div className="pr-row__cells">
              {Array.from({ length: STEPS_PER_BAR }, (_, s) => {
                const noteAtCell = notes.find(n => n.step === s && n.pitch === p);
                const onPlayhead = showPlayhead && position.step === s;
                const mark = peerMark(`roll:${activePatternId}:${p}:${s}`);
                const focusHere = () => reportFocus({ view: 'roll', patternId: activePatternId, pitch: p, step: s });
                return (
                  <button
                    key={s}
                    type="button"
                    style={mark.style}
                    onPointerEnter={focusHere}
                    onFocus={focusHere}
                    aria-label={`${midiToLabel(p)} step ${s + 1}`}
                    aria-pressed={!!noteAtCell}
                    className={[
                      'pr-cell',
                      noteAtCell ? 'has-note' : '',
                      s % 4 === 0 ? 'is-beat' : '',
                      onPlayhead ? 'is-playhead' : '',
                      mark.className,
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    onClick={() => handleCellClick(s, p)}
                    onContextMenu={e => {
                      e.preventDefault();
                      if (noteAtCell) removeNote(activePatternId, channelId, noteAtCell.id);
                    }}
                  />
                );
              })}
            </div>
          </div>
        ))}
      </div>
      </div>
    </section>
  );
}
