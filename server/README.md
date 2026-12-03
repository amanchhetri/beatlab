# BeatLab jam server

The small real-time service behind BeatLab's jam rooms. One Cloudflare Durable
Object per room holds that room's beat, applies everyone's edits in the order
they arrive, and broadcasts them over WebSockets.

- `src/room.ts` — all the room logic (joining, ordering edits, limits, presence).
  Plain TypeScript with no Cloudflare imports; unit tests live in
  `../tests/unit/room.test.ts`.
- `src/index.ts` — the Worker (routing, origin check) and the Durable Object
  shell that feeds frames to `Room` and stores its state.
- `../shared/` — the project model, the edit reducer and the wire protocol,
  shared with the browser app.

## Run locally

```bash
npm install
npm run dev      # ws://localhost:8787
npm run smoke    # in another terminal: two sockets create, join and edit a room
```

Then start the app with the server address set:

```bash
# in the repo root
VITE_JAM_URL=ws://localhost:8787 npm run dev
```

`wrangler` is pinned to 4.86.0 because newer releases need Node 22.12 or later.
Upgrade it (and `compatibility_date` in `wrangler.jsonc`) when you move to Node 22.

## Deploy

```bash
npx wrangler login
npm run deploy
```

Note the Worker URL it prints, then:

1. In Vercel, set `VITE_JAM_URL=wss://<worker-host>` for Production and redeploy
   the site. Without that variable the app hides the jam control and runs solo.
2. Check `ALLOWED_ORIGINS` in `wrangler.jsonc` lists every origin the site is
   served from, and redeploy the Worker if you change it.
3. Verify: `node scripts/smoke.mjs wss://<worker-host> https://beatlab-eight.vercel.app`

## Endpoint

`GET /room/<id>` with a WebSocket upgrade. `<id>` is ten characters of `a-z0-9`.

| Response | When |
|---|---|
| 101 | Socket accepted |
| 400 | Malformed room id |
| 403 | `Origin` is not in `ALLOWED_ORIGINS` |
| 404 | Any other path |
| 426 | Not a WebSocket upgrade |
| 503 | Too many open sockets on this room |

The message format is documented in `../shared/protocol.ts`.

## Limits

- 8 people per room; 65,536 bytes per message; a project is at most 60,000 bytes.
- Each person may send a burst of 240 edits, refilled at 30 per second.
- A room is deleted 24 hours after the last person leaves.
- Storage is written at most about once per second per room.

## Free plan budget

Runs on the Workers Free plan (SQLite-backed Durable Objects only). Per day, as
of December 2026: 100,000 requests, 13,000 GB-s of duration, 100,000 storage row
writes, 5 GB stored. Limits reset at 00:00 UTC; past a limit, that kind of
operation fails until the reset and the app falls back to solo mode. Idle rooms
hibernate and are not billed duration.
