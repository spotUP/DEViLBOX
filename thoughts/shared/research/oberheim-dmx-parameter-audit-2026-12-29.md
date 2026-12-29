# DMX drum machine (OberheimDMX): control inventory, 2026-12-29

Source: MAME commit b0e3e305f499, `src/mame/oberheim/dmx.cpp` (BSD-3-Clause, m1macrophage) and its layout
`src/mame/layout/oberheim_dmx.lay` (CC0-1.0, m1macrophage). Engine: `dmx-wasm/src/` (`voice_card.h`, `dmx_machine.h`,
`z80_core.c`), worklet `public/oberheim-dmx/OberheimDMX.worklet.js`, page side `src/packages/oberheim-dmx/`.
Table: `machine.ts` PARAMS, the same order as `Row` in `dmx_machine.h`. Values live in `instrument.oberheimDmx.params`.
Editor: `Controls.tsx`. Drawn panel: `Panel.tsx`. "Upstream" names the input port of the driver and the function that reads it.
Tests: `src/packages/oberheim-dmx/__tests__/` (every row on the wasm, in both views, and on the page side) and
`src/packages/__tests__/packageKnobs.test.ts` (MIDI route and lane of every row).

| # | Control | Kind | Upstream | Config key | Editor control | Faceplate control | MIDI route | Status |
|---|---------|------|----------|------------|----------------|-------------------|------------|--------|
| 1 | Bass Volume | fader 0 to 100 | PORT fader_p1; update_mix_level, update_master_volume | params[0] bass_volume | knob | fader | oberheimDmx.bass_volume | exposed |
| 2 | Snare Volume | fader 0 to 100 | PORT fader_p2; update_mix_level, update_master_volume | params[1] snare_volume | knob | fader | oberheimDmx.snare_volume | exposed |
| 3 | Hi-Hat Volume | fader 0 to 100 | PORT fader_p3; update_mix_level, update_master_volume | params[2] hihat_volume | knob | fader | oberheimDmx.hihat_volume | exposed |
| 4 | Small Toms Volume | fader 0 to 100 | PORT fader_p4; update_mix_level, update_master_volume | params[3] tom1_volume | knob | fader | oberheimDmx.tom1_volume | exposed |
| 5 | Large Toms Volume | fader 0 to 100 | PORT fader_p5; update_mix_level, update_master_volume | params[4] tom2_volume | knob | fader | oberheimDmx.tom2_volume | exposed |
| 6 | Cymbal Volume | fader 0 to 100 | PORT fader_p6; update_mix_level, update_master_volume | params[5] cymbal_volume | knob | fader | oberheimDmx.cymbal_volume | exposed |
| 7 | Percussion 1 Volume | fader 0 to 100 | PORT fader_p7; update_mix_level, update_master_volume | params[6] perc1_volume | knob | fader | oberheimDmx.perc1_volume | exposed |
| 8 | Percussion 2 Volume | fader 0 to 100 | PORT fader_p8; update_mix_level, update_master_volume | params[7] perc2_volume | knob | fader | oberheimDmx.perc2_volume | exposed |
| 9 | Metronome Volume | fader 0 to 100 | PORT fader_p9; update_mix_level, update_master_volume | params[8] metronome_volume | knob | fader | oberheimDmx.metronome_volume | exposed |
| 10 | Master Volume | fader 0 to 100 | PORT fader_p10; update_mix_level, update_master_volume | params[9] master_volume | knob | fader | oberheimDmx.master_volume | exposed |
| 11 | Bass Tune | trimmer 0 to 100 | PORT pitch_adj_1; compute_pitch_variations | params[10] bass_tune | knob | trimmer above the case | oberheimDmx.bass_tune | exposed |
| 12 | Snare Tune | trimmer 0 to 100 | PORT pitch_adj_2; compute_pitch_variations | params[11] snare_tune | knob | trimmer above the case | oberheimDmx.snare_tune | exposed |
| 13 | Hi-Hat Tune | trimmer 0 to 100 | PORT pitch_adj_3; compute_pitch_variations | params[12] hihat_tune | knob | trimmer above the case | oberheimDmx.hihat_tune | exposed |
| 14 | Small Toms Tune | trimmer 0 to 100 | PORT pitch_adj_4; compute_pitch_variations | params[13] tom1_tune | knob | trimmer above the case | oberheimDmx.tom1_tune | exposed |
| 15 | Large Toms Tune | trimmer 0 to 100 | PORT pitch_adj_5; compute_pitch_variations | params[14] tom2_tune | knob | trimmer above the case | oberheimDmx.tom2_tune | exposed |
| 16 | Cymbal Tune | trimmer 0 to 100 | PORT pitch_adj_6; compute_pitch_variations | params[15] cymbal_tune | knob | trimmer above the case | oberheimDmx.cymbal_tune | exposed |
| 17 | Percussion 1 Tune | trimmer 0 to 100 | PORT pitch_adj_7; compute_pitch_variations | params[16] perc1_tune | knob | trimmer above the case | oberheimDmx.perc1_tune | exposed |
| 18 | Percussion 2 Tune | trimmer 0 to 100 | PORT pitch_adj_8; compute_pitch_variations | params[17] perc2_tune | knob | trimmer above the case | oberheimDmx.perc2_tune | exposed |
| 19 | Output | switch | PORT output_select; update_output | params[18] output | select | rocker, back strip | oberheimDmx.output | exposed |
| 20 | Memory Protect | switch | PORT switches 0x80 | params[19] protect | toggle | rocker, back strip | oberheimDmx.protect | exposed |
| 21 | Cassette Enable | switch | PORT switches 0x08 | params[20] cassette | toggle | rocker, back strip | oberheimDmx.cassette | exposed |
| 22 | Sync In Plug | jack | PORT switches 0x40 | params[21] sync_in | toggle | jack, back strip | oberheimDmx.sync_in | exposed |
| 23 | Clock In | jack, 4 choices | PORT clk_in; refresh_int_flipflop | params[22] clock_in | select | jack, back strip | oberheimDmx.clock_in | exposed |
| 24 | Note Velocity | switch | ours: the unit has no velocity | params[23] velocity | select | rocker, back strip | oberheimDmx.velocity | exposed |
| 25 | Key 2 | button | PORT buttons_0 0x01 | params[24] key_2 | held button | key | oberheimDmx.key_2 | exposed |
| 26 | Key 3 | button | PORT buttons_0 0x02 | params[25] key_3 | held button | key | oberheimDmx.key_3 | exposed |
| 27 | Key 4 | button | PORT buttons_0 0x04 | params[26] key_4 | held button | key | oberheimDmx.key_4 | exposed |
| 28 | Key 5 | button | PORT buttons_0 0x08 | params[27] key_5 | held button | key | oberheimDmx.key_5 | exposed |
| 29 | Key 6 | button | PORT buttons_0 0x10 | params[28] key_6 | held button | key | oberheimDmx.key_6 | exposed |
| 30 | Key 7 | button | PORT buttons_0 0x20 | params[29] key_7 | held button | key | oberheimDmx.key_7 | exposed |
| 31 | Key 8 | button | PORT buttons_0 0x40 | params[30] key_8 | held button | key | oberheimDmx.key_8 | exposed |
| 32 | Key 9 | button | PORT buttons_0 0x80 | params[31] key_9 | held button | key | oberheimDmx.key_9 | exposed |
| 33 | Key 0 | button | PORT buttons_1 0x01 | params[32] key_0 | held button | key | oberheimDmx.key_0 | exposed |
| 34 | Key 1 | button | PORT buttons_1 0x02 | params[33] key_1 | held button | key | oberheimDmx.key_1 | exposed |
| 35 | Left Arrow | button | PORT buttons_1 0x04 | params[34] left | held button | key | oberheimDmx.left | exposed |
| 36 | Right Arrow | button | PORT buttons_1 0x08 | params[35] right | held button | key | oberheimDmx.right | exposed |
| 37 | Swing Button | button | PORT buttons_1 0x10 | params[36] swing | held button | key | oberheimDmx.swing | exposed |
| 38 | Song Button | button | PORT buttons_1 0x20 | params[37] song | held button | key | oberheimDmx.song | exposed |
| 39 | Edit Button | button | PORT buttons_1 0x40 | params[38] edit | held button | key | oberheimDmx.edit | exposed |
| 40 | Step Button | button | PORT buttons_1 0x80 | params[39] step | held button | key | oberheimDmx.step | exposed |
| 41 | Record Button | button | PORT buttons_2 0x01 | params[40] record | held button | key | oberheimDmx.record | exposed |
| 42 | Erase Button | button | PORT buttons_2 0x02 | params[41] erase | held button | key | oberheimDmx.erase | exposed |
| 43 | Copy Button | button | PORT buttons_2 0x04 | params[42] copy | held button | key | oberheimDmx.copy | exposed |
| 44 | Length Button | button | PORT buttons_2 0x08 | params[43] length | held button | key | oberheimDmx.length | exposed |
| 45 | Play/Stop Button | button | PORT buttons_2 0x10 | params[44] play | held button | key | oberheimDmx.play | exposed |
| 46 | Tempo Button | button | PORT buttons_2 0x20 | params[45] tempo | held button | key | oberheimDmx.tempo | exposed |
| 47 | Quantize Button | button | PORT buttons_2 0x40 | params[46] quantize | held button | key | oberheimDmx.quantize | exposed |
| 48 | Time Signature Button | button | PORT buttons_2 0x80 | params[47] signature | held button | key | oberheimDmx.signature | exposed |
| 49 | Bass 3 Button | button | PORT buttons_3 0x01 | params[48] bass_3 | held button | key | oberheimDmx.bass_3 | exposed |
| 50 | Snare 3 Button | button | PORT buttons_3 0x02 | params[49] snare_3 | held button | key | oberheimDmx.snare_3 | exposed |
| 51 | Hi-Hat Open Button | button | PORT buttons_3 0x04 | params[50] hihat_3 | held button | key | oberheimDmx.hihat_3 | exposed |
| 52 | Tom 3 Button | button | PORT buttons_3 0x08 | params[51] tom1_3 | held button | key | oberheimDmx.tom1_3 | exposed |
| 53 | Tom 6 Button | button | PORT buttons_3 0x10 | params[52] tom2_3 | held button | key | oberheimDmx.tom2_3 | exposed |
| 54 | Crash Button | button | PORT buttons_3 0x20 | params[53] cymbal_3 | held button | key | oberheimDmx.cymbal_3 | exposed |
| 55 | Rimshot Button | button | PORT buttons_3 0x40 | params[54] perc1_3 | held button | key | oberheimDmx.perc1_3 | exposed |
| 56 | Claps Button | button | PORT buttons_3 0x80 | params[55] perc2_3 | held button | key | oberheimDmx.perc2_3 | exposed |
| 57 | Bass 2 Button | button | PORT buttons_4 0x01 | params[56] bass_2 | held button | key | oberheimDmx.bass_2 | exposed |
| 58 | Snare 2 Button | button | PORT buttons_4 0x02 | params[57] snare_2 | held button | key | oberheimDmx.snare_2 | exposed |
| 59 | Hi-Hat Accent Button | button | PORT buttons_4 0x04 | params[58] hihat_2 | held button | key | oberheimDmx.hihat_2 | exposed |
| 60 | Tom 2 Button | button | PORT buttons_4 0x08 | params[59] tom1_2 | held button | key | oberheimDmx.tom1_2 | exposed |
| 61 | Tom 5 Button | button | PORT buttons_4 0x10 | params[60] tom2_2 | held button | key | oberheimDmx.tom2_2 | exposed |
| 62 | Ride 2 Button | button | PORT buttons_4 0x20 | params[61] cymbal_2 | held button | key | oberheimDmx.cymbal_2 | exposed |
| 63 | Tambourine 2 Button | button | PORT buttons_4 0x40 | params[62] perc1_2 | held button | key | oberheimDmx.perc1_2 | exposed |
| 64 | Shaker 2 Button | button | PORT buttons_4 0x80 | params[63] perc2_2 | held button | key | oberheimDmx.perc2_2 | exposed |
| 65 | Bass 1 Button | button | PORT buttons_5 0x01 | params[64] bass_1 | held button | key | oberheimDmx.bass_1 | exposed |
| 66 | Snare 1 Button | button | PORT buttons_5 0x02 | params[65] snare_1 | held button | key | oberheimDmx.snare_1 | exposed |
| 67 | Hi-Hat Closed Button | button | PORT buttons_5 0x04 | params[66] hihat_1 | held button | key | oberheimDmx.hihat_1 | exposed |
| 68 | Tom 1 Button | button | PORT buttons_5 0x08 | params[67] tom1_1 | held button | key | oberheimDmx.tom1_1 | exposed |
| 69 | Tom 4 Button | button | PORT buttons_5 0x10 | params[68] tom2_1 | held button | key | oberheimDmx.tom2_1 | exposed |
| 70 | Ride 1 Button | button | PORT buttons_5 0x20 | params[69] cymbal_1 | held button | key | oberheimDmx.cymbal_1 | exposed |
| 71 | Tambourine 1 Button | button | PORT buttons_5 0x40 | params[70] perc1_1 | held button | key | oberheimDmx.perc1_1 | exposed |
| 72 | Shaker 1 Button | button | PORT buttons_5 0x80 | params[71] perc2_1 | held button | key | oberheimDmx.perc2_1 | exposed |
| 73 | Start Footswitch | footswitch jack | PORT switches 0x10 | params[72] foot_start | held button | key, back strip | oberheimDmx.foot_start | exposed |
| 74 | Next Footswitch | footswitch jack | PORT switches 0x20 | params[73] foot_next | held button | key, back strip | oberheimDmx.foot_next | exposed |
| 75 | Bass Trigger Input | trigger jack | PORT external_triggers 0x01 | params[74] trig_bass | held button | key, back strip | oberheimDmx.trig_bass | exposed |
| 76 | Percussion 1 Trigger Input | trigger jack | PORT external_triggers 0x02 | params[75] trig_perc1 | held button | key, back strip | oberheimDmx.trig_perc1 | exposed |
| 77 | Cymbal Trigger Input | trigger jack | PORT external_triggers 0x04 | params[76] trig_cymbal | held button | key, back strip | oberheimDmx.trig_cymbal | exposed |
| 78 | Large Toms Trigger Input | trigger jack | PORT external_triggers 0x08 | params[77] trig_tom2 | held button | key, back strip | oberheimDmx.trig_tom2 | exposed |
| 79 | Small Toms Trigger Input | trigger jack | PORT external_triggers 0x10 | params[78] trig_tom1 | held button | key, back strip | oberheimDmx.trig_tom1 | exposed |
| 80 | Hi-Hat Trigger Input | trigger jack | PORT external_triggers 0x20 | params[79] trig_hihat | held button | key, back strip | oberheimDmx.trig_hihat | exposed |
| 81 | Snare Trigger Input | trigger jack | PORT external_triggers 0x40 | params[80] trig_snare | held button | key, back strip | oberheimDmx.trig_snare | exposed |
| 82 | Percussion 2 Trigger Input | trigger jack | PORT external_triggers 0x80 | params[81] trig_perc2 | held button | key, back strip | oberheimDmx.trig_perc2 | exposed |
| - | Display, 16 characters | display | 4 x DL1414; display_w | none (engine reports it) | text field | red display window | none: nothing to set | exposed |

