import { useStore } from '../store/singleton';

/**
 * Demo content, so a first-time visitor has something to hear and can see what
 * patterns and the playlist are for. Every pattern it creates is named "Demo …".
 */
const DEMO_BPM = 92;

type DemoPattern = {
  name: string;
  steps: Record<string, number[]>;
  notes: Array<{ step: number; pitch: number }>;
};

const GROOVE: DemoPattern = {
  name: 'Demo groove',
  steps: {
    'ch-kick': [0, 6, 10],
    'ch-snare': [4, 12],
    'ch-hat-closed': [0, 2, 4, 6, 8, 10, 12, 14],
    'ch-hat-open': [14],
    'ch-clap': [12],
    'ch-perc': [3, 9],
    'ch-crash': [0],
  },
  notes: [
    { step: 0, pitch: 60 },
    { step: 3, pitch: 63 },
    { step: 6, pitch: 67 },
    { step: 8, pitch: 60 },
    { step: 10, pitch: 70 },
    { step: 13, pitch: 67 },
  ],
};

const LIFT: DemoPattern = {
  name: 'Demo lift',
  steps: {
    'ch-kick': [0, 3, 6, 10, 11],
    'ch-snare': [4, 12, 15],
    'ch-hat-closed': [0, 1, 2, 4, 5, 6, 8, 9, 10, 12, 13, 14],
    'ch-hat-open': [7, 15],
    'ch-clap': [4, 12],
    'ch-perc': [2, 9, 14],
  },
  notes: [
    { step: 0, pitch: 63 },
    { step: 2, pitch: 67 },
    { step: 4, pitch: 70 },
    { step: 6, pitch: 72 },
    { step: 8, pitch: 70 },
    { step: 10, pitch: 67 },
    { step: 12, pitch: 65 },
    { step: 14, pitch: 63 },
  ],
};

const BREAK: DemoPattern = {
  name: 'Demo break',
  steps: {
    'ch-kick': [0],
    'ch-hat-closed': [4, 12],
    'ch-perc': [6, 7, 14],
    'ch-crash': [0],
  },
  notes: [
    { step: 0, pitch: 60 },
    { step: 4, pitch: 58 },
    { step: 8, pitch: 55 },
    { step: 12, pitch: 58 },
  ],
};

/** Song laid out on lane 1: [pattern, start bar, length in bars]. */
const ARRANGEMENT: Array<[DemoPattern, number, number]> = [
  [GROOVE, 0, 4],
  [LIFT, 4, 4],
  [BREAK, 8, 2],
  [GROOVE, 10, 4],
];

function fillPattern(patternId: string, demo: DemoPattern): void {
  const s = useStore.getState();
  for (const ch of s.channels) {
    s.clearChannel(patternId, ch.id);
    if (ch.type === 'drum') {
      for (const step of demo.steps[ch.id] ?? []) s.toggleStep(patternId, ch.id, step);
    } else {
      for (const n of demo.notes) {
        s.addNote(patternId, ch.id, { step: n.step, pitch: n.pitch, length: 1, velocity: 1 });
      }
    }
  }
}

/**
 * Load the demo. On an untouched project (one pattern, empty playlist) this
 * builds three patterns and a short song. Otherwise it only fills the active
 * pattern, so nothing the visitor has made is replaced.
 */
export function loadDemoBeat(): void {
  const s = useStore.getState();
  const activeId = s.activePatternId;
  const untouched = s.patternOrder.length === 1 && s.playlist.length === 0;

  fillPattern(activeId, GROOVE);
  s.setBpm(DEMO_BPM);
  if (!untouched) return;

  s.renamePattern(activeId, GROOVE.name);
  const ids = new Map<DemoPattern, string>([[GROOVE, activeId]]);
  for (const demo of [LIFT, BREAK]) {
    const id = s.createPattern(demo.name);
    fillPattern(id, demo);
    ids.set(demo, id);
  }
  for (const [demo, startBar, lengthBars] of ARRANGEMENT) {
    const blockId = s.addPlaylistBlock(ids.get(demo)!, 0, startBar);
    useStore.getState().resizePlaylistBlock(blockId, lengthBars);
  }
  useStore.getState().setActivePattern(activeId);
}
