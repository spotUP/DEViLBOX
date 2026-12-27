/** The punch effects, measured in C: the program below prints `what|measured|lowest|highest`. The address and overflow checks of
 *  the compiler stop it at the first number that wraps. */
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
#define PI 3.14159265358979
#define R 28604
#define MOST (R * 12)
#define BEAT (1ull << 40)
static ur_punch_stage p;
static int memory[UR_PUNCH_MEMORY / 4];
static short in[2][MOST], out[2][MOST];
static unsigned long long clock_, pace, bar;
static int block = 32, now;

static void say(const char *what, double is, double low, double high) { printf("%s|%.4f|%.4f|%.4f\n", what, is, low, high); }
/* 125 beats a minute, so a beat is 13730 samples; four in a bar */
static void start(void) { ur_punch_init(&p, memory, R); pace = (unsigned long long)(BEAT * (125 / 60.) / R); bar = 4 * BEAT; clock_ = 0; now = 0; block = 32; }
static void play(double beats) {
  int n = (int)(beats * R * 60 / 125);
  while (n > 0) {
    const int part = n < block ? n : block;
    memcpy(out[0] + now, in[0] + now, part * sizeof(short)); memcpy(out[1] + now, in[1] + now, part * sizeof(short));
    ur_punch_render(&p, out[0] + now, out[1] + now, part, clock_ % bar, bar, pace);
    clock_ += pace * (unsigned)part; now += part; n -= part;
  }
}
static void tone(double hz, double level) { int i; for (i = 0; i < MOST; i++) in[0][i] = in[1][i] = (short)lrint(8191 * level * sin(2 * PI * hz * i / R)); }
static void noise(void) { int i; for (i = 0; i < MOST; i++) { in[0][i] = (short)(rand() % 8192 - 4096); in[1][i] = (short)(rand() % 8192 - 4096); } }
static int differs(int from, int n) { return memcmp(out[0] + from, in[0] + from, n * sizeof(short)) || memcmp(out[1] + from, in[1] + from, n * sizeof(short)); }
static double part_of(const short *x, double hz, int from, int n) {
  double s = 0, c = 0; int i;
  for (i = 0; i < n; i++) { const double w = .5 - .5 * cos(2 * PI * i / n), q = 2 * PI * hz * i / R; s += w * x[from + i] * sin(q); c += w * x[from + i] * cos(q); }
  return 4 * sqrt(s * s + c * c) / n / 8191;
}
static double rms(const short *x, int from, int n) { double s = 0; int i; for (i = 0; i < n; i++) s += (double)x[from + i] * x[from + i]; return sqrt(s / n) / 8191; }
/* how alike two stretches are: 1 = the same */
static double alike(const short *a, const short *b, int n) {
  double ab = 0, aa = 1, bb = 1; int i;
  for (i = 0; i < n; i++) { ab += (double)a[i] * b[i]; aa += (double)a[i] * a[i]; bb += (double)b[i] * b[i]; }
  return ab / sqrt(aa * bb);
}
/* the same in short pieces: the grains of the pitch turn the phase many times in a second */
static double near(const short *x, double hz, int from, int n) { double s = 0; int i; for (i = 0; i < 12; i++) s += part_of(x, hz, from + i * n / 12, n / 12); return s / 12; }
/* pitch of a tone from its upward crossings */
static double pitch_of(const short *x, int from, int n) {
  double first = -1, last = 0; int i, count = 0;
  for (i = from; i < from + n; i++) if (x[i] < 0 && x[i + 1] >= 0) { last = i + (double)-x[i] / (x[i + 1] - x[i]); if (first < 0) first = last; else count++; }
  return count ? count * R / (last - first) : 0;
}
static int jump_of(const short *x, int from, int n) { int i, most = 0; for (i = from; i < from + n; i++) if (abs(x[i] - x[i - 1]) > most) most = abs(x[i] - x[i - 1]); return most; }

