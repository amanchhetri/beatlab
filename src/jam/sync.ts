import { applyAction, type ProjectAction } from '../../shared/actions';
import type { Project } from '../../shared/project';
import type { ClientMessage, ServerMessage } from '../../shared/protocol';

type Pending = { opId: number; action: ProjectAction };

type Options = {
  send: (message: ClientMessage) => void;
  /** Called with the project to show whenever it changes. */
  onView: (project: Project) => void;
  /** Called for edits made by someone else, after they are applied. `before` is the server's project just before the edit. */
  onRemoteAct?: (from: string, action: ProjectAction, before: Project) => void;
};

/**
 * Keeps one person's copy of a jam room's project in step with the server.
 *
 * The server is the single source of truth: it applies everyone's edits in the
 * order they arrive. Waiting for it before showing your own edit would make
 * the app feel laggy, so this holds two things:
 *
 *   confirmed — the project exactly as the server has it
 *   pending   — my own edits the server has not acknowledged yet
 *
 * and always shows `pending` replayed on top of `confirmed`. Every client
 * applies the same edits in the same order to `confirmed`, so once the pending
 * lists drain, everyone is looking at the same project.
 */
export class JamSync {
  private confirmedProject: Project | null = null;
  private viewProject: Project | null = null;
  private pending: Pending[] = [];
  private nextOpId = 1;
  private readonly opts: Options;

  constructor(opts: Options) {
    this.opts = opts;
  }

  get confirmed(): Project {
    if (!this.confirmedProject) throw new Error('JamSync used before reset()');
    return this.confirmedProject;
  }

  /** What to show: my unacknowledged edits replayed over the server's project. */
  get view(): Project {
    if (!this.viewProject) throw new Error('JamSync used before reset()');
    return this.viewProject;
  }

  get pendingCount(): number {
    return this.pending.length;
  }

  /**
   * Take a snapshot from the server (on joining, and again after a reconnect).
   * `lastOpId` is the newest of my edits the server already applied: those are
   * in the snapshot, so they leave the pending list; the rest are sent again.
   */
  reset(project: Project, lastOpId: number): void {
    this.confirmedProject = project;
    this.pending = this.pending.filter(p => p.opId > lastOpId);
    this.nextOpId = Math.max(this.nextOpId, lastOpId + 1);
    for (const p of this.pending) this.trySend(p);
    this.refresh();
  }

  /** An edit made here: show it now, and send it to be ordered by the server. */
  dispatchLocal(action: ProjectAction): void {
    const entry: Pending = { opId: this.nextOpId++, action };
    this.pending.push(entry);
    this.trySend(entry);
    this.refresh();
  }

  /** An ordered edit (anyone's, including my own coming back) or a rejection from the server. */
  receive(msg: Extract<ServerMessage, { t: 'act' | 'error' }>, myId: string): void {
    if (msg.t === 'error') {
      if (msg.opId === undefined) return;
      // The server refused this edit: take it back.
      this.pending = this.pending.filter(p => p.opId !== msg.opId);
      this.refresh();
      return;
    }

    const before = this.confirmed;
    this.confirmedProject = applyAction(before, msg.action);
    if (msg.from === myId) {
      this.pending = this.pending.filter(p => p.opId !== msg.opId);
    }
    this.refresh();
    if (msg.from !== myId) this.opts.onRemoteAct?.(msg.from, msg.action, before);
  }

  private trySend(entry: Pending): void {
    try {
      this.opts.send({ t: 'act', opId: entry.opId, action: entry.action });
    } catch {
      // Offline. The edit stays pending and is sent again by the next reset().
    }
  }

  private refresh(): void {
    const next = this.pending.reduce<Project>((project, p) => applyAction(project, p.action), this.confirmed);
    if (next === this.viewProject) return;
    this.viewProject = next;
    this.opts.onView(next);
  }
}
