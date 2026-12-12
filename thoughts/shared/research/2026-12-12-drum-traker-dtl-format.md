---
date: 2026-12-12
topic: Drum Traker .dtl format (Drum Blaster, Epic MegaGames)
status: spec from 15 real files + the shareware sound library; tempo unit and two header fields unverified
---

# Drum Traker .dtl

## Headline: not an AdLib/OPL format

`.dtl` is the "Drum Traker" sequence of **Drum Blaster** (Larry Tipton, Epic MegaGames,
1991-92), a DOS drum pad. Its readme: Drum Traker mode "requires a Sound Blaster". The songs
play **8-bit digitized VOC samples** from Drum Blaster's sound library `DB.LIB`; there is no
FM data in a .dtl at all. That is why the earlier census found "no instruments": the
instrument names are sample names, and the sample data lives in `DB.LIB`, which is not in the
repo (modland only carries the .dtl files under `ad-lib/`).

An AdPlug `CPlayer` can still host it (as bbmp's D01 player does: it mixes its .s01 samples
after the OPL output through `bbmpMixExtra`), but the OPL would stay silent; the whole song is
the sample mix. Any replayer needs `DB.LIB` next to the songs.

## Sources

- Drum Blaster v3.0 shareware, as on "The Game Master 3rd edition" CD:
  https://discmaster.textfiles.com/browse/21800/The%20Game%20Master%203rd%20edition.iso/files/musieech/dblast
  (db.exe, db.lib 193346 bytes, dblib.exe/doc, and the same 15 songs under 8.3 names:
  ahhh, bass, bells, crank, cymbol, fshot, getya!, guitar, keyboard, phartsng, rapalong,
  rockman, slowprog, snare, steel).
- `db.doc` (F2 = Drum Traker mode, arrow keys change tempo), `dblib.doc` (DBLIB packs
  uncompressed VOC files, at least 43, each under 65,554 bytes, library under 500,000 bytes).
- Copy fetched for analysis: `/private/tmp/claude-501/s/634855228395/scratchpad/dtl/dl/db.lib`
  (scratch, not vendored). Parsers: `.../scratchpad/dtl/lib.cjs`, `.../scratchpad/dtl/pat.cjs`.
- No public documentation of the .dtl layout was found; everything below is read from the files.

## DB.LIB (sound library)

A plain concatenation of entries, no directory:

| Offset in entry | Size | Field |
|---|---|---|
| 0 | 8 | name, ASCII, space padded (`CARCRANK`, `SNARE   `) |
| 8 | 6 | sample rate in Hz, ASCII decimal, NUL terminated/padded (`10989`, `11111`, `10000`, `21739`) |
| 14 | 6 | sample length in bytes, ASCII decimal, NUL padded |
| 20 | len | 8-bit unsigned PCM (0x80 = silence) |
| 20+len | 1 | one trailing byte (0xFF seen) before the next entry |

The shareware DB.LIB holds 39 sounds, alphabetical: CARCRANK CARHORN COMPUTER CYMBOL1 CYMBOL2
DRUMBASS DRUMORGN DRUMROK1-4 DRUMTRO1 DRUMUHHH GUITMETL GUITROK1-3 GUITSHFT HANDCLAP HIHAT JAWS1
LASER MACHNGUN METALDRM ORCHHIT PHART POP RAPFX! SMASH! SNARE STEEL1 STEEL2 SWOOSH SYNCORD1-3
TECHHIT TOMTOM WHIP. One irregularity: after GUITSHFT (len 5762) there are 11736 extra bytes
before HANDCLAP; a parser must resync on the next header, not trust len + 1 blindly.
Every sound the 15 songs use (track names 0-7) is in this library.

## .dtl layout (all little-endian)

File size = 0xD1 + 256 * patterns, for all 15 files.

| Offset | Size | Field | Evidence |
|---|---|---|---|
| 0x00 | 4 | magic `DTL\0` | all files |
| 0x04 | 21 | title, NUL padded | "Bass Beat", "Hit the Keyboard" |
| 0x19 | u16 | 16 in every file | meaning unverified (steps per bar? 32 steps per pattern = 2 x 16) |
| 0x1B | u16 | last pattern index (patterns = value + 1) | matches file size in all 15 |
| 0x1D | u16 | tempo, 11..20 | unit unverified (db.doc: arrow keys change it) |
| 0x1F | u16 | 11000 in every file | output / mix rate in Hz (unverified, fits the SB rates of the samples) |
| 0x21 | 16 x 9 | sound names, 8 chars + NUL, space padded | names 0-7 are the 8 tracks' sounds; 8-15 are leftovers (several, e.g. ACCORDN, BAGPIPE1, are not in DB.LIB and never used) |
| 0xB1 | 8 | per-track sound index | indexes a library of up to 40 entries in another order than the shareware DB.LIB (bass beat: 0c 1e 0a 07 ...); **look sounds up by name, not by this index** |
| 0xB9 | 8 | per-track byte, mostly 00 01 02 .. 07, last one often 0x40 or-ed (0x47/0x48/0x30) | meaning unverified (voice/mixer slot + flag?) |
| 0xC1 | 8 x u16 | per-track play length in bytes = min(sample length, 5000) | snare: 2114 SNARE, 3669 STEEL1, 4748 STEEL2, 3015 SMASH!, 2412 DRUMBASS, 4094 DRUMORGN, 4930 RAPFX!; DRUMUHHH 8898 -> 5000 |
| 0xD1 | 256 x N | patterns, played in file order 0..N-1 (no order list) | |

### Pattern (256 bytes)

**Track-major: 8 tracks x 32 steps, one byte per cell.** Checked against "basic snare beat":
track 0 (SNARE) reads `X.X.X.X.X.X.X.X....X...X...X...X`, track 7 (RAPFX!) 16 straight hits; the
row-major reading gives nonsense. Cell byte: 0 = nothing, otherwise a note number. Values seen:
0x36 0x38 0x3A 0x3C 0x3E 0x40; 0x3C (60) dominates, so 60 is the sample at its own rate and
the others are semitone steps (pitch = rate * 2^((n-60)/12); unverified by ear).

## Grid extraction

Simple: 8 channels x 32 rows per pattern, order = 0..N-1, cell = note + instrument = track
sound. Same shape as the sibling bbmp grid feeds.

## Open (needs db.exe disassembly or a DOSBox reference capture)

1. Tempo unit at 0x1D (step length in timer ticks? BPM?).
2. Meaning of 0x19 (16) and the 0xB9 byte table (and its 0x40 flag).
3. Whether a new hit on a track cuts the previous one (assumed: one voice per track).
4. Whether the 0xC1 length (cap 5000) truncates playback (assumed yes).
