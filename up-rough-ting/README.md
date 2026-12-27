# Up Rough Ting: one sound core for DEViLBOX and the Amiga

Design: `thoughts/shared/design/up-rough-ting/design-2026-12-26.md`. Controls:
`thoughts/shared/research/up-rough-ting-parameter-audit-2026-12-26.md` (one row each; the row says "own" or "exact").
Build effects and voices against this page. State today: the end of the page.

## Layers

| Layer | Where | Runs in the browser | Runs on the Amiga (68060) |
|---|---|---|---|
| Sample loops, effects | `core/*.s`, 68k integer code | on Musashi (`musashi-host/`), the same bytes | as it is |
| Control: pads, groups, voices, fader, duck, pressure | `core/ur_*.c`, portable C | compiled into the wasm | `m68k-amigaos-gcc -m68060` |
| Pack files | `core/ur_pack.c`, `core/tinfl.c` | the same wasm | the same compiler |
| Host | `up-rough-ting-wasm/src/`, later `up-rough-ting/amiga/` | worklet and page | Paula, screen, keys |

Rules: no sound code in TypeScript or in a host. The C has no floating point, no library beyond `string.h` and `malloc`, and
reads and writes files and 68k memory byte by byte (big or little endian by name), so both sides do the same.

## What comes from the Amiga Hybrid, and how

Shared source, never copied, and nothing in `amiga-hybrid/` changes:

- `amiga-hybrid/core/hy_core.s` is assembled as it stands and called through its jump table. When our own loops come,
  `core/ur_mix.s` includes it and stands behind it, so the table stays at offset 0.
- **A kit is a Hybrid song that does not play.** `ur_kit.c` writes a song image in memory: 12 tracks with 12 instruments,
  one of each for a voice, playing off. A note writes the pad and its group into the instrument entry of its voice, then calls
  `hy_note_on`; a moved control reaches a sounding voice through `hy_set_param`. The Hybrid gives its sample voice now, and
  its subtractive voice, filters, sends, delay, reverb, chorus and compressor when the kit uses them.
- Trim is the address and length in the instrument entry. Reverse is a turned copy of the sample. Samples are 8 bit there.
- Group level, pan, pitch, attack, release, velocity and vibrato are worked out in the control layer, written to the voice.
- Missing in the Hybrid, so new loops in `ur_mix.s`: low cut and high cut together per group, drive, filter, phaser and
  compressor as the main effect, stutter, octave down, bit crush, and in step two ring, single sideband and pitch.
  They need a slice loop of our own (`ur_mix_block`, a sibling of `hy_mix_block` that calls the same routines), with one
  stereo bus per group in front of the main bus.
- Mix rate: Paula period 124, 28604 Hz, blocks of 572 samples, slices of 32.

## Pad curves

`core/ur_curves.h` and `src/engine/upRoughTing/upRoughTingTables.ts` are written by `tools/up-rough-ting-tables.py`, which names
the measured points; what lies between them is interpolated. The points are Kevin Morrill's, ep-series-sysex (MIT),
`docs/measured-curves.md`, measured on an EP-133. **That the EP-40 has the same curves is an assumption.**

| Control | Law | Limit here |
|---|---|---|
| Amplitude | decibel fader: 10 = -47, 60 = -18, 100 = -6, 200 = -0.5; our 0 dB is 100 | below 10 the slope goes on, not measured |
| Velocity | 8 = -21.2 dB, 64 = -4.5, 127 = 0; group Velocity mixes from no effect (0) to the whole curve (255) | the mix is ours |
| Group Level | (value / 255) ^ 2, as (value / 32767) ^ 2 of a project file | the box falls faster under about 15 percent, not done |
| Pan | constant power: 8 = 1.2 dB up near, 4.8 down far; 16 = far side silent | 3 dB up near at 16 is the law, not a measurement |
| Attack | 10 to 90 percent: 0 = 2 ms, 64 = 12, 160 = 61 | steps of 1.12 ms; the measured 255 = 73 ms is not used, its sample was too short: ours goes on to about 147 ms |
| Release, Oneshot | (value / 70) ^ 2 seconds from the note on, 0 = 20 ms, 255 = plays through | the Hybrid's slowest fade is 10 s: 222 to 254 are alike |
| Release, Key and Legato | from the note off; 64 = 145 ms, 255 = plays through | one measured point; the shape is that of Oneshot |

