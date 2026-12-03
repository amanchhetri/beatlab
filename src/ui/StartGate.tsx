import { useEffect, useState } from 'react';
import { audio } from '../audio/engine';
import { syncEngineFromStore } from '../audio';
import { ArrowIcon, ArrowOutIcon } from './icons';
import { leaveJam, useJam } from '../jam';
import './StartGate.css';

type Status = 'idle' | 'loading' | 'failed';

const GRID_COLS = 16;
const GRID_ROWS = 8;
const TICK_MS = 163; // 1/16 at 92 BPM, the demo beat's tempo

/** The sleeve's cover art: one bar of a beat. Drums print white, the synth line black. */
const HITS: Array<{ col: number; row: number; voice: 'drum' | 'synth' }> = [
  // synth line, top rows
  { col: 0, row: 1, voice: 'synth' },
  { col: 3, row: 0, voice: 'synth' },
  { col: 6, row: 1, voice: 'synth' },
  { col: 10, row: 0, voice: 'synth' },
  { col: 13, row: 1, voice: 'synth' },
  // hats on every 8th
  ...Array.from({ length: 8 }, (_, i) => ({ col: i * 2, row: 3, voice: 'drum' as const })),
  { col: 14, row: 4, voice: 'drum' },
  // snare on 2 & 4
  { col: 4, row: 5, voice: 'drum' },
  { col: 12, row: 5, voice: 'drum' },
  // perc
  { col: 3, row: 6, voice: 'drum' },
  { col: 9, row: 6, voice: 'drum' },
  // kick
  { col: 0, row: 7, voice: 'drum' },
  { col: 6, row: 7, voice: 'drum' },
  { col: 10, row: 7, voice: 'drum' },
];

const HIT_BY_CELL = new Map(HITS.map(h => [h.row * GRID_COLS + h.col, h.voice]));

export function StartGate({ onReady }: { onReady: () => void }) {
  const [status, setStatus] = useState<Status>('idle');
  const [tick, setTick] = useState(0);
  const jamStatus = useJam(s => s.status);
  const joining = jamStatus === 'connecting' || jamStatus === 'live' || jamStatus === 'reconnecting';
  const ended = jamStatus === 'ended';

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const id = window.setInterval(() => setTick(t => (t + 1) % GRID_COLS), TICK_MS);
    return () => window.clearInterval(id);
  }, []);

  async function handleStart() {
    // A dead invite link: drop it and carry on with the visitor's own project.
    if (ended) leaveJam();
    setStatus('loading');
    try {
      await audio.start();
      syncEngineFromStore();
      onReady();
    } catch (e) {
      console.error('Audio start failed', e);
      setStatus('failed');
    }
  }

  return (
    <div className="sg">
      <header className="sg-strip caps">
        <span>BeatLab</span>
        <span>A mini web DAW</span>
        <span className="sg-strip__end">
          v1 · build {typeof __BUILD_HASH__ !== 'undefined' ? __BUILD_HASH__ : 'dev'}
        </span>
      </header>

      <main className="sg-cover">
        <h1 className="sg-title" aria-label="BeatLab">
          <span>Beat</span>
          <span>Lab</span>
        </h1>

        <div className="sg-side">
          <div className="sg-grid" aria-hidden="true">
            {Array.from({ length: GRID_COLS * GRID_ROWS }, (_, i) => {
              const voice = HIT_BY_CELL.get(i);
              const onPlayhead = i % GRID_COLS === tick;
              return (
                <div
                  key={i}
                  className={[
                    'sg-cell',
                    voice ? `sg-cell--${voice}` : '',
                    onPlayhead ? 'is-playhead' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                />
              );
            })}
          </div>

          <p className="sg-tagline" role={joining || ended ? 'status' : undefined}>
            {joining ? (
              'Joining a jam'
            ) : ended ? (
              'This jam has ended'
            ) : (
              <>
            Build a beat on a step grid, write a synth line in the piano roll, arrange the song, and export it as a
            WAV. All in the browser.
              </>
            )}
          </p>

          <button type="button" className="sg-cta" onClick={handleStart} disabled={status === 'loading'}>
            <span>
              {status === 'loading' ? 'Loading samples' : status === 'failed' ? 'Try again' : ended ? 'Continue to your own BeatLab' : 'Open the studio'}
            </span>
            <ArrowIcon size={24} />
          </button>

          {status === 'failed' ? (
            <p className="sg-note sg-note--error" role="alert">
              Audio could not start in this browser. Try again, or open BeatLab in a current Chrome, Firefox or
              Safari.
            </p>
          ) : (
            <p className="sg-note">Headphones recommended. About 1 MB of drum samples will load.</p>
          )}
        </div>
      </main>

      <footer className="sg-foot caps">
        <span>React 19 · Tone.js · Vite · TypeScript</span>
        <a
          className="sg-foot__author"
          href="https://github.com/amanchhetri/beatlab"
          target="_blank"
          rel="noreferrer noopener"
        >
          Made by Aman Chhetri
          <ArrowOutIcon size={12} />
        </a>
      </footer>
    </div>
  );
}

// Vite-injected build hash declaration; harmless if not defined.
declare const __BUILD_HASH__: string;
