import { Room, type Out } from '../../../server/src/room';

type Handler = ((event: { data?: string; code?: number }) => void) | null;

export type FakeSocket = {
  url: string;
  readyState: number;
  onopen: Handler;
  onmessage: Handler;
  onclose: Handler;
  onerror: Handler;
  sent: string[];
  send(data: string): void;
  close(): void;
};

/**
 * A stand-in for the browser WebSocket, wired to a real Room so tests exercise
 * the true protocol. Sockets open on the next microtask, as real ones do.
 */
export function fakeJamNetwork() {
  const net = {
    room: new Room(null, []),
    /** When true, new sockets fail to connect. */
    down: false,
    sockets: [] as Array<FakeSocket & { connId: string }>,

    /** A fresh, empty server: every room is gone. */
    wipeServer() {
      net.room = new Room(null, []);
    },

    /** Cut every open connection without a clean close, as a network drop does. */
    dropAll() {
      for (const s of net.sockets) {
        if (s.readyState !== 1) continue;
        s.readyState = 3;
        route(net.room.close(s.connId));
        s.onclose?.({ code: 1006 });
      }
    },

    /** A frame from a connection that is not one of the app's sockets (another tab, a hostile client). */
    inject(connId: string, msg: unknown) {
      net.room.open(connId);
      route(net.room.message(connId, JSON.stringify(msg)).out);
    },

    get openCount() {
      return net.sockets.filter(s => s.readyState === 1).length;
    },

    WebSocketCtor: class {
      static CONNECTING = 0;
      static OPEN = 1;
      static CLOSING = 2;
      static CLOSED = 3;
      url: string;
      connId: string;
      readyState = 0;
      onopen: Handler = null;
      onmessage: Handler = null;
      onclose: Handler = null;
      onerror: Handler = null;
      sent: string[] = [];

      constructor(url: string) {
        this.url = url;
        this.connId = `conn-${net.sockets.length}`;
        net.sockets.push(this);
        queueMicrotask(() => {
          if (this.readyState !== 0) return;
          if (net.down) {
            this.readyState = 3;
            this.onerror?.({});
            this.onclose?.({ code: 1006 });
            return;
          }
          this.readyState = 1;
          net.room.open(this.connId);
          this.onopen?.({});
        });
      }

      send(data: string) {
        if (this.readyState !== 1) throw new Error('socket is not open');
        this.sent.push(data);
        route(net.room.message(this.connId, data).out);
      }

      close() {
        if (this.readyState === 3) return;
        const wasOpen = this.readyState === 1;
        this.readyState = 3;
        if (wasOpen) route(net.room.close(this.connId));
        queueMicrotask(() => this.onclose?.({ code: 1000 }));
      }
    },
  };

  function route(out: Out[]) {
    for (const o of out) {
      for (const s of net.sockets) {
        if (s.readyState !== 1) continue;
        if (o.to === 'one' && o.connId !== s.connId) continue;
        if (o.to === 'others' && o.connId === s.connId) continue;
        s.onmessage?.({ data: JSON.stringify(o.msg) });
        if (o.to === 'one' && o.close && s.readyState === 1) {
          s.readyState = 3;
          route(net.room.close(s.connId));
          s.onclose?.({ code: 4000 });
        }
      }
    }
  }

  return net;
}

export type FakeJamNetwork = ReturnType<typeof fakeJamNetwork>;

/** Let queued microtasks (socket opens, closes) run. */
export async function flush(): Promise<void> {
  for (let i = 0; i < 10; i++) await Promise.resolve();
}
