import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FLASH_MS,
  PEER_COLOURS,
  cellKeyForAction,
  createFocusSender,
  focusKey,
  noteRemoteEdit,
  peerMarks,
} from '../../src/jam/presence';
import { JAM_OFF, useJam } from '../../src/jam/jamStore';
import { JamSync } from '../../src/jam/sync';
import type { Focus } from '../../shared/protocol';
import type { ProjectAction } from '../../shared/actions';
import { DEFAULT_CHANNELS, DEFAULT_MIXER_SETTINGS, SYNTH_CHANNEL_ID, emptyPattern, type Project } from '../../shared/project';

function seedProject(): Project {
  const mixer: Project['mixer'] = {};
  for (const ch of DEFAULT_CHANNELS) mixer[ch.id] = { ...DEFAULT_MIXER_SETTINGS };
  const p1 = emptyPattern('p1', 'Pattern 1', DEFAULT_CHANNELS);
  p1.notes[SYNTH_CHANNEL_ID] = [{ id: 'n1', step: 3, pitch: 64, length: 1, velocity: 0.8 }];
  return {
    channels: DEFAULT_CHANNELS.map(c => ({ ...c })),
    patterns: { p1 },
    patternOrder: ['p1'],
    playlist: [{ id: 'b1', patternId: 'p1', lane: 2, startBar: 8, lengthBars: 4 }],
    mixer,
    bpm: 120,
  };
}

const KICK = DEFAULT_CHANNELS[0].id;

describe('focusKey', () => {
  it('names a rack cell by pattern, channel and step', () => {
    expect(focusKey({ view: 'rack', patternId: 'p1', channelId: KICK, step: 6 })).toBe(`rack:p1:${KICK}:6`);
  });
  it('names a piano-roll cell by pattern, pitch and step', () => {
    expect(focusKey({ view: 'roll', patternId: 'p1', pitch: 60, step: 0 })).toBe('roll:p1:60:0');
  });
  it('names a playlist cell by lane and bar', () => {
    expect(focusKey({ view: 'playlist', lane: 1, bar: 12 })).toBe('playlist:1:12');
  });
  it('is null for no focus', () => {
    expect(focusKey(null)).toBeNull();
  });
});

describe('cellKeyForAction', () => {
  const project = seedProject();
  const key = (action: ProjectAction) => cellKeyForAction(action, project);

  it('setStep: the rack cell', () => {
    expect(key({ type: 'setStep', patternId: 'p1', channelId: KICK, step: 4, on: true })).toBe(`rack:p1:${KICK}:4`);
  });
  it('addNote: the piano-roll cell of the new note', () => {
    const note = { id: 'n2', step: 7, pitch: 67, length: 1, velocity: 0.8 };
    expect(key({ type: 'addNote', patternId: 'p1', channelId: SYNTH_CHANNEL_ID, note })).toBe('roll:p1:67:7');
  });
  it('removeNote: the cell the note was in, looked up by id', () => {
    expect(key({ type: 'removeNote', patternId: 'p1', channelId: SYNTH_CHANNEL_ID, noteId: 'n1' })).toBe('roll:p1:64:3');
  });
  it('removeNote for a note that is not there: null', () => {
    expect(key({ type: 'removeNote', patternId: 'p1', channelId: SYNTH_CHANNEL_ID, noteId: 'nope' })).toBeNull();
  });
  it('movePlaylistBlock: where the block lands', () => {
    expect(key({ type: 'movePlaylistBlock', blockId: 'b1', lane: 0, startBar: 16 })).toBe('playlist:0:16');
  });
  it('addPlaylistBlock: where the block is placed', () => {
    expect(key({ type: 'addPlaylistBlock', id: 'b2', patternId: 'p1', lane: 3, startBar: 0 })).toBe('playlist:3:0');
  });
  it('resize and delete: where the block is', () => {
    expect(key({ type: 'resizePlaylistBlock', blockId: 'b1', lengthBars: 2 })).toBe('playlist:2:8');
    expect(key({ type: 'deletePlaylistBlock', blockId: 'b1' })).toBe('playlist:2:8');
  });
  it('actions with no single cell: null', () => {
    expect(key({ type: 'setBpm', bpm: 97 })).toBeNull();
    expect(key({ type: 'setChannelMute', channelId: KICK, muted: true })).toBeNull();
    expect(key({ type: 'createPattern', id: 'p2', name: 'Pattern 2' })).toBeNull();
  });
  it('never throws on a malformed action', () => {
    expect(cellKeyForAction({ type: 'addNote', patternId: 'p1' } as unknown as ProjectAction, project)).toBeNull();
    expect(cellKeyForAction(null as unknown as ProjectAction, project)).toBeNull();
  });
});

