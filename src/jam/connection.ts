import type { ClientMessage, ServerMessage } from '../../shared/protocol';

export type ConnStatus = 'connecting' | 'live' | 'reconnecting' | 'closed';

type Options = {
  url: string;
  /** Built fresh for every (re)connection: the first message sent on a new socket. */
  hello: () => Extract<ClientMessage, { t: 'hello' }>;
  onMessage: (message: ServerMessage) => void;
  onStatus: (status: ConnStatus) => void;
  /** Every retry failed. The connection is closed and will not try again. */
  onGiveUp: () => void;
  WebSocketCtor?: typeof WebSocket;
};

/** Waits between reconnection attempts. After the last one fails, give up. */
const BACKOFF_MS = [1000, 2000, 4000, 8000, 15000];
const OPEN = 1;

/**
 * One person's socket to a jam room: opens it, says hello, and reconnects with
 * backoff when it drops. It knows nothing about projects; it just carries
 * protocol messages and reports whether the line is up.
 */
export class JamConnection {
  private ws: WebSocket | null = null;
  private failures = 0;
  private stopped = false;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly opts: Options;

  constructor(opts: Options) {
    this.opts = opts;
    this.opts.onStatus('connecting');
    this.open();
  }

  /** Sent only while the socket is open; otherwise dropped. Never throws. */
  send(message: ClientMessage): void {
    if (this.stopped || !this.ws || this.ws.readyState !== OPEN) return;
    try {
      this.ws.send(JSON.stringify(message));
    } catch {
      // The socket closed under us; the close handler will reconnect.
    }
  }

  /** Close on purpose. No reconnect, no further callbacks. */
  close(): void {
    if (this.stopped) return;
    this.stopped = true;
    if (this.retryTimer !== null) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null;
      try {
        ws.close();
      } catch {
        // Already closed.
      }
    }
    this.opts.onStatus('closed');
  }

  private open(): void {
    const Ctor = this.opts.WebSocketCtor ?? WebSocket;
    let ws: WebSocket;
    try {
      ws = new Ctor(this.opts.url);
    } catch {
      this.dropped();
      return;
    }
    this.ws = ws;

    ws.onopen = () => {
      if (ws !== this.ws) return;
      this.send(this.opts.hello());
    };

    ws.onmessage = event => {
      if (ws !== this.ws || this.stopped) return;
      let message: ServerMessage;
      try {
        message = JSON.parse(String(event.data)) as ServerMessage;
      } catch {
        return;
      }
      if (!message || typeof message !== 'object' || typeof message.t !== 'string') return;
      if (message.t === 'welcome') {
        this.failures = 0;
        this.opts.onStatus('live');
      }
      this.opts.onMessage(message);
    };

    ws.onclose = () => {
      if (ws !== this.ws) return;
      this.ws = null;
      this.dropped();
    };
    // An error is always followed by a close, which is where reconnection happens.
    ws.onerror = () => {};
  }

  private dropped(): void {
    if (this.stopped) return;
    if (this.failures >= BACKOFF_MS.length) {
      this.stopped = true;
      this.opts.onStatus('closed');
      this.opts.onGiveUp();
      return;
    }
    const wait = BACKOFF_MS[this.failures];
    this.failures += 1;
    this.opts.onStatus('reconnecting');
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (!this.stopped) this.open();
    }, wait);
  }
}
