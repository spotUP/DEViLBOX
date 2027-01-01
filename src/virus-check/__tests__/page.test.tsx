/**
 * The page as the owner meets it: choose a file, read what it is, watch the run, read the verdict, copy it.
 * One test goes through the real measuring program with a made-up program image; the others drive the page with a
 * worker of the test's own, so that a run can be held in the middle.
 */
import JSZip from 'jszip';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { QUIET_MS, VirusCheckPage } from '../VirusCheckPage';
import { runCheck, runTranslatorCheck, type Outcome, type Progress, type Run, type TranslatorOutcome, type TranslatorProgress } from '../runCheck';
import { inProcessWorker } from './inProcessWorker';
import { longFirmware, madeUpRom } from './madeUpRom';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const choose = (bytes: Uint8Array, name: string) => {
  const input = screen.getByLabelText('Virus ROM file') as HTMLInputElement;
  const file = new File([bytes.buffer as ArrayBuffer], name);
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  fireEvent.change(input);
};

/** A run the test steers by hand */
const held = () => {
  const runs: Array<{ rom: Uint8Array; model: number; progress: (p: Progress) => void; finish: (o: Outcome) => void; fail: (e: Error) => void; stopped: boolean }> = [];
  const start = ((rom: Uint8Array, model: number, onProgress: (p: Progress) => void): Run => {
    const entry = { rom, model, progress: onProgress, finish: (_: Outcome) => {}, fail: (_: Error) => {}, stopped: false };
    const done = new Promise<Outcome>((resolve, reject) => { entry.finish = resolve; entry.fail = reject; });
    runs.push(entry);
    return { done, stop: () => { entry.stopped = true; } };
  }) as typeof runCheck;
  return { runs, start };
};

/** Counts of a run that ends in "go": 2,304 instructions per sample, small code */
const goStats = (): number[] => {
  const s = new Array(28).fill(0);
  s[2] = 234375; s[3] = 234375 * 2304; s[4] = 234375 * 2560; s[5] = 2304; s[6] = 2400; s[7] = 3000;
  s[8] = 1500; s[9] = 1800; s[10] = 2500; s[11] = 3000; s[12] = 5000; s[13] = 9000; s[18] = 4000000; s[20] = 55000; s[22] = 1;
  s[24] = 46875; s[25] = 16;
  return s;
};

