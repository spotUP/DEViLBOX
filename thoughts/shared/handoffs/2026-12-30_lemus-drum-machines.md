# Lemus drum machines: what the owner's ear and ROMs have to settle

2026-12-30, branch `fable/port-lemus-drums`. Nine machines (the HR-16 also as HR-16:B) are ported with every control in the editor, on the drawn panel and by MIDI. Nothing was judged by ear, and no real ROM was run here: the tests use programs and sounds of our own. Everything below follows from that.

Details, control lists and measurements: `thoughts/shared/research/lemus-<machine>-parameter-audit-*.md`.

## State

| Machine | Rows covered | Parameters | How it runs | Sounds without ROMs | Volume offset | Commit |
|---|---|---|---|---|---|---|
| TR-808 | 80 of 80 | 76 | rendered hits | all voices | 23 dB | 68b0b326f |
| TR-909 | 88 of 88 | 83 | rendered hits | BD, SD, toms, RS, HC | 12 dB | 185606fd0 |
| TR-606 | 41 of 41 | 37 | rendered hits | all voices | 7.5 dB | c30209706 |
| TR-707 | 68 of 68 | 63 | live | none | 8.5 dB | 446d098b8 |
| Drumulator | 43 of 43 | 39 | live | the metronome only | 12 dB | 1470b163f |
| SP-12 | 67 of 67 | 63 | live | none | 8 dB | 7f91afd94 |
| HR-16, HR-16:B | 56 of 56 | 52 | live | none | 9 dB | 0274119a6 |
| RY30 | 56 of 56 | 52 | live | none | 8 dB | 24c2c6c61 |
| R-100 | 55 of 55 | 51 | live | none | 9 dB | 4c3e8e485 |

The shipped first strikes of the TR-808, TR-909 and TR-606 are 559fb2d48.

## To listen for

All machines, first:

- Is each about as loud as the app's other drum machines? The offsets of the machines with sound ROMs come from figures upstream measured with real ROMs, not from a recording made here.
- Do plain and accented notes of a song sit right against each other?

Machine by machine:

- **TR-808:** fast kicks. A kick struck again within about 0.1 s is the largest known difference from the live circuit. Then cowbell rolls, and a closed hat that cuts an open one.
- **TR-909:** very soft notes. Below velocity 20 BD, SD and RS stay clearly audible here, where the circuit has almost gone silent. Then snare and clap rolls: three strikes take turns. With ROMs: hats, crash and ride.
- **TR-606:** a closed hat that cuts an open one (2 to 4 dB softer here than live for its first 40 ms), cymbal and closed hat on one step, and hat or cymbal knobs while a song plays: the new sound can take 1 to 6 s.
- **TR-707:** crash and ride, loudness of all sounds, the unit's own sequencer and display.
- **Drumulator:** loudness, which was corrected from 17.4 to 12 dB after the first version. The own sequencer and its displays.
- **SP-12:** loudness (corrected from 18.6 to 8 dB), the filters of the outputs, the sliders, the pads 1 to 8 in the right order. It is the most expensive live machine, about 26 % of real time in node with a full pattern: listen for dropouts.
- **HR-16 and HR-16:B:** start of the program, pads, velocity, display. What a sound sends to OUT 2 is not heard.
- **RY30:** the same. A voice sent only to INDIV OUT 1 or 2 is not heard.
- **R-100:** the same, and the three kits. The notes 35 to 59 strike the pads.

With ROMs loaded, for every machine: Sync to Song on, start a song, change its tempo, stop. A test proves that this reaches the unit's sequencer, on an HR-16 with our test program, but not that a real program follows it. The R-100 follows only when its own clock is set to MIDI.

## Not verified

- The sound of any machine by ear, and the sound with real ROMs.
- The real programs: own sequencer, display, saving a pattern in the song.
- The panels and knobs in a real browser by hand. In headless Chrome only the start of the TR-808, TR-909 and TR-606 was measured.
- Safari, and any real phone or tablet. The shipped files use the app's own FLAC decoder, not the browser's.
- Processor load in a browser. All figures are from node on a shared cloud machine.
- Audio devices at other rates than 44.1 and 48 kHz: the TR-808, TR-909 and TR-606 then render their first strikes, about 10 to 18 s on the cloud machine.

## Known gap, needs the owner's word

R-100: the note with the "Load ROMs" button goes away once the four required files are there. The electronic kit, the jazz/fusion kit and the factory patterns can therefore be loaded before that, but not later. Choices:

