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

/* the same noise on every machine: rand() of the C library is another one on each */
static unsigned seed = 1;
static int noise(void) { seed = seed * 1103515245u + 12345u; return (int)(seed >> 16 & 0x7fff); }

static void say(const char *what, double is, double low, double high) { printf("%s at %d|%.4f|%.4f|%.4f\n", what, rate, is, low, high); }
static void start(int effect, int x, int y) {
  static const int first[8] = {0, UR_MASTER_DELAY_TIME, UR_MASTER_REVERB_SIZE, UR_MASTER_DISTORTION_DRIVE, UR_MASTER_CHORUS_RATE,
    UR_MASTER_FILTER_CUTOFF, UR_MASTER_COMPRESSOR_DRIVE, UR_MASTER_PHASER_RATE};
  memset(memory, 0x55, UR_FX_MEMORY(rate)); /* what another effect left there */
  ur_fx_init(&fx, memory, rate);
  master[UR_MASTER_TEMPO] = 12000;
  master[UR_MASTER_EFFECTS] = effect ? 1 << (effect - 1) : 0;
  if (effect) { master[first[effect]] = x; master[first[effect] + 1] = y; }
  ur_fx_set(&fx, master);
  ur_fx_render(&fx, out[0], out[1], BLOCK, 0); /* silence before the sound: the effect is all the way in */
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

/* the same sounds each time: a low hit, noise on the off beat, a chord */
static void loop(int n) {
  unsigned s = 1; int i;
  for (i = 0; i < n; i++) {
    const int beat = i % (rate / 2), off = (i + rate / 4) % (rate / 2), eighth = i % (rate / 4);
    const double t = (double)i / rate, b = (double)beat / rate, o = (double)off / rate, e = (double)eighth / rate;
    double y = .5 * sin(2 * PI * 55 * b) * exp(-9 * b);
    s = s * 1664525u + 1013904223u;
    y += .3 * ((int)(s >> 16) / 32768. - 1) * exp(-30 * o);
    y += .12 * exp(-12 * e) * ((fmod(220 * t, 1) - .5) + (fmod(277.2 * t, 1) - .5) + (fmod(329.6 * t, 1) - .5));
    in[i] = (short)lrint(8191 * y);
  }
}
/* loudness in dB of 16 bands from 60 Hz to 10 kHz, in steps of 40 ms */
enum { BANDS = 16, STEPS = 75 };
typedef double picture[STEPS][BANDS];
static picture plain, middle, moved;
static void bands(const short *x, int n, picture to) {
  int b, i;
  for (b = 0; b < BANDS; b++) {
    const double w = 2 * PI * 60 * pow(10000. / 60, b / 15.) / rate, q = sin(w) / 6, a0 = 1 + q;
    double x1 = 0, x2 = 0, y1 = 0, y2 = 0, sum = 0; int step = 0;
    for (i = 0; i < n && step < STEPS; i++) {
      const double y = (q * (x[i] - x2) + 2 * cos(w) * y1 - (1 - q) * y2) / a0;
      x2 = x1; x1 = x[i]; y2 = y1; y1 = y; sum += y * y;
      if (i + 1 == (int)((double)(step + 1) * n / STEPS)) { to[step++][b] = 10 * log10(sum / (n / STEPS) + 4); sum = 0; }
    }
  }
}
static double apart(picture a, picture b) {
  double mean = 0, sum = 0; int i, k;
  for (i = 0; i < STEPS; i++) for (k = 0; k < BANDS; k++) mean += (b[i][k] - a[i][k]) / (STEPS * BANDS);
  for (i = 0; i < STEPS; i++) for (k = 0; k < BANDS; k++) sum += fabs(b[i][k] - a[i][k] - mean) / (STEPS * BANDS);
  return sum;
}

int main(int argc, char **argv) {
  static const char *names[8] = {"off", "delay", "reverb", "distortion", "chorus", "filter", "compressor", "phaser"};
  char what[80];
  int effect, i, k, n;
  double a, b;
  if (argc < 2) return 2;
  rate = atoi(argv[1]);
  memory = malloc(UR_FX_MEMORY(rate));

  /* A pulse of drums, noise and chords, controls in the middle and moved by a quarter: what comes out is another sound, and each
   * control changes it, in both halves. How far two sounds are apart: mean over bands and time of the difference in dB, the same
   * level given to both. Measured before 2026-12-27: Filter .1 in
   * the middle and its resonance 0.0 there, Compressor 1.2 and its Drive .3 above the middle, Reverb Colour .25 there and Reverb 8 dB too soft. */
  if (rate == 28604) {
    static const double least[8] = {0, 5, 5, 2.5, 1, 1.5, 2, 2.5};
    for (effect = 1; effect < 8; effect++) {
      static const int at[5][2] = {{128, 128}, {48, 128}, {208, 128}, {128, 48}, {128, 208}};
      loop(3 * rate);
      bands(in, 3 * rate, plain);
      for (k = 0; k < 5; k++) {
        start(effect, at[k][0], at[k][1]); play(3 * rate); bands(out[0], 3 * rate, k ? moved : middle);
        if (!k) {
          snprintf(what, sizeof what, "%s in the middle against the sound alone, dB apart", names[effect]); say(what, apart(plain, middle), least[effect], 60);
          a = db(rms(out[0], 0, 3 * rate), rms(in, 0, 3 * rate));
          snprintf(what, sizeof what, "%s in the middle, louder by dB", names[effect]); if (effect != 3) say(what, a, -4.5, 4.5);
        } else {
          snprintf(what, sizeof what, "%s, knob %d to %d, dB apart", names[effect], (k + 1) / 2, at[k][(k - 1) / 2]); say(what, apart(middle, moved), .5, 60);
        }
      }
    }
  }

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
    for (n = 0; n < rate; n++) in[n] = (short)(n < rate / 2 ? (n / 40 & 1 ? 8191 : -8192) : noise() % 16384 - 8192);
    play(rate);
    for (n = 0; n < rate; n++) for (i = 0; i < 2; i++) if (abs(out[i][n]) > top) top = abs(out[i][n]);
    snprintf(what, sizeof what, "%s %d top", names[effect], k); say(what, top / 8192., .1, 2);
    for (n = 0; n < 4 * rate; n += BLOCK) {
      if (!ur_fx_render(&fx, out[0], out[1], BLOCK, 0)) { ended = n; break; }
      if (n > rate / 2) for (i = 0; i < BLOCK; i++) if (abs(out[0][i]) > late) late = abs(out[0][i]);
    }
    snprintf(what, sizeof what, "%s %d half a second later", names[effect], k); say(what, late, 0, effect == 4 ? 8 : 1); /* chorus: it takes the nearest sample, so its highs come back more often; it falls 38 dB in a quarter of a second and ends: 60 dB under full scale by then */
    snprintf(what, sizeof what, "%s %d ends after seconds", names[effect], k); say(what, (double)ended / rate, 1.1, 2);
  }

  /* All controls and effects thrown about while it plays, in blocks of any size. The checks of the compiler listen. */
  start(1, 128, 128);
  for (n = 0; n < 3000; n++) {
    const int frames = 1 + noise() % BLOCK, loud = noise() % 2;
    for (i = 0; i < 2; i++) { const int id = UR_MASTER_DELAY_TIME + noise() % (UR_MASTER_PHASER_FEEDBACK - UR_MASTER_DELAY_TIME + 1); master[id] = noise() % 3 ? noise() % 256 : noise() % 2 * 255; }
    if (noise() % 20 == 0) master[UR_MASTER_EFFECTS] = noise() % 128;
    ur_fx_set(&fx, master);
    for (i = 0; i < frames; i++) { out[0][i] = (short)(loud ? noise() % 16384 - 8192 : 8191); out[1][i] = (short)(loud ? -8192 : noise() % 64); }
    ur_fx_render(&fx, out[0], out[1], frames, noise() % 8 > 0);
  }
  say("thrown about", 1, 1, 1);

  /* From one effect to the next, and to Off, without a jump while a tone sounds: no step from sample to sample is bigger than
   * the two sounds make by themselves. The controls stand in the middle: what was thrown about above would leave the next effect
   * at any setting, and a compressor at full drive starts louder than it goes on, which is its sound and no jump. */
  for (effect = 3; effect < 8; effect++) {
    double own = 0, jump = 0;
    for (i = UR_MASTER_DELAY_TIME; i <= UR_MASTER_PHASER_FEEDBACK; i++) master[i] = 128;
    start(effect, 128, 0); tone(60, .25, rate); play(rate);
    for (i = rate / 2; i < rate - 1; i++) own = fmax(own, abs(out[0][i + 1] - out[0][i]));
    a = out[0][rate - 1];
    master[UR_MASTER_EFFECTS] = effect == 7 ? 0 : 1 << effect; ur_fx_set(&fx, master);
    play(rate);
    for (i = 0; i < rate; i++) { const double d = fabs(out[0][i] - a); if (i < rate / 2) jump = fmax(jump, d); else own = fmax(own, d); a = out[0][i]; }
    snprintf(what, sizeof what, "%s to the next, jump against their own", names[effect]); say(what, jump / (own + 16), 0, 1.6);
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

  /* The way to half the rate and back, 1 2 1 each time, takes 80 log10 cos(pi hz / rate) dB: 1.9 at 3000 Hz. The filter is judged without it. */
#define WAY(hz) (80 * log10(cos(PI * (hz) / rate)))
  /* Filter: open in the middle without resonance, highs go on the left, lows on the right, a peak with resonance. */
  for (i = 0; i < 3; i++) { static const int hz[3] = {60, 1000, 3000}; start(5, 124 + 4 * i, 0); a = gain(hz[i], .25) - WAY(hz[i]); snprintf(what, sizeof what, "filter open, %d Hz, dB", hz[i]); say(what, a, -.6, .6); }
  start(5, 0, 0); say("filter left, 3000 Hz, dB", gain(3000, .25), -80, -40); start(5, 0, 0); say("filter left, 60 Hz, dB", gain(60, .25), -1, .5);
  start(5, 255, 0); say("filter right, 60 Hz, dB", gain(60, .25), -80, -40); start(5, 255, 0); say("filter right, 3500 Hz, dB", gain(3500, .25) - WAY(3500), -3, .5);
  for (a = -99, i = 0; i < 20; i++) { start(5, 0, 255); b = gain(80 * pow(1.05, i), .1); if (b > a) a = b; } say("filter left, resonance, dB", a, 11, 16);
  for (a = -99, i = 0; i < 20; i++) { start(5, 255, 255); b = gain(1000 * pow(1.05, i), .1); if (b > a) a = b; } say("filter right, resonance, dB", a, 6, 16);

  /* Compressor: 20 dB apart in, less apart out; drive brings the soft up; speed = how soon it lets go. */
  start(6, 0, 128); a = gain(300, .05); say("compressor, no drive, soft: dB", a, -.2, .2);
  start(6, 255, 128); a = gain(300, .1); start(6, 255, 128); b = gain(300, 1) + 20; say("compressor, 20 dB apart become", b - a, .5, 10); say("compressor, soft comes up by", a, 8, 18);
  for (k = 0; k < 2; k++) {
    start(6, 128, k * 255); tone(300, 1, rate); for (i = rate / 2; i < rate; i++) in[i] = (short)(in[i] / 20);
    play(rate); b = a; a = rms(out[0], rate / 2 + rate / 10, rate / 50);
  }
  say("compressor, .1 s after a loud sound, fast against slow, dB", db(a, b), 5, 20);

  /* Chorus: two voices that beat, the pitch stays near. Phaser: a notch goes through the tone. Both work on the middle: the same
   * on both sides stays the same on both sides, and what only the sides have goes around them. */
  for (effect = 4; effect < 8; effect += 3) {
    double low = 9, high = 0, apart = 0;
    start(effect, 128, 0); tone(800, .5, 3 * rate); play(3 * rate);
    for (i = rate / 10; i < 3 * rate - rate / 100; i += rate / 200) {
      a = rms(out[0], i, rate / 100); b = rms(out[1], i, rate / 100);
      if (a < low) low = a; if (a > high) high = a; if (fabs(a - b) > apart) apart = fabs(a - b);
    }
    snprintf(what, sizeof what, "%s, lowest against highest, dB", names[effect]); say(what, db(low, high), -80, -10);
    snprintf(what, sizeof what, "%s, sides apart", names[effect]); say(what, apart, 0, .001);
    start(effect, 128, 0); tone(800, .5, rate);
    for (n = 0; n + BLOCK <= rate; n += BLOCK) {
      for (i = n; i < n + BLOCK; i++) { out[0][i] = in[i]; out[1][i] = (short)-in[i]; }
      ur_fx_render(&fx, out[0] + n, out[1] + n, BLOCK, 1);
    }
    for (b = 0, i = rate / 2; i < n; i++) b = fmax(b, abs(out[0][i] + out[1][i]));
    snprintf(what, sizeof what, "%s, the side that came in, dB", names[effect]); say(what, db(rms(out[0], rate / 2, rate / 4), rms(in, rate / 2, rate / 4)), -1, .5);
    snprintf(what, sizeof what, "%s, the side that came in, left and right together", names[effect]); say(what, b, 0, 4);
    /* feedback 0 and 255 on noise: about as loud. Noise without the highs that half the rate takes away. */
    for (a = b = 0, i = 0; i < rate; i++) { a += (noise() % 16384 - 8192 - a) * 6000 / (rate + 6000); b += (a - b) * 6000 / (rate + 6000); in[i] = (short)b; }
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
  it.each([28604, 16000, 96000])('do what they were designed to at %i Hz', (rate) => {
    const lines = execFileSync(program, [String(rate)], { encoding: 'utf8' }).trim().split('\n').map((line) => line.split('|'));
    expect(lines.at(-1)?.[0]).toBe('end');
    expect(lines.length).toBeGreaterThan(80);
    const wrong = lines.filter(([, is, low, high]) => !(Number(is) >= Number(low) && Number(is) <= Number(high)));
    expect(wrong.map((line) => line.join(' | '))).toEqual([]);
  }, 300_000);
});