Result: 82 of 82 controls exposed, and the display. 81 of the 82 are the driver's; Note Velocity (24) is ours.

## Notes and velocity

- 24 sounds: eight cards, three variations each. They stand from C-4 (MIDI 60) up in panel order, and below that at their
  General MIDI places (`machine.ts` GM_NOTES), the loudest variation on the usual key.
- Variation is the hardware's trigger mode: line TR0 alone is 1, TR1 alone 2, both 3 (`trigger`). It sets the strength (bass,
  snare, hi-hat, cymbal, percussion), the pitch (toms) or the half of the ROM (cymbal, percussion).
- The unit has no velocity. Note Velocity "Level" (default) turns the note down behind the card, full velocity being the unit's
  own level. "Variation" lets velocity pick the soft, middle or loud button at the unit's own level. The borders (0.3 and
  0.65) are ours, between the three levels of the bass card.
- Note-off does nothing: a struck drum rings out, as on the unit.
- One machine serves all tracker channels (`sharedInstance`): a card plays one sound at a time, so closed hi-hat cuts open.
  The channel strips therefore do not reach it; the volume column does.

## Firmware

The Z80 runs beside the tracker, as the SH-101 and the TB-303 of lemus run their CPU ROM. With the user's firmware ROMs the
display, keypad, own sequencer, metronome, footswitches and trigger inputs work. Its battery-backed RAM (patterns, songs) is
written into the song (`oberheimDmx.state`) one second after the last button. Clock In can run it from the song's tempo with
24, 48 or 96 pulses to a beat; which one a unit expects is not in the driver, so it is a choice. Without firmware the notes and
the 24 drum buttons strike the cards directly, and both views say what does not work.

