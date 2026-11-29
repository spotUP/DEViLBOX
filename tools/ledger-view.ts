/**
 * Coloured terminal view of the ledger files (thoughts/spot/todos.md, thoughts/spot/progress.md).
 * The files stay plain markdown so the ledger hooks keep matching "- [ ]" / "- [x]" at line start.
 *
 * Colours: heading magenta, open row yellow, owner test cyan, blocked red, done dim green.
 * Default shows open top-level rows only (with their sub-rows) under their heading. Flags:
 *   --all        show done rows and plain text too
 *   --grep TEXT  only top-level rows (with their sub-rows) containing TEXT, case ignored
 *   [files...]   other ledger files instead of the defaults
 */
import { readFileSync, existsSync } from 'node:fs';

const C = { reset: '\x1b[0m', dim: '\x1b[2m', bold: '\x1b[1m', red: '\x1b[31m', green: '\x1b[32m', yellow: '\x1b[33m', magenta: '\x1b[35m', cyan: '\x1b[36m' };

export type RowKind = 'heading' | 'done' | 'blocked' | 'owner' | 'open' | 'text';

export function rowKind(line: string): RowKind {
  const t = line.trimStart();
  if (t.startsWith('#')) return 'heading';
  if (t.startsWith('- [x]')) return 'done';
  if (/\bBLOCKED\b|\bblocked\b/.test(t)) return 'blocked';
  if (/\bowner (test|listen|ear|eye)|\bOWNER TEST\b/i.test(t)) return 'owner';
  if (t.startsWith('- [ ]')) return 'open';
  return 'text';
}

const COLOUR: Record<RowKind, string> = { heading: C.bold + C.magenta, done: C.dim + C.green, blocked: C.red, owner: C.cyan, open: C.yellow, text: '' };

/** Split into blocks: a top-level row (or heading) plus the indented lines under it. */
export function blocks(lines: string[]): string[][] {
  const out: string[][] = [];
  for (const l of lines) {
    if (l.trim() === '') continue;
    const top = !/^\s/.test(l);
    if (top || out.length === 0) out.push([l]);
    else out[out.length - 1]!.push(l);
  }
  return out;
}

function main(): void {
  process.stdout.on('error', (e: NodeJS.ErrnoException) => { if (e.code === 'EPIPE') process.exit(0); throw e; });
  const args = process.argv.slice(2);
  const all = args.includes('--all');
  const gi = args.indexOf('--grep');
  const grep = gi >= 0 ? (args[gi + 1] ?? '').toLowerCase() : '';
  const files = args.filter((a, i) => !a.startsWith('--') && !(gi >= 0 && i === gi + 1));
  const paths = files.length ? files : ['thoughts/spot/todos.md', 'thoughts/spot/progress.md'];
  for (const p of paths) {
    if (!existsSync(p)) continue;
    console.log(`${C.bold}== ${p} ==${C.reset}\n`);
    let heading: string | null = null; // printed only once a row under it is shown
    for (const b of blocks(readFileSync(p, 'utf8').split('\n'))) {
      const head = rowKind(b[0]!);
      if (head === 'heading') { heading = b[0]!; continue; }
      if (!all && (head === 'done' || head === 'text')) continue;
      if (grep && !b.join('\n').toLowerCase().includes(grep)) continue;
      if (heading) { console.log(`${COLOUR.heading}${heading}${C.reset}\n`); heading = null; }
      for (const l of b) {
        const k = rowKind(l);
        if (!all && k === 'done' && l !== b[0]) { console.log(`${C.dim}${C.green}${l.slice(0, 120)}${C.reset}`); continue; }
        console.log(`${COLOUR[k]}${l}${C.reset}`);
      }
      console.log('');
    }
  }
}

if (process.argv[1]?.endsWith('ledger-view.ts')) main();
