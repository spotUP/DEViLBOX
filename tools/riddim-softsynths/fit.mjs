/**
 * Single notes of the softsynths against the module's samples.
 *   node fit.mjs describe <song> [instrument]         what each used sample is, at its most played note
 *   node fit.mjs job <song> <dir> [instrument]        writes <dir>/job.json for src/__tests__/ci/riddimSoftsynthRender.test.ts
 *   node fit.mjs compare <song> <dir> [instrument]    the figures of every render in <dir>
 *   node fit.mjs proof <song> <dir>                    job of the spec's `proofs`: a note with and without an edit at 0.4 s
 *   node fit.mjs proved <song> <dir>                   what each edit changed in the sound, before and after 0.4 s
 *   node fit.mjs show <song> <dir> <render name>      a render described beside its target
 * Samples come from <samples dir> (RIDDIM_SAMPLES, default the session scratch): raw signed 8-bit <song>_<nn>.s8 and
 * meta.json, written by extract.py from the modules. The patches are in specs/<song>.mjs; a patch may carry `grid`,
 * { 'dotted.path': [values] }, and then every combination is rendered at the most played note and ranked.
 */
import fs from 'node:fs';
import path from 'node:path';
import { paula, periodOf, compare, describe, readF32, PERIODS, SR, rms, db } from './measure.mjs';

const [mode, songName, dirOrInst, instArg] = process.argv.slice(2);
const SAMPLES = process.env.RIDDIM_SAMPLES ?? '/private/tmp/claude-501/s/185983023833/scratchpad/riddim/smp';
const meta = JSON.parse(fs.readFileSync(path.join(SAMPLES, 'meta.json'), 'utf8'))[songName];
const { default: spec } = await import(`./specs/${songName}.mjs`);
const only = mode === 'show' ? 0 : Number(mode === 'describe' ? dirOrInst : instArg) || 0;
const NAMES = ['C-', 'C#', 'D-', 'D#', 'E-', 'F-', 'F#', 'G-', 'G#', 'A-', 'A#', 'B-'];
const ptName = (period) => { const i = PERIODS.indexOf(period); return NAMES[i % 12] + (1 + Math.floor(i / 12)); };
/** Tone note the engine gets for a ProTracker note: period 428 (C-2) is grid note 25, which xmNoteToToneJS names C2. */
const toneNote = (pt) => pt.slice(0, 2).replace('-', '') + pt[2];

/** instrument -> { 'G-2': count } from the patterns the order plays. */
function usage() {
  const use = {};
  for (const p of new Set(meta.order)) {
    const last = [0, 0, 0, 0];
    for (const row of meta.pats[p]) row.forEach(([period, ins], c) => {
      if (ins) last[c] = ins;
      if (period && PERIODS.includes(period)) { use[last[c]] ??= {}; use[last[c]][ptName(period)] = (use[last[c]][ptName(period)] ?? 0) + 1; }
    });
  }
  return use;
}
const use = usage();
const sampleOf = (n) => meta.s.find((s) => s.n === n);
const bytesOf = (n) => fs.readFileSync(path.join(SAMPLES, `${songName}_${String(n).padStart(2, '0')}.s8`));
// Finetune 8..15 means -8..-1, an eighth of a semitone each.
const target = (n, note, seconds) => { const s = sampleOf(n); return paula(bytesOf(n), { period: periodOf(note) * 2 ** (-(s.ft > 7 ? s.ft - 16 : s.ft) / 96), seconds, loopStart: s.ls, loopLength: s.ll, volume: s.vol }); };
const notesOf = (n) => Object.entries(use[n] ?? {}).sort((a, b) => b[1] - a[1]).map(([k]) => k);
const setPath = (o, p, v) => { const keys = p.split('.'); const c = structuredClone(o); let at = c; keys.slice(0, -1).forEach((k) => { at = at[k] ??= {}; }); at[keys.at(-1)] = v; return c; };
const combos = (grid) => Object.entries(grid).reduce((all, [k, vs]) => all.flatMap((c) => vs.map((v) => ({ ...c, [k]: v }))), [{}]);
const insts = Object.keys(spec.instruments).map(Number).filter((n) => !only || n === only);

