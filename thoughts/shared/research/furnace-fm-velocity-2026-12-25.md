---
date: 2026-12-25
topic: Furnace note velocity on chips with a logarithmic volume register
status: implemented
---

# Furnace note velocity on logarithmic volume registers

## Fault and rule

Note velocity and cell volume went into the chip volume register as `round(level * maximum)`. On a logarithmic register that
is a loss of `0.2 * maximum * decibels per step`: about 19 dB on the Yamaha FM chips at velocity 0.8.

The live instrument now sends `maximum + 20 * log10(level) / decibels per step`, rounded and limited to 0..maximum
(`volumeOfLevel` in `src/engine/furnace-dispatch/channelVolume.ts`). Level 1 gives the maximum, as before. Three places use it:
note start, a row that sets a volume without a note, and the start volume of the per-tick volume slide and tremolo.

Decibels per step come from `getGain` and `mapVelocity` in `third-party/furnace-master/src/engine/platform` and the volume
tables of `vera_psg.c` and `vera_pcm.c`. Chip variants (extended channel 3, CSM, drums) are in the same table by their base chip;
the variants themselves were not rendered.

## Changed chips

Offline render, C-4, RMS from 0.1 s, in dB at velocity 1 / 0.8 / 0.5. "FurnaceOPN" is the Mega Drive OPN2.

| Voice | dB per step | Before | After | Loss at 0.8 before | Loss at 0.8 after |
|---|---|---|---|---|---|
| FurnacePCE all | 1.5 | -20.6 / -29.6 / -43.1 | -20.6 / -22.1 / -26.6 | 9.0 | 1.5 |
| FurnacePSG all | 2 | -14.8 / -20.8 / -28.8 | -14.8 / -16.8 / -20.8 | 6.0 | 2.0 |
| FurnaceAY all | 3 | -18.1 / -24.6 / -36.7 | -18.1 / -20.2 / -22.6 | 6.5 | 2.0 |
| FurnaceAY8930 all | 1.5 | -18.1 / -26.9 / -39.9 | -18.1 / -19.4 / -24.2 | 8.7 | 1.3 |
| FurnaceVERA all | 0.5 | -35.6 / -42.2 / -51.2 | -35.6 / -37.6 / -41.7 | 6.5 | 2.0 |
| FurnaceES5506 all | 0.375 | -0.4 / -19.2 / -48.1 | -0.4 / -1.7 / -6.3 | 18.8 | 1.4 |
| FurnaceOKI all | 3 | -55.4 / -61.4 / -67.4 | -55.4 / -58.7 / -61.4 | 6.0 | 3.3 |
| FurnaceMULTIPCM all | 0.375 | -24.3 / -33.2 / -47.9 | -24.3 / -25.8 / -30.3 | 8.9 | 1.5 |
| FurnaceT6W28 all | 2 | -8.6 / -14.9 / -23.1 | -8.6 / -10.7 / -14.9 | 6.3 | 2.1 |
| FurnaceOPN all | 0.75 | -9.5 / -25.4 / -43.7 | -9.5 / -10.2 / -13.2 | 15.9 | 0.7 |
| FurnaceOPM all | 0.75 | -10.6 / -29.4 / -58.2 | -10.6 / -12.8 / -16.6 | 18.8 | 2.3 |
| FurnaceOPL all | 0.75 | -35.1 / -44.9 / -58.4 | -35.1 / -37.3 / -41.1 | 9.8 | 2.3 |
| FurnaceOPLL all | 3 | -17.7 / -26.6 / -37.7 | -17.7 / -20.7 / -23.7 | 8.8 | 3.0 |
| FurnaceESFM all | 0.75 | -23.1 / -32.9 / -46.5 | -23.1 / -25.4 / -29.1 | 9.8 | 2.3 |
| FurnaceOPZ all | 0.75 | -10.6 / -29.4 / -58.2 | -10.6 / -12.8 / -16.6 | 18.8 | 2.3 |
| FurnaceOPNA fm | 0.75 | -16.9 / -35.8 / -64.6 | -16.9 / -19.2 / -23.0 | 18.8 | 2.3 |
| FurnaceOPNA ssg | 3 | -21.7 / -30.4 / -41.9 | -21.7 / -24.4 / -27.7 | 8.7 | 2.7 |
| FurnaceOPNA adpcma | 0.75 | -37.8 / -42.3 / -49.3 | -37.8 / -39.8 / -43.9 | 4.4 | 1.9 |
| FurnaceOPNB fm | 0.75 | -16.9 / -35.8 / -64.6 | -16.9 / -19.2 / -23.0 | 18.8 | 2.3 |
| FurnaceOPNB ssg | 3 | -21.7 / -30.4 / -41.9 | -21.7 / -24.4 / -27.7 | 8.7 | 2.7 |
| FurnaceOPNB adpcma | 0.75 | -13.9 / -18.3 / -25.4 | -13.9 / -15.8 / -19.9 | 4.4 | 1.9 |
| FurnaceOPL4 fm | 0.75 | -44.0 / -53.8 / -67.3 | -44.0 / -46.2 / -50.0 | 9.8 | 2.3 |
| FurnaceY8950 fm | 0.75 | -35.3 / -45.0 / -58.6 | -35.3 / -37.5 / -41.3 | 9.8 | 2.3 |
| FurnaceVRC7 all | 3 | -17.8 / -17.8 / -17.8 | -17.8 / -20.8 / -23.8 | 0.0 | 3.0 |
| FurnaceOPN2203 fm | 0.75 | -10.7 / -29.5 / -58.3 | -10.7 / -13.0 / -16.7 | 18.8 | 2.3 |
| FurnaceOPN2203 ssg | 3 | -18.1 / -26.9 / -38.4 | -18.1 / -20.9 / -24.2 | 8.7 | 2.7 |
| FurnaceOPNBB fm | 0.75 | -16.9 / -35.8 / -64.6 | -16.9 / -19.2 / -23.0 | 18.8 | 2.3 |
| FurnaceOPNBB ssg | 3 | -21.7 / -30.4 / -41.9 | -21.7 / -24.4 / -27.7 | 8.7 | 2.7 |
| FurnaceOPNBB adpcma | 0.75 | -13.9 / -18.3 / -25.4 | -13.9 / -15.8 / -19.9 | 4.4 | 1.9 |

