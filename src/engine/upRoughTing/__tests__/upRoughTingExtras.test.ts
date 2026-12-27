/** Low Pass, High Pass, Modulation and Time of a group, the choke that comes back at the half beat, pressure, bend, modulation wheel and
 *  sustain pedal, on the real 68k core. The C program below prints `what|measured|lowest|highest`. Needs vasmm68k_mot, as upRoughTingMaster. */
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
#define RATE 28604
#define TOP (AH_RAM_SIZE - 16)
enum { MOST = 3 * RATE };
typedef short sound[2][MOST + 600];
static ur_kit kit;
static int block, at;
static sound out, plain;

static void say(const char *w, double is, double low, double high) { printf("%s, block %d|%.4f|%.4f|%.4f\n", w, block, is, low, high); }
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
static void master(int id, int value) { ur_set(&kit, UR_BLOCK_MASTER, 0, id, value); }
static void group(int id, int value) { ur_set(&kit, UR_BLOCK_GROUP, 0, id, value); }
static void pad(int p, int id, int value) { ur_set(&kit, UR_BLOCK_PAD, p, id, value); }
/* Sounds of two seconds: 1 noise, 2 a tone of 300 Hz. At 120 BPM a bar is two seconds. */
static void start(void) {
  static short pcm[2 * RATE];
  unsigned seed = 7;
  int i;
  ah_reset(48000);
  memset(ah_ram, 0x55, AH_RAM_SIZE);
  memcpy(ah_ram + 0x1000, g_hy_core, sizeof g_hy_core);
  ah_wr16(0x400, 0x4E72);
  ah_wr16(0x402, 0x2700);
  if (!ur_init(&kit, ah_ram, 0x40000, TOP - 0x1000, block, call68k, 0)) puts("starts|0|1|1");
  for (i = 0; i < 2 * RATE; i++) { seed = seed * 1103515245u + 12345u; pcm[i] = (short)((int)(seed >> 16 & 0x7fff) - 16384); }
  ur_load_sample(&kit, 1, pcm, 2 * RATE, 1, RATE);
  for (i = 0; i < 2 * RATE; i++) pcm[i] = (short)(12000 * sin(i * 2 * M_PI * 300 / RATE));
  ur_load_sample(&kit, 2, pcm, 2 * RATE, 1, RATE);
  at = 0;
}
static void sample(int p, int sound, int mode, int release) { pad(p, UR_PAD_SOUND, sound); pad(p, UR_PAD_PLAY_MODE, mode); pad(p, UR_PAD_RELEASE, release); }
static void until(double seconds) {
  const int end = (int)(seconds * RATE), line = (block + 15) & ~15;
  while (at < end) {
    const signed char *s = (const signed char *)ah_ram + ur_render(&kit);
    int i;
    for (i = 0; i < kit.made; i++) { out[0][at + i] = (short)(s[i] * 64 + s[3 * line + i]); out[1][at + i] = (short)(s[line + i] * 64 + s[2 * line + i]); }
    at += kit.made;
  }
}
static double rms(const short *x, double from, double to) { double s = 0; int i, a = (int)(from * RATE), b = (int)(to * RATE); for (i = a; i < b; i++) s += (double)x[i] * x[i]; return sqrt(s / (b - a)); }
static double db(double a, double b) { return 20 * log10((a + 1e-3) / (b + 1e-3)); }
static double against(sound a, sound b, double from, double to) { return db(rms(a[0], from, to), rms(b[0], from, to)); }
static int same(sound a, sound b, double from, double to) { int i, c; for (c = 0; c < 2; c++) for (i = (int)(from * RATE); i < (int)(to * RATE); i++) if (a[c][i] != b[c][i]) return 0; return 1; }
/* How far two sounds are apart, against the level of the second */
static double apart(sound a, sound b, double from, double to) { double s = 0; int i, f = (int)(from * RATE), t = (int)(to * RATE); for (i = f; i < t; i++) s += (double)(a[0][i] - b[0][i]) * (a[0][i] - b[0][i]); return db(sqrt(s / (t - f)), rms(b[0], from, to)); }
static double jump(double from, double to) { int i, most = 0; for (i = (int)(from * RATE) + 1; i < (int)(to * RATE); i++) if (abs(out[0][i] - out[0][i - 1]) > most) most = abs(out[0][i] - out[0][i - 1]); return most; }
/* The level of what is above (top 1) or below (top 0) about 1 kHz */
static double band(int top, double from, double to) {
  static short x[MOST];
  double low = 0;
  int i;
  for (i = (int)(from * RATE); i < (int)(to * RATE); i++) { low += (out[0][i] - low) * .2; x[i] = (short)(top ? out[0][i] - low : low); }
  return rms(x, from, to);
}
/* Cycles in a second, from the upward zero crossings */
static double hertz(double from, double to) {
  double first = -1, last = 0;
  int i, n = 0;
  for (i = (int)(from * RATE) + 1; i < (int)(to * RATE); i++) if (out[0][i - 1] < 0 && out[0][i] >= 0) { last = i - (double)out[0][i] / (out[0][i] - out[0][i - 1]); if (first < 0) first = last; else n++; }
  return n ? n * RATE / (last - first) : 0;
}
static double cents(double hz) { return 1200 * log2((hz + 1e-9) / 300); }
static void keep(void) { memcpy(plain, out, sizeof out); }

