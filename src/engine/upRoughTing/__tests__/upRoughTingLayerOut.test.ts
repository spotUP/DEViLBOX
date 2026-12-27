/** How a loop leaves that the hand switches off (Layer Out), on the real 68k core. The C program below prints `what|measured|lowest|highest`;
 *  the address and overflow checks of the compiler stop it at the first number that wraps. Needs vasmm68k_mot, as amigaHybridCore. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const ROOT = resolve(__dirname, '../../../..');
const CORE = join(ROOT, 'up-rough-ting/core'), HYBRID = join(ROOT, 'amiga-hybrid/core');
const MUSASHI = join(ROOT, 'third-party/musashi'), HOST = join(ROOT, 'musashi-host/src'), PAULA = join(ROOT, 'tools/asm68k-to-c/runtime');
const VASM = '/opt/homebrew/bin/vasmm68k_mot';
let dir = '';

const SOURCE = String.raw`
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "amiga_host.h"
#include "m68kcpu.h"
#include "hy_core_bin.h"
#include "ur_kit.h"
#define PI 3.14159265358979
#define RATE 28604
#define BEAT 14302 /* samples at 120 BPM */
#define TOP (AH_RAM_SIZE - 16)
enum { MOST = 26 * BEAT };
enum { HITS = 1, TONE, NOISE };
static ur_kit kit;
static int block, at; /* at: samples made */
static short out[2][MOST + 600], kept[MOST + 600];

static void say(const char *what, double is, double low, double high) { printf("%s, block %d|%.4f|%.4f|%.4f\n", what, block, is, low, high); }
static ur_u32 call68k(void *host, int entry, const ur_u32 a[5], const ur_u32 d[3]) {
  int i;
  (void)host;
  for (i = 0; i < 5; i++) m68k_set_reg((m68k_register_t)(M68K_REG_A0 + i), a[i]);
  for (i = 0; i < 3; i++) m68k_set_reg((m68k_register_t)(M68K_REG_D0 + i), d[i]);
  ah_wr32(TOP - 4, 0x400);
  m68k_set_reg(M68K_REG_SP, TOP - 4);
  m68ki_cpu.stopped = 0;
  m68k_set_reg(M68K_REG_PC, 0x1000 + (unsigned)entry);
  for (i = 0; i < 100000; i++) { m68k_execute(4000); if (m68ki_cpu.stopped) return m68k_get_reg(NULL, M68K_REG_D0); }
  puts("the core hangs|1|0|0");
  exit(0);
}
/* Two beats: a hit of noise on each beat, a tone of 500 Hz in whole waves, or noise all the time. Pad n plays sound n + 1. */
/* fitted: 0 own speed, 1 to the tempo by pitch, 2 by slices */
static void load(int pad, int kind, int fitted) {
  static short pcm[BEAT * 2];
  unsigned seed = 1;
  int i;
  for (i = 0; i < BEAT * 2; i++) {
    const int in = i % BEAT;
    seed = seed * 1103515245u + 12345u;
    pcm[i] = (short)(kind == TONE ? 9000 * sin(2 * PI * 500 * i / RATE) : kind == HITS && in > 1500 ? 0 : ((int)(seed >> 16 & 0x7fff) - 16384) / 2);
  }
  ur_load_sample(&kit, pad + 1, pcm, BEAT * 2, 1, RATE);
  ur_set(&kit, UR_BLOCK_PAD, pad, UR_PAD_SOUND, pad + 1);
  ur_set(&kit, UR_BLOCK_PAD, pad, UR_PAD_PLAY_MODE, UR_PLAY_LOOP);
  ur_set(&kit, UR_BLOCK_PAD, pad, UR_PAD_TIME_MODE, fitted ? UR_TIME_TEMPO : UR_TIME_OFF);
  ur_set(&kit, UR_BLOCK_PAD, pad, UR_PAD_SLICES, fitted == 2 ? 4 : 0);
}
static void start(int way) {
  ah_reset(48000);
  memset(ah_ram, 0x55, AH_RAM_SIZE);
  memcpy(ah_ram + 0x1000, g_hy_core, sizeof g_hy_core);
  ah_wr16(0x400, 0x4E72);
  ah_wr16(0x402, 0x2700);
  if (!ur_init(&kit, ah_ram, 0x40000, TOP - 0x1000, block, call68k, 0)) puts("starts|0|1|1");
  ur_set(&kit, UR_BLOCK_MASTER, 0, UR_MASTER_LAYER_OUT, way);
  at = 0;
}
static void until(double beats) {
  const int end = (int)(beats * BEAT), line = (block + 15) & ~15;
  while (at < end) {
    const ur_u32 o = ur_render(&kit);
    const signed char *s = (const signed char *)ah_ram + o;
    int i;
    for (i = 0; i < kit.made; i++, at++) {
      out[0][at] = (short)(s[i] * 64 + s[3 * line + i]);
      out[1][at] = (short)(s[line + i] * 64 + s[2 * line + i]);
    }
  }
}
static double rms(const short *x, double from, double to) { double s = 0; int i, a = (int)(from * BEAT), b = (int)(to * BEAT); for (i = a; i < b; i++) s += (double)x[i] * x[i]; return sqrt(s / (b - a)); }
static double db(double a, double b) { return 20 * log10((a + 1e-3) / (b + 1e-3)); }
static double jump(double from, double to) { int i, most = 0; for (i = (int)(from * BEAT) + 1; i < (int)(to * BEAT); i++) { const int d = abs(out[0][i] - out[0][i - 1]); if (d > most) most = d; } return most; }
/* the first sample that sounds, in ms from from */
static double hit(double from, int over) { int i = (int)(from * BEAT); const int b = i; while (i < at && abs(out[0][i]) < over) i++; return (i - b) * 1000. / RATE; }
static double waves(double from, double to) { int i, n = 0; for (i = (int)(from * BEAT) + 1; i < (int)(to * BEAT); i++) n += out[0][i - 1] < 0 && out[0][i] >= 0; return n / ((to - from) * .5); }
/* how much of the sound is high: its slope against its size */
static double bright(double from, double to) { double s = 0; int i; for (i = (int)(from * BEAT) + 1; i < (int)(to * BEAT); i++) s += pow(out[0][i] - out[0][i - 1], 2); return sqrt(s / ((to - from) * BEAT)) / (rms(out[0], from, to) + 1e-3); }
static double apart(double from, double to) { int i, most = 0; for (i = (int)(from * BEAT); i < (int)(to * BEAT); i++) { const int d = abs(out[0][i] - kept[i]); if (d > most) most = d; } return most; }

