/**
 * NSF import editability (NSF-EDITABLE Item 4, furnace-fileops-wasm/src/nsfToFur.cpp): pitch that a
 * note holds as a fine offset is written as an E5xx effect instead of being baked into every
 * instrument's pitch macro, so notes with the same envelope share one instrument. Grid fit and the
 * converter's per-frame parity (which replays E5xx) must not drop. Pitch slides and vibrato are
 * fitted per note and written as 01xx/02xx and 04xy, with only the residual left in the macro. On 2A03 pulse and noise
 * the note's level is the volume column and a held duty is 12xx, so one instrument is one envelope shape at any level and
 * duty (Bionic Commando t7 64 -> 57). The driver has 5 envelope sets (thoughts/spot/2026-11-20-bionic-envelope-count.md);
 * the rest of the 57 were period-unit vibrato pitch macros; non-linear pitch mode got them to 21, and a delayed vibrato
 * written as effects (note row 04 + E4 00 + E3 03 triangle, start row 04xy + E4 04) to 19. The remaining one-sided
 * 4-frame vibrato needs rate 16 and stays in macros (thoughts/spot/2026-11-19-nsf-bionic-audit.md). Item 5: a steady
 * per-tick volume ramp on pulse and noise is written as 0Axy volume slide (Castlevania t1 fades). Real songs outside
 * the repo: run only when present.
 */
import fs from 'node:fs';
import { describe, it, expect, beforeAll } from 'vitest';
import { installFurnaceFileOpsWasm } from '../../lib/import/__tests__/furnaceFileOpsWasmHarness';

const BIONIC = ['/Users/spot/Downloads/NSFE/bioniccommando.nsfe', 'public/data/songs/nsfe/bioniccommando.nsfe'].find((f) => fs.existsSync(f)) ?? ''; // Downloads copy gone; tracked copy since 00989aa57f
const BLASTER = 'public/data/songs/nsfe/blaster master.nsfe'; // tracked; t1 holds tone portamento
const CASTLEVANIA = 'public/data/songs/nsfe/castlevania.nsfe'; // tracked; t1 fades are linear volume ramps
const SILVER = 'public/data/songs/nsfe/silver surfer.nsfe'; // tracked; t6 phrases run minutes on one trigger (macros past 255 frames)
const SOLSTICE = 'public/data/songs/nsfe/solstice.nsfe'; // tracked; t0 same class
const METROID = '/Users/spot/Downloads/Metroid (EMU).zophar/Metroid (1986-08)(Nintendo R&D1)(Nintendo).nsf';

type Case = { name: string; path: string; track: number; gridFit: number; maxIns: number; pitchFx: boolean; minPorta?: number; minVolSlide?: number; minSweep?: number };
const CASES: Case[] = [
  { name: 'Bionic Commando t7', path: BIONIC, track: 7, gridFit: 955, maxIns: 17, pitchFx: true, minVolSlide: 56 }, // slow ramps (1 level per 15 frames) only fit fine slide F4xx
  { name: 'Blaster Master t1', path: BLASTER, track: 1, gridFit: 1000, maxIns: 65, pitchFx: true, minPorta: 199 },
  { name: 'Blaster Master t9', path: BLASTER, track: 9, gridFit: 750, maxIns: 8, pitchFx: false, minSweep: 14 }, // sound effect: both pulses sweep with $4001/$4005 = $8F (measured 2026-12-01: 14 sweep cells at parity 1000); the music tracks never enable sweep
  { name: 'Castlevania t1', path: CASTLEVANIA, track: 1, gridFit: 900, maxIns: 25, pitchFx: false, minVolSlide: 111 },
  { name: 'Silver Surfer t6', path: SILVER, track: 6, gridFit: 995, maxIns: 101, pitchFx: false },
  { name: 'Solstice t0', path: SOLSTICE, track: 0, gridFit: 607, maxIns: 70, pitchFx: false }, // ceiling at S=2: noise hits sit one frame before the pulse/triangle beat (16k+1 vs 8k+2), so no S>=2 grid puts every onset on a row start
  { name: 'Metroid t2', path: METROID, track: 2, gridFit: 950, maxIns: 11, pitchFx: true },
  { name: 'Metroid t3', path: METROID, track: 3, gridFit: 950, maxIns: 6, pitchFx: false },
].filter((c) => fs.existsSync(c.path));

beforeAll(() => { installFurnaceFileOpsWasm(); });

describe.skipIf(CASES.length === 0)('NSF import writes pitch as effects', { timeout: 300000 }, () => {
  for (const c of CASES) {
    it(`${c.name}: shared instruments, slides and vibrato as effects, grid and parity hold`, async () => {
      const { nsfToFurWasm, nsfLastStatsWasm, loadFurFileWasm, NSF_DEFAULT_FRAMES } = await import('../../lib/import/wasm/FurnaceFileOps');
      const fur = await nsfToFurWasm(new Uint8Array(fs.readFileSync(c.path)), c.track, NSF_DEFAULT_FRAMES);
      const st = await nsfLastStatsWasm();
      const sub = (await loadFurFileWasm(fur)).nativeData.subsongs[0];
      let e5 = 0, slide = 0, porta = 0, vib = 0, duty = 0, vol = 0, volSlide = 0, sweep = 0;
      for (let pos = 0; pos < sub.ordersLen; pos++)
        sub.channels.forEach((ch, ci) => ch.patterns.get(sub.orders[ci][pos])?.rows.forEach((r) => {
          if (r.vol >= 0) vol++;
          r.effects.forEach((e) => {
            if (e.cmd === 0xe5) e5++;
            else if ((e.cmd === 0x01 || e.cmd === 0x02) && e.val) slide++;
            else if (e.cmd === 0x03 && e.val) porta++;
            else if (e.cmd === 0x04 && e.val) vib++;
            else if (e.cmd === 0x12) duty++;
            else if ((e.cmd === 0x13 || e.cmd === 0x14) && e.val) sweep++; // 2A03 hardware sweep 13xy/14xy
            else if ((e.cmd === 0x0a || e.cmd === 0xf3 || e.cmd === 0xf4) && e.val) volSlide++; // 0Axy or fine F3xx/F4xx
          });
        }));
      console.log(`${c.name}: gridFit ${st.gridFit}, parity ${st.parity}, instruments ${st.instruments}, E5xx cells ${e5}, 01/02 cells ${slide}, 03 cells ${porta}, 04 cells ${vib}, 12xx cells ${duty}, volume cells ${vol}, 0A/F3/F4 cells ${volSlide}, 13/14 cells ${sweep}`);
      // slides and vibrato leave the pitch macros as 01xx/02xx and 04xy
      if (c.pitchFx) expect(slide + vib).toBeGreaterThan(0);
      expect(st.gridFit).toBeGreaterThanOrEqual(c.gridFit);
      expect(st.parity).toBeGreaterThanOrEqual(1000);
      expect(st.instruments).toBeLessThanOrEqual(c.maxIns);
      // glides to the next note are written as 03xx (measured 2026-11-30: 199 cells at parity 1000)
      if (c.minPorta) expect(porta).toBeGreaterThanOrEqual(c.minPorta);
      if (c.minVolSlide) expect(volSlide).toBeGreaterThanOrEqual(c.minVolSlide);
      if (c.minSweep) expect(sweep).toBeGreaterThanOrEqual(c.minSweep);
    });
  }
});