describe('createFocusSender', () => {
  function harness() {
    const sent: Focus[] = [];
    let clock = 1000;
    let timer: { fn: () => void; at: number } | null = null;
    const setTimer = ((fn: () => void, ms: number) => {
      timer = { fn, at: clock + ms };
      return 1;
    }) as unknown as typeof setTimeout;
    const send = createFocusSender(f => sent.push(f), () => clock, setTimer);
    return {
      sent,
      send,
      advance(ms: number) {
        clock += ms;
        if (timer && clock >= timer.at) {
          const { fn } = timer;
          timer = null;
          fn();
        }
      },
      hasTimer: () => timer !== null,
    };
  }
  const rack = (step: number): Focus => ({ view: 'rack', patternId: 'p1', channelId: KICK, step });

  it('forwards the first focus immediately', () => {
    const h = harness();
    h.send(rack(1));
    expect(h.sent).toEqual([rack(1)]);
  });

  it('suppresses a repeat of the same cell', () => {
    const h = harness();
    h.send(rack(1));
    h.advance(500);
    h.send(rack(1));
    h.send({ ...rack(1)! });
    expect(h.sent).toHaveLength(1);
    expect(h.hasTimer()).toBe(false);
  });

  it('with five different cells inside 100 ms sends the first now and only the last when the timer fires', () => {
    const h = harness();
    for (let step = 1; step <= 5; step++) {
      h.send(rack(step));
      h.advance(10);
    }
    expect(h.sent).toEqual([rack(1)]);
    h.advance(100);
    expect(h.sent).toEqual([rack(1), rack(5)]);
  });

  it('sends nothing more when the pointer comes back to the cell already sent', () => {
    const h = harness();
    h.send(rack(1));
    h.advance(10);
    h.send(rack(2));
    h.advance(10);
    h.send(rack(1));
    h.advance(200);
    expect(h.sent).toEqual([rack(1)]);
  });

  it('sends a change straight away once 100 ms have passed', () => {
    const h = harness();
    h.send(rack(1));
    h.advance(150);
    h.send(null);
    expect(h.sent).toEqual([rack(1), null]);
  });
});

describe('peer marks and flashes', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useJam.setState({ ...JAM_OFF });
  });
  afterEach(() => {
    vi.useRealTimers();
    useJam.setState({ ...JAM_OFF });
  });

  it('has eight colours', () => {
    expect(PEER_COLOURS).toHaveLength(8);
  });

  it('maps each focused cell to that peer colour, ignoring people who left', () => {
    const peers = [
      { id: 'a', name: 'Brave Otter', colour: 3 },
      { id: 'b', name: 'Calm Heron', colour: 5 },
    ];
    const focus: Record<string, Focus> = {
      a: { view: 'rack', patternId: 'p1', channelId: KICK, step: 6 },
      b: null,
      gone: { view: 'playlist', lane: 0, bar: 0 },
    };
    expect(peerMarks(peers, focus)).toEqual({ [`rack:p1:${KICK}:6`]: 3 });
  });

  it('flashes the edited cell in the editor colour for FLASH_MS, only while live', () => {
    const project = seedProject();
    const action: ProjectAction = { type: 'setStep', patternId: 'p1', channelId: KICK, step: 4, on: true };
    useJam.setState({ status: 'live', peers: [{ id: 'a', name: 'Brave Otter', colour: 3 }] });

    noteRemoteEdit('a', action, project);
    expect(useJam.getState().flashes[`rack:p1:${KICK}:4`]?.colour).toBe(3);
    vi.advanceTimersByTime(FLASH_MS - 1);
    expect(useJam.getState().flashes[`rack:p1:${KICK}:4`]).toBeDefined();
    vi.advanceTimersByTime(2);
    expect(useJam.getState().flashes).toEqual({});

    noteRemoteEdit('stranger', action, project);
    expect(useJam.getState().flashes).toEqual({});
    useJam.setState({ status: 'reconnecting' });
    noteRemoteEdit('a', action, project);
    expect(useJam.getState().flashes).toEqual({});
  });

  it('a second edit to the same cell keeps the flash alive for its own full FLASH_MS', () => {
    const project = seedProject();
    const action: ProjectAction = { type: 'setStep', patternId: 'p1', channelId: KICK, step: 4, on: true };
    useJam.setState({ status: 'live', peers: [{ id: 'a', name: 'Brave Otter', colour: 3 }] });
    noteRemoteEdit('a', action, project);
    vi.advanceTimersByTime(FLASH_MS - 100);
    noteRemoteEdit('a', action, project);
    vi.advanceTimersByTime(200);
    expect(useJam.getState().flashes[`rack:p1:${KICK}:4`]).toBeDefined();
    vi.advanceTimersByTime(FLASH_MS);
    expect(useJam.getState().flashes).toEqual({});
  });
});

describe('JamSync remote edits', () => {
  it('reports the project as it was before the edit, so a removed note can still be located', () => {
    const seen: Array<string | null> = [];
    const sync = new JamSync({
      send: () => {},
      onView: () => {},
      onRemoteAct: (_from, action, before) => seen.push(cellKeyForAction(action, before)),
    });
    sync.reset(seedProject(), 0);
    sync.receive(
      {
        t: 'act',
        seq: 1,
        from: 'someone',
        opId: 1,
        action: { type: 'removeNote', patternId: 'p1', channelId: SYNTH_CHANNEL_ID, noteId: 'n1' },
      },
      'me',
    );
    expect(seen).toEqual(['roll:p1:64:3']);
  });
});