/* A one-shot of a sound with one group control */
static void shot(int sound, int id, int value) { start(); sample(0, sound, UR_PLAY_ONESHOT, 255); if (id >= 0) group(id, value); ur_note_on(&kit, 0, 100); until(1.9); }
static void preset(int number, int pressure) {
  start(); pad(0, UR_PAD_SOURCE, 1); pad(0, UR_PAD_SYNTH_PRESET, number); pad(0, UR_PAD_PLAY_MODE, UR_PLAY_KEY);
  ur_note_on(&kit, 0, 100); until(.2); ur_pressure(&kit, 0, pressure); until(1);
}
/* A loop, and at .6 a silent One-shot of .3 s of its mute group: only the loop is heard */
static void choke(int sound, int mute, int timed) {
  start(); sample(0, sound, UR_PLAY_LOOP, 255); pad(0, UR_PAD_TIME_MODE, timed); sample(1, 1, UR_PLAY_ONESHOT, 255); pad(1, UR_PAD_AMPLITUDE, 0); pad(1, UR_PAD_TRIM_LENGTH, RATE * 3 / 10);
  pad(0, UR_PAD_MUTE_GROUP, mute); pad(1, UR_PAD_MUTE_GROUP, mute);
  ur_note_on(&kit, 0, 100); until(.6); ur_note_on(&kit, 1, 100); until(2.9);
}
static void pedal(int synth, int on) {
  start(); if (synth) { pad(0, UR_PAD_SOURCE, 1); pad(0, UR_PAD_SYNTH_PRESET, 1); } sample(0, 2, UR_PLAY_KEY, 0);
  if (on) ur_sustain(&kit, 1);
  ur_note_on(&kit, 0, 100); until(.3); ur_note_off(&kit, 0); until(1);
}

