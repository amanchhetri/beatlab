import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { useStore } from '../store/singleton';
import { inkForPattern } from './inks';
import './PatternList.css';

export const PATTERN_DRAG_MIME = 'text/x-pattern-id';

const NAME_MAX_PX = 76;
const NAME_MIN_PX = 30;
const NAME_COLUMN_PX = 170; // text width available beside the index
const ANTON_CAP_ADVANCE = 0.5; // average advance of an Anton capital, in em

/** Largest size at which the longest word of the active name still fits its column. */
function activeNameSize(name: string): number {
  const longest = name.split(/\s+/).reduce((max, w) => Math.max(max, w.length), 1);
  const fit = Math.floor(NAME_COLUMN_PX / (longest * ANTON_CAP_ADVANCE));
  return Math.max(NAME_MIN_PX, Math.min(NAME_MAX_PX, fit));
}

export function PatternList() {
  const patternOrder = useStore(s => s.patternOrder);
  const patterns = useStore(s => s.patterns);
  const activePatternId = useStore(s => s.activePatternId);
  const setActivePattern = useStore(s => s.setActivePattern);
  const createPattern = useStore(s => s.createPattern);
  const renamePattern = useStore(s => s.renamePattern);
  const duplicatePattern = useStore(s => s.duplicatePattern);
  const deletePattern = useStore(s => s.deletePattern);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');

  // The column is flooded in the active pattern's ink. When the selection
  // changes, the new ink wipes down over the previous one.
  const ink = inkForPattern(patternOrder, activePatternId).bg;
  const [flood, setFlood] = useState({ from: ink, to: ink });
  if (flood.to !== ink) setFlood({ from: flood.to, to: ink });

  // Keep the active pattern, with its actions, inside the list's own scroll
  // area: a sideways strip on phones, a column on wider screens.
  const itemsRef = useRef<HTMLUListElement>(null);
  useEffect(() => {
    const list = itemsRef.current;
    const item = list?.querySelector<HTMLElement>('.pattern-item.is-active');
    if (!list || !item) return;
    if (list.scrollWidth > list.clientWidth) {
      list.scrollLeft = item.offsetLeft - list.offsetLeft;
    }
    const top = item.offsetTop - list.offsetTop;
    if (top < list.scrollTop) list.scrollTop = top;
    else if (top + item.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = top + item.offsetHeight - list.clientHeight;
    }
  }, [activePatternId, patternOrder.length]);

  function startRename(id: string) {
    setEditingId(id);
    setDraftName(patterns[id].name);
  }

  function commitRename(id: string) {
    if (draftName.trim()) renamePattern(id, draftName.trim());
    setEditingId(null);
  }

  return (
    <aside className="pattern-list" style={{ background: flood.from }} aria-label="Patterns">
      <div key={activePatternId} className="pattern-list__flood" aria-hidden="true" />

      <h2 className="pattern-list__header caps">Patterns</h2>

      <ul className="pattern-list__items" ref={itemsRef}>
        {patternOrder.map((id, index) => {
          const p = patterns[id];
          const isActive = id === activePatternId;
          const isEditing = editingId === id;
          return (
            <li
              key={id}
              className={`pattern-item ${isActive ? 'is-active' : ''}`}
              draggable={!isEditing}
              onDragStart={e => {
                e.dataTransfer.setData(PATTERN_DRAG_MIME, id);
                e.dataTransfer.effectAllowed = 'copy';
              }}
            >
              <span className="pattern-item__index caps">{String(index + 1).padStart(2, '0')}</span>

              {isEditing ? (
                <input
                  type="text"
                  className="pattern-item__edit"
                  aria-label="Pattern name"
                  maxLength={24}
                  autoFocus
                  value={draftName}
                  onChange={e => setDraftName(e.target.value)}
                  onFocus={e => e.target.select()}
                  onBlur={() => commitRename(id)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') commitRename(id);
                    if (e.key === 'Escape') setEditingId(null);
                  }}
                />
              ) : (
                <button
                  type="button"
                  className="pattern-item__name"
                  style={isActive ? ({ '--name-size': `${activeNameSize(p.name)}px` } as CSSProperties) : undefined}
                  aria-current={isActive ? 'true' : undefined}
                  title={isActive ? 'Double-click to rename. Drag onto a playlist lane to arrange.' : `Select ${p.name}`}
                  onClick={() => setActivePattern(id)}
                  onDoubleClick={() => startRename(id)}
                >
                  {p.name}
                </button>
              )}

              {isActive && !isEditing && (
                <div className="pattern-item__actions">
                  <button type="button" className="pattern-item__action caps" onClick={() => startRename(id)}>
                    Rename
                  </button>
                  <button
                    type="button"
                    className="pattern-item__action caps"
                    onClick={() => setActivePattern(duplicatePattern(id))}
                  >
                    Duplicate
                  </button>
                  <button
                    type="button"
                    className="pattern-item__action pattern-item__action--delete caps"
                    title={
                      patternOrder.length <= 1
                        ? 'The last pattern cannot be deleted'
                        : 'Delete this pattern and its playlist blocks'
                    }
                    disabled={patternOrder.length <= 1}
                    onClick={() => deletePattern(id)}
                  >
                    Delete
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      <button
        type="button"
        className="pattern-list__new caps"
        onClick={() => setActivePattern(createPattern())}
      >
        + New pattern
      </button>
    </aside>
  );
}
