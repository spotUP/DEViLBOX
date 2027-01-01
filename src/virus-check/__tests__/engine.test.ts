/**
 * The measuring program itself (public/virus-check/VirusCheck.wasm through worker.js), on a made-up program image:
 * no ROM is here. The image boots the way a Virus does (a boot program reads the firmware from the host port), so
 * this proves the whole path from the file to the counts, and that the counts are right: the made-up firmware is
 * small enough to know them by hand.
 */
import { describe, expect, it } from 'vitest';
import { runCheck, type Progress } from '../runCheck';
import { countsOf, judge, reportText } from '../verdict';
import { inProcessWorker, type WorkerLike } from './inProcessWorker';
import { ENDLESS_LOOP_FIRMWARE, INSTRUCTIONS_PER_SAMPLE, LOOP_LENGTH, SILENT_ENDLESS_LOOP, SILENT_FIRMWARE, madeUpRom } from './madeUpRom';

const run = (rom: Uint8Array, seconds: number, seen: Progress[] = []) => {
  let worker!: WorkerLike;
  const r = runCheck(rom, 1, (p) => seen.push(p), () => (worker = inProcessWorker()) as unknown as Worker, seconds);
  return { ...r, worker: () => worker };
};

describe('the Virus ROM measuring program', () => {
  it('boots the made-up image, plays, and counts exactly what its firmware does', async () => {
    const seen: Progress[] = [];
    const { stats, measureMs } = await run(madeUpRom(), 2, seen).done;
    const c = countsOf(stats);

    expect(c.rate).toBe(46875);
    expect(c.samples).toBe(2 * 46875);
    // the made-up firmware sets the clock to 512 instructions per sample and never waits
    expect(c.perSample).toEqual({ median: INSTRUCTIONS_PER_SAMPLE, high: INSTRUCTIONS_PER_SAMPLE, most: INSTRUCTIONS_PER_SAMPLE });
    expect(c.instructions).toBe(c.samples * INSTRUCTIONS_PER_SAMPLE);
    expect(c.clockInstructions).toBe(c.instructions);
    expect(c.clockHz).toBe(46875 * INSTRUCTIONS_PER_SAMPLE);
    // its loop is eight instructions long, whatever the stretch
    expect(c.distinctPerSample).toEqual({ median: LOOP_LENGTH, high: LOOP_LENGTH, most: LOOP_LENGTH });
    expect(c.distinctPer64).toEqual({ median: LOOP_LENGTH, most: LOOP_LENGTH });
    expect(c.distinctInAll).toBe(LOOP_LENGTH);
    // and every pass changes one word of it, which also runs
    expect(c.programWrites).toBe(c.instructions / LOOP_LENGTH);
    expect(c.programWordsWritten).toBe(1);
    expect(c.writtenWordsThatRan).toBe(1);
    expect(c.instructionsFromWrittenWords).toBe(c.instructions / LOOP_LENGTH);
    expect(c.samplesWithWrite).toBe(c.samples);
    expect(c.firmwareWords).toBe(31);
    expect(c.peak).toBeGreaterThan(0);
    // a Virus B that sends no start notice is waited for and then taken as started, as upstream does
    expect(c.bootReported).toBe(false);

    expect(seen.map((p) => p.phase)).toContain('measuring');
    console.log(`[MEASURED] made-up image: ${(c.instructions / measureMs / 1000).toFixed(1)} million instructions per second with the counting on`);

    const result = judge(c);
    expect(result.needMips).toBeCloseTo(24, 5);
    expect(result.changedShare).toBeCloseTo(1 / LOOP_LENGTH, 5);
    const text = reportText(c, result, { model: 'B', version: 'vb_test1', measureMs, totalMs: measureMs, browser: 'test' });
    expect(text).toContain('1. Instructions per sample: median 512');
    expect(text).toContain('and the firmware never waits.');
    expect(text).toContain('2. Different program addresses: per sample median 8');
    expect(text).toContain('3. Program memory changed while playing: 6,000,000 writes to 1 word, in');
  }, 120_000);

  it('says why when the program blocks cannot be read, instead of running', async () => {
    // the page turns this file away before the worker sees it; the worker must not trust the page
    await expect(run(madeUpRom({ firstBlock: 7 }), 1).done).rejects.toThrow(/program part of the file cannot be read/);
  }, 60_000);

  it('gives up with the reason on a program that never writes a sample', async () => {
    await expect(run(madeUpRom({ firmware: SILENT_FIRMWARE }), 1).done).rejects.toThrow(/runs but writes no sound.*firmware words read: 2 of 2, samples: 0/);
  }, 240_000);

  // Owner, 2027-01-01: "it fails after 20 seconds for all roms". The interpreter runs a whole loop inside one step, so
  // firmware that lives in one loop never gave the control back: no report, no end.
  it('reports, measures and ends while the firmware stays in one endless loop', async () => {
    const seen: Progress[] = [];
    const { stats } = await run(madeUpRom({ firmware: ENDLESS_LOOP_FIRMWARE }), 2, seen).done;
    const c = countsOf(stats);
    expect(c.samples).toBe(2 * 46875);
    expect(c.perSample).toEqual({ median: INSTRUCTIONS_PER_SAMPLE, high: INSTRUCTIONS_PER_SAMPLE, most: INSTRUCTIONS_PER_SAMPLE });
    expect(c.distinctInAll).toBe(LOOP_LENGTH);
    expect(seen.filter((p) => p.phase === 'measuring').length).toBeGreaterThan(1);
  }, 120_000);

  it('gives up with the reason in an endless loop that never writes a sample', async () => {
    await expect(run(madeUpRom({ firmware: SILENT_ENDLESS_LOOP }), 1).done).rejects.toThrow(/runs but writes no sound.*samples: 0/);
  }, 120_000);

  it('can be stopped in the middle and started again', async () => {
    const seen: Progress[] = [];
    const first = run(madeUpRom(), 2, seen);
    let settled = false;
    void first.done.then(() => { settled = true; }, () => { settled = true; });
    first.stop();
    expect(first.worker().terminated).toBe(true);
    // the stopped run tells the page nothing more; a new run is complete and right
    const again = await run(madeUpRom(), 1).done;
    expect(countsOf(again.stats).samples).toBe(46875);
    expect(countsOf(again.stats).distinctInAll).toBe(LOOP_LENGTH);
    expect(settled).toBe(false);
  }, 120_000);
});
