/**
 * The cost table of the Amiga hybrid player (amiga-hybrid/cost-table.json) is
 * what the plan's cycle budget and the later cost meter stand on. Every total
 * is summed again from its instruction list, compared with section 11 of the
 * plan, and the loops written out must be real 68020 code without address
 * stalls on the 68060.
 */
import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { ROOT } from './workletHarness';

type Cycles = Record<string, number>;
interface Table {
  addressStall68060: { baseOrLongIndexScale1or4: number; wordIndexOrScale2or8: number };
  classes: Record<string, { cycles: Cycles; page: Record<string, string> }>;
  guesses: Record<string, { cycles: number }>;
  loops: Record<string, { written: boolean; unrolled?: number; instructions: { op: string; class: string }[]; total: Cycles }>;
  sums: Record<string, { parts: string[]; cycles: Cycles }>;
}
const table = JSON.parse(readFileSync(resolve(ROOT, 'amiga-hybrid/cost-table.json'), 'utf8')) as Table;
const plan = readFileSync(resolve(ROOT, 'thoughts/shared/plans/2026-12-23-amiga-hybrid-synth-format.md'), 'utf8');
const TARGETS = ['68060', '68040', '68030', '68020'];
const M = '68060';
/** First send of a sample voice without filter: it leaves its direct loop, plan section 11.1. */
const SAMPLE_SEND = 7;
/** First send of an acid voice: its loop writes mono, then the gain-only post loop runs. */
const ACID_SEND = 10;
const written = Object.entries(table.loops).filter(([, l]) => l.written);

/** The cells of the plan row whose first cell is `name`, inside section `section`. */
function planRow(section: string, name: string): string[] {
  const text = plan.split(`### ${section} `)[1]?.split('\n##')[0] ?? '';
  const row = text.split('\n').find((l) => l.startsWith(`| ${name} |`));
  if (!row) throw new Error(`no row "${name}" in section ${section}`);
  return row.split('|').slice(1, -1).map((c) => c.trim());
}
const sum = (row: string) => table.sums[row].cycles[M];

