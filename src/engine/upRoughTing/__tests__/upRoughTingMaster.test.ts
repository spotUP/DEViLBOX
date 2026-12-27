/** Effect Solo, the output compressor and the sidechain, on the real 68k core. The C program below prints
 *  `what|measured|lowest|highest`; the address and overflow checks of the compiler stop it at the first number that wraps.
 *  Needs vasmm68k_mot, as upRoughTingLayerOut. That sample pads sound as before without them: upRoughTingSynthPads. */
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
static int block, at, hit[2];
static sound out, plain, other;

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
static void send(int group, int value) { ur_set(&kit, UR_BLOCK_GROUP, group, UR_GROUP_EFFECT_SEND, value); }
static void pad(int p, int id, int value) { ur_set(&kit, UR_BLOCK_PAD, p, id, value); }
/* Pads 0, 1 (group A) and 12, 24 (B, C) play two seconds of noise; its second half is 24 dB softer on pad 24. */
static void start(void) {
  static const int pads[4] = {0, 1, 12, 24};
  static short pcm[2 * RATE];
  unsigned seed = 7;
  int i, p;
  ah_reset(48000);
  memset(ah_ram, 0x55, AH_RAM_SIZE);
  memcpy(ah_ram + 0x1000, g_hy_core, sizeof g_hy_core);
  ah_wr16(0x400, 0x4E72);
  ah_wr16(0x402, 0x2700);
  if (!ur_init(&kit, ah_ram, 0x40000, TOP - 0x1000, block, call68k, 0)) puts("starts|0|1|1");
  for (p = 0; p < 4; p++) {
    for (i = 0; i < 2 * RATE; i++) { seed = seed * 1103515245u + 12345u; pcm[i] = (short)(((int)(seed >> 16 & 0x7fff) - 16384) / (p == 3 && i >= RATE ? 16 : 1)); }
    ur_load_sample(&kit, p + 1, pcm, 2 * RATE, 1, RATE);
    pad(pads[p], UR_PAD_SOUND, p + 1); pad(pads[p], UR_PAD_PLAY_MODE, UR_PLAY_ONESHOT); pad(pads[p], UR_PAD_RELEASE, 255);
  }
  at = 0;
}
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
/* 4.5 to 6 ms after a hit, where a duck is at its deepest */
static double bottom(int n) { return against(out, plain, (hit[n] + 129.) / RATE, (hit[n] + 170.) / RATE); }
static int same(sound a, sound b, double from, double to) { int i, c; for (c = 0; c < 2; c++) for (i = (int)(from * RATE); i < (int)(to * RATE); i++) if (a[c][i] != b[c][i]) return 0; return 1; }
static int peak(void) { int i, c, most = 0; for (c = 0; c < 2; c++) for (i = 0; i < at; i++) if (abs(out[c][i]) > most) most = abs(out[c][i]); return most; }

/* Pad 12 sounds from 0; the pads of group A, which are silent, are hit at .3 and .5. */
static void ducking(int source, int targets, int length, int shape, int hits) {
  start(); pad(0, UR_PAD_AMPLITUDE, 0); pad(1, UR_PAD_AMPLITUDE, 0);
  master(UR_MASTER_DUCK_SOURCE, source); master(UR_MASTER_DUCK_TARGETS, targets); master(UR_MASTER_DUCK_LENGTH, length); master(UR_MASTER_DUCK_SHAPE, shape);
  ur_note_on(&kit, 12, 100); until(.3); hit[0] = at; if (hits & 1) ur_note_on(&kit, 0, 1); until(.5); hit[1] = at; if (hits & 2) ur_note_on(&kit, 1, 127); until(1.9);
}
/* A loud second and a soft one through the output compressor */
static void pressed(int drive, int speed, int volume) {
  start(); master(UR_MASTER_VOLUME, volume); master(UR_MASTER_MASTER_DRIVE, drive); master(UR_MASTER_MASTER_SPEED, speed);
  ur_note_on(&kit, 24, 127); until(1.9);
}

