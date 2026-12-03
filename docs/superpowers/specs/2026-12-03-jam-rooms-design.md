# BeatLab Jam Rooms — Design

Date: 2026-12-03
Status: awaiting approval

## Intent

Let two or more people edit the same BeatLab project at the same time, each seeing the
others' edits and where they are working, live.

Why: BeatLab is a portfolio piece. Its maker's resume claims WebSockets and real-time work,
and nothing public backs that up. Jam rooms turn the strongest existing piece into a
demonstration of a real-time protocol and server that Aman designed and wrote. The audience
is a recruiter or developer who spends a few minutes with it, plus a short screen recording
on the portfolio.

## Goals

- "Start a jam" produces an invite link. Anyone opening the link joins the same project.
- Every project edit made by one person appears for everyone else in well under a second.
- Each person can see who else is in the room and which cell, note or block they are on.
- A solo visitor can demonstrate it to themselves by opening the link in a second window,
  and the UI tells them so.
- Simultaneous edits never leave two people looking at different projects.
- The server code is something Aman can walk through in an interview: a small, readable
  protocol, not a library integration.

## Non-goals

- Synchronised playback. Each person presses play locally and hears the current project.
- Accounts, login, named rooms, a room list, or a public lobby.
- Chat or voice. The only free text that travels between people is pattern names, which
  are capped (see Design).
- Undo/redo, version history, or conflict UI.
- Permanent rooms. A room is a temporary shared session.
- New phone features. Rooms work in the existing phone layout as far as it goes; presence
  markers on phones are optional.

## Anti-goals

- The solo experience must not regress, slow down, or depend on the server. If the server
  is unreachable or over quota, solo BeatLab works exactly as today and the jam control
  explains that rooms are unavailable.
- Joining a room must never overwrite or lose the visitor's own saved project.
- No recurring cost. The service must run inside Cloudflare's free plan.
- The `.beatlab` file format and `?p=` share links stay compatible (schemaVersion 1).

## Constraints

- Client: Vite 8, React 19, TypeScript, Zustand 4, Tone.js; static deploy on Vercel.
  Vercel cannot hold WebSocket connections, so the room server lives elsewhere.
- Server: Cloudflare Workers + Durable Objects on the Workers Free plan. Checked against
  Cloudflare's pricing docs on 2026-12-03:
  - Durable Objects are available on Free, SQLite storage backend only.
  - 100,000 requests/day; 13,000 GB-s duration/day; 5M rows read/day; 100,000 rows
    written/day; 5 GB stored. Limits reset 00:00 UTC; over a limit, operations of that
    type fail with an error.
  - A WebSocket connection costs one request. Incoming messages are counted 20:1 for
    billing; the docs do not say whether that ratio applies to the Free daily quota, so
    the design assumes it does not (1 message = 1 request) and budgets for that.
  - Idle objects using WebSocket Hibernation are not billed duration.
- The working tree currently holds a large uncommitted redesign (24 files). It must be
  committed by Aman before implementation starts; jam rooms build on top of it.
- Existing unit tests (`tests/unit`) and the Playwright smoke test must keep passing.

## Approaches

1. **Own room server, action relay (chosen).** Each client sends its edit as a named
   action to a server that holds the room's project, applies actions in arrival order and
   broadcasts them. Late joiners receive a snapshot. Fits the code, because every edit is
   already a named store action; proves protocol and server design. Trade-off: concurrent
   edits to the same value resolve as "last one to reach the server wins", which is fine
   for a step grid.
2. **Yjs shared document.** Conflict handling comes from the library, but the store's
   plain objects and arrays would have to be remodelled as Yjs types, touching the tested
   store heavily, and it proves integration rather than design.
3. **Supabase Realtime broadcast.** No server code, but no single source of truth, so
   ordering and late join are fragile, and free Supabase projects pause after a week idle.

Aman picked approach 1, hosted on Cloudflare Durable Objects (one object per room), over a
Node `ws` server on Render/Fly, because the free Cloudflare tier has no sleeping instance
for a visitor to wait on.

## Design

### What is shared

Shared (the "project"): `channels`, `patterns`, `patternOrder`, `playlist`, `mixer`, `bpm`.
This is exactly the existing `ProjectPayload`.

Local to each person: `isPlaying`, `position`, `playbackMode`, `recordArm`,
`activePatternId`, piano-roll open state, theme. If a remote edit deletes the pattern a
person has active, their `activePatternId` falls back to the first pattern, as
`deletePattern` does today.

### One reducer, used by client and server

