/** The live loop: the last bar of the output, caught and played round. The first C program runs the stage alone, where each sample is known; the
 *  second the whole kit on the real 68k core. They print `what|measured|lowest|highest`. Needs vasmm68k_mot, as amigaHybridCore. */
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

const STAGE = String.raw`
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include "ur_live.h"
#define RATE 28604
#define BEAT (1ull << 40)
enum { MOST = 1200000 };
static ur_live_stage live;
static short tape[UR_LIVE_FRAMES * 2], in[MOST], out[2][MOST];
static unsigned long long clock_, pace, bar = 4 * BEAT;
static int at, block, tempo;

static void say(const char *what, double is, double low, double high) { printf("%s, %d BPM, block %d|%.4f|%.4f|%.4f\n", what, tempo / 100, block, is, low, high); }
static void speed(int to) { tempo = to; pace = ((unsigned long long)to << 40) / (6000ull * RATE); }
static void start(int to) { ur_live_init(&live, tape); speed(to); clock_ = 0; at = 0; }
/* quiet: the music goes under the loop, as the gates of the kit do it */
static void run(int n) {
  static int gate = 128;
  if (!at) gate = 128;
  while (n > 0) {
    const int made = n < block ? n : block;
    int i;
    for (i = 0; i < made; i++) {
      gate += live.state ? -(gate > 0) : gate < 128;
      out[0][at + i] = (short)(in[at + i] * gate / 128); out[1][at + i] = (short)(-in[at + i] * gate / 128);
    }
    ur_live_render(&live, out[0] + at, out[1] + at, made, clock_ % bar, bar, pace, 256);
    clock_ += pace * (unsigned)made; at += made; n -= made;
  }
}
static double apart(int a, int b, int n) { int i, most = 0; for (i = 0; i < n; i++) { const int d = abs(out[0][a + i] - out[0][b + i]); if (d > most) most = d; } return most; }
static double from_in(int a, int n) { int i, most = 0; for (i = 0; i < n; i++) { const int d = abs(out[0][a + i] - in[a + i]); if (d > most) most = d; } return most; }
static double jump(int a, int b) { int i, most = 0; for (i = a; i < b; i++) { const int d = abs(out[0][i] - out[0][i - 1]), e = abs(out[1][i] - out[1][i - 1]); if (d > most) most = d; if (e > most) most = e; } return most; }
static void noise(void) { unsigned s = 1; int i; for (i = 0; i < MOST; i++) { s = s * 1103515245u + 12345u; in[i] = (short)((int)(s >> 16 & 8191) - 4096); } }
static void tone(void) { int i; for (i = 0; i < MOST; i++) in[i] = (short)(6000 * sin(i * .0473)); }

int main(int argc, char **argv) {
  static const int tempos[2] = {8000, 13400}, bars[2] = {85812, 51231}; /* 4 x 60 x 28604 / BPM */
  int t, i, size;
  char what[90];
  block = argc > 1 ? atoi(argv[1]) : 32;
  for (t = 0; t < 2; t++) {
    const int bar_length = bars[t], catch_ = 2 * bar_length + bar_length / 3;
    noise(); start(tempos[t]); run(catch_);
    say("the music is not touched before", from_in(0, catch_), 0, 0);
    ur_live_set(&live, UR_LIVE_ON); run(3 * bar_length);
    say("length in samples", live.loop, bar_length, bar_length);
    say("goes on at its place in the bar: away from the bar before", apart(catch_ + 200, catch_ + 200 - bar_length, bar_length - 400), 0, 0);
    say("each round as the one before", apart(catch_, catch_ + bar_length, bar_length), 0, 0);
    say("one sample off is something else", apart(catch_ + 200, catch_ + 201 + bar_length, 1000), 2000, 20000);
    i = at; ur_live_set(&live, UR_LIVE_OFF); run(bar_length);
    say("let go: the running music, to the sample", from_in(i + 128, bar_length - 128), 0, 0);
    /* pieces: each begins on its own part of the bar */
    for (size = 1; size <= 4; size++) {
      const int parts = 1 << size, begin = 77 * bar_length / 256;
      int p, wrong = 0, line, r;
      start(tempos[t]); run(2 * bar_length); ur_live_set(&live, UR_LIVE_ON); run(bar_length);
      ur_live_piece(&live, size, 77);
      line = 3 * bar_length; run(2 * bar_length);
      for (p = 1; p < 2 * parts; p++) {
        const int on = line + p / parts * bar_length + (p % parts * bar_length + parts - 1) / parts;
        for (r = 64; r < bar_length / parts; r++) wrong += out[0][on + r] != in[bar_length + (begin + r) % bar_length];
      }
      sprintf(what, "1/%d bar: samples that are not from its place", parts); say(what, wrong, 0, 0);
    }
    /* no click: a tone whose waves do not fit the bar. A crossfade of 64 samples between its two peaks adds at most .66 of its own step */
    tone(); start(tempos[t]); run(catch_); ur_live_set(&live, UR_LIVE_ON); run(2 * bar_length + 77);
    say("biggest step of the whole bar against the tone's own", jump(catch_ - 100, at) / jump(1, catch_ - 100), 0, 1.7);
    for (size = 1; size <= 4; size++) { i = at; ur_live_piece(&live, size, 40 * size); run(bar_length / 2 + 99); sprintf(what, "biggest step of 1/%d bar", 1 << size); say(what, jump(i, at) / jump(1, catch_ - 100), 0, 1.7); }
    i = at; ur_live_set(&live, UR_LIVE_OFF); run(5000); say("biggest step on the way out", jump(i, at) / jump(1, 5000), 0, 1.7);
    ur_live_set(&live, UR_LIVE_ON); run(2 * bar_length); say("caught again within the bar", jump(i, at) / jump(1, 5000), 0, 1.7);
    /* the song starts within the bar, and another tempo comes, before the catch */
    start(tempos[t]); run(bar_length + 7000); clock_ = 0; run(9000); ur_live_set(&live, UR_LIVE_ON); run(2 * bar_length); say("caught after a start of the song", jump(1, at) / jump(1, bar_length), 0, 1.7);
    start(tempos[t]); run(2 * bar_length); speed(12000); run(9000); ur_live_set(&live, UR_LIVE_ON); run(130000); say("caught after a new tempo", jump(1, at) / jump(1, bar_length), 0, 1.7);
    /* the clock moves up a little: the recording goes on inside what the join of the two takes has just changed */
    double most = 0;
    for (i = 10; i < 60; i += 7) { start(tempos[t]); run(2 * bar_length + 5000 + 31 * i); clock_ += i * pace; run(bar_length / 2); size = at; ur_live_set(&live, UR_LIVE_ON); run(2 * bar_length); if (jump(size, at) > most) most = jump(size, at); }
    say("caught after small moves of the clock", most / jump(1, bar_length), 0, 1.7);
    /* another piece, 32 samples before one begins */
    start(tempos[t]); run(2 * bar_length); ur_live_set(&live, UR_LIVE_ON); run(bar_length); ur_live_piece(&live, 4, 0); run(2000); i = at;
    for (size = 1; size < 30; size++) { run(live.next - live.place - 32); ur_live_piece(&live, 4, size * 53 % 256); run(1000); }
    say("biggest step when the start moves", jump(i, at) / jump(1, bar_length), 0, 1.7);
    start(tempos[t]); run(2 * bar_length + bar_length / 4); clock_ = 0; ur_live_set(&live, UR_LIVE_ON); run(3000);
    say("caught in the block of a start of the song: at the place of the clock", live.place, 2992, 3008);
    start(tempos[t]); run(2 * bar_length); ur_live_set(&live, UR_LIVE_ON); run(3000); i = live.loop; speed(8000); run(5000); say("a tempo later on does not change it", live.loop, i, i);
  }
  /* a second loop soon after the first: a full bar of what was heard since, and nothing of the first */
  noise(); start(8000); run(2 * 85812); ur_live_set(&live, UR_LIVE_ON); run(85812); ur_live_set(&live, UR_LIVE_OFF); run(20000);
  ur_live_set(&live, UR_LIVE_ON); run(2 * 85812); say("caught again soon: the bar before", apart(at - 60000, at - 60000 - 85812, 60000), 0, 0);
  for (i = at - 85812, t = 0; i < at; i++) t += out[0][i] != in[i - 85812] && out[0][i] != in[i - 2 * 85812];
  say("caught again soon: samples of an older bar", t, 0, 300);
  noise(); start(4000); run(300000); ur_live_set(&live, UR_LIVE_ON); run(200000);
  say("a bar that does not fit is halved", live.loop, 85812, 85812);
  say("and is still a loop", apart(301000, 301000 + 85812, 80000), 0, 0);
  puts("end|0|0|0");
  return 0;
}`;