describe('Amiga hybrid cost table', () => {
  it('has a manual page and a time for every class on every target', () => {
    for (const [name, c] of Object.entries(table.classes)) for (const t of TARGETS) {
      expect(c.cycles[t], `${name} ${t}`).toBeGreaterThanOrEqual(0);
      expect(c.page[t], `${name} ${t}`).toMatch(/^\d+-\d+/);
    }
  });

  it('totals are the sums of the instruction lists', () => {
    for (const [name, l] of Object.entries(table.loops)) for (const t of TARGETS) {
      // a turn of an unrolled loop has one compare and one branch for all its samples
      const share = (i: { class: string }) => (['cmpa', 'branchBack'].includes(i.class) ? l.unrolled ?? 1 : 1);
      expect(l.instructions.reduce((n, i) => n + table.classes[i.class].cycles[t] / share(i), 0), `${name} ${t}`).toBe(l.total[t]);
    }
    for (const [name, s] of Object.entries(table.sums)) for (const t of TARGETS) {
      const n = s.parts.reduce((a, p) => a + table.loops[p.split('/')[0]].total[t] / Number(p.split('/')[1] ?? 1), 0);
      expect(n, `${name} ${t}`).toBe(s.cycles[t]);
    }
  });

  it('no written loop waits for an address register or index on the 68060', () => {
    const { baseOrLongIndexScale1or4: short, wordIndexOrScale2or8: long } = table.addressStall68060;
    let uses = 0;
    for (const [name, l] of written) {
      const list = l.instructions;
      list.forEach((user, at) => {
        for (const [, reg, size, scale] of user.op.matchAll(/,([da]\d)\.([wl])(?:\*(\d))?\)/g)) {
          uses++;
          const stall = size === 'w' || scale === '2' || scale === '8' ? long : short;
          let between = 0;
          for (let k = 1; k <= list.length; k++) {
            const prev = list[(at - k + list.length) % list.length];
            if (prev.op.endsWith(`,${reg}`) && !prev.op.startsWith('cmp')) break;
            between += table.classes[prev.class].cycles[M];
          }
          expect(between, `${name}: ${user.op}`).toBeGreaterThanOrEqual(stall);
        }
      });
    }
    expect(uses).toBeGreaterThan(10);
  });

  it.skipIf(!existsSync('/opt/homebrew/bin/vasmm68k_mot'))('written loops assemble as 68020 code', () => {
    const dir = mkdtempSync(join(tmpdir(), 'hy-cost-'));
    try {
      // the later parts name their loops and exits
      const src = ['hs_vowele', 'hs_vowelwet', 'hs_voweldry', 'FROZEN_RIGHT', 'SEND_BUS'].map((s, i) => `${s} equ ${i * 16 + 16}\n`).join('') + written.map(([name, l]) =>
        `${name}:\n.loop\n.${name}\n${l.instructions.map((i) => ` ${i.op}`).join('\n')}\n${['high', 'low', 'clip', 'higher2', 'higher3', 'higher4', `${name}_high`].map((s) => `.${s}\n`).join('')} rts\n`).join('\n');
      writeFileSync(join(dir, 'loops.s'), src);
      execFileSync('/opt/homebrew/bin/vasmm68k_mot',
        ['-quiet', '-m68020', '-no-opt', '-Fbin', '-o', join(dir, 'loops.bin'), join(dir, 'loops.s')], { stdio: 'pipe' });
      expect(readFileSync(join(dir, 'loops.bin')).length).toBeGreaterThan(300);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  /** The instructions of assembler text, its conditional parts chosen by the macro arguments. */
  const assembled = (text: string, args: string[]) => {
    const ops: string[] = [], on: boolean[] = [], repeats: [number, number][] = [];
    for (const raw of text.split('\n')) {
      const line = raw.replace(/;.*/, '').replace(/\\([123])/g, (_, n: string) => args[Number(n) - 1] ?? '').trim();
      const test = line.match(/^if(n?)c\s+'(.*)','(.*)'$/);
      if (test) on.push((test[2] === test[3]) === !test[1]);
      else if (line === 'else') on.push(!on.pop());
      else if (line === 'endc') on.pop();
      else if (/^rept\s/.test(line)) repeats.push([ops.length, Number(line.slice(4)) || 1]);
      else if (line === 'endr') {
        const [from, times] = repeats.pop()!, once = ops.slice(from);
        for (let n = 1; n < times; n++) ops.push(...once);
      }
      else if (line && on.every(Boolean)) {
        const op = line.replace(/^\.\w+\s*/, '').replace(/\s+/, ' ');
        if (op) ops.push(op);
      }
    }
    return ops;
  };
  /** Branch targets by what they are for; the core has the loop name in them. */
  const target = (op: string) => op.replace(/ \.\w*?(?:_?(high|low)\d?)?$/, (_, l?: string) => ` .${l ?? 'loop'}`);

  it('the core runs exactly the listed loops', () => {
    const core = ['hy_core.s', 'hy_waves.s', 'hy_mix.s', 'hy_vowel.s', 'hy_freeze.s'].map((f) => readFileSync(resolve(ROOT, 'amiga-hybrid/core', f), 'utf8')).join('\n');
    const parts = core.split(/^; cost table: /m).slice(1);
    expect(parts.map((p) => p.split('\n')[0]).sort()).toEqual(['chorusTaps', 'chorusWrite', 'clearFour', 'clearSend', 'delay', 'directBoth', 'directInterpolated',
      'directInterpolatedCentre', 'directInterpolatedMono', 'directPlain', 'directPlainCentre', 'directPlainMono', 'frozenDirect', 'frozenMono', 'frozenScratch', 'frozenSides', 'frozenStereo', 'mixGain', 'mixPeak', 'mixPreDelay', 'mixWidth', 'postDrive', 'postDriveMono', 'postFilter',
      'postFilterBand', 'postFilterBandDrive', 'postFilterDrive', 'postFilterHigh', 'postFilterHighDrive', 'postGain', 'postGainCentre', 'postGainMono', 'postGainSide', 'postSecond',
      'reverbAllpass', 'reverbComb', 'reverbCombMotion', 'reverbInput', 'sendFour', 'sendLoop', 'sourceInterpolated',
      'sourceOneOscillator', 'sourcePlain', 'sourcePulse', 'sourceTwoOscillators',
      'unisonDirect', 'unisonMono', 'unisonOne', 'unisonStereo', 'unisonThree', 'unisonTwo', 'unisonWidthOne', 'unisonWidthThree', 'unisonWidthTwo', 'vowel',
      'waveBuild', 'waveModulator', 'waveMorph', 'waveMorphPhase', 'wavePhase', 'wavePhasePulse', 'waveSecond']);
    /** The second gain of a stereo loop, which its mono form does not have. */
    const second = (d: string) => new RegExp(`^(move\\.w d\\d,${d}|muls\\.w 2\\(a5\\),d\\d|add\\.l ${d},\\(a2\\)\\+)$`);
    let mono = 0;
    for (const part of parts) {
      const [name] = part.split('\n', 1), text = part.slice(name.length);
      const filter = name.startsWith('postFilter');
      const one = table.loops[name].instructions.map((i) => target(i.op)), turn = table.loops[name].unrolled ?? 1;
      const listed = [...Array.from({ length: turn }, () => one.slice(0, -2)).flat(), ...one.slice(-2)];
      const starts = (args: string[], n: number) => assembled(text, args).slice(0, n).map(target);
      expect(starts(filter || name === 'postDrive' ? ['Dry', 'Stereo'] : ['', ''], listed.length), name).toEqual(listed);
      if (name === 'postDrive') { // its centre form is the same macro: one product to both sides
        const centre = table.loops.postDriveCentre.instructions.map((i) => target(i.op));
        expect(starts(['Dry', 'Centre'], centre.length), 'postDriveCentre').toEqual(centre);
      }
      if (!filter) continue;
      mono++;
      const less = listed.filter((op) => !second(name === 'postFilter' ? 'd3' : 'd4').test(op));
      expect(less.length, name).toBe(listed.length - 3 * turn);
      expect(starts(['Dry', 'Mono'], less.length), `${name} mono`).toEqual(less);
    }
    expect(mono).toBe(6);
    // The output loops are macros; the write of a longword stands after four of them.
    for (const [macro, name, registers] of [['CORRECTED', 'correctedSide', ['1', 'd2', 'd3']], ['CHANNEL', 'outputChannel', ['1', '', '']]] as const) {
      const body = core.split(new RegExp(`^${macro}\\s+macro\\n`, 'm'))[1].split(/^\s+endm/m)[0].replace(/\\3/g, registers[2]);
      const listed = table.loops[name].instructions.filter((i) => i.class !== 'store').map((i) => target(i.op));
      expect(assembled(body, [...registers]).map(target), name).toEqual(listed);
    }
  });

  it('the acid loops of the core are the listed ones', () => {
    const core = readFileSync(resolve(ROOT, 'amiga-hybrid/core/hy_core.s'), 'utf8');
    const macro = (name: string) => core.split(new RegExp(`^${name}\\s+macro\\n`, 'm'))[1].split(/^\s+endm/m)[0];
    // Offsets of the voice are names in the core and numbers in the table.
    const plain = (op: string) => target(op.replace(/,\.?clip\w*$| \.clip\w*$/, ' .clip').replace(/[-+\w]+\(a5\)/g, 'n(a5)'));
    const ops = (side: string, steps: string) => assembled(macro('ACID'), [side, steps]).flatMap((op) => {
      const step = op.match(/^ACIDSTEP (.*)$/);
      return step ? assembled(macro('ACIDSTEP'), [...step[1].split(','), '']) : [op];
    }).map(plain);
    for (const steps of ['Once', 'Twice']) {
      const listed = table.loops[steps === 'Once' ? 'acid' : 'acidTwice'].instructions.map((i) => plain(i.op));
      expect(ops('Stereo', steps).slice(0, listed.length), steps).toEqual(listed);
      // One side: without the copy, the second gain and the second add.
      const once = [...listed];
      for (const op of ['move.w d3,d0', 'muls.w n(a5),d0', 'add.l d0,(a2)+']) once.splice(once.lastIndexOf(op), 1);
      expect(ops('Mono', steps).slice(0, once.length), `${steps} mono`).toEqual(once);
      const sent = [...listed];
      sent.splice(listed.lastIndexOf('asr.l #4,d3'), 6, 'muls.l n(a5),d3', 'asr.l #8,d3', 'asr.l #6,d3', 'move.w d3,(a2)+');
      expect(ops('Send', steps).slice(0, sent.length), `${steps} with a send`).toEqual(sent);
    }
  });

  it('section 11 of the plan shows these totals', () => {
    for (const row of ['Sample, plain', 'Sample, interpolated', 'Sample, plain, filter', 'Sample, interpolated, filter',
      'Synth, one oscillator, no filter', 'Synth, one oscillator, filter', 'Synth, two oscillators, filter',
      'Synth, pulse plus second oscillator, filter', 'Acid', 'Acid, oversampling', 'Add: drive',
      'Add: first send (keep the mono result 1, send 4)', 'Add: each further send']) {
      const [, cycles, , fast, slow] = planRow('11.1', row);
      expect(Number(cycles), row).toBe(sum(row));
      expect(fast, row).toBe(`${(sum(row) / 17.48).toFixed(2)} %`);
      expect(slow, row).toBe(`${(sum(row) / 22.69).toFixed(2)} %`);
    }
    for (const row of ['Delay 1', 'Delay 2', 'Reverb, half rate', 'Chorus', 'All four sends on']) {
      const cell = planRow('11.2', row)[1].split('+').reduce((n, part) => n + parseFloat(part), 0);
      expect(cell, row).toBe(sum(row));
    }
    const { control, controlFilter, controlMoving, controlFilterMoving, tick, chipRam } = table.guesses;
    const fixed14 = sum('Output stage, 14-bit') + chipRam.cycles + 2 + tick.cycles;
    const fixed4 = sum('Output stage, four channels') + chipRam.cycles + sum('Clear the four buses') + tick.cycles;
    expect(planRow('11.3', '14-bit stereo, plain split')[5]).toBe(String(fixed14));
    expect(planRow('11.3', '14-bit stereo, correction table')[1]).toBe(`${sum('Output stage, 14-bit with correction table')} calculated`);
    expect(planRow('11.3', 'Four 8-bit channels')[5]).toBe(String(fixed4));

    for (const [row, c] of [['every active voice without filter', control], ['every active voice with filter', controlFilter],
      ['synth voice without filter, pitch moves every slice', controlMoving], ['synth voice with filter, pitch moves every slice', controlFilterMoving]] as const) {
      expect(planRow('11.1', `Add: control work, ${row}`).slice(1), row).toEqual([
        String(c.cycles), 'estimate until step 2', `${(c.cycles / 17.48).toFixed(2)} %`, `${(c.cycles / 22.69).toFixed(2)} %`]);
    }

    const cell = (budget: number, fixed: number, voice: number) =>
      [budget, budget / 1.5].map((b) => Math.floor((b - fixed) / voice)).join(' / ');
    const synth = sum('Synth, two oscillators, filter') + controlFilter.cycles;
    const send = sum('Add: first send (keep the mono result 1, send 4)');
    const cases: [string, number, number][] = [
      ['14-bit, no effects, synth voices (two oscillators, filter)', fixed14, synth],
      ['14-bit, no effects, synth voices (two oscillators, filter), pitch moves every slice', fixed14, sum('Synth, two oscillators, filter') + controlFilterMoving.cycles],
      ['14-bit, no effects, acid voices', fixed14, sum('Acid') + controlFilter.cycles],
      ['14-bit, no effects, interpolated sample voices', fixed14, sum('Sample, interpolated') + control.cycles],
      ['14-bit, no effects, plain sample voices', fixed14, sum('Sample, plain') + control.cycles],
      ['14-bit, all four send effects, synth voices each with one send', fixed14 + sum('All four sends on'), synth + send],
      ['Four 8-bit channels, no effects, synth voices', fixed4, synth - table.loops.monoSaving.total[M]],
    ];
    for (const [row, fixed, voice] of cases) {
      expect(planRow('11.4', row).slice(1), row).toEqual([cell(1748, fixed, voice), cell(2269, fixed, voice)]);
    }
    const loop = (name: string) => table.loops[name].total[M];
    for (const kind of ['Plain', 'Interpolated'])
      expect(loop(`source${kind}`) + loop('postGain') + loop('sendLoop') / 2 - loop(`direct${kind}`), kind).toBe(SAMPLE_SEND);
    // The end of the acid loop: a shift, a move, two gains and adds become a long multiply, two shifts and a store.
    const c = (name: string) => table.classes[name].cycles[M];
    const tail = c('asr') + c('move') + 2 * (c('mulsWMem') + c('addToMemory')), sent = c('mulsLMem') + 2 * c('asr') + c('store');
    expect(sent - tail + loop('postGain') + loop('sendLoop') / 2).toBe(ACID_SEND);
    const oneSend = synth + send, delay = sum('Delay 1');
    const competition = fixed14 + 8 * oneSend + 2 * (sum('Acid') + ACID_SEND + controlFilter.cycles) + 8 * (sum('Sample, interpolated') + SAMPLE_SEND + control.cycles) + sum('All four sends on');
    const songs: [string, number][] = [
      ['Demo soundtrack: 4 synth voices with a delay send, 4 plain sample voices, delay 1',
        fixed14 + 4 * oneSend + 4 * (sum('Sample, plain') + control.cycles) + delay],
      ['Competition song: 8 synth and 2 acid voices each with one send, 8 interpolated sample voices each with one send, all four effects', competition],
      ['The same competition song, the pitch of all 8 synth voices moves every slice', competition + 8 * (controlFilterMoving.cycles - controlFilter.cycles)],
    ];
    const share = (n: number, budget: number) => `${((100 * n) / budget).toFixed(1)} %`;
    for (const [row, n] of songs) {
      expect(planRow('11.4', row).slice(1), row).toEqual([String(n),
        `${share(n, 1748)} (${share(1.5 * n, 1748)} times 1.5)`, `${share(n, 2269)} (${share(1.5 * n, 2269)})`]);
    }
    for (const row of Object.keys(table.sums).filter((r) => !r.startsWith('Delay 2'))) {
      const cells = planRow('11.5', row).slice(1).map(Number);
      expect(cells, row).toEqual(TARGETS.map((t) => table.sums[row].cycles[t]));
    }
  });

  it('no timing row of the plan is from memory', () => {
    const timing = plan.split('\n').filter((l) => /68060|68040|68030|68020|cycle/.test(l) && /from memory/.test(l) && !/^\| 0 /.test(l));
    expect(timing).toEqual([]);
  });
});
