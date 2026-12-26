# Up Rough Ting: what each sound part costs on an Amiga — 2026-12-26

Companion of thoughts/shared/research/riddim-box-parameter-audit-2026-12-26.md and
thoughts/shared/design/up-rough-ting/design-2026-12-26.md.

## Read this first: nothing in the repository is measured on a real Amiga

The brief asked for measured numbers. There are none for processor cost. `amiga-hybrid/cost-table.json` says of
itself "Nothing is measured yet": every figure is a sum of instruction times from the processor manuals. The plan
(thoughts/shared/plans/2026-12-23-amiga-hybrid-synth-format.md, section 11) says the same, and its step 2 (timing
program on the owner's real A1200, `amiga-hybrid/measure/timing.s`) has not been run. The only measured facts are
from the emulator (plan section 12, "Step 3, measured 2026-12-24", results `test-data/amiga-hybrid-disk.json`):
8 plain voices on an emulated 68060 gave 0 overruns in 250 blocks; 8 voices on an emulated 68020 with chip RAM
only gave 421 overruns. Emulator timing is not real 68060 timing.

So the marks below are:
- **calculated**: a loop that exists in `amiga-hybrid/core/` with its cycle sum in `amiga-hybrid/cost-table.json`
  (same figures in plan sections 11.1, 11.2, 11.5). 68030 and 68020 figures are upper bounds (plan 11.5).
- **estimate**: no loop exists; a figure put together here from calculated loops. To be replaced when the loop is written.
- **guess**: taken over from a row the plan itself marks as a guess.

Cycles are per output sample. Cycles available per sample: 68060 at 50 MHz 1748 at 28604 Hz and 2269 at 22030 Hz
(plan section 11); 68040 at 40 MHz 1398 and 1816; 68030 at 50 MHz 1748 and 2269 (clock divided by rate, calculated here).

## Cost per part

| Part of Up Rough Ting | Built from | 68060 | 68040 | 68030 | 68020 | Mark | File |
|---|---|---|---|---|---|---|---|
| Pad voice, sample, plain | Hybrid sample voice | 12 | 45 | 96 | 99 | calculated | cost-table.json; plan 11.5 |
| Pad voice, sample, smooth pitch | sample, interpolated | 22 | 75 | 162 | 167 | calculated | same |
| Pad voice with its own filter (fader targets LPF, HPF) | sample, plain, filter (high pass 6 more on the 68060) | 34 | 129 | 300 | 307 | calculated | same; plan 11.2 |
| Loop pad, tempo locked by pitch ("vinyl tempo") | a sample voice; the step is set per slice | 12 or 22 | 45 or 75 | 96 or 162 | 99 or 167 | calculated | same |
| Loop pad, tempo locked by slices (cut on beats, each slice started on its beat) | a sample voice plus start commands | 12 | 45 | 96 | 99 | calculated; the start work is control rate, estimate | same |
| Loop pad, true time stretch (two overlapping grains, cross-faded) | two interpolated sample voices plus two gain ramps | about 54 | about 180 | about 390 | about 400 | estimate | none |
| Reverse | sample voice with a negative step | 12 | 45 | 96 | 99 | estimate (the loop has no reverse yet) | none |
| Bass synth, two oscillators, filter | Hybrid synth voice | 42 | 157 | 354 | 363 | calculated | cost-table.json; plan 11.5 |
| Lead synth, unison 3, one side, filter | Hybrid synth voice | 59 | 204 | 480 | 493 | calculated | same |
| Acid line (if wanted as a preset kind) | Hybrid acid voice | 55 | 209 | 481 | 494 | calculated | same |
| Siren, one oscillator through the filter, pitch swept every slice | Hybrid synth voice, one oscillator, filter | 34 | 130 | 302 | 309 | calculated | same |
| Siren without filter | synth, one oscillator, no filter | 15 | 51 | 124 | 131 | calculated | same |
| Control work per sounding voice (envelope attack, release, LFO, pressure) | Hybrid control slice | 6 plain, 18 with filter, 10 or 21 when pitch moves | not tabled | not tabled | not tabled | estimate until plan step 2 (plan 11.1) | plan 11.1 |
| Drive on a voice (distortion, per voice) | Hybrid drive | 9 | 31 | 60 | 65 | calculated | cost-table.json |
| Send of a voice to the effect | Hybrid send | 6 first (8 on a plain sample voice), 5 each further | 24, 21 | 55, 49 | 58, 51 | calculated | plan 11.1, 11.5 |
| Effect: delay | Hybrid delay 1 | 30.25 | 103.75 | 210.5 | 220.5 | calculated | plan 11.5 |
| Effect: reverb | Hybrid reverb, half rate | 58.75 | 152.75 | 337.5 | 360.5 | calculated | same |
| Effect: chorus | Hybrid chorus | 37.25 | 113.75 | 243.5 | 252.5 | calculated | same |
| Effect: compressor (as effect and as master) | Hybrid compressor | 21.75, plus 5.5 per slice (estimate) | 62.25 | 138.5 | 145.5 | calculated | same; plan 11.2 |
| Effect: distortion on the effect bus | drive loop over a stereo bus | about 20 | about 65 | about 125 | about 135 | estimate (twice the voice drive plus bus access) | none |
| Effect: filter on the effect bus | voice filter on both sides | about 40 | about 160 | about 380 | about 390 | estimate (twice the 19 of plan 11.2 plus bus access; scaled by the sample-filter rows) | none |
| Effect: phaser, four stages, mono, mixed back to both sides | does not exist in the Hybrid | about 45 | about 150 | about 330 | about 350 | estimate (set equal to one side of the vowel filter, a loop of similar shape: 46, 145, 326, 351 calculated) | none |
| Duck ("sidechain"), note triggered | a gain ramp on the group, control rate | 0 per sample | 0 | 0 | 0 | estimate | none |
| Punch-in: filter sweep | the bus filter above | about 40 | about 160 | about 380 | about 390 | estimate | none |
| Punch-in: repeat (stutter) | read back from the delay memory | about 30 | about 104 | about 210 | about 220 | estimate (delay loop) | none |
| Punch-in: tape stop, pitch drop, gate, mute, half speed | change steps and gains at control rate | 0 per sample | 0 | 0 | 0 | estimate | none |
| Punch-in: crush (fewer bits, held samples) | shift and mask over the bus | about 8 | about 20 | about 45 | about 50 | estimate | none |
| Voice effect: echo | delay | 30.25 | 103.75 | 210.5 | 220.5 | calculated | plan 11.5 |
| Voice effect: echo and spring | delay plus reverb with motion | 30.25 + 72.75 | 103.75 + 206.75 | 210.5 + 463.5 | 220.5 + 486.5 | calculated; a real spring sound is not modelled | plan 11.5 |
| Voice effect: pitch up ("pixie" kind) | two-grain pitch shifter | about 54 | about 180 | about 390 | about 400 | estimate | none |
| Voice effect: robot by ring modulation | one table oscillator and one multiply | about 17 | about 70 | about 150 | about 160 | estimate (oscillator 15 calculated, plus a multiply) | none |
| Voice effect: robot by vowel filter | Hybrid vowel filter, each side | 46 | 145 | 326 | 351 | calculated | cost-table.json |
| Voice effect: single-sideband shift | two phase-shift filter chains and two multiplies | above 100 | above 350 | above 800 | above 800 | estimate, no loop designed | none |
| Output, 14 bit stereo, with fixed work | Hybrid output stage | 71 (37 calculated, 28 chip RAM guess, 2, 4 guess) | 95 plus waits | 202 plus waits | 216 plus waits | calculated and guess | plan 11.3, 11.5 |

## What fits at once

"Standard kit" = 8 pad or loop voices (plain, each with one send), bass, lead, siren, one effect (the dearest,
reverb), master compressor, output.

68060 at 50 MHz, calculated: 8 x (12 + 8 + 6) = 208; bass 42 + 6 + 21 = 69; lead 59 + 6 + 21 = 86; siren
34 + 6 + 21 = 61; reverb 58.75; compressor 27.25; output 71. Sum 581 cycles = 33 % of a sample period at
28604 Hz, 50 % with the plan's safety factor 1.5 (the factor is a guess, plan 11.4). **Fits at once**, with room for
a microphone effect chain (echo and spring 103, or pitch up about 54) and a punch-in effect.

68040 at 40 MHz, estimate (control work scaled by 3.7, the synth voice's ratio, as the plan does in 4.4): the
standard kit is about 1870 cycles against 1398 (28604 Hz) or 1816 (22030 Hz): **does not fit**. Reduced kit:
6 pad voices, bass, siren or lead (not both at once), delay instead of reverb, 22030 Hz: about 1330 cycles = 73 %.

68030 at 50 MHz, estimate, upper bound: 4 plain pad voices with send (about 800), one synth voice with one
oscillator and filter (about 530), delay (210), output (about 240): about 1790 of 2269 at 22030 Hz = 79 %. Small
kit only: 4 pads and either bass or siren, one cheap effect.

Stock A1200 (68020 at 14 MHz): plan 4.4 gives about 2 plain sample voices (guess). Not a target for this instrument.

## Too dear, with the cheaper form

| Wanted | Why dear | Cheaper form |
|---|---|---|
| 12 stereo or 16 mono voices like the box | 16 plain voices alone are 16 x 26 = 416 on a 68060 (fine), about 1500 on a 68040 (not fine) | voice count follows the target: 11 on 68060, 8 on 68040, 5 on 68030 (the kits above) |
| True time stretch of loops | about 54 per loop on a 68060, about 390 on a 68030 (estimate) | tempo by pitch, or loops cut in slices started on the beat; both cost a plain voice |
| All seven effects together | sum of the rows | one effect at a time, as the box does; the master compressor beside it |
| Phaser in stereo | twice the mono figure | mono phaser on the effect bus |
| Single-sideband shift for the voice | above 100 on a 68060, no loop designed | ring modulation (about 17) or the vowel filter (46, exists) |
| Spring reverb sound | no spring model exists; a dispersion chain would be a new loop of unknown cost | reverb with motion (72.75, exists); a spring model only after a listening test asks for it |
| 46.875 kHz output | Paula's limits; the Hybrid mixes at 28604 or 22030 Hz | the Hybrid's two rates |
| Live microphone on the Amiga | the Amiga has no sound input; a parallel-port sampler gives 8 bit and its reading cost is not known in this repository | on the Amiga the voice section plays loaded samples through the voice effects; a live input stays an owner decision |
| Pad pressure | Amiga keys have no pressure | MIDI aftertouch on the serial port, or a ramp while a key is held, or mouse height |

## What the Amiga program needs later (not built now)

- Screen: one fixed screen, drawn as groups of controls (pads, group strips, synth, siren, effect, voice), each group a box that can be redrawn alone; text and bars, as `amiga-hybrid/disk/hy_screen.i` does.
- Keys: three rows of keys as pads, function keys as groups, space as stop; a key held as "pressure" ramp.
- Mouse: drag on a control; right button for fine steps.
- MIDI: serial port at 31250 baud for notes, aftertouch and the controllers; an interface is needed on the port.
- Sound input: none at first (see table). Loading samples from disk: IFF 8SVX and raw.
- Saving: kit and settings to disk through dos.library when the system is alive; the takeover layer of the Hybrid has no stop routine yet (plan step 12).
- Sound: `amiga-hybrid/core/` as it is, plus the new loops named above (phaser, bus filter, bus drive, crush, repeat, reverse, ring modulation, grains). Each new loop gets its row in `amiga-hybrid/cost-table.json` before it is used. That folder belongs to another agent at the moment: agree the change with its owner.
