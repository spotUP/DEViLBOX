/**
 * The second test of /virus-check.html: the firmware of the chosen ROM runs once in the interpreter and once
 * translated to WebAssembly, on the same notes, and the two are compared sample by sample
 * (thoughts/shared/plans/2026-12-29-retromulator-retry.md, section 10).
 *
 * As the first test: the file stays in this browser, and the result is numbers only.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@components/ui/Button';
import { SECONDS, runTranslatorCheck, type TranslatorOutcome, type TranslatorProgress, type TranslatorRun } from './runCheck';
import { judgeTranslator, translatorCountsOf, translatorText, type TranslatorCounts, type TranslatorResult } from './translatorReport';

type State =
  | { step: 'idle' }
  | { step: 'running'; progress: TranslatorProgress | null }
  | { step: 'stopped' }
  | { step: 'failed'; message: string }
  | { step: 'done'; counts: TranslatorCounts; result: TranslatorResult; text: string };

const PHASE_TEXT: Record<TranslatorProgress['phase'], string> = {
  loading: 'loading the firmware into the processor',
  starting: 'the firmware is starting',
  settling: 'the first sound is being set up',
  measuring: 'playing',
};

const VERDICT_CLASS: Record<TranslatorResult['verdict'], string> = {
  go: 'border-accent-success text-accent-success bg-accent-success/10',
  stop: 'border-accent-error text-accent-error bg-accent-error/10',
  unsure: 'border-accent-warning text-accent-warning bg-accent-warning/10',
};

const n = (v: number) => Math.round(v).toLocaleString('en-US');

/** The worker reports five times a second while it works */
const QUIET_MS = 20_000;

/** The page gives the card a new key with every file: what was measured belongs to the file before */
export interface TranslatorCheckCardProps {
  rom: Uint8Array;
  /** 0, 1 or 2 for A, B or C */
  model: number;
  modelName: string;
  version: string;
  /** another test is running in this page: two at once would spoil the times of both */
  blocked: boolean;
  /** Tests hand in a worker of their own */
  start?: typeof runTranslatorCheck;
}

