import { useState } from 'react';
import { useStore } from '../store/singleton';
import { MIN_BPM, MAX_BPM } from '../store/types';
import { ShareMenu } from './ShareMenu';
import { PlayIcon, StopIcon, ThemeIcon } from './icons';
import { applyTheme, currentTheme } from './theme';
import './Transport.css';

export function Transport() {
  const isPlaying = useStore(s => s.isPlaying);
  const bpm = useStore(s => s.bpm);
  const playbackMode = useStore(s => s.playbackMode);
  const recordArm = useStore(s => s.recordArm);
  const position = useStore(s => s.position);

  const play = useStore(s => s.play);
  const stop = useStore(s => s.stop);
  const setBpm = useStore(s => s.setBpm);
  const setPlaybackMode = useStore(s => s.setPlaybackMode);
  const toggleRecordArm = useStore(s => s.toggleRecordArm);

  const [theme, setTheme] = useState(currentTheme);
  const otherTheme = theme === 'dark' ? 'light' : 'dark';
  function switchTheme() {
    applyTheme(otherTheme);
    setTheme(otherTheme);
  }

  return (
    <header className="transport-bar">
      {/* Two groups that only matter on phones, where the first one stays pinned. */}
      <div className="transport-main">
      <div className="transport-brand">BeatLab</div>

      <div className="transport-group">
        <button
          type="button"
          className={`transport-play ${isPlaying ? 'is-playing' : ''}`}
          aria-label={isPlaying ? 'Stop' : 'Play'}
          title={isPlaying ? 'Stop (Space)' : 'Play (Space)'}
          onClick={isPlaying ? stop : play}
        >
          {isPlaying ? <StopIcon /> : <PlayIcon />}
        </button>
        <button
          type="button"
          className={`btn transport-rec ${recordArm ? 'is-armed' : ''}`}
          aria-label={recordArm ? 'Disarm record' : 'Arm record'}
          aria-pressed={recordArm}
          title="Arm record (Shift). While playing, the keys you hit are written into the pattern."
          onClick={toggleRecordArm}
        >
          <span className="transport-rec__dot" aria-hidden="true" />
          {recordArm ? 'Armed' : 'Rec'}
        </button>
      </div>

      <label className="transport-field">
        <span className="caps">BPM</span>
        <input
          type="number"
          className="transport-bpm num"
          min={MIN_BPM}
          max={MAX_BPM}
          value={bpm}
          onChange={e => setBpm(Number(e.target.value))}
        />
      </label>
      </div>

      <div className="transport-tools">
      <div className="transport-mode" role="group" aria-label="Playback mode">
        <button
          type="button"
          className={`mode-btn ${playbackMode === 'pattern' ? 'is-active' : ''}`}
          aria-pressed={playbackMode === 'pattern'}
          title="Loop the selected pattern"
          onClick={() => setPlaybackMode('pattern')}
        >
          Pattern
        </button>
        <button
          type="button"
          className={`mode-btn ${playbackMode === 'playlist' ? 'is-active' : ''}`}
          aria-pressed={playbackMode === 'playlist'}
          title="Play the arrangement in the playlist"
          onClick={() => setPlaybackMode('playlist')}
        >
          Playlist
        </button>
      </div>

      <div className="transport-field transport-readout" aria-label="Position">
        <span className="caps">Bar · Step</span>
        <span className="transport-readout__val num">
          {String(position.bar + 1).padStart(2, '0')}
          <span aria-hidden="true"> · </span>
          {String(position.step + 1).padStart(2, '0')}
        </span>
      </div>

      <button
        type="button"
        className="transport-theme"
        aria-label={`Switch to ${otherTheme} theme`}
        title={`Switch to ${otherTheme} theme`}
        onClick={switchTheme}
      >
        <ThemeIcon />
      </button>

      <div className="transport-share">
        <ShareMenu />
      </div>
      </div>
    </header>
  );
}
