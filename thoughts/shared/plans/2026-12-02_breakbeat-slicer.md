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

### What remains

- "Any break" is NOT proven: every break available is an Amen variant. Think, Funky
  Drummer, Apache, Hot Pants, Skull Snaps are needed in the folder.
- Slicer misses hits at default sensitivity 0.65: the repo Amen gives 19 slices with none
  on the 16th ghost steps (7, 9, 11); the 4 kHz ROM Amen gives 3. Next: tune the adaptive
  threshold per band, then pin the Amen slice count.
- Class thresholds are measured on one break only.
- No ear check and no live UI check (DEViLBOX MCP was down): reverse slice playback, the
  rolls and the panel layout are unheard / unseen.
- Song tempo is not set to the break tempo; the toast shows the break BPM.
- Test reader takes PCM WAV only; aif / flac / mp3 in the folder are skipped.
- `addPattern` / `addToOrder` are not part of the one undo step that holds the cells.
