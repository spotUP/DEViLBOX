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
| Writer of the Amiga kit file | `core/ur_song_kit.c` | the same wasm | not in the program |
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
| `ur_set(ur, block, index, id, value)`, `ur_get` | one control: block `UR_BLOCK_PAD` 0-47, `GROUP` 0-3, `MASTER` 0, `SYNTH` 0-11. Synth ids 0-47 are the Hybrid's patch bytes, from 48 the `UR_SYNTH` list. A pad plays one with `UR_PAD_SOURCE` 1 and its number, 1-12, in `UR_PAD_SYNTH_PRESET` |
| `ur_load_sample(k, sound, pcm, frames, channels, rate)`, `ur_clear_samples(k)` | 16-bit frames to a sound number 1-999, turned into 8 bit. The pad's Root Note gives the pitch. 0 = no memory left |
| `ur_note_on(ur, pad, velocity)`, `ur_note_off(ur, pad)` | pad 0-47 = MIDI note 36-83. Velocity 1-127 |
| `ur_key_on(ur, pad, note, velocity)`, `ur_key_off(ur, pad, note)` | the same pad at another note, for bass lines |
| `ur_keys_on(ur, pad, note, velocity)`, `ur_keys_off(ur, pad, note)` | a key of Keys. On a Loop pad the loop the hand started plays on and the key sounds over it until its own release |
| `ur_pressure(ur, pad, value)` | 0-255, pad -1 = all. Moves what the synth preset says (Pressure to Pitch, Rate, Cutoff); samples ignore it. The page sends channel pressure of a keyboard for all pads, key pressure for the pad of that key, and the pressure of a pen on a drawn pad |
| `ur_sustain(ur, on)`, `ur_modulation(ur, group, value)` | controllers 64 and 1. The pedal holds Key, Legato and synth notes played by hand, not those of a song; modulation 0-255 is vibrato on top of the group's own, group -1 = all |
| `ur_bend(ur, value)` | -8192 to 8191: two semitones down to two up. Not for a loop whose tempo is its pitch |
| `ur_punch(ur, punch, pressure)` | 0 lets go. Order 7 8 9 4 5 6 1 2 3 dot 0 ENTER. 10 and 11 (0 and ENTER) do nothing. A punch without a source does nothing |
| `ur_live(ur, state)` | the live loop: 1 catches the last bar of the output, 0 lets go at once, 2 on the next bar line. `live.wait`: it waits for a full bar |
| `ur_live_window(ur, size, start)` | the piece of it that plays: size 0-4 = the bar, 1/2, 1/4, 1/8, 1/16; start in 1/256 of the bar |
| `ur_all_off(ur)` | silence, the live loop too |
| `ur_clock(k, phase, tempo, beats, sure)` | one row of the song, before the block it falls in: beats since the bar began (2^-40 beat), tempo in 1/100 BPM, beats in a bar. `sure` 0: only the tempo counts, the row may be swung |
| `ur_song_stop(k)` | the song ended: its notes stop, the loops pressed by hand go on, on the clock of the kit |
| `ur_waiting(k, first)` | as `ur_sounding`: the loops that wait for the bar |
| `ur_render(k)` | one block of `k->made` samples, shorter when the wrapper asks for less; returns the 68k address of four Paula buffers: left and right high bytes (volume 64), right and left low 6 bits (volume 1) |

Order in a block: control changes, notes, voices to their group bus, group cuts and duck gain, main bus and effect send, main
effect, live loop, punch effects, master compressor, volume.

Live loop (`ur_live.c`): the output before the punch effects is always recorded, each sample at its place in the bar. A catch stops
the recording and plays it from that same place, so nothing waits. Nothing is recorded while a loop plays, so a catch soon after
one waits until a full bar has been heard. The tape holds the sound without the master volume, which works on the loop too. The song runs on unheard under it, and pads pressed after the catch are
heard over it. It keeps its length when the tempo changes or the song stops. `UR_LIVE_FRAMES` sets its memory: 131072 by default, 512 KB,
a bar of four from 53 BPM on; build with `-DUR_LIVE_FRAMES=65536` for 256 KB and 105 BPM. A longer bar is halved until it fits.

Play modes: Oneshot one voice, whole sample; Key a voice per note until it is let go; Legato one voice, a new note keeps the
place, and a synth pad glides to it in the Glide Time of its preset (0 = at once); Loop: a press turns the pad on or off while its place runs on, a press at another key plays on at that key; a note from a song (`ur_song_on`, at a key `ur_song_key_on`) starts it from its beginning and the note off stops it. Mute Group: a pad with it on stops the others of its
group that have it on. A Loop under a One-shot is only muted: it runs on unheard and is back at the first half beat after the One-shot has ended. Voices: 12, then the oldest one is taken.

