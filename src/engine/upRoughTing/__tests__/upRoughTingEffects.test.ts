/** The main effects of the kit, measured in C: the program below prints `what|measured|lowest|highest`. The address and overflow
 *  checks of the compiler stop it at the first number that wraps. */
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
#include "ur_fx.h"
#include "ur_params.h"
#define PI 3.14159265358979
#define BLOCK 572
enum { SECONDS = 4, MOST = 96000 * SECONDS + BLOCK };
static int rate, master[UR_MASTER_COUNT];
static ur_fx fx;
static void *memory;
static short in[MOST], out[2][MOST];

static void say(const char *what, double is, double low, double high) { printf("%s at %d|%.4f|%.4f|%.4f\n", what, rate, is, low, high); }
static void start(int effect, int x, int y) {
  static const int first[8] = {0, UR_MASTER_DELAY_TIME, UR_MASTER_REVERB_SIZE, UR_MASTER_DISTORTION_DRIVE, UR_MASTER_CHORUS_RATE,
    UR_MASTER_FILTER_CUTOFF, UR_MASTER_COMPRESSOR_DRIVE, UR_MASTER_PHASER_RATE};
  memset(memory, 0x55, UR_FX_MEMORY(rate)); /* what another effect left there */
  ur_fx_init(&fx, memory, rate);
  master[UR_MASTER_TEMPO] = 12000;
  master[UR_MASTER_EFFECT] = effect;
  if (effect) { master[first[effect]] = x; master[first[effect] + 1] = y; }
  ur_fx_set(&fx, master);
}
static void play(int n) { /* in, on both sides */
  int at, i;
  for (at = 0; at < n; at += BLOCK) {
    const int part = n - at < BLOCK ? n - at : BLOCK;
    for (i = 0; i < part; i++) out[0][at + i] = out[1][at + i] = in[at + i];
    ur_fx_render(&fx, out[0] + at, out[1] + at, part, 1);
  }
}
static void tone(double hz, double level, int n) { int i; for (i = 0; i < n; i++) in[i] = (short)lrint(8191 * level * sin(2 * PI * hz * i / rate)); }
/* level of one frequency in the sound; 1 = full scale */
static double part_of(const short *x, double hz, int from, int n) {
  double s = 0, c = 0; int i;
  for (i = 0; i < n; i++) { const double w = .5 - .5 * cos(2 * PI * i / n), p = 2 * PI * hz * i / rate; s += w * x[from + i] * sin(p); c += w * x[from + i] * cos(p); }
  return 4 * sqrt(s * s + c * c) / n / 8191;
}
static double rms(const short *x, int from, int n) { double s = 0; int i; for (i = 0; i < n; i++) s += (double)x[from + i] * x[from + i]; return sqrt(s / n) / 8191; }
static double db(double a, double b) { return 20 * log10((a + 1e-9) / b); }
static double gain(double hz, double level) { tone(hz, level, rate); play(rate); return db(part_of(out[0], hz, rate / 2, rate / 4), level); }