describe('the Virus ROM check page', () => {
  it('runs the made-up image through the real measuring program and shows the three counts and a verdict', async () => {
    render(<VirusCheckPage start={(rom, model, onProgress) => runCheck(rom, model, onProgress, () => inProcessWorker() as unknown as Worker, 1)} />);
    expect(screen.getByText(/The file stays in this browser/)).toBeTruthy();
    choose(madeUpRom(), 'made-up.bin');
    await waitFor(() => expect(screen.getByTestId('rom-kind').textContent).toBe('Virus B ROM, version vb_test1.'));
    const verdict = await screen.findByTestId('verdict', {}, { timeout: 60_000 });
    // 24 million per second needed, and an eighth of it from a word the firmware keeps changing
    expect(verdict.textContent).toMatch(/^Go: /);
    expect(screen.getByText('Instructions per sample').parentElement!.textContent).toContain('512');
    expect(screen.getByText('Different program addresses per sample').parentElement!.textContent).toContain('8');
    expect(screen.getByText('Program memory changed while playing').parentElement!.textContent).toContain('3,000,000');
    expect((screen.getByLabelText('Result as text') as HTMLTextAreaElement).value).toContain('ROM: Virus B, version vb_test1');
  }, 120_000);

  it('turns a wrong file and a cut-off file away with the reason, and starts nothing', async () => {
    const { runs, start } = held();
    render(<VirusCheckPage start={start} />);
    choose(new Uint8Array(524288).fill(0x55), 'other.bin');
    expect((await screen.findByRole('alert')).textContent).toMatch(/does not carry the Access mark/);
    choose(madeUpRom({ size: 300000 }), 'short.bin');
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/The file is cut off: it has 300,000 bytes/));
    expect(screen.getByText('short.bin')).toBeTruthy();
    expect(runs).toHaveLength(0);
    expect(screen.queryByTestId('verdict')).toBeNull();
  });

  it('finds the ROM inside a zip, and says what is wrong when there is none', async () => {
    const { runs, start } = held();
    render(<VirusCheckPage start={start} />);
    const zipOf = async (files: Record<string, Uint8Array | string>) => { const zip = new JSZip(); for (const [name, data] of Object.entries(files)) zip.file(name, data); return zip.generateAsync({ type: 'uint8array' }); };
    choose(await zipOf({ 'readme.txt': 'hello', 'other.bin': new Uint8Array(524288).fill(0x55) }), 'wrong.zip');
    expect((await screen.findByRole('alert')).textContent).toMatch(/No Virus A, B or C ROM in this zip \(2 files\)\. other\.bin: .*does not carry the Access mark/);
    expect(runs).toHaveLength(0);
    choose(await zipOf({ '__MACOSX/._virus.bin': 'x', 'readme.txt': 'hello', 'roms/virus.bin': madeUpRom() }), 'virus.zip');
    await waitFor(() => expect(screen.getByTestId('rom-kind').textContent).toBe('Virus B ROM, version vb_test1.'));
    expect(screen.getByText('virus.zip: virus.bin')).toBeTruthy();
    expect(runs).toHaveLength(1);
    expect(runs[0].rom).toEqual(madeUpRom());
  });

  it('shows the run, stops in the middle on Stop, and ignores what a stopped run still says', async () => {
    const { runs, start } = held();
    render(<VirusCheckPage start={start} />);
    choose(madeUpRom({ version: 'vc_test1' }), 'c.bin');
    await waitFor(() => expect(runs).toHaveLength(1));
    expect(runs[0].model).toBe(2);
    expect(runs[0].rom.length).toBe(524288);
    runs[0].progress({ phase: 'measuring', sound: 2.5, instructions: 270e6 });
    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/Measuring.*2\.5 of 5 s of sound, 270 million instructions/));
    expect((screen.getByRole('button', { name: 'Choose another file' }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(runs[0].stopped).toBe(true);
    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/Stopped\. Nothing was measured/));
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
    runs[0].finish({ stats: goStats(), measureMs: 20000, totalMs: 30000 });
    await Promise.resolve();
    await Promise.resolve();
    expect(screen.queryByTestId('verdict')).toBeNull();
    // and the file can be chosen again
    expect((screen.getByRole('button', { name: 'Choose another file' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('copies the result as text with one button, and says so when the browser refuses', async () => {
    const { runs, start } = held();
    const writeText = vi.fn(async (_: string) => undefined);
    vi.stubGlobal('navigator', { ...navigator, userAgent: 'TestBrowser/1', clipboard: { writeText } });
    render(<VirusCheckPage start={start} />);
    choose(madeUpRom(), 'b.bin');
    await waitFor(() => expect(runs).toHaveLength(1));
    runs[0].finish({ stats: goStats(), measureMs: 20000, totalMs: 30000 });
    const verdict = await screen.findByTestId('verdict');
    expect(verdict.getAttribute('data-verdict')).toBe('go');

    fireEvent.click(screen.getByRole('button', { name: 'Copy the result as text' }));
    await waitFor(() => expect(screen.getByText('Copied. Paste it into the chat.')).toBeTruthy());
    const text = writeText.mock.calls[0][0];
    expect(text).toContain('Verdict: Go: ');
    expect(text).toContain('ROM: Virus B, version vb_test1');
    expect(text).toContain('Need: 108 million per second');
    expect(text).toContain('Browser: TestBrowser/1');
    // nothing of the file itself is in the text
    expect(text).not.toMatch(/ACCESS/);

    writeText.mockRejectedValueOnce(new Error('denied'));
    fireEvent.click(screen.getByRole('button', { name: 'Copy the result as text' }));
    await waitFor(() => expect(screen.getByText(/The browser did not allow copying/)).toBeTruthy());
  });

  it('says so when the measuring program goes silent, and takes it back when it reports again', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { runs, start } = held();
      render(<VirusCheckPage start={start} />);
      choose(madeUpRom(), 'b.bin');
      await waitFor(() => expect(runs).toHaveLength(1));
      expect(screen.queryByRole('alert')).toBeNull();
      await act(async () => { vi.advanceTimersByTime(QUIET_MS + 100); });
      expect(screen.getByRole('alert').textContent).toMatch(/has not reported for 20 seconds.*no report at all/);
      await act(async () => { runs[0].progress({ phase: 'measuring', sound: 1, instructions: 100e6 }); });
      expect(screen.queryByRole('alert')).toBeNull();
      // silent again: the warning says how far it came
      await act(async () => { vi.advanceTimersByTime(QUIET_MS + 100); });
      expect(screen.getByRole('alert').textContent).toMatch(/stopped in "measuring" after 100,000,000 instructions, 1\.000 s of sound/);
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows the reason when the run fails', async () => {
    const { runs, start } = held();
    render(<VirusCheckPage start={start} />);
    choose(madeUpRom(), 'b.bin');
    await waitFor(() => expect(runs).toHaveLength(1));
    runs[0].fail(new Error('The program in the file runs but writes no sound: 100 million instructions passed without one sample.'));
    expect((await screen.findByRole('alert')).textContent).toMatch(/writes no sound/);
  });
});

describe('the translator test on the Virus ROM check page', () => {
  it('runs both runs of the made-up image through the real test program and shows that they agree', async () => {
    const { runs, start } = held();
    const writeText = vi.fn(async (_: string) => undefined);
    vi.stubGlobal('navigator', { ...navigator, userAgent: 'TestBrowser/1', clipboard: { writeText } });
    render(<VirusCheckPage start={start}
      startTranslator={(rom, model, onProgress) => runTranslatorCheck(rom, model, onProgress, () => inProcessWorker() as unknown as Worker, 1)} />);
    choose(madeUpRom({ firmware: longFirmware({ seed: 5, pieces: 120, interrupts: true }) }), 'made-up.bin');
    await waitFor(() => expect(runs).toHaveLength(1));
    // not while the first test runs: two at once would spoil the times of both
    const button = screen.getByRole('button', { name: 'Run the translator test' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(screen.getByText('The first test is still running.')).toBeTruthy();
    runs[0].finish({ stats: goStats(), measureMs: 20000, totalMs: 30000 });
    await waitFor(() => expect(button.disabled).toBe(false));

    fireEvent.click(button);
    const verdict = await screen.findByTestId('translator-verdict', {}, { timeout: 60_000 });
    expect(verdict.textContent).toMatch(/^Same output, /);
    expect(screen.getByText('First different sample').parentElement!.textContent).toContain('none');

    fireEvent.click(screen.getByRole('button', { name: 'Copy the translator result as text' }));
    await waitFor(() => expect(writeText).toHaveBeenCalled());
    const text = writeText.mock.calls[0][0];
    expect(text).toContain('Virus translator check (DEViLBOX)');
    expect(text).toContain('ROM: Virus B, version vb_test1');
    expect(text).toMatch(/1\. Same output: all [\d,]+ samples/);
    expect(text).toMatch(/Registers, flags, counters and memories after the last sample: the same/);
    expect(text).toContain('Browser: TestBrowser/1');
    // addresses and the names of instruction forms, but no word of the program: every number with six hex digits
    // in the text is an address
    expect(text).not.toMatch(/ACCESS/);
    for (const hex of text.match(/\$[0-9a-f]{6}/g) ?? []) expect(parseInt(hex.slice(1), 16)).toBeLessThan(0x1000);
  }, 120_000);

  it('shows the two runs, stops on Stop, and forgets the result when another file is chosen', async () => {
    const first = held();
    const starts: Array<{ progress: (p: TranslatorProgress) => void; finish: (o: TranslatorOutcome) => void; stopped: boolean }> = [];
    const startTranslator = ((_rom: Uint8Array, _model: number, onProgress: (p: TranslatorProgress) => void) => {
      const entry = { progress: onProgress, finish: (_: TranslatorOutcome) => {}, stopped: false };
      const done = new Promise<TranslatorOutcome>((resolve) => { entry.finish = resolve; });
      starts.push(entry);
      return { done, stop: () => { entry.stopped = true; } };
    }) as typeof runTranslatorCheck;
    render(<VirusCheckPage start={first.start} startTranslator={startTranslator} />);
    choose(madeUpRom(), 'b.bin');
    await waitFor(() => expect(first.runs).toHaveLength(1));
    first.runs[0].fail(new Error('stopped for the test'));
    const button = await screen.findByRole('button', { name: 'Run the translator test' }) as HTMLButtonElement;
    await waitFor(() => expect(button.disabled).toBe(false));

    fireEvent.click(button);
    expect(starts).toHaveLength(1);
    await act(async () => { starts[0].progress({ stage: 1, phase: 'measuring', sound: 2.5, instructions: 400e6 }); });
    expect(screen.getByRole('status').textContent).toMatch(/Run 2 of 2, translated: playing.*2\.5 of 5 s of sound/);
    fireEvent.click(screen.getByRole('button', { name: 'Stop the translator test' }));
    expect(starts[0].stopped).toBe(true);
    expect(screen.getByRole('status').textContent).toMatch(/Stopped\. Nothing was measured/);

    // a run that ends with a difference
    fireEvent.click(screen.getByRole('button', { name: 'Run the translator test' }));
    const stats = new Array(52).fill(0);
    stats[0] = 300000; stats[1] = 123456; stats[2] = 1; stats[4] = 200000; stats[5] = 2000; stats[6] = 2e8; stats[24] = 2.73; stats[39] = 46875; stats[46] = 5;
    await act(async () => { starts[1].finish({ stats, report: '', totalMs: 1000 }); });
    const verdict = await screen.findByTestId('translator-verdict');
    expect(verdict.getAttribute('data-verdict')).toBe('stop');
    expect(verdict.textContent).toMatch(/^Different: .*first difference at sample 123,456/);

    choose(madeUpRom({ version: 'vb_test2' }), 'other.bin');
    await waitFor(() => expect(screen.queryByTestId('translator-verdict')).toBeNull());
  });
});
