// End-to-end check of a running jam server (local `wrangler dev` or the deployed Worker).
// usage: node scripts/smoke.mjs [baseUrl] [origin]
import WebSocket from 'ws';

const base = process.argv[2] ?? 'ws://localhost:8787';
const origin = process.argv[3] ?? 'http://localhost:5173';
const httpBase = base.replace(/^ws/, 'http');

const DRUMS = ['kick', 'snare', 'hat-closed', 'hat-open', 'clap', 'perc', 'crash'];
const NAMES = { kick: 'Kick', snare: 'Snare', 'hat-closed': 'Hat Closed', 'hat-open': 'Hat Open', clap: 'Clap', perc: 'Perc', crash: 'Crash' };

function freshProject() {
  const channels = [
    ...DRUMS.map(s => ({ id: `ch-${s}`, type: 'drum', name: NAMES[s], sampleId: s })),
    { id: 'ch-synth', type: 'synth', name: 'Synth', presetId: 'default' },
  ];
  const drumGrid = Object.fromEntries(DRUMS.map(s => [`ch-${s}`, new Array(16).fill(false)]));
  const mixer = Object.fromEntries(channels.map(c => [c.id, { volume: 0.85, muted: false, soloed: false }]));
  return {
    channels,
    patterns: { p1: { id: 'p1', name: 'Pattern 1', drumGrid, notes: { 'ch-synth': [] } } },
    patternOrder: ['p1'],
    playlist: [],
    mixer,
    bpm: 120,
  };
}

const randomRoom = () => Array.from({ length: 10 }, () => 'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(Math.random() * 36)]).join('');

/** A socket whose messages can be awaited one at a time. */
function connect(roomId) {
  const ws = new WebSocket(`${base}/room/${roomId}`, { headers: { Origin: origin } });
  const queue = [];
  const waiters = [];
  ws.on('message', data => {
    const msg = JSON.parse(data.toString());
    const waiter = waiters.shift();
    if (waiter) waiter(msg);
    else queue.push(msg);
  });
  return {
    ws,
    opened: new Promise((resolve, reject) => {
      ws.once('open', resolve);
      ws.once('error', reject);
    }),
    send: msg => ws.send(JSON.stringify(msg)),
    next: () =>
      new Promise((resolve, reject) => {
        if (queue.length) return resolve(queue.shift());
        const timer = setTimeout(() => reject(new Error('timed out waiting for a message')), 5000);
        waiters.push(msg => {
          clearTimeout(timer);
          resolve(msg);
        });
      }),
    close: () => ws.close(),
  };
}

function check(step, condition, detail) {
  if (!condition) throw new Error(`${step}: ${detail ?? 'failed'}`);
  console.log(`ok  ${step}`);
}

async function httpStatus(path, headers) {
  const res = await fetch(`${httpBase}${path}`, { headers });
  return res.status;
}

async function main() {
  // 1. Joining a room nobody created.
  const ghost = connect(randomRoom());
  await ghost.opened;
  ghost.send({ t: 'hello', clientId: 'smoke-ghost', mode: 'join' });
  const notFound = await ghost.next();
  check('join a missing room → room-not-found', notFound.t === 'error' && notFound.code === 'room-not-found', JSON.stringify(notFound));

  // 2. Create, join, edit.
  const roomId = process.env.SMOKE_ROOM ?? randomRoom();
  const a = connect(roomId);
  await a.opened;
  a.send({ t: 'hello', clientId: 'smoke-a', mode: 'create', seed: freshProject() });
  const welcomeA = await a.next();
  check('create → welcome', welcomeA.t === 'welcome', JSON.stringify(welcomeA).slice(0, 200));

  const b = connect(roomId);
  await b.opened;
  b.send({ t: 'hello', clientId: 'smoke-b', mode: 'join' });
  const welcomeB = await b.next();
  check('join → welcome listing one peer', welcomeB.t === 'welcome' && welcomeB.peers.length === 1, JSON.stringify(welcomeB).slice(0, 200));
  const joined = await a.next();
  check('creator is told someone joined', joined.t === 'peer-join' && joined.peer.id === welcomeB.you.id, JSON.stringify(joined));

  const step = Number(process.env.SMOKE_STEP ?? 3);
  const alreadyLit = welcomeA.project.patterns.p1.drumGrid['ch-kick'][step];
  a.send({ t: 'act', opId: welcomeA.lastOpId + 1, action: { type: 'setStep', patternId: 'p1', channelId: 'ch-kick', step, on: true } });
  const [actA, actB] = await Promise.all([a.next(), b.next()]);
  check(
    'an edit reaches both people with the same sequence number',
    actA.t === 'act' && actB.t === 'act' && actA.seq === actB.seq && actA.seq === welcomeA.seq + 1,
    JSON.stringify([actA, actB]),
  );
  if (process.env.SMOKE_EXPECT_LIT) check('the step survived a server restart', alreadyLit === true, `step ${step} was ${alreadyLit}`);

  a.close();
  b.close();
  ghost.close();

  // 3. The Worker's own checks.
  check('bad room id → 400', (await httpStatus('/room/BAD', { Origin: origin })) === 400);
  check('no upgrade → 426', (await httpStatus(`/room/${roomId}`, { Origin: origin })) === 426);
  check('other path → 404', (await httpStatus('/', { Origin: origin })) === 404);
  const evil = await new Promise(resolve => {
    const ws = new WebSocket(`${base}/room/${roomId}`, { headers: { Origin: 'https://evil.example' } });
    ws.once('unexpected-response', (_req, res) => resolve(res.statusCode));
    ws.once('open', () => resolve(101));
    ws.once('error', () => resolve(-1));
  });
  check('foreign origin → 403', evil === 403, `got ${evil}`);

  console.log(`smoke ok (room ${roomId})`);
}

setTimeout(() => {
  console.error('smoke FAILED — no result after 30 s (is the server running?)');
  process.exit(1);
}, 30_000).unref();

main().then(
  () => process.exit(0),
  err => {
    console.error(`smoke FAILED — ${err.message}`);
    process.exit(1);
  },
);