A 3 dB step (SSG, OPLL, VRC7, OKI) can only give 0 or 3 dB, so those voices lose about 3 dB.

## Unchanged chips

The measured levels are identical before and after.

| Voice | Level at 1 / 0.8 / 0.5 | Loss at 0.8 |
|---|---|---|
| FurnaceNES all | -20.7 / -22.4 / -25.6 | 1.7 |
| FurnaceGB all | -25.5 / -28.4 / -34.0 | 2.9 |
| FurnaceSNES all | -13.1 / -15.0 / -19.1 | 1.9 |
| FurnaceVB all | -20.1 / -22.1 / -25.2 | 2.0 |
| FurnaceLynx all | -13.0 / -14.9 / -18.9 | 1.9 |
| FurnaceSWAN all | -23.6 / -25.5 / -29.1 | 1.9 |
| FurnaceVRC6 all | -25.6 / -27.5 / -31.0 | 1.9 |
| FurnaceN163 all | -26.8 / -28.8 / -32.3 | 1.9 |
| FurnaceFDS all | -20.8 / -22.6 / -26.8 | 1.8 |
| FurnaceMMC5 all | -20.6 / -22.5 / -26.1 | 1.9 |
| FurnaceGBA all | -0.3 / -0.3 / -6.1 | 0.0 |
| FurnaceNDS all | -12.3 / -14.2 / -18.2 | 1.9 |
| FurnacePOKEMINI all | -6.1 / -6.1 / -12.1 | 0.0 |
| FurnaceC64 all | -20.8 / -22.5 / -25.6 | 1.6 |
| FurnaceSID8580 all | -23.9 / -25.8 / -29.2 | 1.9 |
| FurnaceSID3 all | -29.4 / -31.3 / -35.4 | 1.9 |
| FurnaceVIC all | -14.7 / -16.6 / -19.6 | 1.9 |
| FurnaceSAA all | -21.7 / -23.6 / -27.1 | 1.9 |
| FurnaceTED all | -12.1 / -14.6 / -18.1 | 2.5 |
| FurnaceSCC all | -23.4 / -25.3 / -28.8 | 1.9 |
| FurnaceTIA all | -15.6 / -17.0 / -19.6 | 1.3 |
| FurnaceAMIGA all | -12.3 / -14.3 / -18.4 | 2.0 |
| FurnacePET all | -6.2 / -6.2 / -6.2 | 0.0 |
| FurnacePCSPKR all | -6.2 / -6.2 / -6.2 | 0.0 |
| FurnaceZXBEEPER all | -24.5 / -24.5 / -24.5 | 0.0 |
| FurnacePOKEY all | -16.7 / -18.7 / -22.2 | 1.9 |
| FurnacePONG all | -6.1 / -6.1 / -6.1 | 0.0 |
| FurnacePV1000 all | -18.7 / -18.7 / -18.7 | 0.0 |
| FurnaceDAVE all | -18.3 / -20.3 / -24.2 | 2.0 |
| FurnaceSU all | -24.4 / -26.3 / -30.3 | 1.9 |
| FurnacePOWERNOISE all | -12.5 / -14.5 / -18.0 | 1.9 |
| FurnaceSEGAPCM all | -6.2 / -8.1 / -12.2 | 1.9 |
| FurnaceQSOUND all | -16.4 / -18.3 / -22.4 | 1.9 |
| FurnaceRF5C68 all | -6.8 / -8.7 / -12.7 | 1.9 |
| FurnaceC140 all | -2.9 / -4.8 / -8.8 | 1.9 |
| FurnaceK007232 all | -6.8 / -8.8 / -12.3 | 1.9 |
| FurnaceK053260 all | -9.4 / -11.3 / -15.3 | 1.9 |
| FurnaceGA20 all | -54.2 / -54.3 / -54.5 | 0.1 |
| FurnaceYMZ280B all | -6.3 / -8.2 / -12.3 | 1.9 |
| FurnaceX1_010 all | -17.3 / -19.3 / -22.8 | 1.9 |
| FurnaceMSM6258 all | -55.8 / -55.8 / -55.8 | 0.0 |
| FurnaceMSM5232 all | -30.3 / -30.3 / -30.3 | 0.0 |
| FurnaceNAMCO all | -15.1 / -17.0 / -20.6 | 1.9 |
| FurnacePCMDAC all | -0.3 / -2.0 / -6.1 | 1.8 |
| FurnaceBUBBLE all | -17.6 / -19.5 / -23.0 | 1.9 |
| FurnaceSM8521 all | -17.3 / -19.1 / -23.0 | 1.9 |
| FurnaceSUPERVISION all | -18.9 / -20.8 / -24.3 | 1.9 |
| FurnaceUPD1771 all | -18.4 / -20.3 / -24.2 | 1.9 |
| FurnaceOPNA adpcmb | -13.4 / -15.3 / -19.4 | 1.9 |
| FurnaceOPNB adpcmb | -13.4 / -15.3 / -19.4 | 1.9 |
| FurnaceOPL4 pcm | -120.0 / -120.0 / -120.0 | 0.0 |
| FurnaceY8950 adpcmb | -25.4 / -27.4 / -31.4 | 1.9 |
| FurnaceOPNBB adpcmb | -13.4 / -15.3 / -19.4 | 1.9 |

