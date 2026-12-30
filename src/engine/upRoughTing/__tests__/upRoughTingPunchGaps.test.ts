/** Stutter and Beat Repeat pressed between two drum hits repeat the hit and not the gap. Measured in C: the program below prints
 *  `what|measured|lowest|highest`; levels are dB of the held sound against the loudest stretch of one slice in the last beat. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const CORE = resolve(__dirname, '../../../../up-rough-ting/core');
let dir = '';
let program = '';

const SOURCE = String.raw`
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "ur_punch.h"
#define R 28604
#define BEAT 13730 /* samples, 125 beats a minute */
#define MOST (BEAT * 16)
#define ONE_BEAT (1ull << 40)
static ur_punch_stage p;
static int memory[UR_PUNCH_MEMORY / 4];
static short in[2][MOST + BEAT], out[2][MOST + BEAT];
static int now;

/* the same noise on every machine: rand() of the C library is another one on each */
static unsigned seed = 1;
static int noise(void) { seed = seed * 1103515245u + 12345u; return (int)(seed >> 16 & 0x7fff); }
static void say(const char *what, double is, double low, double high) { printf("%s|%.4f|%.4f|%.4f\n", what, is, low, high); }
static void start(void) { ur_punch_init(&p, memory, R); memset(in, 0, sizeof in); now = 0; }
static void play(int to) {
  const unsigned long long pace = ONE_BEAT / BEAT + 1;
  while (now < to) {
    const int n = to - now < 32 ? to - now : 32;
    memcpy(out[0] + now, in[0] + now, n * sizeof(short)); memcpy(out[1] + now, in[1] + now, n * sizeof(short));
    ur_punch_render(&p, out[0] + now, out[1] + now, n, pace * (unsigned)now % (4 * ONE_BEAT), 4 * ONE_BEAT, pace);
    now += n;
  }
}
/* a drum: noise that is 60 dB down after .1 s, each time the same */
static void hit(int at, double level) {
  int i;
  seed = 1;
  for (i = 0; i < R / 10; i++) { const int v = (int)((noise() % 16384 - 8192) * level * exp(-6.9 * i / (R / 10))); in[0][at + i] = (short)v; in[1][at + i] = (short)(v / 2); }
}
static double rms(const short *x, int from, int n) { double s = 0; int i; for (i = 0; i < n; i++) s += (double)x[from + i] * x[from + i]; return sqrt(s / n) + 1e-3; }
/* the held sound, half a beat after the press and two beats long, against the loudest slice of the beat before the press */
static double held(int press, int slice) {
  double most = 0; int at;
  for (at = press - BEAT; at + slice <= press; at += 50) if (rms(in[0], at, slice) > most) most = rms(in[0], at, slice);
  return 20 * log10(rms(out[0], press + BEAT / 2, 2 * BEAT) / most);
}
/* How many samples the drum on the beat at 'at' comes early or late: where the sound is most like the drum put in. The first 100
 * samples are left out, there the slice fades in. */
static int late(int at) {
  const short *drum = in[0] + 4 * BEAT; double most = 0; int i, lag, best = 9999;
  for (lag = -150; lag <= 150; lag++) { double same = 0; for (i = 100; i < 250; i++) same += (double)out[0][at + i + lag] * drum[i]; if (same > most) { most = same; best = lag; } }
  return best;
}