1. Keep a small "Load kits" button beside the Kit control in the editor while a kit is missing (recommended).
2. Keep the whole note until every optional file is there too.
3. Leave it.

## After a new build

A new wasm of the TR-808, TR-909 or TR-606 needs `npx tsx tools/render-lemus-hits.ts`. Until then the app ignores the shipped files and renders; `shippedHits.test.ts` fails as a reminder.

## ROM files

From dumps of the owner's own units, loaded with the button in the editor. None is in the repository or fetched. The files are recognised by the checksums below, whatever they are called. The TR-808 and TR-606 need theirs only for their own sequencer.

### TR-808

| File | Bytes | SHA-1 | What |
|---|---|---|---|
| `d650c-085.ic4` | 2048 | `eddac7af6396c3f220914d9cad2c9e398872b034` | the CPU program |

### TR-909

| File | Bytes | SHA-1 | What |
|---|---|---|---|
| `tr909_v4.ic609` | 8192 | `b94374e2cd6b5a6c405da4fa7793c98c0a6015c4` | the CPU program, version 4 |
| `hn61256p__c43.ic69` | 32768 | `22a34d603e78673bb096f5e56a8971afe14d8fee` | the hi-hats |
| `hn61256p__c42.ic62` | 32768 | `bc730107b0c391f4879c9777a3e85f3e57f3aad6` | the crash |
| `hn61256p__c44.ic54` | 32768 | `daa54c58c7e3ae3398f125568537ec82d5bd1dfd` | the ride |
| `tr909_v1.ic609` | 8192 | `bcd754900574d1861034af8056574ffa77db3067` | the CPU program, version 1, only for the factory patterns |

### TR-606

| File | Bytes | SHA-1 | What |
|---|---|---|---|
| `d650c-128.ic4` | 2048 | `ae605ce2b95adc2e0bacde3cd7ed0f39ac88b981` | the CPU program |

### TR-707

| File | Bytes | SHA-1 | What |
|---|---|---|---|
| `os_rom_firmware.ic13` | 16384 | `f5d57a79abf49131bd9832ae4e2dbced914ea523` | the CPU program |
| `hn61256p_c71_15179694.ic34` | 32768 | `fd2bfe67d4d03d2b2134aa7feebe9167c44b1f8d` | the drums, first half |
| `hn61256p_c72_15179695.ic35` | 32768 | `5cc866f345906d817147ae2a61bc36d7be926511` | the drums, second half |
| `hn61256p_c73_15179696.ic19` | 32768 | `965e23ad71e1f95d56307fa67272725dff46ba67` | the crash |
| `hn61256p_c74_15179697.ic22` | 32768 | `6c7c0f002ed66e4ccf182a4538d9bb239623ac43` | the ride |

### Drumulator

| File | Bytes | SHA-1 | What |
|---|---|---|---|
| `drumulator_os_v3.00.12k` | 8192 | `ba412a5eaafbf7a5eacd44954368edda7f8e9aaf` | the operating system, version 3.00 |
| `32401.1e` | 16384 | `2ec46910571f5474dd7c66b2b0af60c39a90463e` | the ride cymbal |
| `32412.3e` | 16384 | `e109ee600072a41906cb9996df742cd88932272a` | the mid and low toms |
| `32403.4e` | 16384 | `aae8551910b37f814552ad5f95dbb6f3838a2b78` | the hi-hats, snare and clave |
| `32404.5e` | 16384 | `59c957edb41c6777789e6f27ffefc586af222251` | the high tom, bass, rim, claps and cowbell |

### SP-12

| File | Bytes | SHA-1 | What |
|---|---|---|---|
| `sp12_a_v26.ic114` | 16384 | `3824b5b2f557bc57147b688731341c12ca5c3726` | the program, version 2.6, first half |
| `sp12_b2_v26.ic115` | 8192 | `6bb648b9eddf63778ea7eb7adbb218dbbea4fc13` | the program, version 2.6, second half |
| `sp12_ms1.ic9` | 32768 | `9e57aca435d472bb97f48494bcb3c6d8cd9f8e1c` | sound ROM MS1 |
| `sp12_ms2.ic27` | 32768 | `99859040a30cae197ee80ac292588daf1525b449` | sound ROM MS2 |
| `sp12_ms3.ic10` | 32768 | `21e4465681bcd4e3ab817b18b94889828a7b0d61` | sound ROM MS3 |
| `sp12_ms4.ic28` | 32768 | `281b1a659a3e9d339fcb7d51fbdf2ad3c72d8843` | sound ROM MS4 |
| `sp12_ls12.ic58` | 32768 | `ed75f46969ea60e6eb1d70b6fe83aaa0412dfbb3` | sound ROM LS12 |
| `sp12_ls34.ic59` | 32768 | `b9751364a2040cbbe6bee0ea4cf057b5e7f46c08` | sound ROM LS34 |
| `sp12_d2log.ic88` | 32 | `584c81b5351e37fbfc797be56ad07f5a3cc270c2` | the level PROM |
| `hd44780_a00.bin` | 4096 | `65cf075a988cdcbb316b9afdd0529b374a1a65ec` | the characters of the display |

