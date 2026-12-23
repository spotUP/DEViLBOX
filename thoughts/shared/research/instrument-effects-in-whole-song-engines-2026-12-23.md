# Instrument effects in whole-song engines (2026-12-23, key instfx)

Question: an effect on an instrument was heard on typed notes and not in the song when an engine mixes the whole song
itself. What does it take, per engine, to send that instrument through its own chain?

Everything below is read from the code unless it says "measured".

## 1. How a channel leaves the mix and comes back

1. `useMixerStore.startWasmEffectRebuild` collects the channel inserts and `groupInstrumentEffects(instruments)`
   (instruments the song's engine plays, `!isReplacedInstrument`, with an enabled effect; equal chains share a group;
   until instfx2 only Sampler / Player instruments, so chip synths were left out) and calls
   `ChannelRoutedEffectsManager.rebuild`.
2. The manager gives each chain an isolation slot and calls `engine.addIsolation(slot, channelMask, instruments?)`.
3. The worklet writes the voices of the mask to its output `1 + slot` and leaves them out of output 0. Output 0 is the
   main mix, outputs 1 to 4 are the slots, 5 and up the dub sends.
4. Worklet output -> slot gain -> the effects -> `masterEffectsInput`, where the main mix also goes.
5. `removeIsolation` puts the voices back in the main mix.

Instrument slots (`SlotInstruments {only, without}`) existed for libopenmpt only: the manager plans them for an engine
whose `supportsInstrumentSlots()` is true, and no other engine had that method. That was the root cause.

A channel with both kinds of effects gets three slots (`planInstrumentSlots`): the channel without the instrument, the
instrument on the other channels, and the instrument on this channel. The last one plays into the channel's slot, so the
order is instrument effects, then channel effects, then master.

## 2. Slots and cost

- 4 slots on every engine that uses `public/worklets/channel-outputs.js` and on the engines with their own slot code;
  16 on libopenmpt. A sidechain or shape tap also takes a slot. When no slot is free the manager logs a warning and that
  instrument stays dry.
- No instrument effects: no slot, one boolean test per render call. The test asserts that the player state is not read.
- With a slot: two state reads per voice set and quantum (four or more only where an instrument changes inside it) and
  one add and subtract per sample of the voices concerned. Not profiled in a browser.
- The slot's chain sleeps between notes (`slotSleep.ts`), fed by `onSongRow`, which NuadeEngine now sends.

## 3. What was changed

- `channel-outputs.js`: a slot can be limited to instruments. The worklet hands `write` the player's instrument number
  of each frame per voice; the stretches of the instrument are subtracted from output 0 and added to the slot. The voice
  itself stays in the engine's mix, so no engine mask changes and a slot never mutes a whole voice.