int main(int argc, char **argv) {
  double a, b;
  int i;
  block = atoi(argv[argc - 1]);

  /* Low Pass and High Pass */
  shot(1, -1, 0); keep(); a = band(1, .2, 1.8); b = band(0, .2, 1.8);
  shot(1, UR_GROUP_LOW_PASS, 100); say("low pass 100: the highs, dB", db(band(1, .2, 1.8), a), -60, -6);
  shot(1, UR_GROUP_LOW_PASS, 200); say("low pass 200: the lows stay, dB", db(band(0, .2, 1.8), b), -1.5, 1.5);
  shot(1, UR_GROUP_HIGH_PASS, 200); say("high pass 200: the lows, dB", db(band(0, .2, 1.8), b), -60, -5);
  shot(1, UR_GROUP_HIGH_PASS, 100); say("high pass 100: the highs stay, dB", db(band(1, .2, 1.8), a), -1.5, 1.5);
  start(); sample(12, 1, UR_PLAY_ONESHOT, 255); group(UR_GROUP_LOW_PASS, 0); ur_note_on(&kit, 12, 100); until(1.9);
  for (i = 0; i < at; i++) if (out[0][i] != plain[0][i]) break;
  say("low pass 0 of group A leaves group B as it was", i == at, 1, 1);
  shot(2, -1, 0); a = jump(.1, 1.8);
  start(); sample(0, 2, UR_PLAY_ONESHOT, 255); ur_note_on(&kit, 0, 100); until(.5); group(UR_GROUP_LOW_PASS, 200); until(1); group(UR_GROUP_LOW_PASS, 255); until(1.9);
  say("low pass on and off: the largest step against the tone", jump(.1, 1.8) / a, .5, 1.1);
  shot(2, -1, 0); keep(); start(); sample(0, 2, UR_PLAY_ONESHOT, 255); ur_note_on(&kit, 0, 100); until(.5); group(UR_GROUP_LOW_PASS, 200); until(1); group(UR_GROUP_LOW_PASS, 255); until(1.9);
  say("low pass back to 255: the same sound again", same(out, plain, 1.4, 1.9), 1, 1);
  for (i = 0; i < 2; i++) {
    start(); sample(0, 1, UR_PLAY_ONESHOT, 255); master(UR_MASTER_EFFECTS, 1 << (UR_FX_DISTORTION - 1)); master(UR_MASTER_EFFECT_SOLO, 1); group(UR_GROUP_EFFECT_SEND, 255); if (i) group(UR_GROUP_LOW_PASS, 60);
    ur_note_on(&kit, 0, 100); until(1); if (!i) a = band(1, .2, .9);
  }
  say("low pass 60 is in the send too: the highs, dB", db(band(1, .2, .9), a), -60, -6);

  /* bend, vibrato */
  shot(2, -1, 0); keep(); say("the tone, cents", cents(hertz(.5, 1.5)), -3, 3);
  start(); sample(0, 2, UR_PLAY_ONESHOT, 255); ur_note_on(&kit, 0, 100); until(.5); ur_bend(&kit, 8191); until(1); a = cents(hertz(.6, .95)); ur_bend(&kit, -8192); until(1.5); b = cents(hertz(1.1, 1.45)); ur_bend(&kit, 0); until(1.9);
  say("bend up, cents", a, 195, 205); say("bend down, cents", b, -205, -195); say("bend back, cents", cents(hertz(1.6, 1.85)), -3, 3);
  for (i = 0; i < 2; i++) {
    int n; double high = -999, low = 999;
    start(); sample(0, 2, UR_PLAY_ONESHOT, 255); if (i) ur_modulation(&kit, -1, 255); else group(UR_GROUP_MODULATION, 255);
    ur_note_on(&kit, 0, 100); until(1.9);
    for (n = 0; n < 150; n++) { a = cents(hertz(.2 + n * .01, .2 + n * .01 + .02)); high = fmax(high, a); low = fmin(low, a); }
    say(i ? "modulation wheel: highest, cents" : "group modulation: highest, cents", high, 35, 60); say("modulation: lowest, cents", low, -60, -35); say("modulation: the middle, cents", cents(hertz(.2, 1.65)), -6, 6);
  }

  /* pressure */
  preset(9, 0); keep(); a = hertz(.3, 1); preset(9, 255); say("pressure on siren 9: higher, cents", 1200 * log2(hertz(.3, 1) / a), 300, 1500); say("pressure: nothing before it", same(out, plain, 0, .19), 1, 1);
  preset(8, 0); a = hertz(.3, 1); preset(8, 255); say("pressure on siren 8: higher, cents", 1200 * log2(hertz(.3, 1) / a), 100, 1500);
  preset(1, 0); keep(); preset(1, 255); say("pressure on a preset without it changes nothing", same(out, plain, 0, 1), 1, 1);
  shot(2, -1, 0); keep(); start(); sample(0, 2, UR_PLAY_ONESHOT, 255); ur_pressure(&kit, -1, 255); ur_note_on(&kit, 0, 100); until(1.9); say("pressure on a sample changes nothing", same(out, plain, 0, 1.9), 1, 1);

  /* sustain */
  for (i = 0; i < 2; i++) {
    pedal(i, 0); a = rms(out[0], .9, 1); pedal(i, 1); say(i ? "sustain, synth: without the pedal" : "sustain, sample: without the pedal", a, 0, 1);
    say("sustain: with the pedal", rms(out[0], .9, 1), 100, 8191); ur_sustain(&kit, 0); until(2.5); say("sustain: pedal up, silent", rms(out[0], 2.3, 2.5), 0, 0); say("sustain: no voice hangs", ur_sounding(&kit, 0), 0, 0);
    pedal(i, 1); ur_all_off(&kit); until(1.5); say("sustain: all off ends it", rms(out[0], 1.4, 1.5), 0, 0);
    ur_note_on(&kit, 0, 100); until(1.7); ur_note_off(&kit, 0); until(2.5); say("sustain: all off lifts the pedal", rms(out[0], 2.3, 2.5), 0, 0);
  }

  start(); sample(0, 2, UR_PLAY_KEY, 0); ur_sustain(&kit, 1); ur_song_on(&kit, 0, 100); until(.3); ur_note_off(&kit, 0); until(1); say("sustain: a note of the song ends as written", rms(out[0], .5, 1), 0, 0);

  /* Time */
  shot(2, -1, 0); keep(); a = jump(.1, 1.8); shot(2, UR_GROUP_TIME, 127);
  say("time 127, one-shot: the first half is as it was", same(out, plain, 0, .98), 1, 1); say("time 127, one-shot: then silent", rms(out[0], 1.02, 1.9), 0, 0); say("time 127, one-shot: the largest step against the tone", jump(.1, 1.8) / a, 0, 1.2);
  for (i = 0; i < 3; i++) {
    int n;
    for (n = 0; n < 2; n++) { start(); sample(0, 2, UR_PLAY_LOOP, 255); pad(0, UR_PAD_TIME_MODE, i); if (n) group(UR_GROUP_TIME, 127); ur_note_on(&kit, 0, 100); until(2.9); if (!n) { keep(); a = jump(.1, 1.9); } }
    printf("time mode %d: ", i); say("time 127, loop: the first half", same(out, plain, .1, .97), 1, 1); say("time 127, loop: silent", rms(out[0], 1.03, 1.97), 0, 0); say("time 127, loop: the next round is in its place, dB", apart(out, plain, 2.02, 2.9), -200, -40); say("time 127, loop: the largest step going down", jump(.9, 1.1) / a, 0, 1.2);
  }

  /* the choke: .6 + .3 = .9, the next half beat of 120 BPM is at 1.0 */
  for (i = 0; i < 3; i++) {
    choke(2, 0, i); keep(); a = jump(.1, 1.9); choke(2, 1, i);
    printf("time mode %d: ", i); say("choke: before", same(out, plain, 0, .59), 1, 1); say("choke: silent under the One-shot", rms(out[0], .63, .9), 0, 0); say("choke: silent until the half beat", rms(out[0], .9, .995), 0, 1);
    say("choke: back within 6 ms, in its place, dB", apart(out, plain, 1.006, 2.9), -200, -40); say("choke: the largest step against the tone", jump(.1, 1.9) / a, 0, 1.2);
  }
  puts("end|0|0|0");
  return 0;
}
`;

/** The 68k and its host, compiled without the checks: they are not what is tested. */
const FLAGS = ['-std=gnu99', '-O2', '-DMUSASHI_CNF="m68kconf_host.h"', '-DAH_RAM_SIZE=0x800000u', '-I', MUSASHI, '-I', HOST, '-I', PAULA];

beforeAll(() => {
  if (!existsSync(VASM)) return;
  dir = mkdtempSync(join(tmpdir(), 'ting-extras-'));
  const at = (name: string) => join(dir, name), run = (program: string, args: string[], cwd = dir) => execFileSync(program, args, { cwd, stdio: 'pipe' });
  mkdirSync(at('o'));
  run('cc', ['-O2', '-w', '-o', at('m68kmake'), join(MUSASHI, 'm68kmake.c')]);
  run(at('m68kmake'), [dir, join(MUSASHI, 'm68k_in.c')]);
  run(VASM, ['-quiet', '-m68020', '-no-opt', '-Fbin', '-o', at('hy_core.bin'), 'hy_core.s'], HYBRID);
  writeFileSync(at('hy_core_bin.h'), `static const unsigned char g_hy_core[] = {${[...readFileSync(at('hy_core.bin'))].join(',')}};\n`);
  writeFileSync(at('extras.c'), SOURCE);
  run('cc', [...FLAGS, '-w', '-I', dir, '-c', join(MUSASHI, 'm68kcpu.c'), at('m68kops.c'), join(MUSASHI, 'softfloat/softfloat.c'),
    join(HOST, 'amiga_host.c'), join(PAULA, 'paula_soft.c')], at('o'));
  run('cc', [...FLAGS, '-Wall', '-Wno-deprecated-declarations', '-fsanitize=address,signed-integer-overflow,bounds,integer-divide-by-zero',
    '-fno-sanitize-recover=all', '-I', dir, '-I', CORE, '-o', at('extras'), at('extras.c'),
    ...['ur_kit.c', 'ur_fx.c', 'ur_live.c', 'ur_punch.c', 'ur_voice.c', 'ur_pack.c', 'tinfl.c'].map((name) => join(CORE, name)),
    ...['m68kcpu.o', 'm68kops.o', 'softfloat.o', 'amiga_host.o', 'paula_soft.o'].map((name) => join(dir, 'o', name)), '-lm']);
}, 300_000);
afterAll(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

describe.skipIf(!existsSync(VASM))('Up Rough Ting, group controls, choke and keyboard controllers', () => {
  it.each([[32, 'the browser'], [572, 'the Amiga']])('blocks of %i samples (%s)', (block) => {
    const lines = execFileSync(join(dir, 'extras'), [String(block)], { encoding: 'utf8' }).trim().split('\n').map((line) => line.split('|'));
    expect(lines.at(-1)?.[0]).toBe('end');
    const wrong = lines.filter(([, is, low, high]) => !(Number(is) >= Number(low) && Number(is) <= Number(high)));
    expect(wrong.map((line) => line.join(' | '))).toEqual([]);
  }, 600_000);
});