export const TranslatorCheckCard: React.FC<TranslatorCheckCardProps> = ({ rom, model, modelName, version, blocked, start = runTranslatorCheck }) => {
  const [state, setState] = useState<State>({ step: 'idle' });
  const [copied, setCopied] = useState<'no' | 'yes' | 'failed'>('no');
  const run = useRef<TranslatorRun | null>(null);
  const textBox = useRef<HTMLTextAreaElement>(null);

  // a worker left running would keep a core busy after the page is gone
  useEffect(() => () => run.current?.stop(), []);

  const begin = useCallback(() => {
    run.current?.stop();
    setCopied('no');
    setState({ step: 'running', progress: null });
    const mine = start(rom, model, (progress) => {
      if (run.current === mine) setState({ step: 'running', progress });
    });
    run.current = mine;
    mine.done.then(
      (outcome: TranslatorOutcome) => {
        if (run.current !== mine) return;
        run.current = null;
        const counts = translatorCountsOf(outcome.stats);
        const result = judgeTranslator(counts);
        const text = translatorText(counts, result, outcome.report, { model: modelName, version, totalMs: outcome.totalMs, browser: navigator.userAgent });
        setState({ step: 'done', counts, result, text });
      },
      (error: Error) => {
        if (run.current !== mine) return;
        run.current = null;
        setState({ step: 'failed', message: error.message });
      },
    );
  }, [rom, model, modelName, version, start]);

  const stop = useCallback(() => {
    run.current?.stop();
    run.current = null;
    setState((s) => (s.step === 'running' ? { step: 'stopped' } : s));
  }, []);

  const copy = useCallback(async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied('yes');
    } catch {
      // no clipboard permission (an older Safari, a page not served over https): select the text instead
      textBox.current?.focus();
      textBox.current?.select();
      setCopied('failed');
    }
  }, []);

  const busy = state.step === 'running';

  // as in the first test: the worker cannot say that it is stuck, silence is the sign
  const [quietAfter, setQuietAfter] = useState<State | null>(null);
  useEffect(() => {
    if (!busy) return;
    const timer = setTimeout(() => setQuietAfter(state), QUIET_MS);
    return () => clearTimeout(timer);
  }, [busy, state]);
  const quiet = busy && quietAfter === state;

  const progress = state.step === 'running' ? state.progress : null;
  const sound = progress?.phase === 'measuring' ? progress.sound : 0;

  return (
    <section aria-label="Translator test" className="rounded border border-dark-border bg-dark-bgSecondary p-3 flex flex-col gap-3">
      <h2 className="text-xs font-medium">Second test: the translated program</h2>
      <p className="text-[11px] text-text-secondary">
        This runs the firmware twice on the same {SECONDS} seconds of sound: first in the interpreter, then translated
        to WebAssembly. It compares every sample of the two runs and measures how fast the translated run is. It plays
        no sound. It takes about a minute; keep this page in front and the screen on until it ends.
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" disabled={busy || blocked} onClick={begin}>
          {state.step === 'done' ? 'Run the translator test again' : 'Run the translator test'}
        </Button>
        {busy && <Button variant="danger" onClick={stop}>Stop the translator test</Button>}
        {blocked && !busy && <span className="text-[11px] text-text-muted">The first test is still running.</span>}
      </div>

      {state.step === 'running' && (
        <div className="text-[11px] flex flex-col gap-2" role="status">
          <span>
            {progress
              ? `${progress.stage === 0 ? 'Run 1 of 2, interpreter' : 'Run 2 of 2, translated'}: ${PHASE_TEXT[progress.phase]}`
              : 'Starting the test program'}
          </span>
          <div className="h-2 rounded bg-dark-bgTertiary overflow-hidden">
            <div className="h-full bg-accent-primary" style={{ width: `${Math.min(100, (((progress?.stage ?? 0) + sound / SECONDS) / 2) * 100)}%` }} />
          </div>
          <span className="text-text-muted font-mono">
            {progress ? `${sound.toFixed(1)} of ${SECONDS} s of sound, ${n(progress.instructions / 1e6)} million instruction counts` : ''}
          </span>
        </div>
      )}

      {busy && quiet && (
        <div role="alert" className="rounded border border-accent-warning bg-accent-warning/10 p-3 text-[11px] text-accent-warning">
          The test program has not reported for 20 seconds. It is probably stuck. Press Stop, and tell us the model and
          version shown above and this line:{' '}
          <span className="select-text">
            {progress
              ? `translator test stopped in run ${progress.stage + 1}, "${progress.phase}", after ${n(progress.instructions)} instruction counts, ${progress.sound.toFixed(3)} s of sound.`
              : 'translator test, no report at all.'}
          </span>
        </div>
      )}

      {state.step === 'stopped' && (
        <div role="status" className="text-[11px]">Stopped. Nothing was measured.</div>
      )}

      {state.step === 'failed' && (
        <div role="alert" className="rounded border border-accent-error bg-accent-error/10 p-3 text-[11px] text-accent-error select-text">
          {state.message}
        </div>
      )}

      {state.step === 'done' && (
        <>
          <div className={`rounded border p-3 text-xs font-medium select-text ${VERDICT_CLASS[state.result.verdict]}`} data-testid="translator-verdict" data-verdict={state.result.verdict}>
            {state.result.headline}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <Count title="First different sample"
              value={state.counts.firstDifferentSample < 0 ? 'none' : n(state.counts.firstDifferentSample)}
              note={`${n(state.counts.samplesCompared)} samples compared`} />
            <Count title="Translated speed" value={`${state.result.timesRealTime.toFixed(2)} x`}
              note={`${n(state.result.mips)} million instructions per second`} />
            <Count title="Still interpreted" value={`${(state.result.interpretedShare * 100).toFixed(1)} %`}
              note={`worst block ${state.counts.blocks.worst.toFixed(2)} of ${state.counts.blocks.allowedMs.toFixed(2)} ms`} />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" onClick={() => void copy(state.text)}>Copy the translator result as text</Button>
            <span className="text-[11px] text-text-muted" role="status">
              {copied === 'yes' && 'Copied. Paste it into the chat.'}
              {copied === 'failed' && 'The browser did not allow copying. The text below is selected: copy it by hand.'}
            </span>
          </div>
          <textarea
            ref={textBox}
            readOnly
            aria-label="Translator result as text"
            value={state.text}
            rows={14}
            className="w-full bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-[11px] p-2 select-text"
          />
        </>
      )}
    </section>
  );
};

const Count: React.FC<{ title: string; value: string; note: string }> = ({ title, value, note }) => (
  <div className="rounded border border-dark-border bg-dark-bg p-3 flex flex-col gap-1">
    <span className="text-[10px] text-text-secondary">{title}</span>
    <span className="text-sm font-mono text-text-primary">{value}</span>
    <span className="text-[10px] text-text-muted">{note}</span>
  </div>
);
