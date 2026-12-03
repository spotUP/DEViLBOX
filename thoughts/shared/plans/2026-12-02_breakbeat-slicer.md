---
date: 2026-12-02
topic: Breakbeat slicer for any break + chopped pattern generator (jungle first)
status: in progress (see Status at the end)
ledger: thoughts/spot/todos.md row BREAKBEAT-SLICER
---

# Breakbeat slicer + chopped pattern generator

Owner goal: "improve our beat chopper so it gets a world class breakbeat slicer, all
breakbeats not just amen. and when a beat is sliced i should be able to generate chopped
drum patterns with it". Follow-ups: reuse and improve the softsynth chop rules; piggy-back
on proven open source; "it needs to create awesome jungle drum tracks".

Finish line: a sliced break in the Beat Slicer panel has a Generate Pattern action that
writes an 8 or 16 bar jungle arrangement (fills, rolls, reverses, half-time switch) into
new patterns appended to the order list (existing patterns are never touched); analysis and generator are pure TypeScript with tests on the
real break in the repo.

## What exists today (measured, not assumed)

- `src/lib/audio/BeatSliceAnalyzer.ts`: one full-band spectral flux (FFT 2048, hop 512),
  mean + k*std threshold, zero-crossing snap, tempo from the median inter-onset interval.
  No hit classes, no bar count, no grid position per slice.
- `src/stores/instrument/sampleOperations.ts` `buildSlicedInstruments`: one `Sampler`
  instrument per slice (`sample.sliceStart/sliceEnd` reference the source sample). This is
  the output the generator uses.
- `src/engine/ToneEngine.ts` plays `sliceStart/sliceEnd`, but ignores `sample.reverse` on
  a slice (the flag exists in the type, nothing reads it).
- Softsynth in DEViLBOX (`src/engine/uprough/`): `hitPlacement.ts` holds the groove
  templates, the xorshift `Lfsr`, the step-accent rule and the swing rule.
  `r2Events.ts` only carries chop triggers as host records; DEViLBOX has NO chop generator.
- Softsynth in the demo system (`/Users/spot/Code/UpRough/Up_Rough_Demo_System`, read
  only): `tools/breakchop.py` and `tools/rom_sample_match.py` hold the chop rules.
- Real breaks in the repo: only `public/data/samples/packs/juggle-records/amen_break_175.wav`
  (4 bars, 175 BPM, 44.1 kHz stereo). `st-02/break.wav` is a single snare-like hit. The
  `*.f32.wav` files beside the Amen are softsynth hip-hop bars, not breaks. Think, Funky
  Drummer, Apache, Hot Pants and Skull Snaps are NOT in the repo, so "any break" is proven
  on one break only. The owner has to drop the others in for an ear check.

## a) Slicer quality for any break

1. Onsets: three-band spectral flux (below 200 Hz, 200 Hz to 4 kHz, above 4 kHz). Each
   band is normalised by its own peak before the bands are summed, so a kick under a loud
   ride and a ghost snare under a hat both make a peak. Same adaptive threshold and
   sensitivity control as today. Zero-crossing refinement stays.
2. Tempo and bars: autocorrelation of the onset envelope with a log-normal tempo prior
   gives a first tempo. A break loop is a whole number of bars, so the bar count
   (1, 2, 4, 8, 16) whose loop tempo is nearest that estimate wins and the tempo becomes
   exact: `bars * 240 / duration`. Downbeat = loop start (breaks are trimmed loops; a
   manual slice at the real downbeat is the escape hatch, not built).
3. Grid position per slice: 16 steps per bar, `step = floor(position + 0.35)`: a hit up to
   0.65 of a step late (swung off-beat) still belongs to its step, a hit up to 0.35 early
   belongs to the next.
4. Hit class per slice (kick / snare / hat / ghost) from band energy of the attack window
   (first 4096 frames). Shares are of the POWER spectrum, thresholds measured on the repo
   Amen (hat: above-4 kHz share over 0.6; kick: sub-200 Hz share over 0.35; ghost gate 0.35
   from the demo). The demo thresholds on whole-slice magnitude read every Amen slice as a
   hat (kick sub share 0.2 by magnitude under the ride, 0.7 by power). `other` is not a separate class:
   the demo rule has no such case, everything that is not kick/hat/ghost is a snare-type
   accent.
