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
- **Step**: DT_play (04f5:2884-2892) plays N = DT_tempo (hdr 0x1D, DS:A17A) - adjustrate (DS:00CF)
  chunks per step, minimum 3. Per chunk: MixSound(step) then DT_PlaySound (04f5:2b74), which busy-waits
  on vblast_status (DS:1171) until the previous DMA block's IRQ, then vblastPlay(rate DS:A17C = 11000,
  buffer _b0, length DS:CD7C = _b_size DS:00D7 (5000) / 30 = 166) starts one single-cycle DSP 0x14
  block (vblast 09b9:0327, ISR 09b9:022e). So one chunk = one DMA block = 166 bytes = 14.94 ms; no
  double buffering, no half-block IRQ, no other wait in the step loop (graphit 04f5:1127 only flips
  the visual page).
- **adjustrate is machine dependent** (re-derived 2026-12-12): main (04f5:021e-027d) maps the high
  word of PCALIBRATE (0434:090c) to it. PCALIBRATE binary-searches the NOP count of a delay loop so
  910 iterations fill one PIT wrap (about 60 us each): <100 -> 10, <200 -> 9, <300 -> 8, <400 -> 7,
  <500 -> 6, <600 -> 5, else 0; under Windows enhanced mode it returns 1 (adjustrate 10). A 386/25
  lands near 6, a 386/33 near the 5/0 boundary, a 486 at 0. The arrow keys move adjustrate (-20..30).
  The code therefore proves step = max(3, DT_tempo - A) x 14.94 ms and leaves A to the machine.
- **Which A**: the 15 Larry Tipton songs (tempo 11-20, snare on steps 4 and 12 = 16th grid) give
  50-91 BPM at A = 0 (bass beat 164.3 ms per step, 91 BPM), which the owner heard as too slow twice;
  A = 5 gives 67-167 BPM, median 112 (bass beat 6 chunks = 89.6 ms, 167 BPM; tempo 13-15 songs
  100-125 BPM); A = 6 gives 72-201 BPM, median 125. DEViLBOX uses A = 5 (DTL_ADJUSTRATE), the
  386-class bucket. Unverified against a real-hardware recording.

## DEViLBOX mapping (dtl-wasm)

- 16 rows per pattern, 16 channels: 0-7 digital (note 49 = byte 0x3C, instrument = track), 8-15
  FM (note = byte - 11). One tracker tick = one 166-byte chunk: BPM 167 (167.3 exact), speed =
  max(3, DT_tempo - 5). Sample rate 11111 for every sound; frames cut at one step.
- FM channels load **muted with no instrument**: there is no SBFMDRV/FM.IBK engine yet. Their notes
  survive export. Follow-up: play them through an OPL engine with the FM.IBK SBI bank (on the same CD).
- Not modelled: the averaging mix (tracker mixes additively); adjustrate is fixed at 5.
- Export: dtl_encode writes the 16 x 16 grid back and the tempo word from speed x 167.3 / BPM + 5 (a song with tempo below 8 does not round-trip);
  all 15 songs export byte-identical.
