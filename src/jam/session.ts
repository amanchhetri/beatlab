import { cleanPatternName, type ProjectAction } from '../../shared/actions';
import { validateProject } from '../../shared/validate';
import type { Project } from '../../shared/project';
import { ROOM_ID_RE, type ClientMessage, type Focus, type ServerMessage } from '../../shared/protocol';
import { loadSavedProject, saveProjectNow, setPersistenceSuspended } from '../store/persistence';
import { replaceProject, useStore } from '../store/singleton';
import { getProject, routeActions, setProject } from '../store/useStore';
import { JamConnection, type ConnStatus } from './connection';
import { JAM_OFF, inRoom, useJam } from './jamStore';
import { JamSync } from './sync';

// Ties the pieces together for one browser tab: the socket (JamConnection), the
// reconciliation (JamSync), the project store, autosave, and the address bar.

type Deps = {
  /** The jam server's base address (ws:// or wss://). Empty or undefined turns jam rooms off. */
  url: string | undefined;
  WebSocketCtor?: typeof WebSocket;
  /** Called for each edit someone else made, after it is applied. `before` is the project just before it. */
  onRemoteAct?: (peerId: string, action: ProjectAction, before: Project) => void;
};

const ROOM_ID_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789';

export function newRoomId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  // 252 is the largest multiple of 36 below 256; reject above it so every character is equally likely.
  let id = '';
  for (let i = 0; id.length < 10; i = (i + 1) % bytes.length) {
    if (i === 0 && id.length > 0) crypto.getRandomValues(bytes);
    if (bytes[i] < 252) id += ROOM_ID_CHARS[bytes[i] % 36];
  }
  return id;
}

export function roomIdFromUrl(): string | null {
  const room = new URLSearchParams(window.location.search).get('room');
  return room && ROOM_ID_RE.test(room) ? room : null;
}

export function inviteUrl(roomId: string): string {
  return `${window.location.origin}${window.location.pathname}?room=${roomId}`;
}

function setRoomInUrl(roomId: string | null): void {
  try {
    const url = roomId ? `${window.location.pathname}?room=${roomId}` : window.location.pathname;
    window.history.replaceState({}, '', url);
  } catch {
    // Not fatal: the room still works without the address bar reflecting it.
  }
}