The volume byte is too coarse for the low levels, so `ur_kit.c` shares the gain between it and `hv_volume` in the voice record.
`hy_core.s` is not changed.

## Calls

All values are `int`. A value outside its range is limited. Names and ranges: `core/ur_params.h` and `ur_core.h`.

| Call | What |
|---|---|
| `ur_init(k, ram, base, end, block, call, host)` | `ram` is the 68k's memory, `base` to `end` our part of it, `block` the samples of one render, `call` runs a 68k routine by its jump table entry. 1 = ready |
| `ur_set(ur, block, index, id, value)`, `ur_get` | one control: block `UR_BLOCK_PAD` 0-47, `GROUP` 0-3, `MASTER` 0, `SYNTH` 0-11. Synth ids 0-47 are the Hybrid's patch bytes, from 48 the `UR_SYNTH` list |
| `ur_load_sample(k, sound, pcm, frames, channels, rate)`, `ur_clear_samples(k)` | 16-bit frames to a sound number 1-999, turned into 8 bit. The pad's Root Note gives the pitch. 0 = no memory left |
| `ur_note_on(ur, pad, velocity)`, `ur_note_off(ur, pad)` | pad 0-47 = MIDI note 36-83. Velocity 1-127 |
| `ur_key_on(ur, pad, note, velocity)`, `ur_key_off(ur, pad, note)` | the same pad at another note, for bass lines and Keys |
| `ur_pressure(ur, pad, value)` | 0-255. The host sends aftertouch, or a ramp while a key or button is held |
| `ur_sustain(ur, on)`, `ur_modulation(ur, group, value)` | controllers 64 and 1 |
| `ur_punch(ur, punch, pressure)` | 0 lets go. Order 7 8 9 4 5 6 1 2 3 dot 0 ENTER. 10 and 11 (0 and ENTER) do nothing. A punch without a source does nothing |
| `ur_all_off(ur)` | silence |
| `ur_clock(k, phase, tempo, beats, sure)` | one row of the song, before the block it falls in: beats since the bar began (2^-40 beat), tempo in 1/100 BPM, beats in a bar. `sure` 0: only the tempo counts, the row may be swung |
| `ur_song_stop(k)` | the song ended: its notes stop, the loops pressed by hand go on, on the clock of the kit |
| `ur_waiting(k, first)` | as `ur_sounding`: the loops that wait for the bar |
| `ur_render(k)` | one block of `k->made` samples, shorter when the wrapper asks for less; returns the 68k address of four Paula buffers: left and right high bytes (volume 64), right and left low 6 bits (volume 1) |

Order in a block: control changes, notes, voices to their group bus, group cuts and duck gain, main bus and effect send, main
effect, punch effects, master compressor, volume.

Play modes: Oneshot one voice, whole sample; Key a voice per note until it is let go; Legato one voice, a new note keeps the
place; Loop: a press turns the pad on or off while its place runs on, a press at another key plays on at that key; a note from a song (`ur_song_on`, at a key `ur_song_key_on`) starts it from its beginning and the note off stops it. Mute Group: a pad with it on stops the others of its
group that have it on. Voices: 12, then the oldest one is taken.

Time: the kit has one clock, in beats. The song sets it, row by row; without a song the first loop starts it. A loop pressed by
hand waits for the next bar. The place in a loop is worked out from the clock, not counted up, so layers cannot drift. Tempo
(Sample Tempo) and Bars change the pitch to fit (a key changes the speed, and the loop is then the whole bars or beats nearest to its new length), or with Beat Slices play equal slices at their own pitch; no stretch. Silence
before the first hit is played ahead of the beat. How and why: `thoughts/spot/ting-loop-sync-2026-12-26.md`.

Layer Out (master) is how a loop leaves that the hand switches off. `ur_sounding` calls it off at once, its place runs on, and a
press during the way out brings it back in time at full level. A note off or stop of the song, all notes off and a new pack do not use it.

