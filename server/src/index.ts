import { DurableObject } from 'cloudflare:workers';
import { MAX_PEERS, ROOM_ID_RE, ROOM_TTL_MS, type ServerMessage } from '../../shared/protocol';
import { Room, type Conn, type Out, type RoomState } from './room';

// The thin Cloudflare layer around Room. One Durable Object per jam room.
// It accepts sockets with the Hibernation API (so an idle room costs nothing),
// hands every frame to Room, delivers what Room returns, and keeps the room's
// state in the object's storage so it survives the object being put to sleep.

export interface Env {
  JAM_ROOM: DurableObjectNamespace<JamRoom>;
  /** Comma-separated origins allowed to open a room socket. */
  ALLOWED_ORIGINS: string;
}

/** Stored on each socket; `conn` appears once that socket has said hello. */
type Attachment = { connId: string; conn?: Conn };

type Stored = {
  state: RoomState;
  /** When the last person left, or null while someone is here. */
  emptiedAt: number | null;
};

const STORAGE_KEY = 'room';
/** Storage is written at most this often per room, to stay inside the free plan's write budget. */
const SAVE_INTERVAL_MS = 1000;
/** Sockets that connect but never say hello still occupy a slot up to this many. */
const MAX_SOCKETS = MAX_PEERS * 2;

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const match = /^\/room\/([^/]+)$/.exec(url.pathname);
    if (!match) return new Response('Not found', { status: 404 });
    if (!ROOM_ID_RE.test(match[1])) return new Response('Bad room id', { status: 400 });
    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('Expected a WebSocket upgrade', { status: 426 });
    }
    const allowed = env.ALLOWED_ORIGINS.split(',').map(o => o.trim());
    const origin = request.headers.get('Origin');
    if (!origin || !allowed.includes(origin)) return new Response('Origin not allowed', { status: 403 });

    const stub = env.JAM_ROOM.get(env.JAM_ROOM.idFromName(match[1]));
    return stub.fetch(request);
  },
} satisfies ExportedHandler<Env>;

export class JamRoom extends DurableObject<Env> {
  private room: Room = new Room(null, []);
  private emptiedAt: number | null = null;
  private lastSavedAt = 0;
  /** True when `emptiedAt` changed and has not been written yet. */
  private metaDirty = false;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Runs on first use and again every time the object wakes from hibernation:
    // rebuild the room from storage plus the sockets that stayed connected.
    ctx.blockConcurrencyWhile(async () => {
      const stored = await ctx.storage.get<Stored>(STORAGE_KEY);
      const attachments = ctx.getWebSockets().map(ws => readAttachment(ws));
      const joined = attachments.flatMap(a => (a?.conn ? [a.conn] : []));
      this.room = new Room(stored?.state ?? null, joined);
      for (const a of attachments) if (a && !a.conn) this.room.open(a.connId);
      this.emptiedAt = stored?.emptiedAt ?? null;
    });
  }

  async fetch(): Promise<Response> {
    if (this.ctx.getWebSockets().length >= MAX_SOCKETS) return new Response('Room busy', { status: 503 });
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    const connId = crypto.randomUUID();
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ connId } satisfies Attachment);
    this.room.open(connId);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: ArrayBuffer | string): Promise<void> {
    const attachment = readAttachment(ws);
    if (!attachment || typeof message !== 'string') {
      ws.close(1003, 'Text frames only');
      return;
    }
    const { out, attach } = this.room.message(attachment.connId, message);
    if (attach) {
      ws.serializeAttachment({ connId: attachment.connId, conn: attach } satisfies Attachment);
      if (this.emptiedAt !== null) {
        this.emptiedAt = null;
        this.metaDirty = true;
      }
    }
    this.deliver(out);
    await this.save(false);
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    await this.left(ws);
    try {
      // Echo the close when the code is one a server may send; otherwise close plainly.
      if (code >= 1000 && code <= 4999 && ![1004, 1005, 1006, 1015].includes(code)) ws.close(code, reason);
      else ws.close();
    } catch {
      // Already closed.
    }
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.left(ws);
  }

  /** One alarm serves two jobs: a delayed save, and deleting a room that stayed empty for a day. */
  async alarm(): Promise<void> {
    await this.save(true);
    if (this.room.peerCount > 0 || this.emptiedAt === null) return;
    const expiresAt = this.emptiedAt + ROOM_TTL_MS;
    if (Date.now() >= expiresAt) {
      await this.ctx.storage.deleteAll();
      await this.ctx.storage.deleteAlarm();
      this.room = new Room(null, []);
      this.emptiedAt = null;
      this.metaDirty = false;
    } else {
      await this.ctx.storage.setAlarm(expiresAt);
    }
  }

  private async left(ws: WebSocket): Promise<void> {
    const attachment = readAttachment(ws);
    if (!attachment) return;
    this.deliver(this.room.close(attachment.connId), ws);
    if (this.room.peerCount === 0 && this.room.state().project) {
      // Last person out: write now (nothing else will wake us to do it) and start the expiry clock.
      this.emptiedAt = Date.now();
      this.metaDirty = true;
      await this.save(true);
      await this.ctx.storage.setAlarm(this.emptiedAt + ROOM_TTL_MS);
    }
  }

  /** Send each output to the sockets it is addressed to. `skip` is a socket that is already gone. */
  private deliver(out: Out[], skip?: WebSocket): void {
    if (out.length === 0) return;
    const sockets = this.ctx
      .getWebSockets()
      .filter(ws => ws !== skip)
      .map(ws => ({ ws, attachment: readAttachment(ws) }));

    for (const item of out) {
      const frame = JSON.stringify(item.msg satisfies ServerMessage);
      for (const { ws, attachment } of sockets) {
        if (!attachment) continue;
        if (item.to === 'one') {
          if (attachment.connId !== item.connId) continue;
        } else {
          // Broadcasts go only to people who have joined.
          if (!attachment.conn) continue;
          if (item.to === 'others' && attachment.connId === item.connId) continue;
        }
        try {
          ws.send(frame);
          if (item.to === 'one' && item.close) {
            // Forget who this socket was, so it gets no further broadcasts while it closes.
            ws.serializeAttachment({ connId: attachment.connId } satisfies Attachment);
            attachment.conn = undefined;
            ws.close(4000, item.msg.t === 'error' ? item.msg.code : 'closed');
          }
        } catch {
          // The socket died between frames; its close handler will tidy up.
        }
      }
    }
  }

  /**
   * Write the room to storage if it changed. Unless `now` is set, writes are
   * spaced SAVE_INTERVAL_MS apart: an edit that arrives too soon after the last
   * write sets an alarm to write it shortly instead.
   */
  private async save(now: boolean): Promise<void> {
    if (!this.room.dirty && !this.metaDirty) return;
    const state = this.room.state();
    if (!state.project) return; // a room nobody managed to create leaves nothing behind
    const t = Date.now();
    if (now || t - this.lastSavedAt >= SAVE_INTERVAL_MS) {
      await this.ctx.storage.put<Stored>(STORAGE_KEY, { state, emptiedAt: this.emptiedAt });
      this.room.markSaved();
      this.metaDirty = false;
      this.lastSavedAt = t;
      return;
    }
    const due = this.lastSavedAt + SAVE_INTERVAL_MS;
    const existing = await this.ctx.storage.getAlarm();
    if (existing === null || existing > due) await this.ctx.storage.setAlarm(due);
  }
}

function readAttachment(ws: WebSocket): Attachment | null {
  try {
    const value = ws.deserializeAttachment() as Attachment | null;
    return value && typeof value.connId === 'string' ? value : null;
  } catch {
    return null;
  }
}
