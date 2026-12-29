---
date: 2026-12-26
topic: Up Rough Ting, plan to fill the gaps found in the tutorial series and the guide
facts: thoughts/spot/ting-tutorial-facts-2026-12-26.md (tutorial, "T n" = fact n, "L n" = transcript line), thoughts/spot/ep40-guide-notes-2026-12-26.md (guide, "G n" = its section n)
status: plan only. Nothing here is built. No source file was changed and no test was run for this plan.
---

# Up Rough Ting: gap plan

Finish line: a player can build a riddim in DEViLBOX with Up Rough Ting the way the tutorial does it: loops in time, bass and chords from one sound, one main effect ridden by the group faders, punch effects on fills, sirens, and a bounce of a sound with its effect.

Rules that stay in force: our own instrument, behaviour as reference only; no firmware code, tables, samples, names, artwork or presets of the maker; groups are A Drums, B Bass, C Chords, D Shots; the display is our own drawing (89ec40f539); the voice section exists; the tracker plays the instrument (owner decision: no own sequencer in the first version).

## 1. Where we stand, checked in the code

What the sound core reads today (`up-rough-ting/core/ur_kit.c`, every `UR_*` name it uses was listed): pad sound, amplitude (57), pitch (67), play mode (71, 212), pan (45), trim (216, 218), attack (81), release (69), mute group (221-223), root note (67); group level (51), velocity (52), pitch and tune (67), attack, release, pan; master volume (160). Nothing else.
The list of stored-but-silent controls is in the code itself: `src/engine/upRoughTing/upRoughTingParams.ts:102-106` (`UP_ROUGH_TING_SILENT`): pad time mode, sample tempo, bars, slices, source, synth preset; group time, low pass, high pass, effect send, modulation; every master control except volume. A synth pad is refused at `ur_kit.c:214` (`if (p[UR_PAD_SOURCE] || !s->frames) return;`). Keys: `UpRoughTingPanel.tsx:275` prints "Keys has no function yet".
The voices are mixed by the Hybrid's core (`ur_kit.c:9`, `core(k, HY_SET_PARAM, ...)` at 160). There is no group bus in `ur_kit.c` today.

## 2. Gap table

Size: small = under a day for one agent, medium = one agent session, large = several.

