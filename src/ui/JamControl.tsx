import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { Peer } from '../../shared/protocol';
import { inviteUrl, jamEnabled, keepAsMine, leaveJam, startJam, useJam } from '../jam';
import { peerColour } from '../jam/colours';
import { saveProjectFile } from './projectFile';
import './JamControl.css';

// Set by "Start a jam" so the invite link is copied once the new room is live.
// Joining from a link never copies anything.
let copyWhenLive = false;

function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? '?').slice(0, 2)).toUpperCase();
}

/** The button in the file actions that opens a room on the current project. */
export function JamStartButton() {
  const status = useJam(s => s.status);
  if (!jamEnabled) return null;
  return (
    <button
      type="button"
      className="btn"
      disabled={status !== 'off'}
      onClick={() => {
        copyWhenLive = true;
        startJam();
      }}
      title="Open a room on this beat and invite others to edit it with you"
    >
      Start a jam
    </button>
  );
}

function Avatar({ peer, you }: { peer: Peer; you?: boolean }) {
  const colour = peerColour(peer.colour);
  const label = you ? `${peer.name} (you)` : peer.name;
  return (
    <li
      className="jam-avatar"
      style={{ '--peer-bg': colour.bg, '--peer-fg': colour.fg } as CSSProperties}
      title={label}
    >
      <span aria-hidden="true">{initials(peer.name)}</span>
      <span className="visually-hidden">{label}</span>
    </li>
  );
}

/** The room's strip under the transport bar. Renders nothing while solo. */
export function JamStrip() {
  const status = useJam(s => s.status);
  const roomId = useJam(s => s.roomId);
  const me = useJam(s => s.me);
  const peers = useJam(s => s.peers);
  const [note, setNote] = useState('');
  const noteTimer = useRef<number | null>(null);

  function flash(message: string) {
    setNote(message);
    if (noteTimer.current !== null) window.clearTimeout(noteTimer.current);
    noteTimer.current = window.setTimeout(() => setNote(''), 2500);
  }

  useEffect(
    () => () => {
      if (noteTimer.current !== null) window.clearTimeout(noteTimer.current);
    },
    [],
  );

  // A new room: put the invite link on the clipboard as soon as it exists.
  useEffect(() => {
    if (status === 'live' && copyWhenLive && roomId) {
      copyWhenLive = false;
      navigator.clipboard?.writeText(inviteUrl(roomId)).then(
        () => flash('Invite link copied'),
        () => {
          // Clipboard blocked. "Copy invite" is right there.
        },
      );
    } else if (status !== 'connecting' && status !== 'live') {
      copyWhenLive = false;
    }
  }, [status, roomId]);

  if (!jamEnabled || status === 'off') return null;

  async function copyInvite() {
    if (!roomId) return;
    const url = inviteUrl(roomId);
    try {
      await navigator.clipboard.writeText(url);
      flash('Invite link copied');
    } catch {
      // Clipboard blocked: show the link so it can be copied by hand.
      window.prompt('Copy this invite link', url);
    }
  }

  const count = peers.length + (me ? 1 : 0);

  return (
    <section className={`jam-strip jam-strip--${status}`} role="group" aria-label="Jam room">
      <p className="jam-strip__status" role="status">
        {status === 'live' && <span className="jam-strip__dot" aria-hidden="true" />}
        <span className="jam-strip__label">
          {status === 'connecting' && 'Connecting…'}
          {status === 'live' && 'Live'}
          {status === 'reconnecting' && 'Reconnecting…'}
          {status === 'unavailable' && 'Jam rooms are unavailable right now'}
          {status === 'full' && 'That jam is full'}
          {status === 'ended' && 'This jam has ended'}
          {status === 'unshareable' && "This beat can't be shared as a jam"}
          {status === 'disconnected' && 'Jam disconnected'}
        </span>
      </p>

      {(status === 'live' || status === 'reconnecting') && me && (
        <>
          <ul className="jam-strip__people" aria-label="People in this room">
            <Avatar peer={me} you />
            {peers.map(p => (
              <Avatar key={p.id} peer={p} />
            ))}
          </ul>
          <span className="jam-strip__count">{count} in room</span>
        </>
      )}

      {status === 'live' && peers.length === 0 && (
        <span className="jam-strip__hint">
          You're the only one here. Open the invite link in a second window to see it sync.
        </span>
      )}
      {status === 'ended' && <span className="jam-strip__hint">You're on your own project.</span>}
      {status === 'unshareable' && (
        <span className="jam-strip__hint">It doesn't fit in a room. Use Save or Share link instead.</span>
      )}
      {status === 'disconnected' && (
        <span className="jam-strip__hint">This beat is now a copy on your screen. It is not saved yet.</span>
      )}

      <span className="jam-strip__note" role="status">
        {note}
      </span>

      <div className="jam-strip__actions">
        {status === 'connecting' && (
          <button type="button" className="btn jam-btn" onClick={leaveJam}>
            Cancel
          </button>
        )}
        {status === 'live' && (
          <button type="button" className="btn jam-btn" onClick={copyInvite}>
            Copy invite
          </button>
        )}
        {(status === 'live' || status === 'reconnecting') && (
          <button
            type="button"
            className="btn jam-btn"
            onClick={leaveJam}
            title="Leave and go back to your own project"
          >
            Leave
          </button>
        )}
        {(status === 'unavailable' || status === 'full' || status === 'ended' || status === 'unshareable') && (
          <button type="button" className="btn jam-btn" onClick={leaveJam}>
            Dismiss
          </button>
        )}
        {status === 'disconnected' && (
          <>
            <button
              type="button"
              className="btn jam-btn"
              onClick={saveProjectFile}
              title="Download this beat as a .beatlab file"
            >
              Save a copy
            </button>
            <button
              type="button"
              className="btn jam-btn"
              onClick={keepAsMine}
              title="Replace your own saved project with this beat"
            >
              Keep as my project
            </button>
            <button
              type="button"
              className="btn jam-btn"
              onClick={leaveJam}
              title="Discard this copy and reopen your own project"
            >
              Back to my project
            </button>
          </>
        )}
      </div>
    </section>
  );
}