The project mutations currently written inline in `src/store/useStore.ts` move into a pure
function shared by both sides:

    applyAction(project: Project, action: ProjectAction): Project

- `ProjectAction` is a discriminated union, one member per existing project action
  (`toggleStep` becomes `setStep` with an explicit boolean, so repeating it is harmless).
- Actions that create things carry their new ids in the action (`addNote`, `createPattern`,
  `duplicatePattern`, `addPlaylistBlock`, and the replacement pattern when the last pattern
  is deleted). The reducer never generates ids or reads the clock.
- `captureLiveHit` is resolved on the sender into a concrete `setStep` or `addNote` using
  the sender's local playhead, then sent as that.
- Mute and solo are explicit set actions (a boolean), like `setStep`.
- Pattern names sync, because renaming is an existing project edit and rooms are
  invite-only. The reducer trims them and caps them at 24 characters; the rename input
  gets the same cap.
- An invalid or stale action (unknown pattern, out-of-range step, bad type) returns the
  project unchanged. The reducer is the validation layer for untrusted input; it clamps
  the same bounds the store clamps today (BPM 40–240, 16 steps, 4 lanes, 32 bars, volume
  0–1, cutoff range).
- The Zustand store keeps its current action method names and signatures, so UI components
  do not change; each method builds an action and dispatches it.

Solo mode: dispatch applies the action to the store directly. Behaviour is identical to
today.

### Keeping everyone identical

In a room the client holds three things: `confirmed` (the project as the server has it),
`pending` (its own actions not yet acknowledged), and what the UI shows, which is always
`pending` replayed on top of `confirmed`.