| Choice | What |
|---|---|
| Echo Out | the layer goes in 4.5 ms; its last beat comes again on each beat, 3 dB down, then 6 dB and duller each time, some two bars |
| Tape Stop | the speed falls to nothing in one beat, the level in the last quarter of it |
| Fade | down in one bar |
| Cut | gone in 4.5 ms, no click |

All layers share one echo line of 1.1 s, 16 bit stereo (126 KB, taken in `ur_init`); a beat longer than that is halved. While an echo
sounds it keeps the tempo it began with. The echo does not go through the main effect; the other three ways do, they are the voice itself.
Cost on a 68060 for a block of 572 samples, an ESTIMATE from the structure, not a measurement (1.0 million cycles are there at 50 MHz):
the line about 50000 cycles while an echo sounds, about 20000 more to add it when the main effect is silent, and for the first beat
a second mix of the voices that left. While a layer goes in 4.5 ms the core runs in blocks of 16 samples. Off: nothing.

## Voice section (step two)

`ur_voice.c` and its loops. A preset is a `ur_preset` of `ur_pack.h`: up to eight rows in order, each an effect with values
times 10000 and a bit for each value the file gives. `ur_voice_preset(ur, n, preset)`, `ur_voice_handle(ur, 0-10000)`,
`ur_voice_shake(ur, 0-10000)`, `ur_voice_trigger(ur, slot, on)`, and the input (the microphone, browser only) as the `left` and `right` of `ur_voice_render`.
A value in use = value + depth x handle + depth x shake + depth x LFO, limited to its range.

## Packs

`ur_pack_open` in `core/ur_pack.h`, for both sides. In the browser: `src/engine/upRoughTing/upRoughTingPacks.ts`.

| File | Gives |
|---|---|
| zip with `config.json` that has `presets`, or that file alone | four effect presets; the samples stay |
| zip with `config.json` that has `samples` | sounds with voice slot 0-3 and play mode; the effects stay |
| zip with WAV files only, or one WAV | sounds without a slot: the user puts them on slots or pads |
| the user's own `.pak` | sounds with number, play mode, root, tempo, envelope and key zones; of a project only the sound of each pad; patterns, scenes and what a pad changes on its sound are not read |

Everything the reader does not know is a line in `notices`, which the user sees. Nothing of a pack is stored in the
repository or on the site.

## State

- Built: the control table, the pack reader, and a kit that plays samples (`core/ur_kit.c`, synth type `UpRoughTing`).
- The kit plays 41 of its 61 controls: pad Sound, Amplitude, Pitch, Play Mode, Pan, Trim Start, Trim Length, Attack, Release,
  Root Note, Mute Group, Time Mode, Sample Tempo, Bars, Beat Slices; group Level, Pitch, Attack, Release, Pan, Tune, Velocity, Effect Send; master Volume, Tempo, Layer Out, Effect with the two knobs
  of each of its seven kinds (Delay, Reverb, Distortion, Chorus, Filter, Compressor, Phaser). It keeps the others and does
  nothing with them.
- The main effect is `core/ur_fx.c`, a chain of seven that sound together: Distortion, Compressor, Filter, Phaser, Chorus, Delay, Reverb. Master
  control `effects` has one bit each (0 Delay, 1 Reverb, 2 Distortion, 3 Chorus, 4 Filter, 5 Compressor, 6 Phaser). Memory 156868 bytes and
  67360 bytes of state. All seven are more than a 50 MHz 68060 can carry (estimate 2.6 times); the browser is not limited. It uses the delay and the reverb of the voice section. It gets the voices a second time, at the
  level of their send, from a second work memory of the Hybrid core: `thoughts/spot/ting-core-step1-2026-12-26.md`.
- The front is connected: `UpRoughTingPanel.tsx` (what each button does) over `upRoughTingKit.ts` (what is stored), 54 of the 61 controls.
- Not built yet from the table of calls: `ur_pressure`, `ur_sustain`, `ur_modulation`.
- Next: see `thoughts/spot/2026-12-26-up-rough-ting-core.md`.