### HR-16

| File | Bytes | SHA-1 | What |
|---|---|---|---|
| `hr16-v2.0.bin` | 32768 | `4c94be7e94e5a1d86443571cd4d375158a6e7b65` or `229b4230c7b5380efbfd42fa95645723d3fd6d55` or `f1f135335578c938be63b37ed207e82b7a0e13be` or `f21cd87af15ad5a0bfec992e38131c4f4e4c5102` | the program, version 2.00, 1.09, 1.07 or 1.06 |
| `2-27-0004.u16` | 524288 | `092e1cf649fbef171cfaf91e20707d89998b7a1e` | sound ROM U16 |
| `2-27-0003.u15` | 524288 | `89728cb38ae172b5e347a03018617c94a087dce0` | sound ROM U15 |
| `hd44780_a00.bin` | 4096 | `65cf075a988cdcbb316b9afdd0529b374a1a65ec` | the characters of the display |

### HR-16:B

| File | Bytes | SHA-1 | What |
|---|---|---|---|
| `2-19-0256-v200.u11` | 32768 | `f8b3786b32d68e3627a654b8b3916befbe9bc540` | the program, version 2.00 |
| `2-27-0008.u16` | 524288 | `2f57fdd02f9b2146a551370a74cab1fa800145ab` | sound ROM U16 |
| `2-27-0007.u15` | 524288 | `46b32a3ab2fbad67fb4566f607f578a2e9defd63` | sound ROM U15 |
| `hd44780_a00.bin` | 4096 | `65cf075a988cdcbb316b9afdd0529b374a1a65ec` | the characters of the display |

### RY30

| File | Bytes | SHA-1 | What |
|---|---|---|---|
| `yamaha_ry30_prog.bin` | 131072 | `b7e00547c73b626ba2b775168cacc80ec2b5933b` | the program, version 1.10 |
| `yamaha_ry30_wave_XJ293A00.bin` | 1048576 | `896fe53da12590f3f0bbd002f85721bc2c820f8f` | wave ROM XJ293A0 |
| `yamaha_ry30_wave_XJ294B00.bin` | 1048576 | `54610aabb4b8ad1ccc826665034e7d98671ea1ee` | wave ROM XJ294B0 |
| `hd44780_a00.bin` | 4096 | `65cf075a988cdcbb316b9afdd0529b374a1a65ec` | the characters of the display |

### R-100

| File | Bytes | SHA-1 | What |
|---|---|---|---|
| `kawai_6p13c.u18` | 32768 | `d47d6c866d19390d781287ae7a69962c4503ce8e` or `25d5bcaf4b5146d13c9d75313d3110776dd4e237` | the program U18, revision C or B |
| `kawai_6p14c.u16` | 32768 | `24331ed8d5842d65ad1b2a472fb708e8c5a140c7` or `30fb93afcc2e8738bcc6f991081f269953e49b15` | the program U16, of the same revision |
| `kawai_mn234001kaa.u20` | 524288 | `5894b4cb03e17a5aa8c2b0c9b1b3d9285009a1c3` | the sound ROM |
| `hd44780_a00.bin` | 4096 | `65cf075a988cdcbb316b9afdd0529b374a1a65ec` | the characters of the display |
| `r50e-kab.bin` | 524288 | `15a5d3923180ce98f8b6c8ff18b47429e2dd774a` | the electronic kit (optional) |
| `r50-kac.bin` | 524288 | `36f556ee27744ac3f193adac203f38e6979ac817` | the jazz/fusion kit (optional) |
| `R100.syx` | 18811 | `8ea0435d318fc4edeae743b24f4b4b3e66805fdb` | the factory patterns and songs (optional) |
