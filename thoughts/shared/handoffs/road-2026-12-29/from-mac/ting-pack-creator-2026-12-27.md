# Sound pack creator for Up Rough Ting (row TING-PACK-CREATOR)

Owner, 2026-12-27: "send a fable agent to create a sound pack creator for up rough ting".

## Goal
A user makes a sound pack inside DEViLBOX, saves it as one file, and Load Pack opens that file with the same sounds on the same pads.

## Smallest complete version
1. Open it from the Up Rough Ting desktop view, beside Load Pack at the top. One entry point, no duplicate elsewhere.
2. Start empty, from the pads now loaded, or from an opened pack (edit an existing one).
3. Four groups of twelve pads. Per pad: add a sample (file pick, drop, or a sample instrument of the current song), name, trim start and end, play mode, loop with bars, level, pitch, listen, clear, move to another pad.
4. Pack name and tempo.
5. Save Pack: one .zip. Load Pack must open it again.
Name in the report what you left out. Do not add more than this without the owner's word.

## Read first
- `src/engine/upRoughTing/upRoughTingPacks.ts` (`TingPack`, `TingPackSound`, `openTingPack`): what our loader reads. The file you write is decided by this reader. Extend the reader only where a pad setting has no place to live, and old packs must open exactly as before.
- `src/engine/upRoughTing/upRoughTingKit.ts` (`loadTingPack`, `numberTingPack`, `tingPackTempo`, `withTingKeys`)
- `src/components/instruments/hardware/up-rough-ting/` (`UpRoughTingDesktop.tsx`, `UpRoughTingSoundList.tsx`, `tingRecord.ts`)
- `thoughts/shared/design/up-rough-ting/design-2026-12-26.md`, `thoughts/spot/ting-gap-plan-2026-12-26.md`
- Owner's packs, READ ONLY, to learn names and layout: `/Users/spot/Desktop/DEViLBOX Up Rough Ting riddims/*.zip` (numbered .wav files, tempo in the name). Never copy their sounds into the repo, tests or the site. Tests use sounds generated in the test.

## Rules
- Search for existing parts before new ones: sample trim/waveform editor, file drop, zip (`jszip` is a dependency), WAV writer, instrument sample reading. Name what you reused.
- Look = the Ting desktop view. Design system components (`Button`, `Modal`, `Knob`, `Toggle`, `CustomSelect`), token classes only, full English words, no emoji, no bold button text, no outlined half-transparent buttons. Must also fit pixel themes.
- Conversion logic lives in `src/engine/upRoughTing/`, not in the component.
- Saving never changes the instrument. Loading into the instrument stays the job of Load Pack.
- Never lose work silently: closing with unsaved changes asks first through the existing dialog helper.
- .pak (the box's own file) only if its layout is already proven in our reader or the format page; otherwise leave it out and say so. Never guess a format.

## Proof
- Test: build a pack with several pads and settings, save, open with `openTingPack` and `loadTingPack`, every sound, pad, name, trim, loop, tempo equal. One old-style numbered zip still opens as before.
- Component test: opened from the desktop view, a sample added, Save Pack produces a file.
- Type-check and eslint on touched files.
- State clearly that nobody has seen or heard it yet, and give the owner's test steps for http://localhost:5174.

Another lane has uncommitted edits in `src/styles/card-look.css`, `treatment-tokens.css`, `pt23-look.css`, `src/components/dub/**`, `src/components/ai/**`: do not touch them.
