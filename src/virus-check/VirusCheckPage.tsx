/**
 * /virus-check.html: the owner loads a Virus ROM of his own, the page runs its firmware in an interpreter for five
 * seconds of sound and shows the three counts that decide whether a translated Virus can play in real time
 * (thoughts/shared/plans/2026-12-29-retromulator-retry.md, section 7.6).
 *
 * A second test on the same file runs the translator itself (TranslatorCheckCard, section 10 of the plan).
 *
 * The file is read in this browser and handed to a worker in this browser. Nothing is uploaded or stored.
 * The page is in no menu: it is reached by its address only.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@components/ui/Button';
import { MODEL_NUMBER, type RomReport } from './romCheck';
import { romFromFile } from './romFromFile';
import { SECONDS, runCheck, runTranslatorCheck, type Outcome, type Progress, type Run } from './runCheck';
import { TranslatorCheckCard } from './TranslatorCheckCard';
import { countsOf, judge, reportText, type Counts, type Result } from './verdict';

type State =
  | { step: 'idle' }
  | { step: 'refused'; fileName: string; message: string }
  | { step: 'running'; fileName: string; rom: Extract<RomReport, { ok: true }>; progress: Progress | null }
  | { step: 'stopped'; fileName: string; rom: Extract<RomReport, { ok: true }> }
  | { step: 'failed'; fileName: string; rom: Extract<RomReport, { ok: true }>; message: string }
  | { step: 'done'; fileName: string; rom: Extract<RomReport, { ok: true }>; counts: Counts; result: Result; text: string };

const PHASE_TEXT: Record<Progress['phase'], string> = {
  loading: 'The boot program is loading the firmware into the processor',
  starting: 'The firmware is starting',
  settling: 'The first sound is being set up',
  measuring: 'Measuring',
};

const VERDICT_CLASS: Record<Result['verdict'], string> = {
  go: 'border-accent-success text-accent-success bg-accent-success/10',
  stop: 'border-accent-error text-accent-error bg-accent-error/10',
  unsure: 'border-accent-warning text-accent-warning bg-accent-warning/10',
};

const n = (v: number) => Math.round(v).toLocaleString('en-US');

/** The worker reports five times a second while it works */
export const QUIET_MS = 20_000;

export interface VirusCheckPageProps {
  /** Tests hand in a worker of their own */
  start?: typeof runCheck;
  startTranslator?: typeof runTranslatorCheck;
}

