import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import { useStore } from '../store/singleton';
import { PLAYLIST_LANES, TOTAL_PLAYLIST_BARS } from '../store/types';
import type { PlaylistBlock } from '../store/types';
import { PATTERN_DRAG_MIME } from './PatternList';
import { inkForPattern } from './inks';
import { reportFocus, usePeerMarks } from '../jam';
import './Playlist.css';

const BLOCK_DRAG_MIME = 'text/x-block-id';
const BLOCK_OFFSET_MIME = 'text/x-block-offset';

const pct = (bars: number) => `${(bars / TOTAL_PLAYLIST_BARS) * 100}%`;

/** First bar at which a block of this pattern can be appended without a drag. */
function nextFreeSlot(playlist: PlaylistBlock[]): { lane: number; bar: number } | null {
  for (let lane = 0; lane < PLAYLIST_LANES; lane++) {
    const end = playlist
      .filter(b => b.lane === lane)
      .reduce((max, b) => Math.max(max, b.startBar + b.lengthBars), 0);
    if (end < TOTAL_PLAYLIST_BARS) return { lane, bar: end };
  }
  return null;
}

export function Playlist() {
  const peerMark = usePeerMarks();
  const playlist = useStore(s => s.playlist);
  const patterns = useStore(s => s.patterns);
  const patternOrder = useStore(s => s.patternOrder);
  const activePatternId = useStore(s => s.activePatternId);
  const addPlaylistBlock = useStore(s => s.addPlaylistBlock);
  const deletePlaylistBlock = useStore(s => s.deletePlaylistBlock);
  const movePlaylistBlock = useStore(s => s.movePlaylistBlock);
  const resizePlaylistBlock = useStore(s => s.resizePlaylistBlock);
  const position = useStore(s => s.position);
  const isPlaying = useStore(s => s.isPlaying);
  const playbackMode = useStore(s => s.playbackMode);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = playlist.find(b => b.id === selectedId) ?? null;
  const activePattern = patterns[activePatternId];
  const freeSlot = nextFreeSlot(playlist);

  function barFromPointer(e: React.DragEvent, offsetPx = 0): number {
    const rect = e.currentTarget.getBoundingClientRect();
    const barWidth = rect.width / TOTAL_PLAYLIST_BARS;
    const bar = Math.round((e.clientX - rect.left - offsetPx) / barWidth);
    return Math.max(0, Math.min(TOTAL_PLAYLIST_BARS - 1, bar));
  }

  function handleDrop(e: React.DragEvent, lane: number) {
    e.preventDefault();

    const movingId = e.dataTransfer.getData(BLOCK_DRAG_MIME);
    if (movingId) {
      const offsetPx = parseFloat(e.dataTransfer.getData(BLOCK_OFFSET_MIME) || '0');
      movePlaylistBlock(movingId, lane, barFromPointer(e, offsetPx));
      setSelectedId(movingId);
      return;
    }

    const patternId = e.dataTransfer.getData(PATTERN_DRAG_MIME);
    if (!patternId || !patterns[patternId]) return;
    setSelectedId(addPlaylistBlock(patternId, lane, barFromPointer(e)));
  }

  // Backspace / Delete to remove the selected block
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (!selectedId) return;
      const target = e.target as HTMLElement;
      if (target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.isContentEditable) {
        return;
      }
      if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault();
        deletePlaylistBlock(selectedId);
        setSelectedId(null);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedId, deletePlaylistBlock]);

  const playheadBars =
    isPlaying && playbackMode === 'playlist' ? position.bar + position.step / 16 : null;

  return (
    <section className="playlist" aria-label="Playlist">
      <div className="playlist__header">
        <h2 className="playlist__title">Playlist</h2>

        {selected ? (
          <div className="playlist__selection" role="group" aria-label="Selected block">
            <span className="playlist__selection-name caps">
              {patterns[selected.patternId]?.name ?? 'Block'} · {selected.lengthBars}{' '}
              {selected.lengthBars === 1 ? 'bar' : 'bars'}
            </span>
            <button
              type="button"
              className="btn playlist__tool"
              onClick={() => resizePlaylistBlock(selected.id, selected.lengthBars - 1)}
              disabled={selected.lengthBars <= 1}
            >
              Shorter
            </button>
            <button
              type="button"
              className="btn playlist__tool"
              onClick={() => resizePlaylistBlock(selected.id, selected.lengthBars + 1)}
            >
              Longer
            </button>
            <button
              type="button"
              className="btn playlist__tool playlist__tool--delete"
              title="Delete block (Backspace)"
              onClick={() => {
                deletePlaylistBlock(selected.id);
                setSelectedId(null);
              }}
            >
              Delete block
            </button>
          </div>
        ) : (
          <p className="playlist__hint">
            {playlist.length === 0
              ? 'Nothing arranged yet. Drag a pattern onto a lane, then switch to Playlist mode to hear the song.'
              : 'Drag patterns onto lanes. Drag a block to move it, click it to resize or delete.'}
          </p>
        )}

        <button
          type="button"
          className="btn playlist__add"
          disabled={!freeSlot}
          title={freeSlot ? `Place it on lane ${freeSlot.lane + 1} at bar ${freeSlot.bar + 1}` : 'Every lane is full'}
          onClick={() => {
            if (freeSlot) addPlaylistBlock(activePatternId, freeSlot.lane, freeSlot.bar);
          }}
        >
          + Add {activePattern.name}
        </button>
      </div>

      <div className="playlist__body">
        <div className="playlist__lane-labels caps" aria-hidden="true">
          {Array.from({ length: PLAYLIST_LANES }, (_, lane) => (
            <span key={lane}>Lane {lane + 1}</span>
          ))}
        </div>

        <div className="playlist__scroll">
          <div className="playlist__track">
            <div className="playlist__ruler" aria-hidden="true">
              {Array.from({ length: TOTAL_PLAYLIST_BARS / 4 }, (_, i) => (
                <span key={i} className="playlist__tick" style={{ left: pct(i * 4) }}>
                  {i * 4 + 1}
                </span>
              ))}
            </div>

            <div className="playlist__lanes" onPointerLeave={() => reportFocus(null)}>
              {Array.from({ length: PLAYLIST_LANES }, (_, lane) => (
                <div
                  key={lane}
                  className="playlist__lane"
                  onDragOver={e => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = e.dataTransfer.types.includes(BLOCK_DRAG_MIME) ? 'move' : 'copy';
                  }}
                  onDrop={e => handleDrop(e, lane)}
                  onClick={() => setSelectedId(null)}
                  onPointerMove={e => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    if (rect.width <= 0) return;
                    const bar = Math.floor(((e.clientX - rect.left) / rect.width) * TOTAL_PLAYLIST_BARS);
                    reportFocus({ view: 'playlist', lane, bar: Math.max(0, Math.min(TOTAL_PLAYLIST_BARS - 1, bar)) });
                  }}
                >
                  {Array.from({ length: TOTAL_PLAYLIST_BARS }, (_, bar) => {
                    const mark = peerMark(`playlist:${lane}:${bar}`);
                    if (!mark.className) return null;
                    return (
                      <div
                        key={`peer-${bar}`}
                        className={`playlist__peer ${mark.className}`}
                        style={{ ...mark.style, left: pct(bar), width: pct(1) }}
                        aria-hidden="true"
                      />
                    );
                  })}
                  {playlist
                    .filter(b => b.lane === lane)
                    .map(b => {
                      const isSelected = b.id === selectedId;
                      const ink = inkForPattern(patternOrder, b.patternId);
                      const name = patterns[b.patternId]?.name ?? '?';
                      const number = String(patternOrder.indexOf(b.patternId) + 1).padStart(2, '0');
                      return (
                        <button
                          key={b.id}
                          type="button"
                          className={`playlist__block ${isSelected ? 'is-selected' : ''}`}
                          style={
                            {
                              left: pct(b.startBar),
                              width: `calc(${pct(b.lengthBars)} - 2px)`,
                              '--block': ink.bg,
                              '--block-fg': ink.fg,
                            } as CSSProperties
                          }
                          aria-pressed={isSelected}
                          aria-label={`${name}, lane ${lane + 1}, bar ${b.startBar + 1}, ${b.lengthBars} bars`}
                          draggable
                          onDragStart={e => {
                            const rect = e.currentTarget.getBoundingClientRect();
                            e.dataTransfer.setData(BLOCK_DRAG_MIME, b.id);
                            e.dataTransfer.setData(BLOCK_OFFSET_MIME, String(e.clientX - rect.left));
                            e.dataTransfer.effectAllowed = 'move';
                            setSelectedId(b.id);
                          }}
                          onClick={e => {
                            e.stopPropagation();
                            setSelectedId(isSelected ? null : b.id);
                          }}
                          onContextMenu={e => {
                            e.preventDefault();
                            deletePlaylistBlock(b.id);
                            if (selectedId === b.id) setSelectedId(null);
                          }}
                        >
                          <span className="playlist__block-label">
                            <span className="playlist__block-number">{number}</span>
                            <span className="playlist__block-name">{name}</span>
                          </span>
                        </button>
                      );
                    })}
                </div>
              ))}
              {playheadBars !== null && (
                <div className="playlist__playhead" style={{ left: pct(playheadBars) }} />
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