| # | Function | The box (source) | Ours today (file:line) | Gap | Value to a player | Size |
|---|---|---|---|---|---|---|
| 1 | Main effect with group send | one of seven for all groups, send per group on the fader, fader up = wet only for delay and reverb (T 99, 105-113; G 4) | 16 controls stored, none sounds (`upRoughTingParams.ts:102-106`; core reads only volume, `ur_kit.c:160`) | all of it, and the group bus under it | highest: the dub moves are fader on send | large |
| 2 | Output compressor | last in the chain, drive and speed, both down = off (T 114) | stored, silent (same list) | all | medium | small after 1 |
| 3 | Sidechain | one pad's notes duck chosen groups; length and shape (G 4; not in the tutorial) | stored, silent (rows 74-77) | all | medium | small after 1 |
| 4 | Punch effects | twelve on the pads while Effects is active; ten now described with their pressure rule (T 117-131) | none (audit rows 11-22 not exposed; no code) | all; two pads stay unknown | high: fills and breaks | large |
| 5 | Synth pads and sirens | ten engines, two knobs each, sirens react to pressure (T 82-89) | refused: `ur_kit.c:214`; 183 pads of the factory projects stay empty (`UpRoughTingPanel.tsx:234`) | all | high: sirens are the sound of the style | large |
| 6 | Keys | chosen pad over twelve pads in a scale, polyphonic; outside keyboard plays all twelve tones (T 90-96, 173) | `UpRoughTingPanel.tsx:275` "no function yet". The core already takes a note per key (`ur_key_on(k, pad, note, velocity)`, `ur_kit.c:203`) | front, keyboard and pattern route; scale and key | high: bass and chords need it | medium |
| 7 | Loops in time | loops run locked to the bar and follow the tempo; time modes off, tempo, bars; reverse (T 151-159; G 3, 7) | time mode, sample tempo, bars, slices stored, silent; a hand-started loop starts at once, unaligned (row TING-LOOP-IN-PATTERN); a song note restarts it (`ur_song_on`, `ur_kit.c:276`) | tempo into the core, fit by pitch and by slices (owner decision), bar lock for the hand | high: the factory riddims are loops | medium |
| 8 | Choke details | one group of pads cut each other; a one shot mutes a loop until the next half beat (T 169; G 6) | members cut each other inside one group of twelve (`ur_kit.c:221-223`) | the half-beat rule; whether the box cuts across groups is unknown | low | small |
| 9 | Fader targets Time, Low Pass, High Pass, Modulation | fader moves one of twelve targets per group (T 98-101) | stored, silent (same list); level, pitch, tune, attack, release, pan, velocity sound | two filters per group, modulation; what Time does on the box is unknown | medium (filter sweeps on a group) | small after 1 (needs the group bus) |
| 10 | Bounce a pad with its effect (resample) | the answer to "one effect at a time" (T 131, 142-147, 206) | none; audit says the sample editor records (not applicable row "Recording a sample") | a "Bounce to pad" on the front | medium to high | medium |
| 11 | Chop to pads | equal parts or live taps, slices land on pads from the bottom left (T 148-149) | `slices` stored, silent | equal chop to pads; live chop | medium | medium |
| 12 | Note repeat | Timing + pad at the quantise value, pressure = loudness (T 62) | none | front gesture; in a pattern the tracker's retrigger does it | medium for live play | small to medium |
| 13 | Live loop of the output | one bar caught, shortened to 1/16, start moved (T 160-165) | none | shares the capture buffer of punch pad 1 | medium | small after 4 |
| 14 | Pressure and MIDI controllers | sirens and punch react to pressure; controller 1 vibrato, 64 sustain, pitch bend reacts (T 85, 175; G 8) | audit rows 3, 9, 10 not exposed; `UpRoughTingSynth.ts:209-216` sends note and velocity only | aftertouch, controllers, bend | medium | small to medium |
| 15 | Whole projects from a .pak | patterns, scenes, loop start list (proven-format doc) | only the sound number of each pad (`upRoughTingPacks.ts:72`) | patterns into tracker patterns, scenes into the order list | medium (one factory project holds patterns) | medium |
| 16 | Sound list and pack use | step by number, hold for the name (T 5-9) | list built (`UpRoughTingSoundList.tsx`), rows TING-LIST-RISKS, TING-CLICK-TEST open | the listed faults | medium | small |
| 17 | Display marks | marks for empty pattern, undo, compressor, synth pad, loop, stretch, mono and stereo (T 189; G 1) | drawn (`UpRoughTingDisplay.tsx`), wiring into `UpRoughTingFront.tsx` open (row TING-DISPLAY-LIKE-THE-BOX) | wiring; light each mark only when its function exists | low to medium | small |
| 18 | Voice count | 16 mono or 12 stereo (T 12) | 12 (audit row 40) | none needed: our count is our own, and the Amiga cost decides it | none | none |

## 3. Steps, in order