5. Manual nudge / add / remove unchanged. Classes and grid positions are computed again at
   Generate time from the slices as they are then, so manual edits always count.

## b) Pattern generator

- Output: the existing sliced-instrument path. One instrument per slice; a cell is the
  instrument's base note (typed note, `docs/FORMAT_TYPED_NOTE_GRID.md`: no transpose baked
  in except the pitch-up roll, which is a real typed pitch). 16 rows per bar.
- Owner decision 2026-12-02: written into NEW 64-row patterns (2 for 8 bars, 4 for 16)
  appended to the end of the order list, on the cursor channel. No existing pattern is
  changed. The cells are one undo step (`multiPatternEdit`); the format-limit dialog of
  `addPattern` / `addToOrder` can stop the append, the panel then says so and writes nothing.
- Jungle (default, flagship): the break keeps its identity. Each bar starts from a source
  bar of the break at its own steps, then edits:
  - backbone: kick on step 0, snare on steps 4 and 12 are never moved or removed;
  - offset re-order: a beat (4 steps) is replaced by another beat of the break;
  - stutter: a slice repeats on the next step;
  - ghost fills (density above half) and thinning (density below half);
  - one reversed snare swelling into an anchor (steps 3, 7, 11, 15) on some bars;
  - half-time switch-up for two bars in the second half of an 8 bar phrase;
  - bar 4 fill: 1/16 snare roll, pitch up one semitone per hit, last two steps 1/32 retrig;
  - bar 8 fill: accelerating roll from step 8 (1/8, then 1/16, then 1/32), pitch rising;
  - odd bars get seeded mutations (replace same class, swap neighbours), backbone protected.
- Other styles (same pipeline, base bar from a class grid instead of break positions):
  Drum and Bass (two-step), Half Time, Boom Bap (swing as note delay from the softsynth
  groove template).
- Deterministic: same seed, slices and controls give the same pattern (softsynth `Lfsr`).
- Effects used: `E9x` retrigger (1/32 hits), `EDx` note delay (swing), volume column for
  accents and ghosts. Reverse = a second instrument per reversed slice with
  `sample.reverse`, which ToneEngine now honours on slices.

### Defaults picked (owner not asked, change here)

| Control | Default | Range |
|---|---|---|
| Style | Jungle | Jungle, Drum and Bass, Half Time, Boom Bap |
| Length | 8 bars | 8, 16 |
| Density | 0.5 (the break as played) | 0 to 1 |
| Variation | 0.6 | 0 to 1 (0 = the break looped, fills only) |
| Seed | 1 | integer; "New Seed" button rolls it |
| Rows per step | 1 (16 rows per bar) | fixed |
| 1/32 retrigger | `E9x`, x = half the song speed | fixed |
| Ghost gate | 0.35 of the loudest slice | fixed (demo rule) |

## c) Shared rule module

- `src/engine/uprough/` stays the one home of softsynth rules. `hitPlacement.ts` keeps
  `GROOVE_TEMPLATES`, `Lfsr` and gains an exported `stepAccent(step)` that
  `drumHitPlacement` itself calls (same arithmetic, reference tests stay bit-equal).
- New `src/engine/uprough/chopRules.ts`: the demo-system chop rules DEViLBOX lacked, as
  data and small pure functions. The slicer and the generator import from here and from
  `hitPlacement.ts`; nothing is copied into `src/lib/audio`.
- The softsynth keeps its renderers, hit placement, humanize and the R2 event records
  untouched.

### Demo-system rules DEViLBOX lacked (ported into chopRules.ts)

| Rule | Demo source |
|---|---|
| Kick / snare / hat by sub-200 Hz share, above-4 kHz share, centroid | `breakchop.py` `_classify_slice` |
| Ghost = quieter than 0.35 of the loudest slice | `rom_sample_match.py` `classify_slice_drums`, `DRUM_HIT_GATE` |
| Style step grids: jungle and boom bap ported; golden era and trap not ported. Drum and Bass (two-step) and Half Time grids are DEViLBOX additions | `breakchop.py` `rhythmic_chop_break` `STYLE_PATTERNS` |
| Never-empty class pools, no immediate slice repeat | `rom_sample_match.py` `gen_bar_pairs` |
| Density bias (rests to ghosts above 0.5, hits to rests below) | `gen_bar_pairs` |
| Stutter repeat on the next step, 1/32 drag on a late fill | `gen_bar_pairs` |
| One reversed snare per bar on steps 3/7/11/15 | `gen_bar_pairs` |
| Bar-4 turnaround, per-bar stream `Lfsr(seed * 449 + bar)` | `breakchop.py` `chop_bar_triggers` |
| Backbone steps 0/4/8/12 protected in mutations | `rom_sample_match.py` `_mutate_chop_bar` |
| Accelerating snare roll into the drop | `rom_sample_match.py` `_add_buildup_roll` |

