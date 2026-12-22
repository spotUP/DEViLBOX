---
date: 2026-12-21
topic: Dub deck sounds made by the loaded song's own chip
tags: [dub, chip-synths, furnace-dispatch, sid, amiga, opl, nes, ay, game-boy]
status: code written, not yet tested, peak table open
---

# Dub deck sounds per format

Goal: every sound the dub deck generates comes from the chip family of the loaded oldskool song. Modern
formats keep the WebAudio sounds.

## Table A: generated sounds

| Sound | Trigger in `DubBus.ts` | Chip branch before | Chip branch now |
|---|---|---|---|
| Siren | `startSiren` | SID | SID + chip families |
| Osc bass | `startOscBass` | SID | SID + chip families |
| Crush bass | `startCrushBass` | SID | SID + chip families |
| Sonar ping | `firePing` | SID | SID + chip families |
| Snare / noise burst | `fireNoiseBurst` | SID | SID + chip families |
| Sub swell | `fireSubSwell` | SID | SID + chip families |
| Radio riser | `fireRadioRiser` | SID | SID + chip families |
| Sub harmonic blips | sub harmonic detector (`fireSub`) | SID | SID + chip families |
| Spring slam excitation | `slamSpring` | SID | SID + chip families |
| Spring kick | kick into the spring | none | none (open) |
| Tubby scream seed | feedback seed | none | none (open) |

The vinyl/tape noise bed is an effect of the bus, not a played sound, and was not examined.

## Table B: chip families

| Family | Formats (registry key) | Engine | State |
|---|---|---|---|
| C64 SID | c64sid, goatTracker, sidFactory2, cheesecutter, sidWizard | GTUltra (`SIDDubSynths`) | existed |
| Amiga Paula | everything `loadedSongFamily()` calls `amiga`; Furnace Amiga songs | Furnace dispatch, platform 18 | built |
| AdLib OPL | adplug; Furnace OPL songs | Furnace dispatch, OPL3 | built |
| NES | nsf, ned, famitracker; Furnace NES songs | Furnace dispatch, platform 8 | built |
| AY / YM | ym, sndh, ay, ayStructured, pt3, zxtune; Furnace AY songs | Furnace dispatch, platform 17 | built |
| Game Boy | gbs; Furnace GB songs | Furnace dispatch, platform 6 | built |
| Atari POKEY | sap, asap-native | Furnace dispatch has POKEY | open |
| SNES, PC Engine, SMS/Genesis, MSX (SCC, OPLL), PC-98 OPN, X68000 OPM | spc, hes, gym, tfmMusicMaker, kss, pmd, fmp, s98, mdx | Furnace dispatch has the chips | open |
| VGM | vgm | many chips; needs the chip read from the file header | open |
| Furnace C64 songs | fur, dmf with a SID chip | SID mode is not switched on for them | open |

Software synths (sunvox, v2m, pxtone, organya, protrekkr, cpsycle, ixalance) are modern: WebAudio.

## Design

- `src/engine/dub/chipDubSynths.ts`: the `ChipDubSynths` interface (`SIDDubSynths` fits it unchanged), one
  data entry per chip, and a pure builder that turns a sound into timed Furnace dispatch commands.
- `src/engine/dub/FurnaceDubSynths.ts`: plays those commands on its own dispatch node
  (`FurnaceDispatchEngine.createDetached()`), so no song voice is taken. All chip sound is Furnace's C++ in WASM.
- `src/lib/autoFx/loadedSongChip.ts`: the one selection point. Order: the Furnace song's own chip list, then the
  format registry key, then `loadedSongFamily()` for the Amiga.
- `DubBus._chipSynths()`: the one place the deck asks. It returns null, and the WebAudio sound plays, while the
  engine loads, after a failure, and for modern songs.
- The chip is destroyed after 10 s without a sound. The worklet returns at once when it has no chip.
- Firing again on a busy channel drops its queued commands (`cancelScheduled`, new worklet message; no WASM build).
- Level: the measured peak of each sound is scaled to `generatedPeak()` of its dub move. The chip has one output
  gain, so a held sound follows the level of the newest sound.
- The channel volume steps and pitch steps run at 60 Hz, as a chip driver does.

## SID 303 as a base (owner lead)

Verdict: no. `src/lib/gtultra/sid303.ts` compiles 303 knobs to GoatTracker tables; it only means something on a
SID. Its rule "own chip instance, never a song voice" is used here. Its other idea, moving the SID siren sweep
from a timer into GoatTracker tables, still stands for the SID siren.

## Noticed, not changed

GoatTracker's lowest note byte is 0x60 = C-0 (`gtultra-wasm/src/gcommon.h` FIRSTNOTE), about 16 Hz.
`SIDDubSynths` calls 0x60 "C-2" and plays its bass there; sub booster and slam use bytes below 0x60. The SID bass
sounds may therefore sit two octaves lower than meant. From reading only. The new chips use the intended scale
(0x60 = C2, 65 Hz).

## Measured / not measured

See the test `src/engine/dub/__tests__/chipDubSynthsWasm.test.ts`.

State at hand-over 2026-12-22: nothing has run yet; the jobs were queued behind other sessions. No sound has
been rendered or heard. The chip patches are written from the Furnace platform sources only.

**The `peaks` tables in `chipDubSynths.ts` are placeholders (all 1).** Until they hold measured values, the chip
sounds play too quiet or too loud, and the peak checks in `chipDubSynthsWasm.test.ts` are expected to fail.

To finish:
1. `grep 'chip-dub]' <scratch>/dub-format/chip.rc.log` gives the measured peak of every sound. Put them in `peaks`.
   Fix any patch that is silent, does not stop, or plays the wrong siren pitch.
2. Run that test again, then check `dub.rc.log` (existing dub tests) and `tsc.rc.log` (type-check).
3. Commit by path; the file list is in the ledger row DUB-DECK-FORMAT-SYNTHS.

Only a browser can show: the lazy engine start, the chip reload after 10 s of silence, the level of a held sound
when another one fires, and the balance against the music.
