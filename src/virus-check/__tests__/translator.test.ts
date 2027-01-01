/**
 * The second test of /virus-check.html on made-up program images: the firmware translated to WebAssembly has to
 * give, sample for sample and instruction count for instruction count, what upstream's interpreter gives. No ROM is
 * here; the images boot the way a Virus does (madeUpRom.ts).
 */
import { describe, expect, it } from 'vitest';
import { runTranslatorCheck, type TranslatorProgress } from '../runCheck';
import { judgeTranslator, translatorCountsOf, translatorText } from '../translatorReport';
import { inProcessWorker } from './inProcessWorker';
import { ENDLESS_LOOP_FIRMWARE, longFirmware, madeUpRom } from './madeUpRom';

const run = (rom: Uint8Array, seconds: number, seen: TranslatorProgress[] = []) =>
  runTranslatorCheck(rom, 1, (p) => seen.push(p), () => inProcessWorker() as unknown as Worker, seconds).done;

describe('the translator test of the Virus ROM page', () => {
  it('gives the same samples as the interpreter on the made-up image, which changes its own code on every pass', async () => {
    const seen: TranslatorProgress[] = [];
    const { stats, report, totalMs } = await run(madeUpRom(), 2, seen);
    const c = translatorCountsOf(stats);
    const r = judgeTranslator(c);
    const text = translatorText(c, r, report, { model: 'B', version: 'vb_test1', totalMs, browser: 'test' });
    console.log(`[MEASURED]\n${text}`);
    expect(c.firstDifferentSample).toBe(-1);
    expect(c.sameStateAtEnd).toBe(true);
    expect(r.same).toBe(true);
    expect(c.samplesCompared).toBeGreaterThan(3 * 46875);
    expect(c.peak).toBeGreaterThan(0);
    expect(seen.some((p) => p.stage === 0)).toBe(true);
    expect(seen.some((p) => p.stage === 1)).toBe(true);
  }, 240_000);

  it.each([
    ['a long program that writes the sound in its main loop', { seed: 1, pieces: 450, interrupts: false }],
    ['a long program with the sound written by an interrupt handler', { seed: 2, pieces: 450, interrupts: true }],
    ['another long program with an interrupt handler', { seed: 77, pieces: 300, interrupts: true }],
    ['another long program without', { seed: 4242, pieces: 200, interrupts: false }],
    ['a long program whose handler changes what the main loop computes with', { seed: 77, pieces: 300, interrupts: true, plainSound: true }],
  ] as const)('gives the same samples as the interpreter on %s', async (_, options) => {
    const firmware = longFirmware(options);
    const { stats, report } = await run(madeUpRom({ firmware }), 2);
    const c = translatorCountsOf(stats);
    const r = judgeTranslator(c);
    console.log(`[MEASURED] ${firmware.length} words: ${r.headline} ${(r.interpretedShare * 100).toFixed(1)} % interpreted, ${Math.round(r.mips)} million instructions per second\n${translatorText(c, r, report, { model: 'B', version: 'x', totalMs: 0, browser: 'test' })}`);
    expect(c.firstDifferentSample).toBe(-1);
    expect(c.sameStateAtEnd).toBe(true);
    // translated code did most of the work
    expect(c.translation.instructions).toBeGreaterThan(firmware.length / 4);
    expect(r.interpretedShare).toBeLessThan(0.5);
  }, 240_000);

  it('finds the difference when one bit of one register is flipped in the translated run', async () => {
    const rom = madeUpRom({ firmware: longFirmware({ seed: 2, pieces: 450, interrupts: true }) });
    const fault = 40000;
    const { stats, report } = await runTranslatorCheck(rom, 1, () => {}, () => inProcessWorker() as unknown as Worker, 2, fault).done;
    const c = translatorCountsOf(stats);
    const r = judgeTranslator(c);
    const keysDown = c.samplesCompared - 2 * 46875;
    console.log(`[MEASURED] bit flipped after measured sample ${fault}: ${r.headline}\n${report.split('\n').slice(0, 4).join('\n')}`);
    expect(r.verdict).toBe('stop');
    // found within the samples that follow the flip, not before it
    expect(c.firstDifferentSample).toBeGreaterThanOrEqual(keysDown + fault - 64);
    expect(c.firstDifferentSample).toBeLessThan(keysDown + fault + 64);
  }, 240_000);

  it('gives the same samples while the firmware stays in one endless loop', async () => {
    const { stats } = await run(madeUpRom({ firmware: ENDLESS_LOOP_FIRMWARE }), 2);
    const c = translatorCountsOf(stats);
    expect(c.firstDifferentSample).toBe(-1);
    expect(c.sameStateAtEnd).toBe(true);
  }, 240_000);
});