Not ported (no tracker equivalent or out of scope): tape-stop, per-role low-pass and chop
filter envelope, choke release, sample-age colour, the weighted token grammar table
(`_CHOP_GRAMMAR` per-step weights; the break's own positions replace it for jungle).

### Improvements to backport to the demo system later

- Classify on the attack window, not the whole slice (a long slice with a hat tail reads
  as a hat there).
- Three-band flux onsets instead of the 5 ms envelope difference in `slice_break`.
- Bar count and exact tempo from loop length.
- Break-identity base bar (source positions) with protected backbone, half-time switch,
  bar-8 accelerating fill in the pattern domain.

## Prior art used

| Source | Licence | What is taken |
|---|---|---|
| librosa `onset.onset_strength_multi`, `beat.tempo` (Ellis 2007, "Beat Tracking by Dynamic Programming") | ISC | Per-band onset strength; tempo from onset autocorrelation with a log-normal prior. Algorithm re-implemented from the published method, not a line port. |
| aubio `specflux` + adaptive peak picker | GPL-3.0 | Already the shape of the existing detector (flux, moving threshold, minimum inter-onset gap); kept. |
| ReCycle / Ableton "slice to MIDI" convention | (idiom) | Loop = whole bars, one note per slice, slices mapped in order. |
| Jungle tracker idioms (OctaMED / ProTracker Amen edits) | (idiom) | Retrigger rolls, pitch-up rolls, offset re-ordering, reversed snare. |
| Up Rough demo system `breakchop.py`, `rom_sample_match.py` | owner's own | Rules in the table above. |

`essentia.js` is in `package.json` but is AGPL and WASM; not used (GPL-3.0-or-later
project, and the brief forbids a WASM dependency for this). BTrack (GPL-3.0) was
considered for beat tracking; a loop of whole bars does not need a beat tracker. No new
npm dependency.

## Status

- [x] Step 1: this plan.
- [x] Step 2: implementation.
  - `src/engine/uprough/chopRules.ts` (new, shared rules), `hitPlacement.ts` exports
    `stepAccent` (reference test `hitPlacementMatchesTheReference` still green).
  - `BeatSliceAnalyzer.ts`: three-band onsets, `estimateLoopBars`, `analyzeBreak`.
  - `BreakPatternGenerator.ts` (events + cells), `breakPatternToTracker.ts` (store glue),
    `ToneEngine.ts` plays `sample.reverse` on a slice, `BeatSlicerPanel.tsx` "Generate
    Chopped Pattern" block.
  - Test `src/lib/audio/__tests__/breakChopOnRealBreaks.test.ts` on the repo Amen;
    `BREAKS_DIR=<folder>` adds every break-named PCM WAV of a folder, read in place.

### Measured on real breaks (2026-12-02)

Repo Amen (`amen_break_175.wav`): 4 bars, 175.0 BPM, 19 slices, kick / snare / hat all
found; bar 2 reads kick on step 0, snare on steps 4 and 12.

Owner folder `/Users/spot/Downloads` (file names only; read in place, nothing copied):

| File | Result |
|---|---|
| `amen-break-chop_C_major.wav` | 1.50 s, 1 bar, 160.0 BPM, 4 slices (kick 2, snare 2) |
| `amen_rom_UNI_4k_ks13.wav`, `amen_rom_UNI_4k_ks13-1.wav` | 5.48 s, 4 bars, 175.2 BPM, only 3 slices: under-sliced |
| `chopped-amen-break_165bpm_D_minor.wav` | 2.91 s, 2 bars, 165.0 BPM, 23 slices (kick 6, snare 12, hat 5) |
| `if-you-really-like-to-rock-the-funky-beat.wav` | 2.44 s, 1 bar, 98.2 BPM, 9 slices (kick 0, snare 8, hat 1); likely a vocal phrase, not a break |

### Step 3: slicer ghost hits, tempo, undo (2026-12-02)

- [x] Slicer: rate-scaled frames (46 ms frame, 11.6 ms hop at any rate; the fixed
  2048/512 broke 11025 Hz files), log1p magnitude per band, local-median threshold
  (0.25 s) plus margin `0.18 - 0.17 * sensitivity`, onset refined to the 2.5 ms block
  with the largest energy rise. Test pins the repo Amen at 41 slices, bars 1-2 on steps
  0 2 4 6 7 8 9 10 12 14 15, every slice within 0.25 step of the grid.
- [x] Generate sets the song tempo through `useTransportStore.setBPM` (its own format
  limit dialog); the toast says so.
- [x] New patterns, order entries and cells are one `multiPatternEdit` undo step;
  pattern and position limits are checked first.

| Break (default sensitivity 0.65) | Slices before | Slices after |
|---|---|---|
| Repo `amen_break_175.wav` | 19, no ghosts | 41, 0 off grid |
| `amen_rom_UNI_4k_ks13.wav` (11025 Hz) | 3 | 47, 3 at 0.25 step (late kicks) |
| `chopped-amen-break_165bpm_D_minor.wav` | 23 | 23 |
| `amen-break-chop_C_major.wav` | 4 | 7 |

Finding: the repo Amen has no ghost on step 11 (onset 0.078, the same as empty steps);
ghosts are on 7 and 9 only.

### NAS sweep: any break, not just Amen (2026-12-02)

`tools/breaks-sweep.ts` (read in place, BREAKS_DIR / BREAKS_LIST, `--only`, `--failed`)
runs the product `analyzeBreak` over 139 files, all 44.1 kHz. Fail rules: BPM off the
file-name BPM by more than 2 % (double / half flagged, not failed), fewer than 5 or more
than 20 slices per bar, more snares on steps 2/6/8/10/14 than on 4/12.

| Folder | Files | BPM ok | Clean before | Clean after fixes |
|---|---|---|---|---|
| 15 KAN Apache | 56 | 56 | 46 | 56 |
| 18 KAN Funky Drummer | 21 | 21 | 13 | 17 |
| Zero-G VOL 2 (seed 1, 30) | 30 | 27 (+2 double) | 23 | 24 |
| Zero-G VOL 3 (seed 1, 30) | 30 | 20 (+5 double, 2 half) | 18 | 18 |
| amen-break pair | 2 | 1 (other has no file BPM) | 0 | 1 |

Fixes: snares under 0.6 of the loudest snare's peak are ghosts (ride on step 8 and
ghosts on 7 / 9 peak at 0.42..0.59); the classifier's attack window is 0.093 s at any
sample rate (power of two: 4096 at 44.1 kHz, 1024 at 11.025 kHz); slice instruments
Generate makes are in its undo step and are removed again when Generate is cancelled.
chopRules.ts unchanged.

