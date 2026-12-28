# Up Rough Ting: gap plan against the source, 2026-12-28 (lane tinggap)

Plan: `thoughts/spot/ting-gap-plan-2026-12-26.md`. Base: HEAD 64ec4dc146. Proof is read in the source from the panel to the
engine, or is a landed commit; line numbers of `ur_kit.c` are those of HEAD (the file has uncommitted work of another lane).
Nothing here was heard or seen in a browser by this lane. "Built" is not "sounds like the box".

## Section 2, the 18 rows

| Row | State now | Proof | Missing |
|---|---|---|---|
| 1 Main effect, group send | built | eda63cad9b, 7fab7e65ee, 46272e0ec2 (several at once), 2cf607aebb | box view showed "Off" while effects of the desktop view sound: fixed here. Delay divisions are our own |
| 2 Output compressor | built | d36d350462; `ur_fx.c:414-420` (Drive, working tree) ; test upRoughTingMaster | a mark on the display (design) |
| 3 Sidechain | built | d36d350462; `ur_kit.c` 75, 380, 526, 829 | nothing known |
| 4 Punch effects | 10 of 12 built | 46272e0ec2, acb19f30bc; `useTingPunch.ts`; `ur_kit.c:1113` | pads 0 and Enter empty by owner decision 3a; MIDI pressure does not reach punches |
| 5 Synth pads, sirens | built as our own sounds | d36d350462, 0af78c16aa | synth pads of a project stay empty (row 15); likeness only by ear |
| 6 Keys | built | fa7afdb6df, b665bbcc44, 9c79a0b9fc | nothing known |
| 7 Loops in time | built | 2038743872, 321ca74290; `ur_kit.c:209, 611` (reverse) | Pitch and Tune do nothing on a loop in time without slices: owner decision |
| 8 Choke | built | `ur_kit.c:552-554, 880`; test upRoughTingExtras:181 | whether the box chokes across groups is unknown |
| 9 Fader targets | built | `ur_kit.c:890` Time, `1139-1140` filters, `864` Modulation | the filter drawing still carried the "no sound yet" ring: fixed here |
| 10 Bounce | built, desktop view | 3bba9a52a0 | not in the box view (design) |
| 11 Chop to pads | equal parts built, desktop view | 0af78c16aa | live chop (owner chose equal parts, 4a); not in the box view (design) |
| 12 Note repeat | built, desktop view | 0af78c16aa; `useTingRepeat.ts` | loudness by pressure; not in the box view (design) |
| 13 Live loop | built, desktop view | 2ef960693a; test upRoughTingLive | not in the box view (design) |
| 14 Pressure, MIDI controllers | built | `useMIDIStore.ts:211` forwardRawMidi and `:194` routeTrackerPitchWheel, `UpRoughTingSynth.ts:258-269`, `ur_kit.c:638, 846, 855-859` | nothing known; not tried with a keyboard |
| 15 Whole projects | sound of each pad, start loops | d287b61e49; `ur_pack.c read_project` | patterns, scenes, pad changes, the 183 synth pads. All need the C reader |
| 16 Sound list, pack use | built | 5ad772f298, f165008016, e9ac7e568a | sounds left out of a pack of more than 48 are gone after a page reload; owner test |
| 17 Display marks | drawn and wired | 89ec40f539, `UpRoughTingPanel.tsx` `display` | marks for empty pattern, undo, compressor, synth pad, loop, stretch, mono/stereo (design) |
| 18 Voice count | none needed | plan | none |

## Section 3, the steps

| Step | State now | Proof | Missing |
|---|---|---|---|
| 0 close rows in flight | landed | 260e8fae44, 89ec40f539, 5ad772f298 | owner tests |
| 1 bus, send, delay, reverb | done | eda63cad9b, dedaec3d36 | |
| 2 five effects, compressor, sidechain | done | 7fab7e65ee, d36d350462 | |
| 3 loops in time | done | 2038743872, 321ca74290 | Pitch decision |
| 4 Keys | done | fa7afdb6df, b665bbcc44 | |
| 5 punch, live loop | done, live loop only on the desktop view | acb19f30bc, 2ef960693a, 8e34df568d, 32a4421125 | box view |
| 6 synth pads, sirens | done | d36d350462, 0af78c16aa | |
| 7 bounce, chop | done on the desktop view | 3bba9a52a0, 0af78c16aa | box view |
| 8 extras | mostly done | d36d350462, 0af78c16aa | repeat loudness, display marks |
| 9 whole projects | partly | d287b61e49 | patterns, scenes, pad changes, synth pads |

## The 13th sound (TING-CLICK-TEST)

Solved in source: sounds fill free pads (e9ac7e568a), and the pack stays open per instrument, so a sound left out can be
taken from the list (5ad772f298). Tests in upRoughTingKit.test.ts and upRoughTingPanel.test.tsx. The check on a fresh load
in a browser is still open. Not in the song: the sounds left out of a pack of more than 48; after a reload the pack must be
opened again, and the message does not say so.

## Changed by this lane (TypeScript only)

1. Box view, Tempo: digits, line and Knob X showed and turned a stored value that the synth replaces by the song tempo.
   They now show and set the song tempo, as a real beat (speed counted).
2. Box view, Effect: names an effect that is on, also after the desktop view switched it.
3. Desktop view: the "no sound yet" ring beside the group filter drawing was fixed there; the filters sound.
4. Open a project over synth pads: an earlier synth pad stayed and played instead of the project's empty pad.

Left: a MIDI route `upRoughTing.master.tempo` still writes the stored tempo that nothing plays. Read, not tested.

## Patch that needs the C core (not applied)

`/Users/spot/.claude/jobs/94249c85/tmp/tinggap/project-synth-pads.NEEDS-CORE-AND-WASM-BUILD.patch`: a project gives its synth
pads their number, and each gets our preset of the same place. Source of the numbers: riddim `ep-series-sysex/docs/ep40.md`,
"Supertone synth pads" (stored 1000 to 1009 = engines 0 to 9). The sounds are our own, and the two knobs of the pad are not
read. C part syntax-checked, applies on the tree with the four changes above; not built, no test run. Copy it before the
scratch folder is cleaned.

## For the design agent

- Box view: Live loop, Chop, Bounce, Note Repeat have no place.
- Display: the seven marks of row 17.
- Brand plate: the legend "No sound yet" explains a ring that no control carries now.
- `PLAN` in `UpRoughTingDesktop.tsx:133-136` looks unused; not removed.

## Owner decisions still open

- TING-LOOP-PITCH-DECISION: keep Pitch and Tune without effect on a loop in time and mark the knobs, or start Loop pads with slices.