int main(void) {
  static const char *names[2] = {"stutter", "beat repeat"};
  static const int punch[2] = {UR_PUNCH_STUTTER, UR_PUNCH_BEAT_REPEAT};
  char what[120];
  int k, i, j, d;

  /* a drum on each beat; and one that is early or late by 10 ms */
  for (d = -1; d < 2; d++) for (k = 0; k < 2; k++) for (i = 0; i < 4; i++) for (j = 0; j < 8; j++) {
    const int press = 5 * BEAT + BEAT * j / 8 + 700, slice = BEAT >> (k ? i : i + 2);
    int b;
    start(); for (b = 1; b < 16; b++) hit(b * BEAT + d * 286, .8);
    play(press); ur_punch_set(&p, punch[k], 32 + i * 64); play(press + 3 * BEAT);
    snprintf(what, sizeof what, "%s, drum %d ms off the beat, step %d, pressed at %d/8: dB", names[k], d * 10, i, j);
    say(what, held(press, slice), -12, 6);
    if (!d) { snprintf(what, sizeof what, "%s, step %d, pressed at %d/8: in time", names[k], i, j); say(what, late(7 * BEAT), -4, 4); } /* a slice is not a whole number of samples */
  }
  /* one drum only, in the slice that runs at the press: it goes on to its end and is then repeated */
  for (k = 0; k < 2; k++) {
    start(); hit(5 * BEAT, .8); play(5 * BEAT + 900); ur_punch_set(&p, punch[k], 100); play(9 * BEAT);
    snprintf(what, sizeof what, "%s, the only drum has just begun: dB", names[k]); say(what, held(5 * BEAT + 900, 800) , -14, 6);
  }
  /* pressed harder while held: the drum is in the second half of the beat and stays heard at each step */
  for (i = 1; i < 4; i++) {
    int b; double level;
    start(); for (b = 1; b < 16; b++) hit(b * BEAT + BEAT * 5 / 8, .8);
    play(5 * BEAT + 200); ur_punch_set(&p, UR_PUNCH_BEAT_REPEAT, 32); play(7 * BEAT + 200);
    ur_punch_set(&p, UR_PUNCH_BEAT_REPEAT, 32 + i * 64); play(12 * BEAT);
    level = 20 * log10(rms(out[0], 9 * BEAT, 2 * BEAT) / rms(in[0], 5 * BEAT + BEAT * 5 / 8, BEAT >> i));
    snprintf(what, sizeof what, "beat repeat, pressed harder to step %d: dB", i); say(what, level, -12, 6);
  }
  /* a quiet drum after a loud one, 4 dB apart: the last one is repeated, not the loudest */
  { double a = 0, b = 0;
    start(); hit(4 * BEAT + BEAT / 4, .8); hit(4 * BEAT + BEAT / 2, .5); play(5 * BEAT - 100); ur_punch_set(&p, UR_PUNCH_STUTTER, 32); play(8 * BEAT);
    for (j = -4; j <= 4; j++) { /* a slice is not a whole number of samples */
      double same = 0; const short *from = in[0] + 4 * BEAT + BEAT / 2;
      for (i = 100, b = 0; i < 1000; i++) { same += (double)out[0][6 * BEAT + i] * from[i + j]; b += (double)from[i + j] * from[i + j]; }
      if (same / b > a) a = same / b;
    }
    say("the last drum and not the loudest", a, .9, 1.1); }
  /* silence stays silence */
  for (k = 0; k < 2; k++) {
    start(); hit(BEAT, .8); play(5 * BEAT + 3000); ur_punch_set(&p, punch[k], 128); play(8 * BEAT);
    snprintf(what, sizeof what, "%s: silence in the last beat stays silent", names[k]); say(what, rms(out[0], 5 * BEAT + 3000, 2 * BEAT), 0, .01);
  }
  printf("end|0|0|0\n");
  return 0;
}
`;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'ur-punch-gaps-'));
  program = join(dir, 'gaps');
  writeFileSync(`${program}.c`, SOURCE);
  execFileSync('cc', ['-std=c99', '-O2', '-Wall', '-fsanitize=address,signed-integer-overflow,bounds,integer-divide-by-zero',
    '-fno-sanitize-recover=all', '-I', CORE, '-o', program, join(CORE, 'ur_voice.c'), join(CORE, 'ur_punch.c'), `${program}.c`, '-lm'], { stdio: 'pipe' });
}, 120_000);
afterAll(() => { rmSync(dir, { recursive: true, force: true }); });

describe('Up Rough Ting stutter and beat repeat between two drum hits', () => {
  it('repeat the last hit in time, and keep silence silent', () => {
    const lines = execFileSync(program, { encoding: 'utf8' }).trim().split('\n').map((line) => line.split('|'));
    expect(lines.at(-1)?.[0]).toBe('end');
    const wrong = lines.filter(([, is, low, high]) => !(Number(is) >= Number(low) && Number(is) <= Number(high)));
    expect(wrong.map((line) => line.join(' | '))).toEqual([]);
  }, 300_000);
});