function newClientId(): string {
  // Made per page load and kept in memory only. sessionStorage would be copied
  // by "Duplicate tab", and two tabs sharing an id would keep replacing each other.
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return `tab-${Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * The project as a room will accept it, or null if it cannot be shared.
 * Pattern names saved before names were limited are trimmed to fit.
 */
function shareable(project: Project): Project | null {
  const patterns: Project['patterns'] = {};
  for (const [id, pattern] of Object.entries(project.patterns)) {
    patterns[id] = { ...pattern, name: cleanPatternName(pattern.name) ?? 'Pattern' };
  }
  return validateProject({ ...project, patterns });
}

export function createJamSession(deps: Deps) {
  const enabled = !!deps.url;
  const clientId = newClientId();

  let connection: JamConnection | null = null;
  let sync: JamSync | null = null;
  /** How this session began; reconnections always rejoin. */
  let mode: 'create' | 'join' = 'join';
  /** True once the room has answered with a welcome at least once. */
  let welcomed = false;

  function teardown(): void {
    connection?.close();
    connection = null;
    sync = null;
    welcomed = false;
    routeActions(useStore, null);
  }

  function connect(roomId: string): void {
    const base = (deps.url ?? '').replace(/\/+$/, '');
    connection = new JamConnection({
      url: `${base}/room/${roomId}`,
      WebSocketCtor: deps.WebSocketCtor,
      hello: (): Extract<ClientMessage, { t: 'hello' }> => {
        if (mode === 'create' && !welcomed && sync) {
          // Seed with the project as it was when the jam started. Edits made
          // since then are pending and follow as ordinary actions.
          return { t: 'hello', clientId, mode: 'create', seed: sync.confirmed };
        }
        return { t: 'hello', clientId, mode: 'join' };
      },
      onMessage,
      onStatus,
      onGiveUp,
    });
  }

  function newSync(): JamSync {
    return new JamSync({
      send: message => connection?.send(message),
      onView: project => setProject(useStore, project),
      onRemoteAct: (from, action, before) => deps.onRemoteAct?.(from, action, before),
    });
  }

  function onStatus(status: ConnStatus): void {
    if (status === 'reconnecting' && useJam.getState().status === 'live') {
      useJam.setState({ status: 'reconnecting' });
    }
  }

  function onMessage(msg: ServerMessage): void {
    switch (msg.t) {
      case 'welcome': {
        if (!welcomed) {
          welcomed = true;
          // From here the store holds the room's project. Stop autosave first
          // (this also writes any last unsaved edit to the visitor's own project).
          setPersistenceSuspended(true);
          sync ??= newSync();
          routeActions(useStore, action => sync?.dispatchLocal(action));
          setRoomInUrl(useJam.getState().roomId);
        }
        sync?.reset(msg.project, msg.lastOpId);
        useJam.setState({ status: 'live', me: msg.you, peers: msg.peers, focus: {} });
        return;
      }
      case 'act':
        if (sync && useJam.getState().me) sync.receive(msg, useJam.getState().me!.id);
        return;
      case 'peer-join': {
        const peers = useJam.getState().peers.filter(p => p.id !== msg.peer.id);
        useJam.setState({ peers: [...peers, msg.peer] });
        return;
      }
      case 'peer-leave': {
        const focus = { ...useJam.getState().focus };
        delete focus[msg.id];
        useJam.setState({ peers: useJam.getState().peers.filter(p => p.id !== msg.id), focus });
        return;
      }
      case 'presence':
        if (useJam.getState().peers.some(p => p.id === msg.id)) {
          useJam.setState({ focus: { ...useJam.getState().focus, [msg.id]: msg.focus } });
        }
        return;
      case 'error':
        onError(msg);
        return;
    }
  }

  function onError(msg: Extract<ServerMessage, { t: 'error' }>): void {
    if (msg.opId !== undefined) {
      if (sync && useJam.getState().me) sync.receive(msg, useJam.getState().me!.id);
      return;
    }
    if (msg.code === 'room-not-found') {
      if (welcomed) lost();
      else notJoined('ended');
    } else if (msg.code === 'room-full') {
      if (welcomed) lost();
      else notJoined('full');
    } else if (msg.code === 'replaced') {
      lost();
    } else if (!welcomed && (msg.code === 'bad-message' || msg.code === 'too-large')) {
      // The room refused the hello itself. Asking again would get the same answer.
      notJoined(mode === 'create' ? 'unshareable' : 'unavailable');
    }
    // bad-message / too-large / rate-limited without an opId concern a frame
    // that changed nothing (presence, say); there is nothing to undo.
  }

  function onGiveUp(): void {
    if (welcomed) lost();
    else notJoined('unavailable');
  }

  /** Never got into the room. The store still holds the visitor's own project and autosave never stopped. */
  function notJoined(status: 'ended' | 'full' | 'unavailable' | 'unshareable'): void {
    // Edits made while a new jam was still connecting were shown through the
    // pending list; they are already in the store, so they simply stay.
    teardown();
    setRoomInUrl(null);
    useJam.setState({ ...JAM_OFF, status });
  }

  /** Was in the room and lost it for good. Keep the beat on screen as a local, unsaved copy. */
  function lost(): void {
    teardown();
    useJam.setState({ status: 'disconnected', peers: [], focus: {}, flashes: {} });
  }

  return {
    enabled,

    /** Call once at startup: joins the room named in the address bar, if any. */
    boot(): void {
      if (!enabled || useJam.getState().status !== 'off') return;
      const roomId = roomIdFromUrl();
      if (!roomId) return;
      mode = 'join';
      useJam.setState({ ...JAM_OFF, status: 'connecting', roomId });
      connect(roomId);
    },

    /** Start a new room seeded with the current project. */
    start(): void {
      const status = useJam.getState().status;
      if (!enabled || status === 'connecting' || inRoom(status)) return;
      // The room only accepts a project that passes the shared validator. Check
      // here first, so a beat it would refuse is reported at once and by name.
      const seed = shareable(getProject(useStore));
      if (!seed) {
        useJam.setState({ ...JAM_OFF, status: 'unshareable' });
        return;
      }
      const roomId = newRoomId();
      mode = 'create';
      useJam.setState({ ...JAM_OFF, status: 'connecting', roomId });
      // Route edits through the sync straight away, so one made in the moment
      // before the room answers is queued for the room instead of overwritten.
      sync = newSync();
      sync.reset(seed, 0);
      routeActions(useStore, action => sync?.dispatchLocal(action));
      connect(roomId);
    },

    /**
     * Leave the room and go back to the visitor's own saved project. Also
     * "Back to my project" after a disconnect, and dismissing an
     * ended/full/unavailable notice (where there is nothing to restore).
     */
    leave(): void {
      const wasInRoom = welcomed || inRoom(useJam.getState().status);
      teardown();
      if (wasInRoom) {
        const { project, bpm } = loadSavedProject();
        replaceProject({ ...project, bpm });
        setPersistenceSuspended(false);
      }
      setRoomInUrl(null);
      useJam.setState({ ...JAM_OFF });
    },

    /** After a disconnect: make the copy on screen the visitor's own project. */
    keepAsMine(): void {
      teardown();
      saveProjectNow(useStore);
      setPersistenceSuspended(false);
      setRoomInUrl(null);
      useJam.setState({ ...JAM_OFF });
    },

    /** Tell the others which cell this person is on. Dropped unless live. */
    sendFocus(focus: Focus): void {
      if (useJam.getState().status !== 'live') return;
      connection?.send({ t: 'presence', focus });
    },
  };
}

export type JamSession = ReturnType<typeof createJamSession>;