- Local edit: append to `pending`, send to the server, update the UI immediately.
- Server message carrying an action (anyone's): apply it to `confirmed`; if it is this
  client's own, drop it from `pending`; recompute the UI state.

Because every client applies the same actions in the same server order to `confirmed`,
everyone converges, while local edits still feel instant.

### Protocol

JSON text frames over one WebSocket per client. Client op ids are unique per client.

Client to server:
- `hello { clientId, mode: 'create' | 'join', seed?: ProjectPayload }` — first message.
  `clientId` is generated once per browser tab and survives reconnects. `create` carries
  `seed`, which is used only if the room has no project yet (if it already has one, the
  sender simply joins it). `join` never seeds: if the room has no project, the server
  answers `error room-not-found`.
- `act { opId, action }`
- `presence { focus }` — where this person is; see Presence.

Server to client:
- `welcome { you: {id, name, colour}, peers: [...], project, seq }`
- `act { seq, from, opId, action }` — sent to everyone including the sender (the sender's
  copy is its acknowledgement).
- `peer-join { peer }`, `peer-leave { id }`, `presence { id, focus }`
- `error { code, message, opId? }` — `room-not-found`, `room-full`, `bad-message`,
  `too-large`, `rate-limited`. When an error rejects a specific action it carries that
  action's `opId`, and the client removes it from `pending` (rolling the edit back).

Reconnect: on drop, the client retries with backoff, sends `hello` again, replaces
`confirmed` with the fresh snapshot, and re-sends its `pending` actions. The server
remembers the last few op ids per `clientId` so a re-sent action is not applied twice.
Reconnects use `mode: 'join'`.

### Server

One Durable Object per room id, using the WebSocket Hibernation API.

- Holds the room project; persists it to the object's SQLite storage so it survives
  hibernation. Writes are coalesced (at most about one per second) to stay far inside the
  100,000 rows-written/day limit.
- Assigns each connection an id, a display name (a generated two-word name such as
  "Violet Fox") and one of the room's colours; stores these as the socket attachment.
- Limits: 8 people per room; 64 KB per message; a per-connection action rate limit;
  projects above a size cap are rejected. Over-limit messages get an `error` and are
  dropped. The rate limit's burst allowance must cover `loadDemoBeat`, which fires about
  110 actions at once.
- The `hello` seed does not pass through the reducer, so it has its own validator: same
  shape and bounds as a `.beatlab` file, plus the size cap. An invalid seed is rejected.
- Expiry: when the last person leaves, an alarm deletes the room's storage after 24 hours.
- The Worker in front routes `GET /room/:id` (WebSocket upgrade) to the object, checks the
  `Origin` header against an allow-list (production site and localhost), and rejects room
  ids that are not well formed.
- Room logic (apply, dedupe, limits, peer bookkeeping) lives in a plain class with no
  Cloudflare imports so it can be unit-tested; the Durable Object is a thin shell.

### Presence

Presence is the cell a person is on, not a pixel cursor: `focus` is one of
`{ view: 'rack', patternId, channelId, step }`, `{ view: 'roll', patternId, pitch, step }`,
`{ view: 'playlist', lane, bar }` or `null`. It is sent only when the focused cell changes,
capped at about 10 per second, and never stored. Cell-level presence reads better on a
grid than a floating cursor and keeps message volume low for the free-tier request budget.

Other people's focus is drawn as an outline in their colour on that cell, shown only when
the viewer is looking at the same pattern. A remote edit briefly flashes the changed cell
in the editor's colour.

### What a visitor sees

Transport bar, next to the existing share buttons:

    [ Save ] [ Load ] [ Share link ] [ Start a jam ] [ Export WAV ]

After starting, the control becomes the room strip:

    ● Live   (V)(T)  2 in room   [ Copy invite ]   [ Leave ]

- Starting a jam creates a random room id, puts `?room=<id>` in the address bar, seeds the
  room with the visitor's current project, and copies the invite link.
- While alone in a room, a hint reads: "You're the only one here. Open the invite link in
  a second window to see it sync."
- Opening an invite link goes through the normal start gate (audio needs a click), which
  says "Joining a jam" in place of the usual line, then lands in the room's project.
- Connection states are visible in the strip: connecting, live, reconnecting, unavailable.
- Leave returns to solo mode and restores the visitor's own project.

### Dead links and rooms that die

- Opening an invite link for a room that does not exist (expired, mistyped) shows, at the
  start gate, "This jam has ended" with one action: continue to your own BeatLab. No room
  is created, and `?room=` is removed from the address bar.
- If a room is lost mid-session (reconnect gives up, the room expired, or the daily quota
  ran out), the strip changes to "Jam disconnected". The project stays on screen as an
  unsaved local copy and remains editable; edits apply locally as in solo mode. Autosave
  stays suspended. The strip offers three actions: Save a copy (`.beatlab`), Keep as my
  project (replaces the visitor's saved project, the only path that does), and Back to my
  project (discards the copy).

### Solo project safety

While in a room, localStorage autosave is suspended for both the project key and the
separate `beatlab:bpm` key, so the room's project
never overwrites the visitor's own. On leave (or on loading the app without `?room=`), the
visitor's saved project is what loads. Save `.beatlab`, Share link and Export WAV keep
working in a room and act on the room's current project, which is how someone keeps a
copy. Load `.beatlab` is disabled while in a room.

`?room=` takes priority over `?p=` if both are present.

### Repo layout and deployment

- `shared/` — `Project` type, `ProjectAction`, `applyAction`, protocol message types.
  Imported by both the client and the Worker.
- `server/` — the Worker, the Durable Object shell, the room class, `wrangler` config.
- `src/jam/` — connection, confirmed/pending sync, presence, room UI.
- Client reads the server address from `VITE_JAM_URL`. If it is unset, the jam control is
  hidden and the app is purely solo.
- Deploying the Worker needs Aman's Cloudflare account (`wrangler login`, `wrangler
  deploy`) and setting `VITE_JAM_URL` on Vercel. Those two steps are his.

### Testing

- Unit: `applyAction` for every action, including invalid input; the existing store tests
  keep passing against the refactored store.
- Unit: client sync — convergence when two simulated clients interleave conflicting
  actions; reconnect with pending actions; duplicate op ids ignored.
- Unit: room class — seeding, room-full, size and rate limits, peer join/leave.
- End to end: Playwright with two browser contexts against a local `wrangler dev` server:
  one starts a jam, the other joins by link, an edit by each appears for the other.

## Calls made by the designer (not decided by Aman)

- Playback is local; BPM is shared because it is project data.
- Rooms are temporary and expire 24 hours after the last person leaves.
- Names are generated, not typed; 8 people per room.
- Presence is cell-level, not pixel cursors.
- The project's own autosave is suspended in a room, and Load is disabled there.
- `toggleStep`, mute and solo become explicit set actions on the wire.
- A dead invite link shows "This jam has ended" instead of silently creating a room.
- Pattern names sync, capped at 24 characters.
- A room lost mid-session leaves an editable local copy with Save a copy / Keep as my
  project / Back to my project.

## Left to the builder

- Exact visual treatment of the room strip, avatars, focus outlines and edit flash, within
  `DESIGN.md`.
- Name and colour lists; exact rate-limit and size-cap numbers; backoff timings.
- Room id format (random, unguessable, URL-safe).
- How the Worker test setup is wired (plain Vitest for the room class is sufficient).
- Whether presence markers appear in the phone layout.
