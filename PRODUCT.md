# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Primary: portfolio visitors. Recruiters and other developers who arrive from Aman Chhetri's portfolio or the GitHub repo, open BeatLab for a few minutes at a laptop or desktop, poke at it to judge the craft, and leave. They are not necessarily musicians, and they have not come to finish a track.

Secondary (not the design target): hobbyists who keep using it to build a beat.

## Product Purpose

BeatLab is a mini web DAW: build a drum pattern and a synth line, arrange patterns on a timeline, and export the result as a WAV, entirely in the browser. It exists as a personal portfolio project. Success is a visitor hearing something they made within their first moments, finding the main parts of the instrument without instruction, and leaving with a clear impression of the maker's craft.

## Positioning

A complete beat-making loop (step sequencer, piano roll, arranger, mixer, live record, WAV export) with no install, where the whole project fits in a shareable URL. Working alone needs no backend at all. Jam rooms, where several people edit the same beat live from an invite link, use one small Cloudflare service and nothing else.

## Operating Context

- Opened in a desktop browser, usually via a link, for a short session.
- Browsers require a user gesture before audio can start, so there is always a start gate before the studio. It also loads about 1 MB of drum samples.
- Played from the computer keyboard as well as the mouse: Space plays/stops, Shift arms record, Z X C V B N M trigger drums, A to L and W E T Y U O P play the synth.
- Phones: desktop first, phone usable. On a phone a visitor must be able to open it, tap in a beat, and hear it, in a simplified layout. Full feature parity on phones is not required.

## Capabilities and Constraints

- Channel rack: 7 drum samples (kick, snare, hat closed, hat open, clap, perc, crash) on a 16-step 4/4 grid, plus one polyphonic synth channel.
- Piano roll for the synth, with 5 presets (Saw, Bass, Lead, Pad, Pluck), live cutoff and reverb.
- Per-channel mixer: volume, mute, solo.
- Pattern library: create, rename, duplicate, delete.
- Genre presets: ten one-bar starting beats that fill the current pattern and set tempo and synth sound. Written for this kit; swing-heavy genres are approximations.
- Playlist arranger: 4 lanes by 32 bars; drag patterns in, move, resize, delete blocks.
- Pattern and Playlist playback modes, BPM, bar/step position readout.
- Live record with 1/16 quantise.
- WAV export, `.beatlab` save/load, shareable URL, localStorage autosave.
- Jam rooms: start a room on the current beat, share the invite link, and up to 8 people edit it together in real time. No accounts. A room is kept for 24 hours after its last edit. A visitor's own saved project is never overwritten by a room.
- Jam rooms depend on a Cloudflare Worker and Durable Object (`server/`). When that service is not configured or cannot be reached, the studio works exactly as it does solo.
- Stack: Vite 8, React 19, TypeScript, Zustand, Tone.js; plain CSS files per component. Deployed on Vercel.
- The audio engine and store are decoupled from React and covered by unit tests; a redesign changes the interface, not the engine or the project file format.
- Not built yet (v1.5 backlog): multi-bar patterns, drag-resize of notes, per-note velocity, sample upload, pan, tap tempo, undo/redo. The interface must not imply these exist.

## Brand Commitments

- The name is BeatLab.
- Credited to Aman Chhetri, linking to the GitHub repo.
- No other visual or voice commitment is binding. The current look (dark navy, cyan and magenta glow) is being replaced because it reads as generic.

## Evidence on Hand

- Seven drum samples in `src/assets/sounds/drums/`.
- Live deployment at https://beatlab-eight.vercel.app/.
- `public/favicon.svg`.
- Absent: `index.html` references `og-image.png`, which is not in the repo. There is no screenshot, no user count, no testimonial; none may be invented.

## Product Principles

1. Sound first: a visitor should hear something within seconds of arriving, and every edit should be audible and visible at once.
2. Discoverable without a manual: someone who has never used a DAW can find the grid, the keys, and play.
3. A real instrument, honestly small: everything shown works, and nothing unbuilt is hinted at.
4. The craft is the pitch: the app is the evidence of the maker's skill, so finish and responsiveness matter more than feature count.

## Accessibility & Inclusion

No product-specific standard was set. Keyboard play is a core feature and must keep working alongside visible focus.
