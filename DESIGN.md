---
name: BeatLab
description: A mini web DAW printed like a jazz record sleeve. Paper, black rules, and one flat ink per pattern.
colors:
  paper: "#f7f7f5"
  cell: "#e9e9e5"
  cell-beat: "#d3d3ce"
  black: "#111111"
  grey: "#55554f"
  on-ink: "#ffffff"
  ink-cobalt: "#1c3fd0"
  ink-vermilion: "#d43a12"
  ink-vermilion-line: "#c4340f"
  ink-mustard: "#e8b21c"
  ink-teal: "#0e7d6e"
  ink-plum: "#8a2a6b"
  rec: "#b3002d"
typography:
  display:
    fontFamily: "Anton, 'Arial Narrow', sans-serif"
    fontSize: "clamp(120px, 26.5vw, 46vh)"
    fontWeight: 400
    lineHeight: 0.86
    letterSpacing: "-0.005em"
  headline-active:
    fontFamily: "Anton, 'Arial Narrow', sans-serif"
    fontSize: "76px"
    fontWeight: 400
    lineHeight: 0.92
    letterSpacing: "0.01em"
  headline:
    fontFamily: "Anton, 'Arial Narrow', sans-serif"
    fontSize: "46px"
    fontWeight: 400
    lineHeight: 1
    letterSpacing: "0.01em"
  wordmark:
    fontFamily: "Anton, 'Arial Narrow', sans-serif"
    fontSize: "38px"
    fontWeight: 400
    lineHeight: 1
    letterSpacing: "0.01em"
  title-lg:
    fontFamily: "Anton, 'Arial Narrow', sans-serif"
    fontSize: "30px"
    fontWeight: 400
    lineHeight: 1
    letterSpacing: "0.01em"
  title:
    fontFamily: "Anton, 'Arial Narrow', sans-serif"
    fontSize: "22px"
    fontWeight: 400
    lineHeight: 1
    letterSpacing: "0.01em"
  numeral:
    fontFamily: "Anton, 'Arial Narrow', sans-serif"
    fontSize: "28px"
    fontWeight: 400
    lineHeight: 1
    fontFeature: "'tnum'"
  body:
    fontFamily: "'Hanken Grotesk', system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "13px"
    fontWeight: 500
    lineHeight: 1.4
  hint:
    fontFamily: "'Hanken Grotesk', system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "12px"
    fontWeight: 700
    lineHeight: 1.35
  label:
    fontFamily: "'Hanken Grotesk', system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "11px"
    fontWeight: 800
    lineHeight: 1
    letterSpacing: "0.08em"
  label-sm:
    fontFamily: "'Hanken Grotesk', system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "10px"
    fontWeight: 800
    lineHeight: 1
    letterSpacing: "0.08em"
rounded:
  none: "0px"
spacing:
  s1: "4px"
  s2: "8px"
  s3: "12px"
  s4: "16px"
  s5: "20px"
  s6: "24px"
  s8: "32px"