int main(int argc, char **argv) {
  double a, b, c;
  block = atoi(argv[argc - 1]);

  /* sidechain; without a duck the sound is the same to the bit */
  ducking(0, 0, 64, 128, 3); memcpy(plain, out, sizeof out);
  ducking(0, 15, 200, 0, 3); say("duck: no source changes nothing", same(out, plain, 0, 1.9), 1, 1);
  ducking(1, 0, 200, 0, 3); say("duck: no target changes nothing", same(out, plain, 0, 1.9), 1, 1);
  ducking(1, 4, 200, 0, 3); say("duck: another group as target changes nothing", same(out, plain, 0, 1.9), 1, 1);
  ducking(1, 2, 64, 128, 3); say("duck source: before the note", same(out, plain, 0, .29), 1, 1);
  say("duck source: at the bottom, dB", bottom(0), -200, -25);
  say("duck source: its other pad does nothing", same(out, plain, .5, 1.9), 1, 1);
  say("duck: over after its length", same(out, plain, .48, 1.9), 1, 1);
  ducking(2, 2, 64, 128, 3); say("duck source 2: the first pad does nothing", same(out, plain, 0, .49), 1, 1);
  say("duck source 2: at the bottom, dB", bottom(1), -200, -25);
  ducking(1, 2, 0, 128, 1); say("duck length 0: over in 80 ms", same(out, plain, .38, 1.9), 1, 1);
  ducking(1, 2, 255, 128, 1); a = against(out, plain, 1.05, 1.15); say("duck length 255: half way after .8 s, dB", a, -7.5, -4.5); say("duck length 255: near the end", against(out, plain, 1.8, 1.85), -1.2, -.1);
  ducking(1, 2, 255, 0, 1); b = against(out, plain, 1.05, 1.15); say("duck shape 0: back early, dB", b, -2, -.5);
  ducking(1, 2, 255, 255, 1); c = against(out, plain, 1.05, 1.15); say("duck shape 255: back late, dB", c, -21, -15);
  start(); master(UR_MASTER_DUCK_SOURCE, 1); ur_note_on(&kit, 0, 100); until(1); memcpy(other, out, sizeof out);
  start(); master(UR_MASTER_DUCK_SOURCE, 1); master(UR_MASTER_DUCK_TARGETS, 15); ur_note_on(&kit, 0, 100); until(1); say("duck: the source does not duck itself, dB", against(out, other, 0, .05), -.1, .1); say("duck: nor later", same(out, other, .05, 1), 1, 1);

  /* a loop as the source: its press ducks, a new trim and the press that ends it do not */
  for (c = 0; c < 2; c++) {
    start(); pad(0, UR_PAD_AMPLITUDE, 0); pad(0, UR_PAD_PLAY_MODE, UR_PLAY_LOOP); pad(0, UR_PAD_TIME_MODE, 0); master(UR_MASTER_DUCK_SOURCE, 1); master(UR_MASTER_DUCK_TARGETS, c ? 2 : 0);
    ur_note_on(&kit, 12, 100); until(.3); hit[0] = at; ur_note_on(&kit, 0, 100); until(.7); a = ur_sounding(&kit, 0) & 1; pad(0, UR_PAD_TRIM_LENGTH, 30000); until(1); ur_note_on(&kit, 0, 100); until(1.9);
    if (!c) memcpy(plain, out, sizeof out);
  }
  say("duck, a loop: it plays on", a, 1, 1); say("duck, a loop: its press, dB", bottom(0), -200, -25); say("duck, a loop: trim and the second press do nothing", same(out, plain, .6, 1.9), 1, 1);

  /* output compressor */
  pressed(0, 128, 255); memcpy(plain, out, sizeof out);
  pressed(0, 255, 255); say("speed without drive changes nothing", same(out, plain, 0, 1.9), 1, 1);
  pressed(128, 128, 255); a = against(out, plain, 1.4, 1.8); b = against(out, plain, .4, .9);
  say("drive 128: the soft part, dB", a, 3, 20); say("drive 128: soft comes nearer to loud, dB", a - b, 2, 20);
  pressed(255, 128, 255); c = against(out, plain, 1.4, 1.8); say("drive 255: more than 128, dB", c - a, 2, 20);
  say("drive 255: the peak", peak(), 3000, 8191);
  for (a = 0; a < 256; a += 255) {
    int i, full = 0;
    start(); master(UR_MASTER_MASTER_DRIVE, 255); master(UR_MASTER_MASTER_SPEED, (int)a); for (i = 0; i < 4; i++) { static const int all[4] = {0, 1, 12, 24}; pad(all[i], UR_PAD_AMPLITUDE, 200); ur_set(&kit, UR_BLOCK_GROUP, i, UR_GROUP_LEVEL, 255); }
    until(.1); ur_note_on(&kit, 0, 127); until(.3); ur_note_on(&kit, 1, 127); ur_note_on(&kit, 12, 127); ur_note_on(&kit, 24, 127); until(1.9);
    for (i = 0; i < at; i++) full += abs(out[0][i]) >= 8191;
    say(a ? "drive 255 on a loud song, fast: the peak" : "drive 255 on a loud song, slow: the peak", peak(), 5000, 8191); say("drive 255 on a loud song: samples at the limit", full, 0, 8);
  }
  pressed(255, 0, 255); a = against(out, plain, 1.05, 1.1); pressed(255, 255, 255); b = against(out, plain, 1.05, 1.1);
  say("speed: fast is back sooner after a loud part, dB", b - a, 3, 40);
  memcpy(other, out, sizeof out); pressed(255, 255, 127); say("drive: Volume stays a plain level, dB", against(out, other, .4, 1.8), -6.3, -5.7);

  /* effect solo, with the distortion: pad 12 is sent half, pad 0 is not sent */
  start(); ur_note_on(&kit, 0, 100); until(1); memcpy(plain, out, sizeof out);
  start(); master(UR_MASTER_EFFECT_SOLO, 1); ur_note_on(&kit, 0, 100); until(1); say("solo without an effect changes nothing", same(out, plain, 0, 1), 1, 1);
  start(); master(UR_MASTER_EFFECTS, 1 << (UR_FX_DISTORTION - 1)); send(1, 128); ur_note_on(&kit, 0, 100); until(.5); master(UR_MASTER_EFFECT_SOLO, 1); until(1);
  say("solo: a group without a send sounds before", rms(out[0], .3, .49), 100, 8191); say("solo: and is silent under it", rms(out[0], .55, 1), 0, 1);
  start(); master(UR_MASTER_EFFECTS, 1 << (UR_FX_DISTORTION - 1)); send(1, 255); ur_note_on(&kit, 12, 60); until(1); memcpy(other, out, sizeof out);
  start(); master(UR_MASTER_EFFECTS, 1 << (UR_FX_DISTORTION - 1)); send(1, 255); master(UR_MASTER_EFFECT_SOLO, 1); ur_note_on(&kit, 0, 100); ur_note_on(&kit, 12, 60); until(1);
  say("solo: what is sent is heard as without the rest", same(out, other, .1, 1), 1, 1);
  puts("end|0|0|0");
  return 0;
}
`;

/** The 68k and its host, compiled without the checks: they are not what is tested. */
const FLAGS = ['-std=gnu99', '-O2', '-DMUSASHI_CNF="m68kconf_host.h"', '-DAH_RAM_SIZE=0x800000u', '-I', MUSASHI, '-I', HOST, '-I', PAULA];

beforeAll(() => {
  if (!existsSync(VASM)) return;
  dir = mkdtempSync(join(tmpdir(), 'ting-master-'));
  const at = (name: string) => join(dir, name), run = (program: string, args: string[], cwd = dir) => execFileSync(program, args, { cwd, stdio: 'pipe' });
  mkdirSync(at('o'));
  run('cc', ['-O2', '-w', '-o', at('m68kmake'), join(MUSASHI, 'm68kmake.c')]);
  run(at('m68kmake'), [dir, join(MUSASHI, 'm68k_in.c')]);
  run(VASM, ['-quiet', '-m68020', '-no-opt', '-Fbin', '-o', at('hy_core.bin'), 'hy_core.s'], HYBRID);
  writeFileSync(at('hy_core_bin.h'), `static const unsigned char g_hy_core[] = {${[...readFileSync(at('hy_core.bin'))].join(',')}};\n`);
  writeFileSync(at('master.c'), SOURCE);
  run('cc', [...FLAGS, '-w', '-I', dir, '-c', join(MUSASHI, 'm68kcpu.c'), at('m68kops.c'), join(MUSASHI, 'softfloat/softfloat.c'),
    join(HOST, 'amiga_host.c'), join(PAULA, 'paula_soft.c')], at('o'));
  run('cc', [...FLAGS, '-Wall', '-Wno-deprecated-declarations', '-fsanitize=address,signed-integer-overflow,bounds,integer-divide-by-zero',
    '-fno-sanitize-recover=all', '-I', dir, '-I', CORE, '-o', at('master'), at('master.c'),
    ...['ur_kit.c', 'ur_fx.c', 'ur_live.c', 'ur_punch.c', 'ur_voice.c', 'ur_pack.c', 'tinfl.c'].map((name) => join(CORE, name)),
    ...['m68kcpu.o', 'm68kops.o', 'softfloat.o', 'amiga_host.o', 'paula_soft.o'].map((name) => join(dir, 'o', name)), '-lm']);
}, 300_000);
afterAll(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

describe.skipIf(!existsSync(VASM))('Up Rough Ting, solo, sidechain and output compressor', () => {
  it.each([[32, 'the browser'], [572, 'the Amiga']])('blocks of %i samples (%s)', (block) => {
    const lines = execFileSync(join(dir, 'master'), [String(block)], { encoding: 'utf8' }).trim().split('\n').map((line) => line.split('|'));
    expect(lines.at(-1)?.[0]).toBe('end');
    const wrong = lines.filter(([, is, low, high]) => !(Number(is) >= Number(low) && Number(is) <= Number(high)));
    expect(wrong.map((line) => line.join(' | '))).toEqual([]);
  }, 600_000);
});