### What remains

- BPM fails are "Cut" clips of 1/4 or 3/4 bar and one 4.5-bar loop: `estimateLoopBars`
  only allows 1/2/4/8/16 whole bars. Fractional bars would change the generator.
- Ride heuristic still flags 19 files (Funky 4, ZG2 5, ZG3 9, amen 1); on Apache the
  off-beat "snares" are bongos, so the heuristic itself is crude.
- KAN TopsEnhanced files have the kick filtered out (sub share 0.02): no kicks found.
- Bare `amen-break.wav` reads 92.2 BPM over 2 bars (5.2 s); may be a 3-bar edit.
- No ear check and no live UI check (devilbox-tracker MCP down).
- Test reader takes PCM WAV only; aif / flac / mp3 are skipped.
- No unit test drives `writeChopPattern` undo (needs stores + fetch); undo of
  `InstrumentChange before: null` is the shared multiPatternEdit path.

## Round 2: slicer and generator improvements (owner decisions 2026-12-02)

Owner picked every offered item. Tempo decision: Generate keeps setting the song tempo to
the break tempo (no re-pitch mode, no dialog).

Precondition (in flight, agent a84d8732): slice instruments must play their own slice, and
the "Sample offset (9xx)" slice method exists. Nothing below starts before that lands,
because every phase touches `BeatSlicerPanel.tsx` / `breakPatternToTracker.ts`.

