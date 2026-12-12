---
date: 2026-12-12
topic: Drum Traker .dtl format (Drum Blaster, Epic MegaGames)
status: measured from db.exe disassembly (Borland TD debug symbols); supersedes the first file-only reading (2026-12-12 evening)
---

# Drum Traker .dtl

## Headline: digital samples plus 8 FM channels

`.dtl` is the "Drum Traker" sequence of **Drum Blaster** (Larry Tipton, Epic MegaGames,
1991-92), a DOS drum pad. A measure holds **8 digital tracks** (8-bit DB.LIB samples, mixed in
software and sent by Sound Blaster DMA) **and 8 FM channels** (SBFMDRV note numbers, instruments
from `FM.IBK`). The first reading of this spec ("no FM data", 8 tracks x 32 steps, 0x3C as a
sample pitch) was wrong: it glued two real tracks into one and read the FM channels as samples.
Everything below the layout table is measured from `db.exe`, not guessed.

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
| 0x19 | u16 | DT_beat: steps per measure, 16 in every file | DT_play loops `step < DT_beat` |
| 0x1B | u16 | DT_measures - 1 (patterns = value + 1) | load_DTL reads (value + 1) * 256 bytes |
| 0x1D | u16 | DT_tempo: mix chunks per step | DT_play, see Timing |
| 0x1F | u16 | DT_rate, 11000 in every file | passed to DT_PlaySound / vblastPlay |
| 0x21 | 16 x 9 | sound names, 8 chars + NUL, space padded | 0-7 = digital tracks' DB.LIB sounds; 8-15 = FM instrument names (ACCORDN, BAGPIPE1, BASSGTR, BDRUM, ...) |
| 0xB1 | 8 | DT_relnum: per digital track sample index into the loaded library | look sounds up by name (shareware DB.LIB order differs) |
| 0xB9 | 8 | per FM channel instrument index | load_DTL calls sbfm 0xec2:0x1ac(ch, b9[ch]) for ch 0-7: the FM.IBK instrument (128 x 16-byte SBI, load_SBI_data) |
| 0xC1 | 8 x u16 | DT_size: per digital track play length, min(sample length, 5000) | 5000 = mix buffer size [0xd7] |
| 0xD1 | 256 x N | measures, played in file order 0..N-1 (no order list) | |

### Measure (256 bytes), channel-major, 16 steps each

- Bytes 0-127: digital track t, step s at `t*16 + s`. Any nonzero byte triggers the track's
  sound (all 1140 hits in the 15 songs are 0x3C). No per-hit pitch.
- Bytes 128-255: FM channel c, step s at `128 + c*16 + s`: SBFMDRV note number (0x36-0x40,
  0x3C dominates). PlayFM sends note-on (velocity 0x40) at the step start and note-off at the
  step end, so an FM note lasts one step.

bass beat, measure 0: digital track 3 (DRUMROK1) steps 4, 12; FM channel 7 steps 0, 2, 3, 8, 10, 11.

## Playback, measured from db.exe

Source: db.exe v3.0 (`db.exe` 171654 bytes, Borland C++ 1991, not packed, TD 3.x debug info at
file 0x22880 gives every symbol). Code segment 04f5 sits at file 0x6150; DS 1442 at 0x15620.
Routines read: main, load_DTL (04f5:43e9), DT_play (04f5:279e), PlayFM (2b9e), MixSound (2cea),
BIT_data (2e02), load_SBI_data (315c), vblastPlay (vblast segment).

- **Output rate**: vblastPlay sets the SB time constant `256 - 1000000 / rate` (integer divide).
  DT_rate 11000 gives 90, so the real rate is 1000000 / 90 = **11111.1 Hz**.
- **No resampling**: MixSound copies one sample byte per output byte. Every DB.LIB sound plays at
  11111 Hz whatever its header rate (10989 / 11111 / 10000 / 21739; the 21739 Hz sounds play at
  about half speed, an octave low, in the original too).
- **Mix**: per output byte, the sum of the samples of the digital tracks hit on this step,
  divided by the number of tracks hit; a result <= 0 holds the previous byte.
- **Cut**: the sample position resets at each step start and only tracks hit on this step mix,
  so a hit sounds for its own step only (at most DT_size bytes).
- **Chunk**: bsize = 5000 / 30 = **166 bytes** = 14.94 ms at 11111 Hz.
- **Step**: DT_play mixes and plays N chunks per step, N = DT_tempo - adjustrate, minimum 3.
  adjustrate comes from a CPU calibration loop in main (delayctr < 100: 10, < 200: 9 ... < 600: 5,
  else 0); the arrow keys change adjustrate, not DT_tempo. On a fast CPU (adjust 0) mixing overlaps
  the previous chunk's DMA, so **step = DT_tempo x 14.94 ms** (bass beat, tempo 11: 164.3 ms).

## DEViLBOX mapping (dtl-wasm)

- 16 rows per pattern, 16 channels: 0-7 digital (note 49 = byte 0x3C, instrument = track), 8-15
  FM (note = byte - 11). One tracker tick = one 166-byte chunk: BPM 167 (167.3 exact), speed =
  DT_tempo. Sample rate 11111 for every sound; frames cut at one step.
- FM channels load **muted with no instrument**: there is no SBFMDRV/FM.IBK engine yet. Their notes
  survive export. Follow-up: play them through an OPL engine with the FM.IBK SBI bank (on the same CD).
- Not modelled: the averaging mix (tracker mixes additively) and slow-CPU adjustrate.
- Export: dtl_encode writes the 16 x 16 grid back and the tempo word from speed x 167.3 / BPM;
  all 15 songs export byte-identical.
