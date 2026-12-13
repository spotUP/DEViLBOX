# Vectrex PT3 player: register 7 differs from the Z80 player (2026-12-13)

Commit 06e31a5434. Song: Drifting in Colour, 62 of 3012 ticks different, all in AY register 7 bit 0 (tone A).

## Cause

A disabled channel (Flags bit 0 clear) must add 0 to the mixer.

- Z80 reference, `public/zx/pt3player.asm` CHREGS (line 870 on): `XOR A; LD (Ampl),A; BIT 0,(IX+CHP.Flags); JP Z,CH_EXIT`. BIT keeps A, so A = 0 at CH_EXIT (line 1056).
- 6809 port, `public/vectrex/pt3core.asm` chregs: `lda Flags,u; lsra; lbcc ch_exit`. A = Flags >> 1 at ch_exit, which does `ora AYREGS+7`.

With the gliss flag (bit 2) set, A = 2. On channel C that bit rotates into register 7 bit 0, so channel A loses its tone.
On A and B it ends in bits 6 and 7, which the player masks. So only a release on channel C after a slide shows the fault.

The Z80 is right. At tick 1093 both players hold identical channel structs, C has Flags = 4, and channel A's sample line has its tone on.

Fix: `lda #0` before the branch (keeps the carry). player.bin grows from 3193 to 3195 bytes.

## Why it showed now

The fault is as old as the port (19 November). A count of releases with the gliss flag set on channel C, per exporter commit, gives 0 at
55e6f7316e and 238 at e8f76882cc (19 November, macro release point). This is a static walk of the modules, not a player run at those commits.

## Result, tools/vectrex-pt3-check.ts

| Song | Diffs before | Diffs after |
|---|---|---|
| Drifting in Colour | 62 | 0 |
| AY-3-8910_Jam, AyMate, Flat Wave Society, Vectrex_Torture, cardboardmywater, demoscenetypebeat, remark_music, vibe_zone | 0 | 0 |
| Second_Addition | does not fit: 22429 bytes > 16384 | same |

In the first full run after the fix, Drifting in Colour and cardboardmywater captured 0 ticks and failed. Each captured 3012 ticks and
0 differences when re-run alone. The machine was at load 20; that this caused the empty captures is a guess.

## Vectrex_Torture noise B 24 / C 28 (zx-pt3-check): cause, not fixed

Not a noise fault. The song loses time against Furnace, so frames with different notes are compared.

- Channel C hits match exactly up to frame 1152. After that Furnace hits every 8 frames and the PT3 module every 10. The first noise mismatch is at frame 1160.
- The song has one speed (`[6]`). Order 6 row 0 has effect 0F 04. Furnace (`playback.cpp` case 0x0f) changes speed 2 only when the song has two speeds; with one speed it changes that speed.
- `rowTicks` in `src/lib/export/zx/pt3Song.ts` (line 623) always adds a second speed: `[6, 4]`, 5 ticks per row on average, not 4.
- Second cause from order 7: effect F0 64 (set rate by tempo, 40 Hz) is not applied. Hits come every 28 frames, not 40. The exporter lists this as "effect F0: 2".

Any one-speed song with 0F has the first fault. Pitch mismatches that start at frame 193 are older than the speed change and are a separate matter.
