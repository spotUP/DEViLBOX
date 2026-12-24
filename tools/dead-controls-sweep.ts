/**
 * Runs the dead-control probe (src/__tests__/ci/deadControlsProbe.test.ts) over every synth, one queue turn at a time.
 * A synth can hang in a busy loop, where no test limit fires, so this parent stops the probe by its process id and goes on.
 * Results: test-data/dead-controls.jsonl, one line per synth; a synth with a line is skipped on the next run.
 *
 *   npx tsx tools/dead-controls-sweep.ts [--only A,B] [--minutes 9]
 */
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';

const arg = (name: string): string | undefined => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? undefined : process.argv[i + 1];
};
const OUT = process.env.DEAD_CONTROLS_OUT ?? 'test-data/dead-controls.jsonl';
const PID = `${OUT}.pid`;
const BEGUN = `${OUT}.begun`;
const SYNTH_LIMIT_MS = 180_000; // the probe itself stops starting renders after 100 s
const START_LIMIT_MS = 240_000; // loading the app modules before the first synth
const END = Date.now() + Number(arg('minutes') ?? 9) * 60_000;
const SKIP: Record<string, string> = {
  Oidos: 'busy loop at creation stopped the first run',
  OidosSynth: 'busy loop at creation stopped the first run',
};

const lines = (file: string): string[] => (existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean) : []);
const done = (): Set<string> => new Set(lines(OUT).map((l) => (JSON.parse(l) as { synth: string }).synth));
const record = (synth: string, status: string, error: string): void => appendFileSync(OUT, JSON.stringify({ synth, status, error }) + '\n');
const stop = (pid: number | undefined): void => { if (pid) try { process.kill(pid, 'SIGKILL'); } catch { /* already gone */ } };
/** Synths begun without a line: the one that was running when the probe stopped. */
const unfinished = (): string | undefined => { const d = done(); return lines(BEGUN).find((s) => !d.has(s)); };

mkdirSync('test-data', { recursive: true });
if (!process.env.DEAD_CONTROLS_OUT || !arg('only')) for (const [s, why] of Object.entries(SKIP)) if (!done().has(s)) record(s, 'skipped', why);

let child: ReturnType<typeof spawn> | undefined;
const stopProbe = (): void => {
  if (existsSync(PID)) stop(Number(readFileSync(PID, 'utf8')));
  stop(child?.pid);
  rmSync(PID, { force: true });
};
process.on('SIGTERM', () => { stopProbe(); process.exit(143); });

/** One probe process. Resolves to why it ended. */
async function pass(): Promise<'finished' | 'time' | 'stuck' | 'died'> {
  rmSync(PID, { force: true });
  writeFileSync(BEGUN, '');
  let output = '';
  const began = Date.now();
  child = spawn(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', 'src/__tests__/ci/deadControlsProbe.test.ts', '--maxWorkers=1'], {
    env: { ...process.env, DEAD_CONTROLS_OUT: OUT, DEAD_CONTROLS_PARTS: process.env.DEAD_CONTROLS_PARTS ?? 'panel', ...(arg('only') ? { DEAD_CONTROLS_SYNTHS: arg('only') } : {}) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const keep = (d: Buffer): void => { output = (output + d.toString()).slice(-3000); };
  child.stdout?.on('data', keep);
  child.stderr?.on('data', keep);
  let code: number | null | undefined;
  child.on('exit', (c) => { code = c; });
  while (code === undefined) {
    await new Promise((r) => setTimeout(r, 500));
    const running = unfinished();
    const why = Date.now() > END ? 'time'
      : running && Date.now() - statSync(BEGUN).mtimeMs > SYNTH_LIMIT_MS ? 'stuck'
      : !existsSync(PID) && Date.now() - began > START_LIMIT_MS ? 'died' : undefined;
    if (!why) continue;
    stopProbe();
    if (why === 'stuck' && running) record(running, 'timeout', `no result after ${SYNTH_LIMIT_MS / 1000} s`);
    if (why === 'died') console.log(output);
    return why;
  }
  if (code === 0) return 'finished';
  console.log(output);
  const running = unfinished();
  if (!running) return 'died';
  record(running, 'crashed', 'the test process ended while this synth was measured');
  return 'stuck';
}

let why = await pass();
while (why === 'stuck' && Date.now() < END - 60_000) why = await pass();
console.log(`${why}: ${done().size} synths have a line in ${OUT}`);
process.exit(why === 'died' ? 1 : 0);