- `WASMChannelOutputsEngine`: `supportsInstrumentSlots()` (default false), `playerInstruments(ids)` (DEViLBOX id to the
  player's number), instruments stored per slot, `updateIsolationMask` keeps them.
- `Nuade.worklet.js`: reads `nw_snapshot` for the frames just rendered and finds a change inside the quantum.
- `NuadeEngine`: supports instrument slots for the players in `NUADE_INSTRUMENT_BASE` (`nuadeFormats.ts`).

Song change, stop and removal use the existing rebuild and `teardown`; no new audio nodes were added, so no new node
needs `endWorklet`.

## 4. How an engine knows the sounding instrument

- **nuade**: real player state. Each player reports note, instrument, volume and pan per voice at every tick
  (`nw_snapshot`, newest state at or before a frame). The number is the player's own. Whether it is the grid's
  instrument plus a constant differs per player, so only compared players are in the table.
- **libopenmpt**: real player state in the C++ mixer.
- **Furnace** (instfx2): the sequencer latches the instrument of every note-on per channel (`furnace_seq_get_chan_ins`).
- **Sonix** (instfx2): the player stores the instrument slot beside every scope frame (`sonix_get_channel_instruments`).
- **TFMX** (instfx2): the note command stores its macro on the voice; captured beside every scope sample
  (`tfmx_module_scope_instruments`).
- **All others**: no per-voice instrument leaves the WASM.
- **Grid position** gives the row, not the frame, and is only allowed where the grid is proven tick-exact against the
  player. It misses delayed notes, instrument changes inside a row, and rings of an older instrument. Not used.

## 5. Engines

| Engine | State | Reason |
|---|---|---|
| libopenmpt | works (before this change) | C++ mixer splits by instrument, 16 slots |
| Nuade: the 45 players in `NUADE_INSTRUMENT_BASE` | works, when Nuade plays the song | state per voice, number compared with the grid; 15 of them are chip synths, added by instfx2 |
| Nuade: the other 76 players | not yet, per player | reason per player in section 6 |
| Engines on `channel-outputs.js`: Voodoo, Actionamics, GMC, SoundMon, Fred, AXS, DigMug, Delta Music 1 and 2, Ron Klaren, Sonic Arranger, DSS, BUZ, Synthesis, SoundFX, InStereo 1 and 2, Voices8, Synder, JXS, Oktalyzer, ProTrekkr, KDM, SMX, BeRoTracker, EaglePlayer, David Whittaker, Future Composer, Activision Pro, t0ast, Sound Factory 2, Sound Control, Cinter4, Piece, QuadraComposer, Face The Music, Monotone | not yet: needs an engine change | the slot side is ready; the WASM must report the instrument per voice (section 7) |
| Furnace (about 2265 songs: .fur, .dmf) | works (instfx2) | see section 10 |
| Sonix (about 960 songs: SMUS, SNX, TINY) | works (instfx2) | see section 10 |
| TFMX (about 295 songs) | works (instfx2) | see section 10. Hippel songs in the same engine: not yet, that decoder does not store its instrument on the voice |
| UADE (Quartet ST, 863 files, among them) | not possible in general | own slot code by Paula channel; UADE runs the original player and knows sample addresses, not instruments. Only an address table proven per format would do |
| Hively | needs an engine change | own slot code; decodes again with channel gains; the voice's instrument must be exported |
| GTUltra, C64 SID | not yet (GTUltra), not possible (SID) | GTUltra has instruments in its player; a SID file has register writes only |
| NSF, NSFe, SNDH | not possible | machine code that writes sound chip registers; the files name no instruments |
| AdPlug | not possible now | one mixed OPL chip and no isolation slots |
| PreTracker | needs an engine change | own slot code by channel |
| SunTronic | cannot now | `addIsolation` is empty: no isolation slots at all |

The rows other than libopenmpt, Nuade, Furnace, Sonix and TFMX come from the worklet and engine files; the C sources were not
read one by one.

## 6. Adding a nuade player

`src/engine/nuade/__tests__/instrumentNumbersMatchGrid.test.ts` with `NUADE_INSTRUMENT_SWEEP=<file.json>` plays every
format's corpus songs and writes, per song, how often `cell instrument - player number` has each value. A player may be
added when one value covers the notes, at least two instruments are used, every id is in the instrument list and the
song's engine plays the instruments (`isReplacedInstrument` is false). The same test then guards the line.

Speedy System (measured, pauker_rap_2.ss, 90 s): player number + 1 = grid instrument for more than 98 % of the notes.

The sweep ran over all 121 players, 60 s per song. 30 players are enabled. The table shows the song with the most notes.

| Player | Base | Notes compared | Instruments | Share |
|---|---|---|---|---|
| amcomposer | 1 | 568 | 11 | 100.0 % |
| dsc | 1 | 194 | 15 | 100.0 % |
| dss | 1 | 783 | 11 | 100.0 % |
| earache | 1 | 1259 | 9 | 100.0 % |
| ems | 1 | 314 | 1 | 100.0 % |
| facethemusic | 1 | 1282 | 14 | 98.3 % |
| jasonbrooke | 1 | 717 | 6 | 100.0 % |
| maniacsofnoise | 1 | 591 | 13 | 100.0 % |
| markcooksey | 1 | 1225 | 10 | 100.0 % |
| markcooksey_old | 1 | 784 | 5 | 100.0 % |
| mikedavies | 1 | 499 | 3 | 100.0 % |
| mmdc | 1 | 790 | 7 | 100.0 % |
| oktalyzer | 0 | 1179 | 24 | 100.0 % |
| peterverswyvelen | 1 | 451 | 11 | 100.0 % |
| professionalsoundartists | 1 | 797 | 7 | 100.0 % |
| pumatracker | 1 | 540 | 6 | 100.0 % |
| scumm | 1 | 819 | 9 | 100.0 % |
| seanconnolly | 1 | 735 | 9 | 100.0 % |
| seanconran | 1 | 701 | 12 | 100.0 % |
| sonicarranger | 1 | 868 | 11 | 99.7 % |
| soundcontrol | 1 | 564 | 12 | 100.0 % |
| soundfx | 1 | 1356 | 8 | 100.0 % |
| soundimages | 1 | 111 | 6 | 100.0 % |
| soundmaster | 1 | 995 | 9 | 100.0 % |
| speedya1system | 1 | 835 | 7 | 100.0 % |
| speedysystem | 1 | 384 | 12 | 100.0 % |
| stevebarrett | 1 | 673 | 5 | 100.0 % |
| suntronic | 1 | 560 | 4 | 100.0 % |
| tomytracker | 1 | 1506 | 12 | 100.0 % |
| wallybeben | 1 | 618 | 5 | 100.0 % |

Enabled by instfx2, numbers match in the same sweep (more than 98 %), instruments are chip synths of the player: base 1
aprosys, deltamusic1, deltamusic2, fcbsi, fred_np, gmc, hippel, howiedavies, instereo1, instereo2,
robhubbard, ronklaren, soundmon; base 0 jamcracker, sidmon2.

Not enabled:

| Player | Reason |
|---|---|
| actionamics | numbers do not fit the grid: best share 46 % |
| activisionpro | numbers do not fit the grid: best share 36 % |
| amos | no corpus song |
| andersoland | numbers match (base 1), but some instruments are type Synth, which ToneEngine plays |
| andrewparton | no corpus song |
| artandmagic | numbers do not fit the grid: best share 22 % |
| ashleyhogg | numbers match, too few notes or one instrument only |
| audiosculpture | import or player error: Error: nuade open failed (-2): Audio Sculpture needs the .AS file next |
| beathoven | numbers do not fit the grid: best share 79 % |
| bendaglish | no grid note with an instrument met a voice |
| bendaglishsid | numbers match (base 1), but the instruments are type Synth, which ToneEngine plays |
| cinemaware | no corpus song |
| coredesign | numbers do not fit the grid: best share 58 % |
| dariuszendeh | no grid note with an instrument met a voice |
| davelowe | numbers do not fit the grid: best share 37 % |
| davidhanney | numbers match, too few notes or one instrument only |
| davidwhittaker | no grid note with an instrument met a voice |
| desire | no grid note with an instrument met a voice |
| digmug | numbers do not fit the grid: best share 18 % |
| dirkbialluch | import or player error: Error: nuade open failed (-2): the "smp." sample file next to the "tpu |
| dynamicsynthesizer | import or player error: Error: nuade open failed (-2): the "smp." sample file is missing |
| emsv6 | no grid note with an instrument met a voice |
| fashiontracker | numbers do not fit the grid: best share 67 % |
| forgottenworlds | no grid note with an instrument met a voice |
| fredgray | no grid note with an instrument met a voice |
| futurecomposer | numbers do not fit the grid: best share 74 % |
| gluemon | numbers do not fit the grid: best share 60 % |
| hippel7v | no grid note with an instrument met a voice |
| hippelhip | no grid note with an instrument met a voice |
| infogrames | import or player error: Error: nuade open failed (-2): the ".ins" sample file is missing |
| jankomrsicflogel | numbers match, too few notes or one instrument only |
| jasonpage | import or player error: Error: nuade open failed (-2): the "smp." sample file is missing |
| jeroentel | numbers do not fit the grid: best share 72 % |
| jesperolsen | no grid note with an instrument met a voice |
| kimchristensen | no corpus song |
| krishatlelid | import or player error: Error: nuade open failed (-2): the driver file "songplay" is missing |
| laxity | no corpus song |
| legglessmusiceditor | numbers match (base 1), but only 75 notes to compare, 100 needed |
| majortom | numbers do not fit the grid: best share 29 % |
| markii | numbers do not fit the grid: best share 46 % |
| maximumeffect | import or player error: Error: nuade open failed (-2): the "SMP." sample file is missing |
| mcmd | numbers do not fit the grid: best share 91 % |
| medley | numbers match (base 1), but only 96 notes to compare, 100 needed |
| musicalenlightenment | numbers match, too few notes or one instrument only |
| musicassembler | numbers do not fit the grid: best share 23 % |
| musicmaker | numbers do not fit the grid: best share 48 % |
| ntsp | no corpus song |
| onescapee | no corpus song |
| paulrobotham | import or player error: Error: nuade open failed (-2): the ".ssd" sample file is missing or to |
| paulshields | grid names instruments that are not in the list: [16] |
| paulsummers | numbers match, too few notes or one instrument only |
| pierreadane | import or player error: Error: nuade open failed (-2): the "smp.set" sample file is missing or |
| pokeynoise | import or player error: Error: nuade open failed (-2): not a Pokeynoise song (needs its .info  |
| protracker4 | no grid note with an instrument met a voice |
| quadracomposer | grid names instruments that are not in the list: [10] |
| quartet | no corpus song |
| richardjoseph | import or player error: Error: nuade open failed (-2): the sample file (smp.name, name.ins or  |
| riffraff | grid names instruments that are not in the list: [3, 4, 5, 6, 7, 8] |
| robhubbardst | no grid note with an instrument met a voice |
| scottjohnston | import or player error: Error: nuade open failed (-2): the instrument files of the song are mi |
| silmarils | no grid note with an instrument met a voice |
| sonix | numbers do not fit the grid: best share 34 % |
| soundfactory | numbers do not fit the grid: best share 61 % |
| specialfx | numbers match, too few notes or one instrument only |
| spl | numbers do not fit the grid: best share 41 % |
| synthdream | import or player error: Error: nuade open failed (-2): the "smp." sample file is missing |
| synthesis | numbers match, too few notes or one instrument only |
| synthpack | import or player error: Error: nuade open failed (-2): the sample set (smp.*) is missing |
| syntracker | numbers do not fit the grid: best share 97 % |
| thomashermann | import or player error: Error: nuade open failed (-2): the "smp." sample file is missing |
| timetracker | no corpus song |
| timfollin | numbers do not fit the grid: best share 77 % |
| tronic | no grid note with an instrument met a voice |
| ufo | no corpus song |
| voodoo | numbers do not fit the grid: best share 84 % |
| zoundmonitor | import or player error: Error: nuade open failed (-2): sample "AWCPiano1" not found in Samples |

## 7. The change an engine on channel-outputs.js needs

1. C / C++: `int <prefix>_voice_instrument(int voice)` that returns the instrument number of the voice's current note
   (-1 for none), set where the replayer triggers the note, and exported in the CMake list. An engine that renders more
   than one tick per call must also return the frame of the change; one that renders per tick needs no more.
2. Worklet: when `outs.needsInstruments`, fill one Int32Array per voice and pass them as the last argument of `write`.
   Output 0 must hold the mix at the same gain as the voices.
3. Engine class: `supportsInstrumentSlots()` returns true, `playerInstruments` maps the ids, `onSongRow` is called.

## 8. Measured on pauker_rap_2.ss (10 s, real worklet and WASM)

Slot output against the voices the player says play the instrument, and all outputs together against the plain song:
largest error below 0.00001. Without instrument effects the output is identical to the plain song.

## 9. Known limits

- More than 4 chains on Nuade: the rest stay dry, with a warning in the console.
- Self-rendering nuade players store their state after a render call: the first frames of a note can stay dry.
- A row preview (row clip) does not go through instrument effects: the clip carries no player state.
- An instrument that reaches a channel only through a grid transpose (`playInstrumentTranspose`) is not seen by the
  planner when that channel also has its own effects.
- Instruments replaced by a DEViLBOX synth are played by ToneEngine with their own chain; nothing changes for them.

## 10. Furnace, Sonix, TFMX (key instfx2)

- **Furnace**: every isolation slot has a shadow chip that follows all channels. The worklet hands C++ the slot's
  channels and the instruments it carries (`furnace_dispatch_set_iso_mask(handle, slot, mask, carries)`); C++ decides at
  each note on whether the main chip or the shadow is heard.
  - Mutes: a register mute adds or drops chip writes and so moves the other channels' notes by samples. Chips that
    implement `muteOutput` leave the sum after the chip instead: Game Boy, YM2612 (Nuked core, with its Ext and dual PCM
    forms), YM2203 (ymfm core). Every other chip still uses the register mute and may shift by samples (not measured).
  - Channels that make one signal (the operators of an extended FM channel, `getSignalChan`) move together: the first
    slot that asks for any of them gets all, by the instrument of the latest note among them.
  - Slot added while the song plays: the shadow gets the held instrument, volume, pitch and panning, replayed in the
    order they came. A note already sounding stays in the main mix; its channel moves at its next note on. A long glide
    without a new note on therefore gets the effect late. Chip modes set by other effect commands are not replayed.
  - Measured, slot from the start, error of slot + main against the plain song: 7_grand_cop 0.00002, double-dragon at
    most 0.00025 (plain 0.18), Equinox 0.0013 in the first second, then 0, except its two dual PCM channels: 0.0025
    (they share the DAC; cause not proven).
  Only for songs that play their own module instruments; a song composed in DEViLBOX plans no instrument slot.
- **Sonix**: same path as Nuade, frame by frame, subtracted from output 0. Instrument id - 1 = slot number.
- **TFMX**: the decoder filters its mix after the sum, so subtracting is not exact. `fillTakenInstruments`
  (`channel-outputs.js`) hands the decoder flags per voice and macro, and the decoder leaves them out itself. The slot
  carries the voice before that filter, as whole-voice slots always did. Instrument id - 1 = macro number.
  A pattern column is a track, not a voice: an instrument effect works on every voice, but together with a channel
  effect the split between the two slots goes by voice.
- Next by song count: SunTronic (about 410 files, has no isolation slots), then the small Paula engines; each needs the
  Sonix pattern: instrument beside the scope sample, one export, `supportsInstrumentSlots` and `playerInstruments`.