Time: the kit has one clock, in beats. The song sets it, row by row; without a song the first loop starts it. A loop pressed by
hand waits for the next bar. The place in a loop is worked out from the clock, not counted up, so layers cannot drift. Tempo
(Sample Tempo) and Bars change the pitch to fit (a key changes the speed, and the loop is then the whole bars or beats nearest to its new length), or with Beat Slices play equal slices at their own pitch; no stretch. In the page a pad that is made a Loop pad starts with 8 slices (`TING_LOOP_SLICES`), so its pitch can be turned; stored pads keep what they have, and a pack loop has slices only when the pack was made in DEViLBOX (`sound.slices`, our own key). Silence
before the first hit is played ahead of the beat only when it makes the file longer than its beats; else a late first hit is how it was played. How and why: `thoughts/spot/ting-loop-sync-2026-12-26.md`.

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
| the user's own `.pak` | sounds with number, play mode, root, tempo, envelope and key zones; of a project the sound of each pad with its level, pitch in semitones, pan, attack, release, choke and trim, the synth of a synth pad with its level, pan, attack and choke, the loops that start with it, and its patterns, scenes, selected scene and song; the two knobs and the pitch of a synth pad, fader movements, tempo and scenes that are not in 4/4 are not read; patterns and scenes in another layout (version 2.6.1 of the box) are refused, the sounds of that project are not |

Everything the reader does not know is a line in `notices`, which the user sees. Nothing of a pack is stored in the
repository or on the site.

## State

- Built: the control table, the pack reader, and a kit that plays samples (`core/ur_kit.c`, synth type `UpRoughTing`).
- A pad whose Source is Synth plays the subtractive voice of the Amiga Hybrid with one of 12 presets, ten of them our own sounds
  (`core/ur_synths.h`), two plain ones. It goes through the same voices, groups, send, mute groups and punches as a sample. The key
  ends it, also as One-shot; as Loop it sounds until the next press. A preset is shared by all pads that play it.
- Oscillator 1 of a preset has four wavetables after its five waves: the starter wavetables of the Hybrid (`core/ur_waves.h`, written by
  `tools/up-rough-ting-waves.ts`). `ur_set` makes them when the first preset asks for one, all four at once, before it returns: 142
  million counted 68020 cycles, some 65 ms natively here, not timed on a 68060; 265 KB behind the kit in its own memory. A kit
  that plays none pays nothing. Without the memory the preset plays a saw. A wavetable of the user's own cannot be loaded yet.
- The kit plays 54 of its 61 controls, and the presets: pad Source, Synth Preset, Sound, Amplitude, Pitch, Play Mode, Pan, Trim Start, Trim Length, Attack, Release,
  Root Note, Mute Group, Time Mode, Sample Tempo, Bars, Beat Slices; group Level, Pitch, Attack, Release, Pan, Tune, Velocity, Effect Send, Low Pass, High Pass, Modulation, Time; master Volume, Tempo, Layer Out, Effect Solo, the output compressor (Master Drive, Master Speed), the sidechain (Duck Source, Targets, Length, Shape), Effect with the two knobs
  of each of its seven kinds (Delay, Reverb, Distortion, Chorus, Filter, Compressor, Phaser). It keeps the others and does
  nothing with them.
- The main effect is `core/ur_fx.c`, a chain of seven that sound together: Distortion, Compressor, Filter, Phaser, Chorus, Delay, Reverb. Master
  control `effects` has one bit each (0 Delay, 1 Reverb, 2 Distortion, 3 Chorus, 4 Filter, 5 Compressor, 6 Phaser). Memory 156868 bytes and
  67360 bytes of state. All seven are more than a 50 MHz 68060 can carry (estimate 2.6 times); the browser is not limited. It uses the delay and the reverb of the voice section. It gets the voices a second time, at the
  level of their send, from a second work memory of the Hybrid core: `thoughts/spot/ting-core-step1-2026-12-26.md`.
- Effect Solo: only what the main effect gives is heard, so a group without a send is silent. With no effect on it does nothing.
- Sidechain: a note of the pad Duck Source sends the voices of the groups in Duck Targets down to nothing in 4.5 ms, also into the
  effect; they come back in 50 ms to 1.6 s (Length) early, evenly or late (Shape). Any note counts, however soft. The source itself
  is never ducked. What the effect already holds rings on. Depth, times and curves are ours, the box's are not known.
- Output compressor: `ur_fx_master`, the compressor of the main effect once more, behind the punch effects. Drive 0 is off, bit for
  bit; up to 32 it is blended in. It hears the sound without Volume and never passes full scale.
- The front is connected: `UpRoughTingPanel.tsx` (what each button does) over `upRoughTingKit.ts` (what is stored), 54 of the 61 controls.
- Low Pass and High Pass of a group are the filters of the voice section, also in the send and in the Echo of Layer Out. A group that
  uses one goes through the Hybrid core on its own: one more pass and two filters a group. Neutral costs nothing. Not timed on a 68060.
- Time of a group: the share of a sample that sounds. A loop is silent for the rest of its round and stays on the beat; other samples end.
  No effect on synth presets. The vibrato (5.5 Hz, half a semitone), the bend range, the filter ranges, the pressure of the three
  sirens and what Time does are our choice, the box's are not known.
- Next: see `thoughts/spot/2026-12-26-up-rough-ting-core.md`.
