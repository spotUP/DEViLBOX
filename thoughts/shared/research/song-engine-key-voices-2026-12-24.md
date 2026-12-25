# Song engines: one key voice shared by all instruments (2026-12-24)

Ledger row: SONG-ENGINE-KEYS-SHARE-ONE-VOICE. Fixed so far: Quadra Composer (no audible effect in the app, see the last column of the table), SidMon2, Jxs, AmigaHybrid, RonKlaren, Voodoo, ProTrekkr, Digital Mugician, InStereo 2, DeltaMusic2.

## Symptom

Hold a key on instrument A, then tap a key on instrument B: A falls silent. The census measured 36 song
engines. 30 gave 0.00-0.01 of the held sound afterwards, Jxs 0.77, DeltaMusic2 0.81. SoundControl and
BeRoTracker gave no held sound to measure.

## Root cause: in each player, not in shared code

Each replayer has one hardcoded audition voice. In Quadra Composer (old source) `qc_note_on` always wrote
`channel_info[0]` / `channels[0]` (`quadracomposer-wasm/src/quadracomposer.c:1481-1483` at 701f84cefa), and
`qc_note_off` muted `channels[0]` whichever key was let go.

The shared layer had a second, smaller limit: `WholeSongKeyboardSynth` remembered one held note and its
`noteOff` did not say which instrument ended. That is fixed once, in the shared file. An engine opts in with
`keyVoicePerInstrument`; an engine without it behaves as before.

## What the original editors did

Not confirmed. The project's documents do not settle it: `QuadraComposer.txt` describes only the file format,
and the SoundFX, Digital Mugician and StoneTracker texts were searched without finding a statement about
audition voices. ProTracker-style editors generally play a key on the cursor's channel, so sound on other
channels goes on (general knowledge, not checked against these editors). Several originals may therefore also
have had one audition voice per channel. The change here is a DEViLBOX keyboard feature, not a fidelity fix.

## The pattern (Quadra Composer)

1. C player: `qc_key_voice()` picks a voice: the instrument's own, else a free one, else the oldest.
2. C player: note off takes an instrument (-1 = all) and returns whether another key is still held.
3. Worklet: passes the instrument on, and leaves key mode only when no key is held.
4. Engine class: `keyVoicePerInstrument` returns true; `noteOff(atTime, instrument)` posts the instrument.
5. Test: `src/engine/__tests__/songEngineKeyVoicePerInstrument.test.ts` (real worklet and WASM).

Limit: as many held instruments as the replayer has voices (4 on Paula). A fifth takes the oldest.
Song playback must stay sample-identical: render the old and the new WASM and compare.

## The pattern for players with a preview copy (Digital Mugician, InStereo 2, DeltaMusic2)

Their keys play on a second copy of the module, apart from the song. `public/shared/keyVoices.js` keeps up to four
such copies in the worklet, one per held instrument; the C player and the WASM are unchanged. With no song loaded,
each copy is that instrument's own one-instrument module (`configKeyboardCopy.ts`).
Test: `src/engine/__tests__/songEngineKeyVoicePerInstrument4.test.ts`.
Song output, old against new worklet, 60 s: 0 differing samples in cockwise.mug, stereo_feeling.is20 and asperity
megademo 3.dm2. Four sounding copies cost 5 to 7 microseconds per 128-sample block (Node, not Chrome).
DeltaMusic1 and InStereo 1 use it since 2026-12-25. SonicArranger has the same worklet design (not tried).

## Cost per engine

Costs are estimates from reading the code, not measured. "Small" = the pattern above, one C routine plus a few
worklet and engine lines. All but the last group also need a WASM rebuild.