components:
  button:
    backgroundColor: "transparent"
    textColor: "{colors.black}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    padding: "0 12px"
    height: "36px"
  button-hover:
    backgroundColor: "{colors.black}"
    textColor: "{colors.paper}"
  button-ink:
    backgroundColor: "{colors.ink-cobalt}"
    textColor: "{colors.on-ink}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    padding: "0 12px"
    height: "36px"
  button-ink-hover:
    backgroundColor: "{colors.black}"
    textColor: "{colors.paper}"
  button-play:
    backgroundColor: "{colors.black}"
    textColor: "{colors.paper}"
    rounded: "{rounded.none}"
    width: "52px"
    height: "36px"
  button-play-active:
    backgroundColor: "{colors.ink-cobalt}"
    textColor: "{colors.on-ink}"
  button-record:
    backgroundColor: "transparent"
    textColor: "{colors.rec}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    padding: "0 12px"
    height: "36px"
  button-record-armed:
    backgroundColor: "{colors.rec}"
    textColor: "{colors.on-ink}"
  mode-switch:
    backgroundColor: "transparent"
    textColor: "{colors.black}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    padding: "0 12px"
    height: "32px"
  mode-switch-active:
    backgroundColor: "{colors.black}"
    textColor: "{colors.paper}"
  select:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.black}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    padding: "0 28px 0 8px"
    height: "28px"
  step-cell:
    backgroundColor: "{colors.cell}"
    rounded: "{rounded.none}"
    height: "34px"
  step-cell-beat:
    backgroundColor: "{colors.cell-beat}"
  step-cell-lit:
    backgroundColor: "{colors.black}"
  step-cell-synth-lit:
    backgroundColor: "{colors.ink-cobalt}"
  pattern-column:
    backgroundColor: "{colors.ink-cobalt}"
    textColor: "{colors.on-ink}"
    padding: "24px 18px 20px"
    width: "248px"
  playlist-block:
    backgroundColor: "{colors.ink-cobalt}"
    textColor: "{colors.on-ink}"
    rounded: "{rounded.none}"
    padding: "0 5px"
    height: "32px"
  gate-cta:
    backgroundColor: "{colors.black}"
    textColor: "{colors.on-ink}"
    rounded: "{rounded.none}"
    padding: "0 24px"
    height: "76px"
  gate-cta-hover:
    backgroundColor: "{colors.on-ink}"
    textColor: "{colors.black}"
---

# Design System: BeatLab

<!-- impeccable:design-map -->
Name: BeatLab
Colors: primary: ink-cobalt #1c3fd0; secondary: rec #b3002d; neutral: paper #f7f7f5; primary: ink-vermilion #d43a12; primary: ink-vermilion-line #c4340f; primary: ink-mustard #e8b21c (+7 more in the sidecar)
Fonts: Anton (display, headline-active, headline, wordmark, title-lg, title, numeral); Hanken Grotesk (body, hint, label, label-sm)
Spacing: s1 4px, s2 8px, s3 12px, s4 16px, s5 20px, s6 24px, s8 32px
Radius: none 0px
North Star: "Sleeve Duotone"
Rules:
- The One Ink Rule. The studio shows exactly one pattern ink at a time, the active pattern's.
- The Three Values Rule. An ink is never a single hex.
- The Crimson Is Not An Ink Rule. Crimson means record or destroy and nothing else.
- The Two Voices Rule. Anton says what a thing is called or what it counts.
- The Size Is The Hierarchy Rule. In the pattern column every name prints at full strength; the active one is simply the largest.
- The Zero Blur Rule. If a shadow has a blur radius or falls outside its own element, or a gradient has a soft stop, it does not belong.
- The Print Order Rule. Stacking is print order: paper, then grey cells, then black, then ink.
Don't:
- Don't bring back the dark navy ground with cyan and magenta glow, or any dark grey DAW panel with neon accents.
- Don't add drop shadows, blur, glow or soft gradients.
- Don't round a corner.
- Don't show two pattern inks side by side outside the playlist, and don't add a sixth ink.
- Don't use mustard as a line or as text on paper; its line value is black.
- Don't use crimson as a pattern ink or for emphasis.
- Don't dim, fade or lower the opacity of something to show that it is muted, inactive or secondary.
- Don't set a control label in Anton or a sentence in capitals.
- Don't wrap regions in cards or boxes; a rule between them is enough.
- Don't hint at features that are not built (multi-bar patterns, velocity, pan, undo, sample upload).
Do:
- Do take ink colours from the active triple (`--ink`, `--ink-fg`, `--ink-line`) so a new surface re-inks with the pattern; use the line value for anything thin on paper.
- Do separate regions with a 3px black rule and frame controls with a 2px black rule.
- Do keep every corner square, including slider thumbs, scrollbar thumbs and focus outlines.
- (+7 more)
Map: src/ui/inks.ts
Full: .impeccable/design-full.md (read a section when you need its detail)