Build order. Each phase is one agent, one commit set, one owner test. Phases touch the same
panel, so they run one after another, never side by side.

### Phase A: slices you can trust (slicer)
1. Edit markers by hand: drag a marker, click the waveform to add one, delete the selected
   one. Writes through the same `onSampleChange` path as Detect (single source of truth).
   Closes ledger row SLICER-GAP "manual drag missing".
2. Hit type shown and editable: Kick / Snare / Hat / Ghost / Other per slice, in the list
   and as marker colour (decorative palette exception, like channel colours). The label is
   stored on the slice (`BeatSlice`), `analyzeBreak` uses a stored label before its own
   guess. A hand-set label survives Detect only when the marker itself survives.
3. Click-free cuts: snap a cut to the nearest zero crossing inside a small window; a 1-2 ms
   fade-out at slice end in playback and in exported/cut audio. In 9xx mode the 256-frame
   snap wins over zero crossing (state this in the panel help line).
4. Odd-length loops: Bars and Tempo are typed fields beside the detected values; allowed
   bars include quarter steps (0.75, 3, 4.5). `estimateLoopBars` gives the default only.
   Generator consequence: a source "bar" may be shorter than 16 steps; `analyzeBreak` maps
   slices to steps from typed bars, and bars with fewer than 16 steps are not used as jungle
   source bars (class grid fallback).

### Phase B: generator workflow
1. Regenerate in place: the panel remembers the patterns/order entries/instruments of its
   last Generate (ids held in component state plus a marker on the undo step). Generate
   again replaces them in one undo step. If the owner edited those patterns since, append
   instead and say so in a toast (never destroy hand edits).
2. Typed seed: number field beside New Seed. Closes SLICER-GAP "seed not typeable".
3. Listen before writing: Preview plays the generated events from the panel through the
   same slice playback path (`previewSlice` scheduling at the break tempo); the song is not
   touched. Stop button; preview stops on panel close.
4. Lock hits, reroll rest: a 16-step by N-bar grid in the Generate section showing the
   events (colour = hit type). Click a step to lock it; `generateChopPattern` gets
   `locked: ChopEvent[]` and keeps them, backbone rule still applies. Locks clear when
   slices or bars change.

### Phase C: musical range
1. Separate fill controls: Rolls, Reverses, Stutter, Half-Time Switch as own knobs (0 to 1).
   Variation stays as the mutation amount only. Defaults reproduce today's output for
   Variation 0.6 so old seeds keep their pattern (test pins this).
2. More styles: Breakcore, Footwork, Garage Two-Step, Hardcore, as new rows in
   `chopRules.ts` (`CHOP_STYLE_STEPS` plus per-style fill rules). Reference grids come from
   named prior-art sources, listed in "Prior art used"; no invented grids.
3. Pitch tricks: pitched-down snare (typed lower note), pitch drop on a phrase's last hit
   (portamento-down effect of the active format), time-stretch stutter (run of short hits
   with rising 9xx offsets inside one slice; in separate-instrument mode the run uses the
   source instrument with 9xx). Each trick has its own amount in the fill controls and is
   skipped, with a one-line note, when the active format lacks the effect.
4. Split onto channels: Kicks / Snares / Hats on three channels starting at the cursor
   channel (fewer free channels: fold hats then snares back onto the cursor channel and
   say so). Off by default so 4-channel formats keep working.

### Tests per phase
- A: marker add/move/delete writes the sample once; stored hit type reaches `analyzeBreak`;
  cut frames sit on a zero crossing; typed 0.75 / 4.5 bars give the expected tempo.
- B: second Generate leaves pattern count unchanged; hand-edited patterns are appended to,
  not replaced; same typed seed gives identical cells; locked events survive a reroll.
- C: default fill controls give byte-identical cells to the pre-change generator for the
  pinned seeds; each new style keeps the backbone rule; split mode never writes two notes
  in one cell.

### Owner test (each phase)
LOCAL http://localhost:5174/?quiet, sample instrument with a break, Sample Editor > Slicer.
Steps and PASS text are written into the ledger row when the phase lands.

### Status
- [ ] Precondition: slice playback fix + 9xx mode (agent a84d8732)
- [x] Phase A (2026-12-03, partial: marker drag + marker colours not done)
- [ ] Phase B
- [x] Phase C (2026-12-03, agent a64d65f9: type-check rc 0, chop tests 25/25)