const KIT = String.raw`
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
enum { MOST = 900000 };
static ur_kit kit;
static int block, at;
static short out[MOST + 600], kept[MOST + 600];
static int hit[64], kept_hit[64]; /* the sample each beat began on: the first block after it, and a fade makes shorter blocks */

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
static void start(void) {
  static short pcm[28604];
  unsigned s = 1;
  int i, pad;
  ah_reset(48000);
  memset(ah_ram, 0x55, AH_RAM_SIZE);
  memcpy(ah_ram + 0x1000, g_hy_core, sizeof g_hy_core);
  ah_wr16(0x400, 0x4E72); ah_wr16(0x402, 0x2700);
  if (!ur_init(&kit, ah_ram, 0x40000, TOP - 0x1000, block, call68k, 0)) puts("starts|0|1|1");
  for (i = 0; i < 28604; i++) { s = s * 1103515245u + 12345u; pcm[i] = (short)(((int)(s >> 16 & 0x7fff) - 16384) / 2 * (i < 9000 ? 9000 - i : 0) / 9000); }
  for (pad = 0; pad < 2; pad++) { ur_load_sample(&kit, pad + 1, pcm, 28604, 1, RATE); ur_set(&kit, UR_BLOCK_PAD, pad, UR_PAD_SOUND, pad + 1); }
  at = 0;
}
/* The song: 80 BPM, pad 0 on each beat (21453 samples) while it runs. The blocks end on the beat, as the wrapper's 32 nearly do. */
static int song = 1;
static void until(int end) {
  while (at < end) {
    const int line = (block + 15) & ~15;
    const signed char *s;
    int i;
    static int beat;
    if (!at) beat = 0;
    if (song && at >= beat * 21453) { ur_clock(&kit, (ur_beats)(beat % 4) << 40, 8000, 4, 1); ur_song_on(&kit, 0, 127); hit[beat++] = at; }
    s = (const signed char *)ah_ram + ur_render(&kit);
    for (i = 0; i < kit.made; i++, at++) out[at] = (short)(s[i] * 64 + s[3 * line + i]);
  }
}
static double rms(int a, int b) { double s = 0; int i; for (i = a; i < b; i++) s += (double)out[i] * out[i]; return sqrt(s / (b - a)); }
/* the hits from a beat on against the same ones of a song that nobody touched, the first without its first samples; the sound is 9000 long */
static double apart(int beat, int skip) {
  int i, most = 0;
  for (; beat < 31; beat++, skip = 0) for (i = skip; i < 9000; i++) { const int d = abs(out[hit[beat] + i] - kept[kept_hit[beat] + i]); if (d > most) most = d; }
  return most;
}
enum { BAR = 85812 };

int main(int argc, char **argv) {
  double one;
  block = argc > 1 ? atoi(argv[1]) : 32;
  start(); until(8 * BAR); memcpy(kept, out, sizeof kept); memcpy(kept_hit, hit, sizeof hit); one = rms(BAR, 2 * BAR);
  /* caught in the second bar, let go in the middle of a later one */
  start(); until(2 * BAR + 30000); ur_live(&kit, UR_LIVE_ON); until(4 * BAR);
  say("the loop is as loud as the song, not the song twice", rms(3 * BAR, 4 * BAR) / one, .97, 1.03);
  ur_note_on(&kit, 1, 127); until(4 * BAR + 12000);
  say("a pad over it is heard", rms(4 * BAR + 100, 4 * BAR + 9000) / rms(3 * BAR + 100, 3 * BAR + 9000), 1.2, 3);
  until(5 * BAR + 23000); ur_live(&kit, UR_LIVE_OFF); until(8 * BAR);
  say("let go at once: away from the song that nobody touched", apart(21, 2000), 0, 8);
  /* on the bar line */
  start(); until(2 * BAR + 30000); ur_live(&kit, UR_LIVE_ON); until(4 * BAR + 30000); ur_live(&kit, UR_LIVE_LEAVE); until(4 * BAR + 80000);
  say("leaves on the bar: still there before it", kit.live.state, UR_LIVE_LEAVE, UR_LIVE_LEAVE);
  /* blocks of 572 set the clock up to 571 late, which the kit follows softly: its bar line is late too, and the loop fades on the hit */
  until(5 * BAR + (block > 64 ? 2000 : 32)); say("gone on the line", kit.live.loop, 0, 0);
  until(8 * BAR); say("the first hit is whole", apart(20, block > 64 ? 700 : 0), 0, 8);
  /* the player jumps over the end of the bar */
  start(); until(2 * BAR + 30000); ur_live(&kit, UR_LIVE_ON); until(4 * BAR + 80000); ur_live(&kit, UR_LIVE_LEAVE); until(4 * BAR + 81000);
  ur_clock(&kit, (ur_beats)1 << 37, 8000, 4, 1); until(at + 2 * block + 256); say("a jump over the line ends it too", kit.live.loop, 0, 0);
  /* the song stops, the loop goes on; all off ends it */
  start(); until(3 * BAR); ur_live(&kit, UR_LIVE_ON); until(3 * BAR + 20000); song = 0; ur_song_stop(&kit); until(6 * BAR);
  say("the song stopped: the loop is as loud as before", rms(5 * BAR, 6 * BAR) / one, .97, 1.03);
  ur_all_off(&kit); until(6 * BAR + 2000); say("all off ends it", rms(6 * BAR + 700, 6 * BAR + 2000), 0, 0);
  puts("end|0|0|0");
  return 0;
}`;