## Where the port differs from the driver

- Component values, equations and jumper settings are the driver's. Only the sampling differs: the driver filters at the output
  rate; here the DAC staircase is averaged and filtered at 192 kHz (4 x 48 kHz) and the mix is decimated, so the 10 and
  16 kHz filters keep their analog response. The test compares them with the analog formula.
- A front button is seen as held for at least 30 ms, so that a tap is not lost between two scans.
- Fader moves glide over 3 ms, against clicks.

## Not applicable

- Cassette in and out, its ARM and data lines (port 7 bits 0 to 2, latch bits 0 and 1): not emulated in the driver. The songs of
  the unit are kept in the DEViLBOX song instead. The Cassette Enable switch itself is read by the firmware and is exposed.
- CLK OUT (tip and ring), METRONOME OUT: outputs to other machines; there is no jack to plug into in the app.
- Individual voice outputs: not in the driver.
- MIDI, extra memory and the Mark II voice cards of later units: not in the driver.
- Jumpers and component values of the cards: soldered in the unit, fixed here as in the driver's configuration table.
- Volume of a trigger pulse: the inputs are on or off (port 6).

## Not checked

- Nothing was compared with a real unit or with the original ROM files: no ROM is in the repository. All tests use tones and a
  small Z80 program made in the tests, so the real firmware has not been run here.
- The names of the TR-707 DMX bank files (`CLAPS.bin`, `RIM.bin` and so on) are laid into the halves of the ROMs after the driver's
  split logic. No checksums of that set are known, so its content is not confirmed to be the same.
- The driver itself names uncertain values: C3 and R12/R17 of the hi-hat, C2 and the filter of percussion 2.
