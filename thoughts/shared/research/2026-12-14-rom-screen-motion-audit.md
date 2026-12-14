---
date: 2026-12-14
topic: ROM player screen motion audit (ledger ROM-MOTION-AUDIT)
status: audit done; Vectrex scroller fixed (18fece1776); GB VU, Vectrex VU, ZX, MD still open
---

# ROM player screen motion audit

Owner rule: every platform ROM screen has a pixel-smooth scroller at the bottom, metadata at the top,
and VU bars whose fill and caps move per pixel (not per character or tile). Reference fix: PC Engine,
commit e90489b76d. Git log since 2026-11-20 shows no other screen-motion fix, so every platform below
was audited.

| Platform | Scroller motion | Scroller at bottom | Metadata at top | VU fill / caps | Verdict |
|---|---|---|---|---|---|
| NES (FamiStudio, public/nes/famistudio/player.s) | per pixel: fs_sx +1 per frame (116, 587), sprite-0 split fs_split at scanline 213 (607-628) | yes, row 27 nametable 2 (493-494) | yes, rows 2-4 (442-453) | per pixel: rise 12 / fall 4 px, cap falls 1 px with hold 32, tiles 192-241 (101-103, 661, 741-750) | OK |
| SMS / GG (tools/sms-player/screen.asm) | per pixel: scr_scroll_px / scr_hscroll (299-305), line interrupt reg 10 (178-181) | yes, row 22 SMS / 20 GG (550-566) | yes, row 3 down | per pixel caps scr_cap, tile slots fill 0-8 / cap 9+ / 16+ / 24 (429-525), whole buffer each vblank (266-285) | OK |
| SNES TAD (tools/tad-player/devilbox/main.s) | per pixel: scrollX into BG2HOFS in NMI (622-625, 936-939) | yes, SCROLL_ROW 26 (70) | yes, Pos(2,3) (367) | fill tiles 0-8 (45-46), caps OAM sprites at pixel Y (538-556), capHold (465-477) | OK |
| PC Engine | per pixel (e90489b76d) | yes | yes | per pixel | OK; design flag coarse dropped |
| Game Boy (public/gb/huge-player.asm) | per pixel: SCX +1 (138-164), STAT/LYC split at line 136 (52, 91-96) | yes, row 17 (10) | yes | STEPPED: draw_bar per-pixel tiles (190-290) but one bar redrawn per frame (bar_ch rotation 165-170) and fall 4 px per redraw, so each bar moves 4 px at 15 Hz; no peak cap | OPEN: VU |
| Vectrex (public/vectrex/player.asm) | was char-step (1 char / 8 frames at fixed x -54); now 1 unit per frame (1 char / 9 frames, x = -54 - scrt), commit 18fece1776 | yes, y -122 | yes, y 100/84/66/40 | STEPPED: bar = AY volume*6, no smoothing, no cap (351-381) | scroller FIXED; OPEN: VU |
| ZX Spectrum (public/zx/screen.inc, used by player/beeper/quadtone .asm) | CHAR-STEP: scroll_row copies one pixel row per call with ldi x31 (byte = 8 px shift); player.asm:337 does 2 rows per frame, so a sheared 1 char per 4 frames | yes, row 22 | yes, rows 1-7 | CELL-STEP: attribute cells 0-8 (bar 200-218, barcol), jump to 8 then fall 2 cells, no cap | OPEN: scroller + VU |
| Mega Drive (public/md/player.s, src/lib/export/md/mdRom.ts) | no screen at all (59-line MDSDRV shell) | - | - | - | OPEN: screen must be built |

## Fix notes for the open rows

- GB VU: drop the fall to 1 px per redraw or redraw 2+ bars per frame within the vblank budget (about 1140 M-cycles); add a 1 px cap tile like NES.
- Vectrex VU: smooth level (rise fast, fall 1 unit per frame) and draw a cap vector that holds then falls; pure 6809 RAM work, cheap.
- ZX: per-pixel scroller needs an `rl (hl)` bit-shift over 8 rows x 32 bytes (about 4000 T per frame); fine for the AY player, risky for beeper.asm and quadtone.asm, which use the CPU heavily. VU needs bitmap fill bytes, not attribute cells.
- MD: no screen; needs a VDP screen (plane B scroll with hscroll table, tile VU) built from scratch.
- public/nes/player.s (old stream player) has SCROLL_FRAMES=6 char-step scroll; no src import found by grep, likely unused (unverified).

## Proof for the Vectrex fix

- Music unchanged: `tools/vectrex-pt3-check.ts --only AyMate` = `[OK] AyMate ticks=3012/3012 diffs=0`.
- Per-frame scroller RAM ($C891) read in MAME: UNVERIFIED. A hand-built cart read all RAM as 0 (also $C886 vol), so the probe did not reach a running player; the check tool's own cart path did run.
