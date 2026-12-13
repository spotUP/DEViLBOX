# EdLib `.edl` files: packing, contents and the 87 that do not open (EDL-DEPACK)

Corpus: `public/data/songs/ad-lib/EdLib Packed/`, 179 files. Research and a standalone prototype only; nothing in `src/`, `public/` or `wasm/` was changed.

## Result

| Group | Files | State |
|---|---|---|
| 1: starts `00 06 FE FD` | 92 | Packed with PKWARE DCL implode. All unpack and convert to D00. Proven. |
| 2: no common header | 87 | Not EDL streams. The song data is not in the files. Proven for 12 (they hold pieces of ARJ archives), inferred for 75. |

The app already does all of this for group 1: `wasm/chip-players/adplug-wasm/bbmp/misc/edl_cr.cpp` (unpack and conversion) and `bbmp/bbmp_edl.cpp` (`CedlPlayer`), commit `99fa4742c2`. `test-data/adlib-play-check.json` records 92 PLAYS and 87 REFUSED for `.edl`, the same split. That record is from earlier work and was not re-run here.

## Packing of group 1

- PKWARE Data Compression Library "implode", the format Mark Adler's `blast` decodes. Byte 0 = 0 (uncoded literals), byte 1 = 6 (4096-byte window). `FE FD` is the start of the compressed bits, not a magic number.
- All 92 files, plus the 27 songs shipped with EdLib 1.05a, decode without error, use every input byte and give exactly 195840 bytes.

## Unpacked data: the editor's work format

Three blocks of 0xFF00 bytes:

1. Order lists, 9 channels at `2 + channel * 0x1C70`: speed word, then sequence numbers, transpositions (>= 0x8000), `FFFF` + loop position, or `FFFE` stop.
2. Sequences, 0x180 bytes each from offset 2, one 16-bit word per row. `FFFF` ends, `F000` is filler.
3. D00 header (`JCH 26 02 66`), channel levels (0x8B), instruments (pointer 6Fh), instrument names, SpFX table (pointer 73h).

It is neither D00 nor D01. EdLib's "Convert the music to D00 format" (EDLIB.EXE CS:062c-0a5a) makes a D00 v4 from it: repeated transpositions dropped, rest and hold rows folded to run lengths, unused instruments removed and the rest renumbered.

22 of the 92 are work-format version 4 and 70 are version 2. For versions below 4 the speed word is an index 0..10 that must be translated to 40 36 28 20 1A 15 13 10 0E 0D 0C (hex); the table is in EDLIB.EXE (unpacked image offset 0xAB6A).

## Evidence for the conversion

- `SONGS/DRX_STRE.EDL` converted by the prototype equals the editor's own export `USE/STR_WISE.D00`: 3082 bytes, 0 differences.
- The prototype and the repo's `Converter` give identical output for 119 of 119 songs. The first comparison gave 49 of 119: the prototype lacked the old-speed translation (70 files) and scanned half the range EdLib scans for used instruments (one file, `lollypop - underlv2.edl`). Both errors were in the prototype. The repo code was right.
- Compared with the D00s in `public/data/songs/ad-lib/EdLib D00/`, ignoring title/composer and the speed words: 23 of the 92 corpus files and all 27 editor songs have a twin with identical music data. The first voice's speed also agrees in each pair. The other 69 corpus files have no twin, so for them the evidence is the two converters agreeing.

## Group 2

All 87 are in `Drax/coop-Metal`. None decodes as implode.

- 12 contain ARJ member headers whose header CRC32 is valid: polly10, thend1, thend2, thend3, title1, title2, title3, title4, title5, title10, title11, title12 (all with the prefix `lollypop - `). `thend1` has the archive header `VIB-PACK.ARJ` at offset 2048.
- 21 members lie whole inside one file. All 21 extract with the correct data CRC32: `PLAY.CFG` and 20 D00 songs (version 2 headers).
- So the directory entries point at disk sectors that belong to another file, which fits a damaged (cross-linked) file system at the source. `toysub2` supports this: it differs from its intact copy only in the first 512 bytes.
- The other 75 files are high-entropy with no ARJ header. Probably middles of the same kind of archive; not verified.
- 19 of the 87 have an intact copy with the same name and size in group 1: candle2, candlol1, canhill6, cansub1, clasged3, conguru7, dream10, gameov1, getred1, husmus, pancake1, plgedt1, rainy4, ready1, spilovr1, subber2, thend3, title12, toysub2. For 68 no intact copy is known. Searches on discmaster found none; web.archive.org and vibrants.dk did not answer.

### D00 songs recovered from the fragments

COMPLET2, ENDMONST, ENDMON_1, GAMEOV1, GAMEOV2, GAMEOV3, GAMEOVR4, HISCORE, LOLLY1, LOLLY3, LOLLY4, LOLLY5V2, LOLLYS10, LOLLYS11, LOLLYS_1, LOLLYS_2, LOLLYS_3, LOLLYS_7, READY, SOULJOHN.

ENDMON_1 is already in the library byte for byte (`lollypop - end monster tune.d00`). The other 19 match no library file and no converted EDL; several carry titles of songs the library has, so they may be earlier versions. All 20 sound in the headless AdLib check (2026-12-13, 8 s each, verdict PLAYS); the 19 new ones are in `public/data/songs/ad-lib/EdLib D00/Drax/coop-Metal/` as `lollypop (recovered) - *.d00` and `soul-john (preview).d00`. Nobody has listened to them. A further 12 members are cut off at the end of their file and were not recovered.

## Not done

- No playback or listening test of the converted or recovered songs.
- Cut members were not joined across files.

## Files

Scratch, not durable: `/private/tmp/claude-501/s/620271113845/scratchpad/edl/`
- `edldepack.cpp` unpacker, `edl2d00.cpp` work format to D00, `xcheck.cpp` comparison with the repo's converter.
- `carve.py` ARJ extraction; recovered songs in `arjx/`; converted songs in `d00/`.

## Second check of the 87 files: the end marker (2026-12-13)

A packed EdLib song ends with the PKWARE end code (a 1 bit, seven 0 bits, eight 1 bits, zero padding). All 92 files of group 1 end that way. Of the 87 files in group 2, one does: `toysub2`, whose intact copy is `_unknown/toysub2.edl`. The other 86 are therefore not packed songs that only lost their start.

bbmp's author came to the same result independently: `docs/replayers.md` says 87 of Modland's 179 files "hold pieces of an archive, not songs" and refuses them.

Not tried: joining the 12 cut-off archive members across files. The 87 files are kept; the owner has not approved deleting them.
