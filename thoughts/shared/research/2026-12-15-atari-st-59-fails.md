---
date: 2026-12-15
topic: Atari ST SNDH .prg export, 59 checker fails grouped by cause
status: cluster A partly fixed, cluster B open (needs owner decision)
---

# Atari ST default checker: why 59 of 222 fail

Source: `test-data/atari-st-prg-check.json` after ROM-RECHECK-REST (163 pass / 59 fail),
checker `tools/atari-st-prg-check.mts`, exporter `src/lib/export/atari/sndhPrg.ts` + runner `sndhPrgStub.s`.

| Cluster | Count | Symptom | Root cause | State |
|---|---|---|---|---|
| A: play never called | 12 | measured 0 Hz, 212 writes, no tone/volume change | Runner never called Mshrink, so the program owned the whole TPA. Drivers that call GEMDOS Malloc ($48) in init got 0 and wrote through it (Hatari: "Bus Error writing at address $0"). Also the header wrote the 64 KB work area into ph_slen (offset 14) instead of ph_blen (offset 10), so BSS was 0. | Fixed: 6 now pass, 2 now play and moved to cluster B, 4 still silent |
| B: plays at right rate, psgplay ref share below 0.9 | 47 | rate within 10 %, ref share per channel low | Mostly checker comparison: Hatari snapshots per write burst, psgplay snapshots every 1/50 s. Fast tone effects (vibrato, arpeggio, timer effects) give Hatari 5x more tone values (russer: psgplay ch0 = every 5th Hatari value). | Open: fix belongs in the checker (same 1/50 s time base on both sides); that edit was blocked in this lane |

## Cluster A songs after the fix (`--only` each)

- Pass now: cube/dma/hypocerd, dubmood/killpill, loteksty/italo, motionri.de/dma/roguemo, tfx/caliburn, tomchi/dma/retrole.
- Play now, fail ref (cluster B): ad/adn_end (ref 0.04/0.50), motionri.de/dma/atarodis (0.04/0.08/0.04).
- Still measured 0 Hz: crazy_q/dma/knobhead, damo/dma/curly, napo/AF_Demo, pritchett/grandad2 (60 writes). Cause not found yet; next step is a Hatari run with the bus-error / exception log for knobhead.

Default checker total: 163 -> 169 pass of 222.

## The fix

- `sndhPrgStub.s` `main`: sets its own 4 KB stack past BSS, then Mshrink(basepage, end - basepage). Message shortened to "DEViLBOX ST" so the runner stays 254 bytes (checker PLAY_AT, Quartet PSG and Special FX tests depend on that length).
- `sndhPrg.ts`: ph_blen = SNDH_WORK_BSS, ph_slen = 0.
- Test: `sndhPrg.test.ts` checks ph_blen, ph_slen and the Mshrink call in the runner.

## Cluster B, proposed checker change (needs approval)

Take Hatari register snapshots on the same 1/50 s grid as psgplay (state at each 20 ms boundary from the psg_write trace), keep the burst snapshot as a second candidate, and score each channel on the better of the two.