export const VirusCheckPage: React.FC<VirusCheckPageProps> = ({ start = runCheck, startTranslator = runTranslatorCheck }) => {
  const [state, setState] = useState<State>({ step: 'idle' });
  // the bytes of the file in use, for the second test
  const [chosen, setChosen] = useState<{ bytes: Uint8Array; nth: number } | null>(null);
  const files = useRef(0);
  const [copied, setCopied] = useState<'no' | 'yes' | 'failed'>('no');
  const run = useRef<Run | null>(null);
  // not display:none: an old iPhone Safari does not open the file dialog for an input that is not laid out
  const picker = useRef<HTMLInputElement>(null);
  const textBox = useRef<HTMLTextAreaElement>(null);

  // a worker left running would keep a core busy after the page is gone
  useEffect(() => () => run.current?.stop(), []);

  const onFile = useCallback(async (file: File) => {
    run.current?.stop();
    run.current = null;
    setCopied('no');
    const { name, bytes, rom } = await romFromFile(file.name, new Uint8Array(await file.arrayBuffer()));
    if (!rom.ok) {
      setChosen(null);
      setState({ step: 'refused', fileName: name, message: rom.message });
      return;
    }
    setChosen({ bytes, nth: ++files.current });
    setState({ step: 'running', fileName: name, rom, progress: null });
    const mine = start(bytes, MODEL_NUMBER[rom.model], (progress) => {
      if (run.current === mine) setState({ step: 'running', fileName: name, rom, progress });
    });
    run.current = mine;
    mine.done.then(
      (outcome: Outcome) => {
        if (run.current !== mine) return;
        run.current = null;
        const counts = countsOf(outcome.stats);
        const result = judge(counts);
        const text = reportText(counts, result, {
          model: rom.model, version: rom.version, measureMs: outcome.measureMs, totalMs: outcome.totalMs, browser: navigator.userAgent,
        });
        setState({ step: 'done', fileName: name, rom, counts, result, text });
      },
      (error: Error) => {
        if (run.current !== mine) return;
        run.current = null;
        setState({ step: 'failed', fileName: name, rom, message: error.message });
      },
    );
  }, [start]);

  const stop = useCallback(() => {
    run.current?.stop();
    run.current = null;
    setState((s) => (s.step === 'running' ? { step: 'stopped', fileName: s.fileName, rom: s.rom } : s));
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

  // The worker cannot say that it is stuck: it reports only between two stretches of work. Silence is the sign.
  // `state` is a new object with every report, so "quiet" holds for the report after which nothing came.
  const [quietAfter, setQuietAfter] = useState<State | null>(null);
  useEffect(() => {
    if (!busy) return;
    const timer = setTimeout(() => setQuietAfter(state), QUIET_MS);
    return () => clearTimeout(timer);
  }, [busy, state]);
  const quiet = busy && quietAfter === state;

  return (
    <div className="h-full overflow-y-auto bg-dark-bg text-text-primary">
      <div className="mx-auto max-w-2xl px-4 py-6 flex flex-col gap-4">
        <h1 className="text-sm font-medium">Virus ROM check</h1>
        <p className="text-[11px] text-text-secondary">
          This page answers one question: can a Virus A, B or C play in real time in the browser once its program is
          translated? It runs the firmware of your own ROM for {SECONDS} seconds of sound with 16 keys held, and
          counts what the firmware does. It plays no sound. It takes about half a minute.
        </p>
        <p className="text-[11px] text-text-secondary">
          Choose the ROM as a .bin file or as a zip with the .bin inside. The file stays in this browser. It is not uploaded, not stored and not sent anywhere; the result is numbers
          only.
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={picker}
            type="file"
            aria-label="Virus ROM file"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void onFile(file);
            }}
          />
          <Button variant="primary" disabled={busy} onClick={() => picker.current?.click()}>
            {state.step === 'idle' ? 'Choose the ROM file' : 'Choose another file'}
          </Button>
          {busy && <Button variant="danger" onClick={stop}>Stop</Button>}
          {state.step !== 'idle' && <span className="text-[11px] text-text-muted font-mono break-all">{state.fileName}</span>}
        </div>

        {state.step === 'refused' && (
          <div role="alert" className="rounded border border-accent-error bg-accent-error/10 p-3 text-[11px] text-accent-error select-text">
            {state.message}
          </div>
        )}

        {'rom' in state && (
          <div className="rounded border border-dark-border bg-dark-bgSecondary p-3 text-[11px]" data-testid="rom-kind">
            {state.rom.message}
          </div>
        )}

        {state.step === 'running' && (
          <div className="rounded border border-dark-border bg-dark-bgSecondary p-3 text-[11px] flex flex-col gap-2" role="status">
            <span>{state.progress ? PHASE_TEXT[state.progress.phase] : 'Starting the measuring program'}</span>
            <div className="h-2 rounded bg-dark-bgTertiary overflow-hidden">
              <div
                className="h-full bg-accent-primary"
                style={{ width: `${Math.min(100, ((state.progress?.phase === 'measuring' ? state.progress.sound : 0) / SECONDS) * 100)}%` }}
              />
            </div>
            <span className="text-text-muted font-mono">
              {state.progress ? `${(state.progress.phase === 'measuring' ? state.progress.sound : 0).toFixed(1)} of ${SECONDS} s of sound, ${n(state.progress.instructions / 1e6)} million instructions` : ''}
            </span>
          </div>
        )}

        {busy && quiet && (
          <div role="alert" className="rounded border border-accent-warning bg-accent-warning/10 p-3 text-[11px] text-accent-warning">
            The measuring program has not reported for 20 seconds. It is probably stuck in this firmware. Press Stop,
            and tell us the model and version shown above and this line:{' '}
            <span className="select-text">
              {state.progress
                ? `stopped in "${state.progress.phase}" after ${n(state.progress.instructions)} instructions, ${state.progress.sound.toFixed(3)} s of sound.`
                : 'no report at all.'}
            </span>
          </div>
        )}

        {state.step === 'stopped' && (
          <div role="status" className="rounded border border-dark-border bg-dark-bgSecondary p-3 text-[11px]">
            Stopped. Nothing was measured. Choose the file again to start over.
          </div>
        )}

        {state.step === 'failed' && (
          <div role="alert" className="rounded border border-accent-error bg-accent-error/10 p-3 text-[11px] text-accent-error select-text">
            {state.message}
          </div>
        )}

        {state.step === 'done' && (
          <>
            <div className={`rounded border p-3 text-xs font-medium select-text ${VERDICT_CLASS[state.result.verdict]}`} data-testid="verdict" data-verdict={state.result.verdict}>
              {state.result.headline}
            </div>
            <ul className="text-[11px] text-text-secondary list-disc pl-4 flex flex-col gap-1 select-text">
              {state.result.reasons.map((r) => <li key={r}>{r}</li>)}
            </ul>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <Count title="Instructions per sample" value={n(state.counts.perSample.median)}
                note={`${state.result.needMips.toFixed(1)} million per second of sound`} />
              <Count title="Different program addresses per sample" value={n(state.counts.distinctPerSample.median)}
                note={`${n(state.counts.distinctPer64.median)} within 64 samples, ${n(state.counts.distinctInAll)} in the whole run`} />
              <Count title="Program memory changed while playing" value={n(state.counts.programWrites)}
                note={`${n(state.counts.programWordsWritten)} ${state.counts.programWordsWritten === 1 ? 'word' : 'words'}, ${n(state.counts.writtenWordsThatRan)} of them ran as code`} />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button variant="primary" onClick={() => void copy(state.text)}>Copy the result as text</Button>
              <span className="text-[11px] text-text-muted" role="status">
                {copied === 'yes' && 'Copied. Paste it into the chat.'}
                {copied === 'failed' && 'The browser did not allow copying. The text below is selected: copy it by hand.'}
              </span>
            </div>
            <textarea
              ref={textBox}
              readOnly
              aria-label="Result as text"
              value={state.text}
              rows={12}
              className="w-full bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-[11px] p-2 select-text"
            />
          </>
        )}

        {'rom' in state && chosen && (
          <TranslatorCheckCard key={chosen.nth} rom={chosen.bytes} model={MODEL_NUMBER[state.rom.model]} modelName={state.rom.model} version={state.rom.version}
            blocked={busy} start={startTranslator} />
        )}
      </div>
    </div>
  );
};

const Count: React.FC<{ title: string; value: string; note: string }> = ({ title, value, note }) => (
  <div className="rounded border border-dark-border bg-dark-bgSecondary p-3 flex flex-col gap-1">
    <span className="text-[10px] text-text-secondary">{title}</span>
    <span className="text-sm font-mono text-text-primary">{value}</span>
    <span className="text-[10px] text-text-muted">{note}</span>
  </div>
);