| Engine | Where the single voice is | Cost | Reached from the app: instruments with sound whose keys use the engine |
|---|---|---|---|
| SoundFx | `soundfx.c:943-955`, `channels[0]` | small | No, 0. batdance.sfx: 13 instruments with sound, all plain Samplers; distancia al ano.sfx 0 of 13; operation_stealth.sfx 0 of 1. Only empty slots use the engine. Not changed. |
| SidMon1 | `sidmon1.c:1283-1338`, `voices[0]` | small | No, 0. anarchy.sid1: 0 of 23; myfunnymazea.sid 0 of 10. Keys use the separate per-note `SidMon1Synth`; nothing in the app calls the replayer engine's `noteOn`. Not changed. |
| ActivisionPro | `activisionpro.c` `avp_key`, `avp_key_tick`; silences voices 1-3 | small, tick loop per held voice | No, 0. gettysburg.avp: 0 of 10, all plain Samplers. Not changed. |
| SidMon2 | `sidmon2.c:1970-1995`, effects at `:1507` | small, tick loop per held voice | Yes. ice7-intro.sid2: 8 of 8; bruno_time.sid2 1 of 1. Fixed. |
| Synthesis | `synthesis.c` `syn_key`; `play_tick` runs effects for voice 0 only; saves one voice | small to medium | No, 0 of 1 (space sound.syn). Only empty slots use the engine. No work needed. (`SynthesisParser.ts:402`, `:440`) |
| FaceTheMusic | `facethemusic.c` about `:1549` | small to medium | No, 0 of 15 (rock.ftm), 0 of 5 (staticoscillations.ftm). Only empty slots use the engine. No work needed. (`FaceTheMusicParser.ts:419`) |
| SoundFactory2 | `soundfactory.c` about `:1691`, single `key_instr` used at `:1086` | small to medium | No, 0 of 8 (goldrunner.psf), 0 of 3 (im maien.psf), 0 of 5 (oriental.psf). Only empty slots use the engine. No work needed. (`SoundFactoryParser.ts:537`) |
| SoundControl | `soundcontrol.c:1327-1330, 1770-1780`, single `key_mode` | small to medium; census heard no held sound, so find out why first | No, 0 of 15 (north_sea_inferno.sc). Only empty slots use the engine. No work needed. (`SoundControlParser.ts:309`, `:328`) |
| AmigaHybrid | `amiga_hybrid_wasm.c:340` already takes a track; the engine always sends the first | small | Yes. ladder-weather.hyb: 8 of 8; the three test songs 7 of 7. Fixed. |
| Jxs | `jxs_wasm.cpp:111-118`, `ch[0]` | small | Yes. waterballet.jxs: 7 of 7; doodmars 6 of 6; dreamer 5 of 5; jbells 4 of 4; popcorn 3 of 3. Fixed; `JxsSynth.ts` also loaded the keyboard copy again at each instrument's first key, which ended the held key (measured 0.04405 to 0.00000), fixed in `JxsEngine.previewLoad`. |
| ProTrekkr | `ptk_shim.cpp`, `ptk_key_on` called `ptk_key_off` first; also `ProTrekkrSynth.ts` loaded the keyboard copy again at each instrument's first key, which ended every sounding key | small to medium | Yes, all that sound. 12 of 128 (devenirunpoulet.ptk; the rest are empty slots), 16 of 19 (primitive.ptk), 17 of 22 (aulral.ptk), 7 of 8 (unit5), 12 of 128 (robot-ballet.ntk). Fixed, the two 303 units too. |
| SonicArranger | `sonic_arranger.c:2578`, one-note song on track 0 | medium | No in these songs: 0 of 10 (almighty.sa), 0 of 11 (mega end.sa). Synth-type instruments do use it (`SonicArrangerParser.ts:684`): count a song that has them first |
| DeltaMusic1 | `deltamusic1.c:1353`, same | medium | Yes. 6 of 7 (crusaders1.dm), 5 of 8 (triplex1.dm); the others are plain Samplers. Fixed in the worklet 2026-12-25, no WASM change. |
| DeltaMusic2 | `deltamusic2.c:1245`, same | medium | Yes. 4 of 6 (anthrox_intro.dm2), 6 of 10 (asperity megademo 3.dm2). Fixed in the worklet, no WASM change. |
| Digital Mugician | `digmug.c:1881`, same | medium | Yes. 25 of 25 (cockwise.mug), 23 of 24 (believe.dmu), 6 of 6 (flight.dmu, snickle.mug). Fixed in the worklet, no WASM change. |
| InStereo 1 | `instereo1.c:1504`, same | medium | Yes. 8 of 17 (fantasi8.is); 8 others are plain Samplers, 14 is silent in the song (volume 0). Fixed in the worklet 2026-12-25, no WASM change. |
| InStereo 2 | `instereo2.c:1713`, same | medium | Yes. 9 of 9 (stereo_feeling.is20), 8 of 9 (spaceflight.is20). Fixed in the worklet, no WASM change. |
| RonKlaren | `ronklaren.c` `rk_key`, voice 0 | small, tick loop per held voice | Yes. 14 of 14 (astra 2.rk, rk.journey). Fixed. |
| Voodoo | `voodoo.c` `vs_key`, voice 0 | small, tick loop per held voice | Yes. 9 of 9 (silkworm.vss), 11 of 11 (voo8.vss). Fixed. |
| T0ast, BeRoTracker, StartrekkerAM | player routine not read | unknown; read it before planning | Yes, by synth type, not keyed for sound. T0ast 16 of 16 (BeRo - popcorn.t0ast); BeRoTracker 24 of 24 (wonderful-dream-landscapes.brt); StartrekkerAM 8 of 8 (amsyntdemo.mod), 1 of 6 (shortsong1.mod) |
| Axs, Monotone, Buz | player routine not read | unknown; read it before planning | Axs: the import gives 0 instruments (4 songs in `test-data/axs`). Monotone: 0 (only the template in the project). Buz: not counted, no song in the project |
| Aylet, Cpsycle, MusicMaker, Organya, PiyoPiyo, RobHubbardST, StoneTracker, TFM, Pxtone, Eupmini | the key plays a one-note song copy on a second node (Pxtone: one note at a time) | large: one node per held instrument, or a copy with several notes | Yes, by synth type, not keyed for sound. Aylet 11 of 11 (mega mix 1.strc); Cpsycle 5 of 5 (8bit05.psy), 65 of 65 (acidate.psy); MusicMaker 15 of 15 (house2.mm8); Organya 16 of 16 (obj0640-1.org); PiyoPiyo 4 of 4 (obj0176-1.pmd); StoneTracker 32 of 32 (hypnosphere.spm); TFM 9 of 9 (rainstorm.tfe); Pxtone 7 of 7 (obj1263-1.ptcop); Eupmini 1 of 1 (REQUIEM.eup). RobHubbardST: not counted, battleships.rho does not import in the test rig |

