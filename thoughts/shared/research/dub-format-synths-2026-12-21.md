---
date: 2026-12-21
topic: Dub deck sounds made by the loaded song's own chip
tags: [dub, chip-synths, furnace-dispatch, sid, amiga, opl, nes, ay, game-boy, sms, genesis, snes, pc-engine, pokey, scc, opll, opn, opm, vgm]
status: all chip families built and rendered offline; not yet heard in the app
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
| Sega Master System PSG | vgm; Furnace SMS songs | Furnace dispatch, SMS | built |
| Sega Genesis | gym, vgm; Furnace YM2612 songs | Furnace dispatch, YM2612 | built |
| SNES | spc; Furnace SNES songs | Furnace dispatch, SNES | built |
| PC Engine | hes; Furnace PC Engine songs | Furnace dispatch, PCE | built |
| Atari POKEY | sap, asap-native; Furnace POKEY songs | Furnace dispatch, POKEY | built |
| MSX SCC | kss without FM; Furnace SCC songs | Furnace dispatch, SCC | built |
| MSX OPLL | kss with FM, vgm; Furnace OPLL and VRC7 songs | Furnace dispatch, OPLL | built |
| PC-98 OPN | pmd, fmp, s98, tfmMusicMaker, vgm; Furnace YM2203, YM2608 and YM2610 songs | Furnace dispatch, YM2203 | built |
| X68000 OPM | mdx, vgm; Furnace YM2151 songs | Furnace dispatch, YM2151 | built |
| Furnace C64 songs | fur, dmf with a SID chip | GTUltra (`SIDDubSynths`) | built |

Selection rules for files that can hold several chips:

- VGM: the chip is read from the clocks in the file header. FM (the melody) goes before PSG: YM2612, then YM2413,
  then SN76489. Before version 1.10 the header has one FM clock for both chips: above 5 MHz it is a YM2612. Any
  other chip comes from the first instrument `VGMParser` made from the header, which also lists FM first.
  VGMs with only a chip outside that table (PC Engine, POKEY, NES, Game Boy, SCC) keep the WebAudio sounds.
- KSS: byte 0x0F of the header. Bit 0 is the FM unit (OPLL), bit 1 the Sega PSG, otherwise the SCC.
- Furnace songs: the first chip in the song's own chip list that has a family.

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

`DubBus._loadSidSynths()` was split out of `enableSIDMode()`: a Furnace C64 song uses the SID sounds without SID
mode, because SID mode also takes over the channel sends.

## Limits of the chips

- Sega PSG: nothing below 109 Hz, so basses and subs play one or two octaves up. Its white noise has three
  pitches, so the riser climbs in three steps.
- SCC: no noise channel. Noise is a voice whose wave is swapped for another random one on every tick.
- OPLL: one user patch per chip. It is the noise; the tuned sounds are ROM voices.
- POKEY and OPN: tone and noise share one voice, so the spring slam is falling noise without the tone.

## SID notes: two octaves too low until 2026-12-23 (fixed)

GoatTracker's lowest note byte is 0x60 (`gtultra-wasm/src/gcommon.h`, FIRSTNOTE) and is C-0, 16.4 Hz. The dub deck's
0x60 is C-2. `SIDDubSynths` sent dub notes unconverted; notes below 0x60 read past the frequency table and were
silent. `gtNote` in `SIDDubSynths.ts` now converts every tuned note (owner decision for bass and siren; the other
tuned sounds had the same fault). Noise sounds keep their GoatTracker byte.

Shipped GTUltra worklet and WASM, `src/engine/dub/__tests__/sidDubSynthsWasm.test.ts`:

| Sound | Dub note | Before | After | Peak before / after |
|---|---|---|---|---|
| Osc bass | 0x60 | 16.38 Hz | 65.40 Hz | 0.284 / 0.207 |
| Crush bass | 0x60 | 16.38 Hz | 65.40 Hz | 0.224 / 0.211 |
| Siren | 0x80 | 103.9 Hz | 413.8 Hz | 0.209 / 0.179 |
| Ping | 0x80 | 104.1 Hz | 413.8 Hz | 0.107 / 0.111 |
| Sub swell | 0x60 | 16.36 Hz | 65.40 Hz | 0.103 / 0.164 |
| Sub booster | 0x5d | silent | 55.1 Hz | 0 / 0.160 |
| Slam thump | 0x48, now 0x5d as the other chips | silent | 55.1 Hz | 0 / 0.160 |

GoatTracker's top note is G#7 (3322 Hz): the Screamer siren's sweep now stays on it at its top.

## Measured / not measured

`src/engine/dub/__tests__/chipDubSynthsWasm.test.ts` renders every sound of all 14 Furnace families with the shipped
WASM: audible, silent after release, loudest partial at the asked pitch, siren sweep without a new key-on, and
the peak within 25 % of the `peaks` table. All `peaks` are measured values. The first render showed the Sega PSG
two octaves high and PC Engine and SCC one octave high; `transpose` corrects that per channel.

`src/lib/autoFx/__tests__/loadedSongChip.test.ts` checks the selection with a real song per family. FMP has no
song in the repository, so only its registry key is mapped.

Nobody has listened to these sounds.

Only a browser can show: the lazy engine start, the chip reload after 10 s of silence, the level of a held sound
when another one fires, and the balance against the music.