int main(int argc, char **argv) {
  static const char *names[10] = {"stutter", "pitch fall", "bit reduction", "low pass", "high pass", "main effect", "beat repeat", "tape", "pan", "octave shift"};
  const double beat = R * 60 / 125.;
  char what[90];
  int i, k, a, b;
  (void)argc; (void)argv;

  /* Nothing held, and the empty pads: the sound itself. */
  start(); noise(); ur_punch_set(&p, 10, 255); ur_punch_set(&p, 11, 255); ur_punch_set(&p, -1, 255); play(4);
  say("untouched when nothing is held", differs(0, now), 0, 0);

  /* Stutter and beat repeat, hit late in the beat: the last whole slice again and again, on its place in the beat. */
  for (k = 0; k < 2; k++) for (i = 0; i < 4; i++) {
    const int slice = (int)(beat / (1 << (k ? i : i + 2)));
    int at, from;
    start(); noise(); play(3.1); from = now;
    ur_punch_set(&p, k ? UR_PUNCH_BEAT_REPEAT : UR_PUNCH_STUTTER, 32 + i * 64); play(4);
    for (at = 0; at + slice <= from; at += slice); /* the slice that runs at the press; in time, so whole slices from 0 */
    at = (int)((at / slice) * (beat / (1 << (k ? i : i + 2))));
    snprintf(what, sizeof what, "%s, step %d: the slice before the press, two slices on", names[k ? 6 : 0], i);
    { double best = 0, is; int o; for (o = -4; o <= 4; o++) { is = alike(out[0] + at + 2 * slice + 100, in[0] + at - slice + 100 + o, slice - 200); if (is > best) best = is; } say(what, best, .98, 1.01); }
    snprintf(what, sizeof what, "%s, step %d: not the sound that came in", names[k ? 6 : 0], i);
    say(what, fabs(alike(out[0] + at + 2 * slice, in[0] + at + 2 * slice, slice)), 0, .2);
  }
  /* held for longer than the recording */
  start(); noise(); play(2.5); ur_punch_set(&p, UR_PUNCH_BEAT_REPEAT, 1); play(16);
  { double best = 0, is; int o; for (o = -4; o <= 4; o++) { is = alike(out[0] + now - 9000, out[0] + now - 9000 - (int)(12 * beat) + o, 8000); if (is > best) best = is; } say("beat repeat, 16 beats on the same slice", best, .98, 1.01); }

  /* Pitch fall */
  for (i = 0; i < 2; i++) {
    start(); tone(880, .5); play(1); a = now; ur_punch_set(&p, UR_PUNCH_OCTAVE_DOWN, i ? 255 : 128); play(3);
    say(i ? "pitch fall, full: 440 of 880 Hz" : "pitch fall, half: 659 of 880 Hz", near(out[0], i ? 440 : 880 * (1 - 128 * .5 / 255), now - R / 2, R / 2) / .5, .5, 1.1);
    say("pitch fall: the old pitch", near(out[0], 880, now - R / 2, R / 2) / .5, 0, .05);
  }
  say("pitch fall: on the way after .05 s, Hz", pitch_of(out[0], a + R / 20, R / 50), 500, 860);

  /* Bit reduction: the steps left in the sound */
  for (i = 0; i < 2; i++) {
    static char seen[16384]; int steps = 0;
    start(); tone(200, 1); play(1); a = now; ur_punch_set(&p, UR_PUNCH_BIT_CRUSH, i ? 255 : 1); play(2);
    memset(seen, 0, sizeof seen); for (b = a + R / 10; b < now; b++) if (!seen[out[0][b] + 8192]) { seen[out[0][b] + 8192] = 1; steps++; }
    say(i ? "bit reduction, full: steps" : "bit reduction, light: steps", steps, i ? 7 : 120, i ? 9 : 130);
  }

  /* Low and high pass */
  for (i = 0; i < 2; i++) for (k = 0; k < 2; k++) {
    const double hz[2] = {100, 6000};
    double low, high; int full;
    start(); tone(hz[k], .5); play(1); ur_punch_set(&p, UR_PUNCH_LOW_PASS + i, 1); play(1); low = part_of(out[0], hz[k], now - R / 4, R / 4) / .5;
    ur_punch_set(&p, UR_PUNCH_LOW_PASS + i, 255); play(1); high = part_of(out[0], hz[k], now - R / 4, R / 4) / .5; full = i == k;
    snprintf(what, sizeof what, "%s, light, %.0f Hz", names[3 + i], hz[k]); say(what, low, full ? .6 : .02, full ? 1.5 : 1.2);
    snprintf(what, sizeof what, "%s, full, %.0f Hz", names[3 + i], hz[k]); say(what, high, full ? .5 : 0, full ? 1.6 : .05);
  }

  /* Tape: slower and slower, never still, and back */
  { double fast, slow;
    start(); tone(880, .5); play(1); a = now; ur_punch_set(&p, UR_PUNCH_TAPE, 255); play(6);
    fast = pitch_of(out[0], a + R / 20, R / 40); slow = pitch_of(out[0], now - R / 2, R / 4);
    say("tape, .05 s on, Hz", fast, 600, 850); say("tape, at last, Hz", slow, 160, 200);
    ur_punch_set(&p, UR_PUNCH_TAPE, 0); a = now; play(.1); say("tape, let go: rising, Hz", pitch_of(out[0], a, R / 20), 210, 700); }

  /* Pan: a side goes away and comes back, the other one stays; pressure is the depth */
  for (i = 0; i < 2; i++) {
    double low[2] = {9, 9}, both = 9;
    start(); tone(1000, .5); play(1); a = now; ur_punch_set(&p, UR_PUNCH_PAN, i ? 255 : 64); play(3);
    for (b = a + R / 20; b < now - R / 50; b += R / 100) { const double l = rms(out[0], b, R / 50), r = rms(out[1], b, R / 50); if (l < low[0]) low[0] = l; if (r < low[1]) low[1] = r; if ((l > r ? l : r) < both) both = l > r ? l : r; }
    for (k = 0; k < 2; k++) say(i ? "pan, full: the far side at its lowest" : "pan, light: the far side at its lowest", low[k] / (.5 / sqrt(2)), i ? 0 : .7, i ? .05 : .8);
    say("pan: the near side", both / (.5 / sqrt(2)), .95, 1.01);
  }

  /* Octave shift: from the next bar to the bar after it was let go; down, then up */
  start(); tone(880, .4); play(1); ur_punch_set(&p, UR_PUNCH_OCTAVE_SHIFT, 1); play(2.9); say("octave shift waits for the bar", differs(0, now), 0, 0);
  play(1.1); ur_punch_set(&p, UR_PUNCH_OCTAVE_SHIFT, 0); play(2); say("octave shift, first: 440 of 880 Hz, still there after letting go", near(out[0], 440, now - R / 2, R / 2) / .4, .5, 1.1);
  play(1.5); a = now; ur_punch_set(&p, UR_PUNCH_OCTAVE_SHIFT, 255); play(2); say("octave shift over", differs(a, now - a), 0, 0);
  play(3); say("octave shift, second: 1760 Hz", near(out[0], 1760, now - R / 2, R / 2) / .4, .5, 1.1);

  /* Main effect: the held share goes to the send, and level makes the two alike */
  { short l[32], r[32], sl[32], sr[32]; double dry = 0, sent = 0; int fed = 0;
    for (k = 0; k < 3; k++) {
      start(); if (k == 2) ur_punch_set(&p, UR_PUNCH_MAIN_EFFECT, 255); if (k == 1) ur_punch_set(&p, UR_PUNCH_MAIN_EFFECT, 128);
      for (a = 0; a < 40; a++) { for (i = 0; i < 32; i++) { l[i] = 1000; r[i] = -1000; sl[i] = 77; sr[i] = 77; } fed = ur_punch_main(&p, l, r, sl, sr, 32, 0, 128, 1); }
      dry = l[31]; sent = fed ? sl[31] / 2. : 0;
      say(k ? "main effect: dry and sent are the whole" : "main effect: nothing held, nothing sent", dry + sent, 990, 1001); say("main effect: sent", sent, k * 495, k * 503);
    }
    for (a = 0; a < 40; a++) { for (i = 0; i < 32; i++) l[i] = r[i] = 1000; fed = ur_punch_main(&p, l, r, sl, sr, 32, 0, 128, 0); }
    say("main effect: the kit has none", l[31] + 10000 * fed, 1000, 1000);
  }

  /* Pressing and letting go: no click, and the sound itself again within half a second (a bar for the octave). A tone of 200 Hz
   * at half level moves 180 in a sample; a click would add to that. The bits are steps by themselves. */
  for (k = 0; k < 10; k++) {
    if (k == UR_PUNCH_MAIN_EFFECT) continue;
    start(); tone(200, .5); play(1.3); a = now; ur_punch_set(&p, k, 255); play(k == 9 ? 4 : 1.7); b = now; ur_punch_set(&p, k, 0); play(k == 9 ? 4 : 1);
    if (k != UR_PUNCH_BIT_CRUSH) { snprintf(what, sizeof what, "%s: largest step", names[k]); say(what, jump_of(out[0], a, now - a), 0, 480); }
    snprintf(what, sizeof what, "%s: it did something", names[k]); say(what, differs(a, b - a) != 0, 1, 1);
    a = now; play(1); snprintf(what, sizeof what, "%s: gone after letting go", names[k]); say(what, differs(a, now - a) || p.runs, 0, 0);
  }

  /* Hands all over the pads, any block, any tempo, full level: no number wraps, and all is over in the end. */
  for (k = 0; k < 40; k++) {
    start(); for (i = 0; i < MOST; i++) { in[0][i] = rand() & 1 ? 8191 : -8192; in[1][i] = (short)(rand() % 16384 - 8192); }
    pace = (unsigned long long)(BEAT * ((20 + rand() % 400) / 60.) / R); bar = BEAT / 4 * (1 + rand() % 32);
    while (now < MOST - R * 3) {
      ur_punch_set(&p, rand() % 12, rand() % 3 ? rand() % 256 : 0); block = 1 + rand() % 572;
      if (!(rand() % 20)) clock_ = 0;
      play((rand() % 1000) / 3000.);
    }
    for (i = 0; i < 12; i++) ur_punch_set(&p, i, 0);
    pace = BEAT / 6000; bar = BEAT; play(3); a = now; play(1);
    if (differs(a, now - a) || p.runs) break;
  }
  say("many at once, then all let go", k, 40, 40);
  printf("end|0|0|0\n");
  return 0;
}
`;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'ur-punch-'));
  program = join(dir, 'punch');
  writeFileSync(`${program}.c`, SOURCE);
  execFileSync('cc', ['-std=c99', '-O2', '-Wall', '-fsanitize=address,signed-integer-overflow,bounds,integer-divide-by-zero',
    '-fno-sanitize-recover=all', '-I', CORE, '-o', program, join(CORE, 'ur_voice.c'), join(CORE, 'ur_punch.c'), `${program}.c`, '-lm'], { stdio: 'pipe' });
}, 120_000);
afterAll(() => { rmSync(dir, { recursive: true, force: true }); });

describe('Up Rough Ting punch effects', () => {
  it('change the sound as designed and give it back', () => {
    const lines = execFileSync(program, { encoding: 'utf8' }).trim().split('\n').map((line) => line.split('|'));
    expect(lines.at(-1)?.[0]).toBe('end');
    expect(lines.length).toBeGreaterThan(60);
    const wrong = lines.filter(([, is, low, high]) => !(Number(is) >= Number(low) && Number(is) <= Number(high)));
    expect(wrong.map((line) => line.join(' | '))).toEqual([]);
  }, 300_000);
});