if (mode === 'describe') {
  for (const n of insts) { const note = notesOf(n)[0]; console.log(`\n== ${songName} ${n} at ${note} ${JSON.stringify(use[n])} ==\n` + describe(target(n, note, 1))); }
} else if (mode === 'show') {
  const [inst, note] = instArg.split('_');
  console.log('target\n' + describe(target(Number(inst), note, 1)) + '\nrender\n' + describe(readF32(path.join(dirOrInst, `${instArg}.f32`))));
} else if (mode === 'proof') {
  // One key held (drums: struck again at 0.6 s), the parameter changed at 0.4 s through the instrument store, beside the same note untouched.
  const renders = (spec.proofs ?? []).flatMap((p, i) => {
    const config = spec.instruments[p.inst].config, top = p.path.split('.')[0];
    const one = { note: toneNote(notesOf(p.inst)[0]), seconds: 1, config, ...(p.again ? { again: 0.6 } : {}) };
    return [{ ...one, name: `p${i}_ctl` }, { ...one, name: `p${i}_edit`, edits: [{ at: 0.4, updates: { [top]: setPath(config, p.path, p.value)[top] } }] }];
  });
  fs.mkdirSync(dirOrInst, { recursive: true });
  fs.writeFileSync(path.join(dirOrInst, 'job.json'), JSON.stringify({ out: dirOrInst, renders }));
  console.log(`${renders.length} renders`);
} else if (mode === 'proved') {
  const result = JSON.parse(fs.readFileSync(path.join(dirOrInst, 'result.json'), 'utf8'));
  (spec.proofs ?? []).forEach((p, i) => {
    const a = readF32(path.join(dirOrInst, `p${i}_ctl.f32`)), b = readF32(path.join(dirOrInst, `p${i}_edit.f32`));
    const diff = a.map((v, k) => b[k] - v), part = (x, t0, t1) => db(rms(x, Math.round(t0 * SR), Math.round(t1 * SR)));
    console.log(JSON.stringify({ synth: spec.instruments[p.inst].config.synthType, inst: p.inst, path: p.path, to: p.value,
      // Difference between the two renders against the untouched one: -inf dB means the same samples.
      before: +(part(diff, 0.02, 0.39) - part(a, 0.02, 0.39)).toFixed(1), after: +(part(diff, 0.41, 1) - part(a, 0.41, 1)).toFixed(1),
      levelAfter: +(part(b, 0.41, 1) - part(a, 0.41, 1)).toFixed(1), recreated: result[`p${i}_edit`].recreated, error: result[`p${i}_edit`].error }));
  });
} else if (mode === 'job') {
  const renders = [];
  for (const n of insts) {
    const p = spec.instruments[n], seconds = p.seconds ?? 0.6;
    if (p.grid) combos(p.grid).forEach((c, i) => renders.push({ name: `${n}_${notesOf(n)[0]}_g${i}`, note: toneNote(notesOf(n)[0]), seconds, config: Object.entries(c).reduce((cfg, [k, v]) => setPath(cfg, k, v), p.config) }));
    else for (const note of notesOf(n)) renders.push({ name: `${n}_${note}`, note: toneNote(note), seconds, config: p.config });
  }
  fs.mkdirSync(dirOrInst, { recursive: true });
  fs.writeFileSync(path.join(dirOrInst, 'job.json'), JSON.stringify({ out: dirOrInst, renders }));
  console.log(`${renders.length} renders`);
} else {
  const result = JSON.parse(fs.readFileSync(path.join(dirOrInst, 'result.json'), 'utf8'));
  for (const n of insts) {
    const p = spec.instruments[n], rows = [];
    const grid = p.grid ? combos(p.grid) : null;
    for (const [name, r] of Object.entries(result)) {
      const [inst, note, g] = name.split('_');
      if (Number(inst) !== n) continue;
      if (r.error || !r.peak) { rows.push({ name, error: r.error ?? 'silent' }); continue; }
      const out = readF32(path.join(dirOrInst, `${name}.f32`));
      const c = compare(target(n, note, p.seconds ?? 0.6), out, { tonal: p.tonal !== false });
      rows.push({ name, ...(g ? grid[Number(g.slice(1))] : {}), ...c, score: +(c.env + c.spec + Math.abs(c.cents ?? 0) / 20).toFixed(1) });
    }
    if (grid) rows.sort((a, b) => a.score - b.score);
    console.log(`\n== ${songName} ${n} (${p.config.synthType}) ==`);
    for (const r of rows.slice(0, grid ? 6 : 99)) console.log(JSON.stringify(r));
  }
}