int main(int argc, char **argv) {
  static const char *names[4] = {"echo", "tape", "fade", "cut"};
  char what[80];
  int way, i, fitted;
  double was, full;
  block = argc > 1 ? atoi(argv[1]) : 32;
  for (way = 0; way < 4; way++) for (fitted = 0; fitted < 3; fitted++) {
    /* no click, and the key is dark at once */
    start(way); load(0, TONE, fitted); ur_note_on(&kit, 0, 127); until(2.1); was = jump(1, 2);
    ur_note_on(&kit, 0, 127);
    sprintf(what, "%s %d: sounds by the lamp at the press", names[way], fitted); say(what, ur_sounding(&kit, 0), 0, 0);
    until(24);
    sprintf(what, "%s %d: the biggest jump against the tone's own", names[way], fitted); say(what, jump(2.05, 24) / was, 0, 1.7);
    sprintf(what, "%s %d: what is left in the end", names[way], fitted); say(what, rms(out[0], 23, 24), 0, 0);
    /* off and on again: the place and the level of a loop that nobody touched */
    start(way); load(0, NOISE, fitted); ur_note_on(&kit, 0, 127); until(24); memcpy(kept, out[0], sizeof kept); full = rms(kept, 1, 2);
    start(way); load(0, NOISE, fitted); ur_note_on(&kit, 0, 127); until(2.1); ur_note_on(&kit, 0, 127); until(2.6); ur_note_on(&kit, 0, 127); until(24);
    sprintf(what, "%s %d: back on, the level after 20 ms in dB", names[way], fitted); say(what, db(rms(out[0], 2.68, 2.98), rms(kept, 2.68, 2.98)), -1, way ? 1 : 3);
    sprintf(what, "%s %d: back on, away from the loop left alone", names[way], fitted); say(what, apart(way ? 2.68 : 22, 24), 0, full * .05);
  }
  /* Cut */
  start(UR_OUT_CUT); load(0, NOISE, 1); ur_note_on(&kit, 0, 127); until(2.1); i = at; ur_note_on(&kit, 0, 127); until(4);
  say("cut: silent after 8 ms", rms(out[0], (i + 230.) / BEAT, 4), 0, 0);
  /* Fade: a bar is four beats */
  start(UR_OUT_FADE); load(0, NOISE, 1); ur_note_on(&kit, 0, 127); until(2); ur_note_on(&kit, 0, 127); until(8); full = rms(out[0], 1, 2);
  say("fade: the level after a quarter of the bar", db(rms(out[0], 2.9, 3.1), full), -6, -4);
  say("fade: half way", db(rms(out[0], 3.9, 4.1), full), -13, -11);
  say("fade: after the bar", rms(out[0], 6.1, 8), 0, 0);
  /* Tape Stop */
  start(UR_OUT_TAPE); load(0, TONE, 1); ur_note_on(&kit, 0, 127); until(2); ur_note_on(&kit, 0, 127); until(6); full = rms(out[0], 1, 2);
  say("tape: Hz before", waves(1, 2), 495, 505);
  say("tape: Hz in the first quarter", waves(2, 2.25), 415, 475);
  say("tape: Hz in the third", waves(2.5, 2.75), 165, 210);
  say("tape: the level in the third, dB", db(rms(out[0], 2.5, 2.75), full), -1, 1);
  say("tape: after the beat", rms(out[0], 3.05, 6), 0, 0);
  /* Echo Out: switched off half a beat after the hit on beat 4, nothing else sounds */
  start(UR_OUT_ECHO); load(0, HITS, 1); ur_note_on(&kit, 0, 127); until(4.5); ur_note_on(&kit, 0, 127); until(24); full = rms(out[0], 4, 4.2);
  for (i = 5; i <= 12; i++) {
    sprintf(what, "echo: the hit on beat %d, ms late", i); say(what, i > 9 ? 0 : hit(i - .02, 25) - 10, -1, 3);
    sprintf(what, "echo: its level against the one before, dB"); say(what, db(rms(out[0], i, i + .2), rms(out[0], i - 1, i - .8)), i == 5 ? -4 : -12, i == 5 ? -2 : -4);
    if (i < 9) { sprintf(what, "echo: brightness of hit %d against the one before", i); say(what, bright(i, i + .2) / bright(i - 1, i - .8), .2, i == 5 ? 1.02 : .98); }
  }
  say("echo: after two bars, dB", db(rms(out[0], 13, 13.2), full), -90, -40);
  say("echo: in the end", rms(out[0], 23, 24), 0, 0);
  say("echo: both sides the same", memcmp(out[0], out[1], sizeof out[0]) != 0, 0, 0);
  /* a layer that came on shortly before has no echo of what nobody heard */
  start(UR_OUT_ECHO); load(0, HITS, 1); ur_note_on(&kit, 0, 127); until(2.5); ur_note_on(&kit, 0, 127); until(20.5); ur_note_on(&kit, 0, 127); until(20.7); ur_note_on(&kit, 0, 127); until(22);
  say("echo: of a hit that was not heard", rms(out[0], 20.95, 21.4), 0, 0);
  /* three at once, and one that stays */
  start(UR_OUT_ECHO); for (i = 0; i < 4; i++) { load(i, HITS, 1); ur_set(&kit, UR_BLOCK_PAD, i, UR_PAD_AMPLITUDE, 30); }
  for (i = 0; i < 4; i++) ur_note_on(&kit, i, 127);
  until(4.5); full = rms(out[0], 4, 4.2); was = rms(out[0], 3, 3.2);
  say("four layers: steady before", db(full, was), -1, 1);
  for (i = 0; i < 3; i++) ur_note_on(&kit, i, 127);
  say("three go: the lamps", ur_sounding(&kit, 0), 8, 8);
  until(24);
  say("three go: the first echo and the fourth, dB", db(rms(out[0], 5, 5.2), full), -6, -.5);
  say("three go: the fourth alone in the end, dB", db(rms(out[0], 22, 22.2), full), -14, -10);
  /* slow: a beat longer than the line comes back in halves */
  start(UR_OUT_ECHO); ur_set(&kit, UR_BLOCK_MASTER, 0, UR_MASTER_TEMPO, 4000); load(0, HITS, 0); ur_note_on(&kit, 0, 127); until(4.5); ur_note_on(&kit, 0, 127); until(12);
  say("40 BPM: the line in samples", kit.echo_delay, BEAT * 1.49, BEAT * 1.51);
  /* what stays as it was: all off, stop of the song, note off of the song */
  for (way = 0; way < 4; way++) {
    start(way); load(0, NOISE, 1); ur_note_on(&kit, 0, 127); until(2); ur_note_on(&kit, 0, 127); until(2.3); ur_all_off(&kit); until(6);
    sprintf(what, "%s: all off, silent after 30 ms", names[way]); say(what, rms(out[0], 2.42, 6), 0, 0);
    start(way); load(0, NOISE, 1); ur_song_on(&kit, 0, 127); until(2); ur_note_off(&kit, 0); until(6);
    sprintf(what, "%s: note off of the song has no tail", names[way]); say(what, rms(out[0], 2.3, 6), 0, 0);
    start(way); load(0, NOISE, 1); ur_note_on(&kit, 0, 127); until(2); ur_note_on(&kit, 0, 127); until(2.3); ur_clear_samples(&kit); until(6);
    sprintf(what, "%s: a new pack, silent after 30 ms", names[way]); say(what, rms(out[0], 2.42, 6), 0, 0);
  }
  start(UR_OUT_ECHO); load(0, NOISE, 1); ur_note_on(&kit, 0, 127); until(2); ur_song_stop(&kit); until(4);
  say("stop of the song leaves the loop of the hand, dB", db(rms(out[0], 3, 4), rms(out[0], 1, 2)), -.5, .5);
  puts("end|0|0|0");
  return 0;
}
`;

/** The 68k and its host, compiled without the checks: they are not what is tested. */
const FLAGS = ['-std=gnu99', '-O2', '-DMUSASHI_CNF="m68kconf_host.h"', '-DAH_RAM_SIZE=0x800000u', '-I', MUSASHI, '-I', HOST, '-I', PAULA];

beforeAll(() => {
  if (!existsSync(VASM)) return;
  dir = mkdtempSync(join(tmpdir(), 'ting-layer-out-'));
  const at = (name: string) => join(dir, name), run = (program: string, args: string[], cwd = dir) => execFileSync(program, args, { cwd, stdio: 'pipe' });
  mkdirSync(at('o'));
  run('cc', ['-O2', '-w', '-o', at('m68kmake'), join(MUSASHI, 'm68kmake.c')]);
  run(at('m68kmake'), [dir, join(MUSASHI, 'm68k_in.c')]);
  run(VASM, ['-quiet', '-m68020', '-no-opt', '-Fbin', '-o', at('hy_core.bin'), 'hy_core.s'], HYBRID);
  writeFileSync(at('hy_core_bin.h'), `static const unsigned char g_hy_core[] = {${[...readFileSync(at('hy_core.bin'))].join(',')}};\n`);
  writeFileSync(at('out.c'), SOURCE);
  run('cc', [...FLAGS, '-w', '-I', dir, '-c', join(MUSASHI, 'm68kcpu.c'), at('m68kops.c'), join(MUSASHI, 'softfloat/softfloat.c'),
    join(HOST, 'amiga_host.c'), join(PAULA, 'paula_soft.c')], at('o'));
  run('cc', [...FLAGS, '-Wall', '-Wno-deprecated-declarations', '-fsanitize=address,signed-integer-overflow,bounds,integer-divide-by-zero',
    '-fno-sanitize-recover=all', '-I', dir, '-I', CORE, '-o', at('out'), at('out.c'),
    ...['ur_kit.c', 'ur_fx.c', 'ur_live.c', 'ur_punch.c', 'ur_voice.c', 'ur_pack.c', 'tinfl.c'].map((name) => join(CORE, name)),
    ...['m68kcpu.o', 'm68kops.o', 'softfloat.o', 'amiga_host.o', 'paula_soft.o'].map((name) => join(dir, 'o', name)), '-lm']);
}, 300_000);
afterAll(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

describe.skipIf(!existsSync(VASM))('Up Rough Ting, the way out of a loop that the hand switches off', () => {
  it.each([[32, 'the browser'], [572, 'the Amiga']])('blocks of %i samples (%s)', (block) => {
    const lines = execFileSync(join(dir, 'out'), [String(block)], { encoding: 'utf8' }).trim().split('\n').map((line) => line.split('|'));
    expect(lines.at(-1)?.[0]).toBe('end');
    expect(lines.length).toBeGreaterThan(100);
    const wrong = lines.filter(([, is, low, high]) => !(Number(is) >= Number(low) && Number(is) <= Number(high)));
    expect(wrong.map((line) => line.join(' | '))).toEqual([]);
  }, 300_000);
});