Notes:
- The OPL4 PCM voice is silent without a sample and has no user sample path, so it was not measured. Its step (0.375 dB) is from the source.
- The VERA PCM channel was not measured; its step (about 2.2 dB) is the mean of its table.
- GBA, Pokemon Mini, PET, PC speaker, ZX beeper, Pong and PV-1000 have only 1 or 2 volume steps. GA20 has a saturating volume law.
  MSM6258 and MSM5232 do not follow velocity. None of these was changed.
- VRC7: the application holds a maximum of 127, but the chip has 4 bits (`opll.cpp`, GET_VOLMAX), so velocity did nothing.
  Live notes now use 15. `maxVolumeOfChannel` still says 127 because exporters read it; that export side is an open finding.

## Imported songs and exports

A temporary test ran on the old source (git HEAD) and on the new source and gave identical SHA-256 values for:
- `maxVolumeOfChannel` for 200 platform numbers x 40 channels, the only function of the changed files that exporters use;
- 27 imported .fur songs, one per chip folder: decoded native data, pattern cells, the unedited .fur export and the export after a cell edit;
- the export of composed songs for the four OPNB voice kinds.

Two more songs (opl/Air_Combat_Over_the_Vast_Mountain, pc98/Blue_Nebula) refused to export with the same message on both sources.
Imported songs play in the C++ sequencer, whose WASM was not changed, and do not reach `volumeOfLevel`. Their audio was
not rendered and compared sample by sample.

Known difference: a composed song that plays through the C++ sequencer or is exported keeps the linear cell volume, so at a
reduced volume it is quieter than the same instrument played from the keyboard.