The last column was measured on 2026-12-24: each song went through the app's import (`parseModuleToSong`), and
each instrument that kept an engine synth type was keyed on the real worklet. Quadra Composer is 0 too
(`QuadraComposerParser.ts:246-262`). "By synth type" means the import gave the instruments the engine's synth
type, but no key was played, so silent instruments are included. Keyed instruments were tried at four pitches;
the count is those that made a sound.

Eupmini shows one instrument in DEViLBOX, so it gains little.

## Which formats matter most

A judgement, not a measurement: it weighs how widely a format was used against the cost.

SoundFx, SidMon1, ActivisionPro, FaceTheMusic, Synthesis, SoundFactory2 and SoundControl need no work: no key
reaches them. SidMon2, AmigaHybrid, Jxs, RonKlaren, Voodoo, ProTrekkr, Digital Mugician, InStereo 2
and DeltaMusic2 are done.

1. DeltaMusic1 and InStereo 1: done 2026-12-25 with `public/shared/keyVoices.js`. SonicArranger joins it only if a
   song with synth instruments is found.
2. T0ast, BeRoTracker, StartrekkerAM: read the players first.
3. The song-copy group last. Organya and Cpsycle come first there.

## Edits on a loaded song's instrument (Delta Music 1 and InStereo 1, 2026-12-25)

The key plays the song's copy of the module, which holds the file's values. At each key the synth now sends the
instrument's config to that copy (`deltaMusic1Params.ts`, `inStereo1Params.ts`, `applyPresetToPreview`). The panels
send edits to the playing song with the right instrument number. `dm1_set_instrument_param` writes the playing record
too, not only the record a restart reads, and takes `arpeggio0`-`arpeggio7` and `table0`-`table47`.

Why the sweep called Delta Music 1 controls dead, from reading the player, not measured: the default attack lasts
about 0.64 s, longer than the sweep holds a key, so volume, decay, sustain and release are not reached; vibrato wait and
length need a vibrato step above 0; portamento has nothing to glide from on a single key.
InStereo 1: the sweep edited the `inStereo2` record, which the instrument does not read (repaired in `deadControlsProbe.test.ts`).