int main(int argc, char **argv) {
  static const char *names[8] = {"off", "delay", "reverb", "distortion", "chorus", "filter", "compressor", "phaser"};
  char what[80];
  int effect, i, k, n;
  double a, b;
  if (argc < 2) return 2;
  rate = atoi(argv[1]);
  memory = malloc(UR_FX_MEMORY(rate));
  srand(1);

  /* Off: nothing is touched */
  start(0, 0, 0);
  tone(440, 1, BLOCK); memcpy(out[0], in, 2 * BLOCK); memcpy(out[1], in, 2 * BLOCK);
  k = ur_fx_render(&fx, out[0], out[1], BLOCK, 1);
  say("off gives no sound", k, 0, 0);
  say("off leaves the sound", memcmp(out[0], in, 2 * BLOCK) || memcmp(out[1], in, 2 * BLOCK), 0, 0);

  /* Everything at its most, square and noise at full scale: it stays in range, dies away, ends. */
  for (effect = 3; effect < 8; effect++) for (k = 0; k < 4; k++) {
    int top = 0, late = 0, ended = -1;
    start(effect, k & 1 ? 255 : 0, k & 2 ? 255 : 0);
    for (n = 0; n < rate; n++) in[n] = (short)(n < rate / 2 ? (n / 40 & 1 ? 8191 : -8192) : rand() % 16384 - 8192);
    play(rate);
    for (n = 0; n < rate; n++) for (i = 0; i < 2; i++) if (abs(out[i][n]) > top) top = abs(out[i][n]);
    snprintf(what, sizeof what, "%s %d top", names[effect], k); say(what, top / 8192., .1, 2);
    for (n = 0; n < 4 * rate; n += BLOCK) {
      if (!ur_fx_render(&fx, out[0], out[1], BLOCK, 0)) { ended = n; break; }
      if (n > rate / 2) for (i = 0; i < BLOCK; i++) if (abs(out[0][i]) > late) late = abs(out[0][i]);
    }
    snprintf(what, sizeof what, "%s %d half a second later", names[effect], k); say(what, late, 0, 0);
    snprintf(what, sizeof what, "%s %d ends after seconds", names[effect], k); say(what, (double)ended / rate, 1.1, 2);
  }

  /* All controls and effects thrown about while it plays, in blocks of any size. The checks of the compiler listen. */
  start(1, 128, 128);
  for (n = 0; n < 3000; n++) {
    const int frames = 1 + rand() % BLOCK, loud = rand() % 2;
    for (i = 0; i < 2; i++) { const int id = UR_MASTER_DELAY_TIME + rand() % (UR_MASTER_PHASER_FEEDBACK - UR_MASTER_DELAY_TIME + 1); master[id] = rand() % 3 ? rand() % 256 : rand() % 2 * 255; }
    if (rand() % 20 == 0) master[UR_MASTER_EFFECT] = rand() % 8;
    ur_fx_set(&fx, master);
    for (i = 0; i < frames; i++) { out[0][i] = (short)(loud ? rand() % 16384 - 8192 : 8191); out[1][i] = (short)(loud ? -8192 : rand() % 64); }
    ur_fx_render(&fx, out[0], out[1], frames, rand() % 8 > 0);
  }
  say("thrown about", 1, 1, 1);

  /* From one effect to the next, and to Off, without a jump: a slow tone moves by few steps from sample to sample. */
  for (effect = 3; effect < 8; effect++) {
    int jump = 0;
    start(effect, 128, 0);
    tone(60, .25, rate); play(rate);
    a = out[0][rate - 1];
    master[UR_MASTER_EFFECT] = effect == 7 ? 0 : effect + 1; ur_fx_set(&fx, master);
    for (i = 0; i < BLOCK; i++) out[0][i] = out[1][i] = 0;
    ur_fx_render(&fx, out[0], out[1], BLOCK, 0);
    for (i = 0; i < BLOCK; i++) { if (fabs(out[0][i] - a) > jump) jump = (int)fabs(out[0][i] - a); a = out[0][i]; }
    snprintf(what, sizeof what, "%s to the next, jump", names[effect]); say(what, jump / 8192., 0, .03);
  }

  /* Distortion: drive makes harmonics, colour takes them away. */
  start(3, 0, 255); a = gain(300, .1); say("distortion, no drive, soft tone: dB", a, -.5, .5);
  a = db(part_of(out[0], 900, rate / 2, rate / 4), part_of(out[0], 300, rate / 2, rate / 4)); say("distortion, no drive, third harmonic dB", a, -200, -40);
  start(3, 255, 255); gain(300, .5);
  a = db(part_of(out[0], 900, rate / 2, rate / 4), part_of(out[0], 300, rate / 2, rate / 4)); say("distortion, full drive, third harmonic dB", a, -12, -8);
  start(3, 255, 0); gain(300, .5);
  b = db(part_of(out[0], 2100, rate / 2, rate / 4), part_of(out[0], 300, rate / 2, rate / 4)); say("distortion, dark, seventh harmonic dB", b, -60, -30);
  for (i = 0; i < rate; i++) in[i] = (short)(i % 100 < 20 ? 4000 : -1000);
  start(3, 255, 255); play(rate); for (a = 0, i = rate - 100 * 50; i < rate; i++) a += out[0][i];
  say("distortion, uneven wave, stands beside the middle", a / 5000 / 8192, -.01, .01);

  /* Filter: open in the middle, highs go on the left, lows on the right, a peak with resonance. */
  for (i = 0; i < 3; i++) { static const int hz[3] = {60, 1000, 3000}; start(5, 124 + 4 * i, 255); a = gain(hz[i], .25); snprintf(what, sizeof what, "filter open, %d Hz, dB", hz[i]); say(what, a, -.6, .6); }
  start(5, 0, 0); say("filter left, 3000 Hz, dB", gain(3000, .25), -80, -40); start(5, 0, 0); say("filter left, 60 Hz, dB", gain(60, .25), -1, .5);
  start(5, 255, 0); say("filter right, 60 Hz, dB", gain(60, .25), -80, -40); start(5, 255, 0); say("filter right, 3500 Hz, dB", gain(3500, .25), -3, .5);
  for (a = -99, i = 0; i < 20; i++) { start(5, 0, 255); b = gain(80 * pow(1.05, i), .1); if (b > a) a = b; } say("filter left, resonance, dB", a, 11, 16);
  for (a = -99, i = 0; i < 20; i++) { start(5, 255, 255); b = gain(1000 * pow(1.05, i), .1); if (b > a) a = b; } say("filter right, resonance, dB", a, 6, 16);

  /* Compressor: 20 dB apart in, less apart out; drive brings the soft up; speed = how soon it lets go. */
  start(6, 0, 128); a = gain(300, .05); say("compressor, no drive, soft: dB", a, -.2, .2);
  start(6, 255, 128); a = gain(300, .1); start(6, 255, 128); b = gain(300, 1) + 20; say("compressor, 20 dB apart become", b - a, 2, 10); say("compressor, soft comes up by", a, 8, 18);
  for (k = 0; k < 2; k++) {
    start(6, 128, k * 255); tone(300, 1, rate); for (i = rate / 2; i < rate; i++) in[i] = (short)(in[i] / 20);
    play(rate); b = a; a = rms(out[0], rate / 2 + rate / 10, rate / 50);
  }
  say("compressor, .1 s after a loud sound, fast against slow, dB", db(a, b), 5, 20);

  /* Chorus: two voices that beat, the sides differ, the pitch stays near. Phaser: a notch goes through the tone. */
  for (effect = 4; effect < 8; effect += 3) {
    double low = 9, high = 0, apart = 0;
    start(effect, 128, 0); tone(800, .5, 3 * rate); play(3 * rate);
    for (i = rate / 10; i < 3 * rate - rate / 100; i += rate / 200) {
      a = rms(out[0], i, rate / 100); b = rms(out[1], i, rate / 100);
      if (a < low) low = a; if (a > high) high = a; if (fabs(a - b) > apart) apart = fabs(a - b);
    }
    snprintf(what, sizeof what, "%s, lowest against highest, dB", names[effect]); say(what, db(low, high), -80, -12);
    snprintf(what, sizeof what, "%s, sides apart", names[effect]); say(what, apart, .05, 2);
    /* feedback 0 and 255 on noise: about as loud */
    for (i = 0; i < rate; i++) in[i] = (short)(rand() % 4096 - 2048);
    a = rms(in, 0, rate);
    start(effect, 128, 0); play(rate); snprintf(what, sizeof what, "%s, no feedback, noise, dB", names[effect]); say(what, db(rms(out[0], rate / 2, rate / 2), a), -2, 3.5);
    start(effect, 128, 255); play(rate); snprintf(what, sizeof what, "%s, full feedback, noise, dB", names[effect]); say(what, db(rms(out[0], rate / 2, rate / 2), a), -2, 4);
  }
  printf("end|0|0|0\n");
  return 0;
}
`;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'ur-fx-'));
  program = join(dir, 'effects');
  writeFileSync(`${program}.c`, SOURCE);
  execFileSync('cc', ['-std=c99', '-O2', '-Wall', '-fsanitize=address,signed-integer-overflow,bounds,integer-divide-by-zero',
    '-fno-sanitize-recover=all', '-I', CORE, '-o', program, join(CORE, 'ur_voice.c'), join(CORE, 'ur_fx.c'), `${program}.c`, '-lm'], { stdio: 'pipe' });
}, 120_000);
afterAll(() => { rmSync(dir, { recursive: true, force: true }); });

describe('Up Rough Ting main effects', () => {
  // 28604: the kit's own mix. The others: the ends of what the voice section takes.
  it.each([28604, 8000, 96000])('do what they were designed to at %i Hz', (rate) => {
    const lines = execFileSync(program, [String(rate)], { encoding: 'utf8' }).trim().split('\n').map((line) => line.split('|'));
    expect(lines.at(-1)?.[0]).toBe('end');
    expect(lines.length).toBeGreaterThan(80);
    const wrong = lines.filter(([, is, low, high]) => !(Number(is) >= Number(low) && Number(is) <= Number(high)));
    expect(wrong.map((line) => line.join(' | '))).toEqual([]);
  }, 300_000);
});