const FLAGS = ['-std=c99', '-O2', '-DMUSASHI_CNF="m68kconf_host.h"', '-DAH_RAM_SIZE=0x800000u', `-I${MUSASHI}`, `-I${HOST}`, `-I${PAULA}`];
const CHECKS = ['-Wall', '-Wno-deprecated-declarations', '-fsanitize=address,signed-integer-overflow,bounds,integer-divide-by-zero', '-fno-sanitize-recover=all'];

describe.skipIf(!existsSync(VASM))('Up Rough Ting live loop', () => {
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'ting-live-'));
    const at = (name: string) => join(dir, name), run = (program: string, args: string[], cwd = dir) => execFileSync(program, args, { cwd, stdio: 'pipe' });
    mkdirSync(at('o'));
    run('cc', ['-O2', '-w', '-o', at('m68kmake'), join(MUSASHI, 'm68kmake.c')]);
    run(at('m68kmake'), [dir, join(MUSASHI, 'm68k_in.c')]);
    run(VASM, ['-quiet', '-m68020', '-no-opt', '-Fbin', '-o', at('hy_core.bin'), 'hy_core.s'], HYBRID);
    writeFileSync(at('hy_core_bin.h'), `static const unsigned char g_hy_core[] = {${[...readFileSync(at('hy_core.bin'))].join(',')}};\n`);
    writeFileSync(at('stage.c'), STAGE);
    writeFileSync(at('kit.c'), KIT);
    run('cc', [...FLAGS, '-w', '-I', dir, '-c', join(MUSASHI, 'm68kcpu.c'), at('m68kops.c'), join(MUSASHI, 'softfloat/softfloat.c'),
      join(HOST, 'amiga_host.c'), join(PAULA, 'paula_soft.c')], at('o'));
    run('cc', ['-std=c99', '-O2', ...CHECKS, '-I', CORE, '-o', at('stage'), at('stage.c'), join(CORE, 'ur_live.c'), '-lm']);
    run('cc', [...FLAGS, ...CHECKS, '-I', dir, '-I', CORE, '-o', at('kit'), at('kit.c'),
      ...['ur_kit.c', 'ur_fx.c', 'ur_live.c', 'ur_punch.c', 'ur_voice.c', 'ur_pack.c', 'tinfl.c'].map((name) => join(CORE, name)),
      ...['m68kcpu.o', 'm68kops.o', 'softfloat.o', 'amiga_host.o', 'paula_soft.o'].map((name) => join(dir, 'o', name)), '-lm']);
  }, 300_000);
  afterAll(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

  it.each([['stage', 32, 40], ['stage', 571, 40], ['kit', 32, 9], ['kit', 64, 9], ['kit', 572, 9]])('keeps the bar, its place and the music under it: %s, block %i', (program, block, least) => {
    const lines = execFileSync(join(dir, program as string), [String(block)], { encoding: 'utf8' }).trim().split('\n').map((line) => line.split('|'));
    expect(lines.at(-1)?.[0]).toBe('end');
    expect(lines.length).toBeGreaterThan(least as number);
    const wrong = lines.filter(([, is, low, high]) => !(Number(is) >= Number(low) && Number(is) <= Number(high)));
    expect(wrong.map((line) => line.join(' | '))).toEqual([]);
  }, 300_000);
});