Every step ends in something a player can use. Proof of each step = one test that fails on the old code, plus an owner test (LOCAL, http://localhost:5174, reload the tab, new Up Rough Ting instrument unless said).

Build rule for every step that touches C: one build of the wasm at a time, one owner per step, through the queue:
`~/.claude/bin/buildq --purpose "devilbox: tingtutorial" --result <file> -- nice -n 19 cmake --build <dir> -- -j3`
Tests and type-check go through buildq too. Sound tests render through the real wasm, as `upRoughTingPlay.test.ts` does.

### Step 0. Close what is in flight (existing rows)
- Rows: UP-ROUGH-TING-VOICE-WIRING (committed as 260e8fae44, tick after its tests), TING-DISPLAY-LIKE-THE-BOX (wiring), TING-CLICK-TEST, TING-LIST-RISKS, TING-LIST-OWNER-TEST.
- Files: `UpRoughTingFront.tsx`, `UpRoughTingPanel.tsx`, `UpRoughTingSoundList.tsx`.
- Proof: the panel tests named in those rows; owner test of TING-LIST-OWNER-TEST.
- No dependency. Must end before any other step touches the panel.

### Step 1. Group bus, effect send, delay and reverb
- What: each group gets its own sum; the fader target Effect Send feeds one shared effect; Delay (time in step with the tempo, repeats) and Reverb (size, colour); fader fully up = effect only. The tempo of the tracker reaches the core.
- First task inside the step (not known yet): read how `ur_kit.c` hands voices to the Hybrid core and whether a per-group output and the Hybrid's own send effects (audit rows 82-85: Delay 1, Delay 2, Reverb, Chorus) can be reached per voice. If yes, reuse them. If not, mix the groups in `ur_kit.c` and reuse `delay()` and `reverb()` of `up-rough-ting/core/ur_voice.c:337, 439` by moving them to a shared file. No third copy of a delay.
- Files: `up-rough-ting/core/ur_kit.c`, `ur_kit.h`, new `ur_fx.c`, `up-rough-ting-wasm/` (CMake list, exports), `upRoughTingParams.ts` (shrink `UP_ROUGH_TING_SILENT`), `UpRoughTingSynth.ts` (tempo message).
- Depends on: step 0. The `amiga-hybrid/` core is changed only after the Symphonie and stage 2 commits (row UP-ROUGH-TING-BUILD), so prefer the `ur_kit.c` route if the Hybrid would need a change.
- Proof: test "group B at send 255 with Delay: energy after the note's end, at the delay time for 120 BPM; send 0: none; group A untouched". Owner: load a riddim zip, Fader + pad 6, Effects, Plus to Delay, move the fader: echoes on that group only, in time.
- Folds in: TING-MATCH-THE-BOX step 4 (first half).

### Step 2. The other five effects, output compressor, sidechain
- What: Distortion (drive, colour), Chorus (rate, feedback), Filter (one knob from cutting highs through open to cutting lows, resonance), Compressor (drive, speed), Phaser (rate, feedback); output compressor last; duck by the notes of one pad.
- Files: `ur_fx.c`, `ur_kit.c` (duck hook at note on), params list.
- Depends on: step 1. Proof: one test per effect that the output differs in the expected way (distortion adds harmonics, filter left removes the top, compressor lowers the crest factor, duck lowers group B for the set length after a kick note). Owner: each effect by ear on a drum loop.
- Folds in: TING-MATCH-THE-BOX step 4 (second half). After this step `UP_ROUGH_TING_SILENT` has no master entry.

### Step 3. Loops in time
- What: time mode Tempo (the loop follows the song tempo) and Bars (fit to N bars), both by pitch or by slices as decided; Reverse; a loop started by hand starts at the next bar while the song plays (see decision 2).
- Files: `ur_kit.c` (voice step and start), `upRoughTingParams.ts`, `UpRoughTingPanel.tsx` (bar wait light).
- Depends on: the tempo message of step 1. Proof: test "a 2-bar loop made at 85 BPM, song at 100: the loop ends exactly at the bar line; with slices its pitch is unchanged". Owner: jammy 85 BPM.zip at 95 BPM, three loops started by hand stay together.
- Folds in: TING-LOOP-IN-PATTERN (the open half).

### Step 4. Keys
- What: Keys on the front spreads the chosen pad over the twelve pads in the chosen scale and key (layout of T 92); Keys + Minus and Plus move the octave; the computer keyboard and MIDI play it in all twelve tones; a pattern can play a pad at pitch (decision 1).
- Files: `UpRoughTingPanel.tsx`, `UpRoughTingFront.tsx`, `upRoughTingKit.ts` (scale table: plain music theory, our own), `UpRoughTingSynth.ts` (note route). Core: none expected (`ur_key_on` takes the note).
- Depends on: step 0 (panel free). Can run beside steps 1 to 3: no shared file except `UpRoughTingSynth.ts`, where step 1 adds one message; agree on the owner of that file first.
- Proof: test "Keys on, major, key C, pad 5 pressed: the core gets the chosen pad with note root+7". Owner: bass sound, Keys, play a line; it records into the pattern and plays back at pitch.

### Step 5. Punch effects and the live loop
- What: a stage on the whole output with ten effects (T 119-128): stutter, pitch fall, bit reduction, low pass, high pass, main effect on everything, beat repeat, tape slow-down, pan sweep, octave shift at the next pass. Pressure = aftertouch, else the hold time (owner decision). The live loop (T 160-165) uses the beat-repeat buffer. Pads 0 and Enter: decision 3.
- Files: new `up-rough-ting/core/ur_punch.c`, hook in `ur_kit.c` after the effect, panel (Effects latch, T 118), MIDI routes `upRoughTing.punch.<n>` so a pattern or a controller can hold one.
- Depends on: steps 1 and 3 (bus, tempo). Proof: one test per effect (stutter repeats the last slice; pitch fall lowers the main frequency by pressure; bit reduction adds steps; and so on). Owner: Effects, hold pads over a running riddim.
- Folds in: audit rows 11-22; UP-ROUGH-TING-BUILD "punch effects".

### Step 6. Synth pads and sirens
- What: the ten synth sounds as presets of the full Hybrid voice (owner decision), two knobs each as in T 86, three sirens with pressure onto pitch and wobble speed; Sound + bottom-left pad then a digit; hold the pad and turn X or Y; the beacon mark on the display.
- Files: `ur_kit.c:214` (the refusal), Hybrid voice glue, `upRoughTingParams.ts` (synth block), panel. Loader: stored sound 1000 to 1009 fills the 183 empty pads.
- Depends on: Symphonie and stage 2 commits of the Hybrid if its core changes; step 0. Independent of steps 1 to 5 in sound, but it shares `ur_kit.c`: run it after step 3 or hand the file over.
- Proof: test "a pad with source Synth sounds, knob X moves the cutoff, pressure raises the siren's wobble". Owner: by ear; likeness to the box cannot be proven (no sound description exists).
- Folds in: TING-MATCH-THE-BOX step 3; audit rows 38, 39, 78-133.

### Step 7. Bounce and chop
- What: "Bounce to pad": the chosen pad (or everything that sounds) with effect is rendered into a new sound on an empty pad, for a hand-held time or for N bars (T 142-147). Equal chop of a sound onto the pads from the bottom left (T 148). Live chop only if decision 4 says so.
- Search first: the tracker's own render and slice tools (`export_slices`, `slice_instrument` exist in the MCP list; their code was not read for this plan). Reuse them; the front only starts them.
- Files: `UpRoughTingSynth.ts` (offline render of the worklet), `upRoughTingKit.ts`, panel.
- Depends on: step 1 (there is no effect to print before it). Proof: test "bounce of a pad with Reverb is longer than the dry sound and plays dry from the new pad". Owner: bounce a chord with reverb, switch the effect to Delay, both are heard.

### Step 8. Players' extras
- Note repeat on the front (Timing + pad), pressure and controllers 1 and 64, pitch bend, the half-beat choke rule, fader targets Low Pass, High Pass, Modulation (need the bus of step 1).
- Files: panel, `UpRoughTingSynth.ts`, `ur_kit.c`. Small items, one agent, after step 5.
- Proof: one test each. Owner: Timing + hat pad gives a roll in time.

### Step 9. Whole projects from a pack
- What: patterns of a pack project into tracker patterns, scenes into the order list, loop start list into notes on row 0. Loader rules stand in thoughts/shared/research/ep40-project-format-proven-2026-12-26.md (accept the 4-byte and the 6-byte pattern head by exact length, unknown bytes stay unknown).
- Files: `up-rough-ting/core/ur_pack.c` (reader in C, in the wasm, as the importer rule asks), `upRoughTingPacks.ts`, the tracker's import path (one load path).
- Depends on: nothing in the sound. Can run beside steps 1 to 6 if it owns `ur_pack.c` and its own build slot is agreed (same wasm: fold into the running step's build).
- Proof: the note count and positions of all 7 patterns of the factory file against the proven document. Owner: open the project, press Play.
- Folds in: TING-MATCH-THE-BOX step 2, TING-PACK-BROWSE (projects).

### What may run at the same time
- Lane core (one at a time, owns `ur_kit.c` and the wasm build): 1, 2, 3, 5, 6, 8.
- Lane front (owns the panel and front files): 0, then 4, then the front parts of 5 to 8 handed over step by step.
- Lane pack: 9 (owns `ur_pack.c`; its build is folded into the core lane's build).
- So at most: 1 beside 4 beside 9. Never two agents in `ur_kit.c` or in the panel.

## 4. Left out, and why

The tracker already does these; the instrument uses them and gets no second copy:
- Patterns, bars, pattern length, copy and paste of bars and patterns, undo: the pattern editor.
- Scenes and song: the order list. "A group dropped from a scene" = that channel empty in the pattern.
- Recording, count-in, metronome, quantise, quantise afterwards, swing, step edit, micro timing: the tracker's record mode, metronome, swing and cell editing. Record and Play on the front already drive the tracker (`UpRoughTingPanel.tsx:293`).
- Loop startup state: a note of the loop pad on row 0 of the pattern does the same job (`ur_song_on`). No stored state of our own (decision 5).
- Fader recording: the tracker's automation of the instrument's parameters.
- Saving and projects: the song file holds the instrument with its sounds (`UpRoughTingConfig.sounds`).
- Mute and solo of a group: channel mute and solo, when the groups sit on their own channels.
- Tempo, tap tempo, tempo from the input: the tracker owns the tempo. Tempo match from the input is left out.
- Sync, MIDI clock, MIDI out, per-pad MIDI channel: the host's audio and MIDI settings.
- Sampling from microphone or line: the sample editor records; the pad takes the result. Only the bounce is ours (step 7).
- Renaming sounds: the sound list can take it later; no value now.

Left out for other reasons:
- Live state (switching controls off for the stage): the teacher sees no use, and our front has no shift traps.
- Quick select of scenes and patterns by digit: the tracker's own keys.
- The maker's web tool, restore of factory content: not ours.
- 16 mono or 12 stereo voices: our count stays our own.
- Time stretch that keeps the pitch at any tempo: the owner chose pitch and slices; stretch costs too much on the 060.

## 5. What neither the tutorial nor the guide answers, and how to find out

| Question | How to find out |
|---|---|
| What punch pads 0 and Enter do | Lead in row UP-ROUGH-TING-BUILD: the Signal Sounds jam, punch chapter at 17:52; other videos; the comments under the tutorial part on punch effects (the teacher asks the viewers there). Not known whether the owner has a box: if yes, record both pads over a steady tone. |
| Rule of the bottom-left punch pad (octave up or down) | same recordings; until then our own rule, stated as ours |
| Delay times against the tempo (which divisions) | measure from a recording of a click through the box; else our own divisions |
| Swing range and unit; whether swing changes notes already recorded (T 58 against G 6) | not needed: the tracker's swing is used |
| Live loop: which knob is length (T 161 against G 6) | the missing start of part 14 is not the cause; a second look at the guide chapter 10.5 by the guide agent |
| Pitch bend range (T 175) | a MIDI recording on a box; else two semitones, the common default, stated as ours |
| Whether the choke group reaches across groups | the sysex documents in /Users/spot/Code/riddim/reference/ep-series-sysex/docs (pad record, mute group field) |
| What the fader target Time changes | same documents; else stays our own (shortens the sound) |
| How the ten synths sound | only by ear from videos; likeness stays open |
| The hand microphone's lever as an effect control | measured already from the microphone's own firmware (thoughts/spot/ting-microphone-effects-measured-2026-12-26.md); handle travel stays unknown |
| The beginnings of tutorial parts 1 to 7 | the owner transcribes the first minutes of those seven videos; expected content: the box tour, tempo mode, sound edit start, swing start |

## 6. Decisions for the owner (8)

OWNER ANSWERS 2026-12-26: 1 (c) pad and pitch on every note, like the box, in one instrument; Keys mode writes the pitch into the pattern by itself, nobody types it; 2 (a) next bar; 3 (a) leave empty; 4 (a) equal parts; 5 (a) a note starts it; 6 (a) build bounce; 7 (a) on the box, live; 8 (a) keys, punch effects, synths and sirens, bounce.
Fact for 1: a note record of the box holds pad AND pitch, all in one instrument (ep40-project-format-proven, note record byte 3; chords of three notes on one pad). (c) is the closest. A pad with its own MIDI channel is also played in pitch without keys mode (T 174), which is like (a).

1. **How a pattern plays a pad at pitch (Keys in a song).**
   - (a) An instrument setting "Keys pad": this Up Rough Ting plays one chosen pad over the whole keyboard; a second Up Rough Ting in the song holds the drums. Recommended. Trade-off: two instruments in the song for drums and bass; the sounds are stored once per instrument.
   - (b) Notes above the 48 pad notes (84 up) play the chosen Keys pad in pitch. One instrument, but only 44 notes and the pad choice is not in the pattern.
   - (c) An effect command in the pattern sets the pitch of a pad note. Exact, but hard to type.
2. **A loop pad pressed by hand while the song plays.**
   - (a) It starts at the next bar and a second press stops it at once. Recommended: loops stay together, as on the box. Trade-off: up to one bar of waiting.
   - (b) As today: starts at once from its beginning.
   - (c) As the box exactly: every loop runs silently from bar one, a press only opens it.
3. **Punch pads 0 and Enter, whose effect nobody could describe.**
   - (a) Leave both empty and say so on the display until a source is found. Recommended: fits "copy the box's twelve". Trade-off: ten of twelve.
   - (b) Two effects of our own on them (for example an echo throw and a spring splash), named as ours.
4. **Chop.**
   - (a) Equal parts onto the pads only. Recommended: small, and the sample editor has slicing for the rest.
   - (b) Also live chop by tapping pads while the sound plays.
   - (c) No chop on the front; the sample editor only.
5. **Loop startup state per pattern.**
   - (a) Not built: a note on row 0 starts the loop. Recommended: one way, visible in the pattern.
   - (b) Our own stored state per pattern, as on the box. A second place for song data.
6. **Bounce to pad (resample).**
   - (a) Build it on the front (step 7). Recommended: it is the teacher's answer to one effect at a time, and to voice count. Trade-off: one medium step.
   - (b) Leave it to the tracker's render to sample.
7. **Note repeat.**
   - (a) On the front (Timing + pad) for live play; in patterns the tracker's retrigger. Recommended.
   - (b) Only the tracker's retrigger.
8. **Order after step 3.**
   - (a) Keys, punch effects, synths and sirens, bounce (as written). Recommended: bass and chords first make a whole riddim.
   - (b) Sirens first: synths and sirens right after step 1.
   - (c) Punch effects first.

## 7. Open TING rows and where they went

| Row | In this plan |
|---|---|
| UP-ROUGH-TING-VOICE-WIRING, TING-DISPLAY-LIKE-THE-BOX, TING-CLICK-TEST, TING-LIST-RISKS, TING-LIST-OWNER-TEST | step 0 |
| TING-LOOP-IN-PATTERN | step 3 |
| TING-MATCH-THE-BOX step 2 / 3 / 4 | steps 9 / 6 / 1 and 2 |
| TING-PACK-BROWSE | step 0 (list), step 9 (projects) |
| UP-ROUGH-TING-BUILD (punch effects open) | step 5; ten of twelve are now described |
| TING-FIRMWARE-REFERENCE | done as far as planned; its unknowns are in section 5 |
| RIDDIM-BOX-CLONE (Amiga program) | not in this plan: after the DEViLBOX version. Every C step keeps to integer code so the 060 can run it. |
