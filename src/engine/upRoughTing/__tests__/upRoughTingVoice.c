/* Measures up-rough-ting/core/ur_voice.c. upRoughTingVoice.test.ts compiles and runs it, and checks each line it prints:
 * group|name|measured|target|tolerance. The targets are the ones the voice section was designed to. */
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "ur_voice.h"

#define PI 3.14159265358979
#define MOST (96000 * 16)
static ur_voice v;
static int rate = 56250;
static short in[2][MOST], out[2][MOST];
static int *memory, room;

static void expect(const char *group, const char *name, double x, double measured, double target, double tolerance) {
  printf("%s at %d|", group, rate);
  printf(name, x);
  printf("|%.4f|%.4f|%.4f\n", measured, target, tolerance);
}
static void yes(const char *group, const char *name, double x, int ok) { expect(group, name, x, ok, 1, 0); }
static double db(double a) { return 20 * log10(a + 1e-12); }

/* ---- a chain, sound through it, and what came out ---- */

static void chain2(int a, int bus_a, int b, int bus_b, int rows) {
  int e[2], bus[2];
  e[0] = a; e[1] = b; bus[0] = bus_a; bus[1] = bus_b;
  ur_voice_init(&v, memory, room, rate);
  ur_voice_chain(&v, rows, e, bus);
}
static void one(int effect) { chain2(effect, 0, 0, 0, 1); }
static void set(int param, double value) { ur_voice_set(&v, 0, param, (int)floor(value * UR_ONE + .5)); }
/* in odd pieces, so that a block edge is no special place */
static void run(int from, int n) {
  while (n > 0) {
    const int now = n < 572 ? n : 572;
    ur_voice_render(&v, in[0] + from, in[1] + from, out[0] + from, out[1] + from, now);
    from += now; n -= now;
  }
}
static int seconds(double s) { return (int)(s * rate); }
static short to16(double x) { x = floor(x * 32768 + .5); return (short)(x > 32767 ? 32767 : x < -32768 ? -32768 : x); }
static void silence(int from, int n) { memset(in[0] + from, 0, (size_t)n * 2); memset(in[1] + from, 0, (size_t)n * 2); }
static void tone(int from, int n, double hz, double left, double right) {
  int i;
  for (i = 0; i < n; i++) {
    const double s = sin(2 * PI * hz * (from + i) / rate);
    in[0][from + i] = to16(left * s); in[1][from + i] = to16(right * s);
  }
}
static void noise(int from, int n, double level) {
  static ur_u32 seed = 1;
  int i;
  for (i = from; i < from + n; i++) {
    seed = seed * 1664525u + 1013904223u;
    in[0][i] = in[1][i] = to16(((double)seed / 2147483648.0 - 1) * level);
  }
}
/* peak of one frequency, under a Hann window */
static double at(const short *x, int from, int n, double hz) {
  double re = 0, im = 0;
  int i;
  for (i = 0; i < n; i++) {
    const double w = 1 - cos(2 * PI * (i + .5) / n), p = 2 * PI * hz * (from + i) / rate;
    re += x[from + i] * w * cos(p); im += x[from + i] * w * sin(p);
  }
  return 2 * sqrt(re * re + im * im) / n / 32768;
}
static double rms(const short *x, int from, int n) {
  double s = 0;
  int i;
  for (i = from; i < from + n; i++) s += (double)x[i] * x[i];
  return sqrt(s / n) / 32768;
}
static int peak(const short *x, int from, int n) {
  int i, p = 0;
  for (i = from; i < from + n; i++) if (abs(x[i]) > p) p = abs(x[i]);
  return p;
}
/* gain of the settled chain for a tone */
static double gain(double hz, double level) {
  const int settle = seconds(.4), n = seconds(hz < 200 ? .6 : .2);
  tone(0, settle + n, hz, level, level);
  run(0, settle + n);
  return db(at(out[0], settle, n, hz) / level);
}

/* ---- filters ---- */

static double cross(int effect, double cutoff, double q, double g, double level, double low, double high) {
  int i;
  double a = 0;
  for (i = 0; i < 14; i++) {
    const double middle = sqrt(low * high);
    double now;
    one(effect); set(0, cutoff); set(1, q); if (effect == UR_E_EQUALIZER) set(2, g);
    now = gain(middle, .25 / (g > 0 ? 8 : 1));
    if (!i) { one(effect); set(0, cutoff); set(1, q); if (effect == UR_E_EQUALIZER) set(2, g); a = gain(low, .25 / (g > 0 ? 8 : 1)); }
    if ((now > level) == (a > level)) low = middle; else high = middle;
  }
  return sqrt(low * high);
}
static void filters(void) {
  static const double control[11] = {.1, .2, .3, .35, .4, .5, .6, .7, .8, .9, 1};
  static const double low[11] = {55, 111, 224, 310, 454, 919, 1765, 3573, 7097, 13175, 19772};
  static const double high[11] = {54, 110, 223, 308, 452, 919, 1765, 3573, 7201, 13827, 18748};
  static const double qs[5] = {.25, .5, .75, .9, 1}, peaks[2][5] = {{9.4, 24.2, 39, 46.5, 49.7}, {3.7, 18.3, 33, 40.5, 43.7}};
  static const double gains[5] = {1, .5, 0, -.5, -1}, bell[5] = {17.8, 9.03, 0, -9.03, -18.05};
  static const double width[5][2] = {{311, 1353}, {406, 1037}, {0, 0}, {548, 768}, {589, 718}};
  int i, k;
  /* 6 percent: one step of the control law, which has no steps here */
  for (i = 0; i < 11; i++) {
    if (low[i] > rate * .4) continue;
    expect("filter", "low pass corner at %g, Hz", control[i], cross(UR_E_LOWPASS, control[i], 0, 0, -3.01, low[i] / 2, low[i] * 2 < rate * .47 ? low[i] * 2 : rate * .47), low[i], low[i] * .06);
    expect("filter", "high pass corner at %g, Hz", control[i], cross(UR_E_HIGHPASS, control[i], 0, 0, -3.01, high[i] / 2, high[i] * 2 < rate * .47 ? high[i] * 2 : rate * .47), high[i], high[i] * .06);
  }
  for (k = 0; k < 2; k++) for (i = 0; i < 5; i++) {
    double hz, best = -200;
    for (hz = 630; hz < 672; hz += 2) {
      int settle = seconds(3), n = seconds(1);
      double now;
      one(k ? UR_E_HIGHPASS : UR_E_LOWPASS); set(0, .5); set(1, qs[i]);
      tone(0, settle + n, hz, .002, .002); run(0, settle + n);
      now = db(at(out[0], settle, n, hz) / .002);
      if (now > best) best = now;
    }
    expect("filter", k ? "high pass peak at Q %g, dB" : "low pass peak at Q %g, dB", qs[i], best, peaks[k][i], 1.5);
  }
  for (i = 0; i < 5; i++) {
    one(UR_E_EQUALIZER); set(0, .5); set(1, 0); set(2, gains[i]);
    expect("equalizer", "gain %g, dB", gains[i], gain(650, .05), bell[i], .6);
    if (gains[i] == 0) continue;
    expect("equalizer", "lower half gain point at %g, Hz", gains[i], cross(UR_E_EQUALIZER, .5, 0, gains[i], bell[i] / 2, 60, 640), width[i][0], width[i][0] * .08);
    expect("equalizer", "upper half gain point at %g, Hz", gains[i], cross(UR_E_EQUALIZER, .5, 0, gains[i], bell[i] / 2, 660, 7000), width[i][1], width[i][1] * .08);
  }
}

/* ---- delay ---- */

static void delays(void) {
  static const double hz[9] = {50, 100, 200, 454, 1000, 2000, 3573, 7000, 12000};
  static const double repeats[2][9] = {{-53.9, -41.9, -30, -18.6, -15.8, -16.1, -18.8, -28.4, -39.4}, {-59.9, -47.9, -36, -24.6, -21.9, -22.6, -28, -47.3, -69.3}};
  const int quarter = seconds(.25);
  int i, k, from, n, goal;
  double last = 0;
  for (i = 0; i < 9; i++) {
    if (hz[i] > rate * .22) continue; /* near half the rate every filter bends */
    one(UR_E_DELAY); set(1, .7); set(2, .4); set(3, .33); set(4, 0); set(5, .5);
    silence(0, 4 * quarter); tone(0, seconds(.24), hz[i], .99, .99); run(0, 4 * quarter);
    for (k = 0; k < 2; k++) {
      if (repeats[k][i] < -60) continue; /* below the store's 16 bits */
      expect("delay", k ? "second repeat at %g Hz, dB" : "first repeat at %g Hz, dB", hz[i], db(at(out[0], (k + 1) * quarter + seconds(.1), seconds(.13), hz[i]) / .99), repeats[k][i], k ? 2 : 1.5);
    }
  }
  one(UR_E_DELAY); set(5, 1); set(4, 0);
  silence(0, 40 * quarter); tone(0, seconds(.24), 1000, .5, .5); run(0, 40 * quarter);
  for (i = 1; i < 40; i++) last = db(at(out[0], i * quarter + seconds(.02), seconds(.2), 1000) / .5);
  expect("delay", "repeat 39 with echo 1, dB", 0, last, 0, .5);
  one(UR_E_DELAY);
  silence(0, 4 * quarter); in[0][0] = in[1][0] = 20000; run(0, 4 * quarter);
  yes("delay", "echo 0 and cross-feed 0 leave only the dry sound", 0, out[0][0] == 20000 && !peak(out[0], 1, 4 * quarter - 1));
  one(UR_E_DELAY); set(4, 0); set(6, .5); set(7, 1);
  silence(0, 6 * quarter); tone(0, seconds(.2), 1000, .5, .5); run(0, 6 * quarter);
  for (i = 1; i < 5; i++) {
    const double a = rms(out[0], i * quarter, quarter), b = rms(out[1], i * quarter, quarter);
    yes("delay", "ping-pong, repeat %g on one side only", i, i & 1 ? a > 20 * b : b > 20 * a);
  }
  /* time glides like tape */
  for (k = 0; k < 2; k++) {
    one(UR_E_DELAY); set(0, k ? .3 : .2); set(4, 0); set(5, 1); set(3, 1);
    ur_voice_set(&v, 0, 5, 9999);
    n = seconds(1);
    from = seconds(k ? .32 : .22);
    tone(0, from + n, 1000, .1, .1);
    run(0, from);
    set(0, k ? .2 : .3);
    goal = seconds(k ? .2 : .3) * 4096;
    for (i = 0; i < n && abs(v.row[0].glide - goal) > 4096 * 40; i += UR_VOICE_BLOCK) run(from + i, UR_VOICE_BLOCK);
    expect("delay", k ? "time from 300 to 200 ms takes, s" : "time from 200 to 300 ms takes, s", 0, (double)i / rate, k ? .8 : .4, .02);
    expect("delay", k ? "pitch while the time shrinks, dB above 1000 Hz" : "pitch while the time grows, dB above 1000 Hz", 0,
      (at(out[0], from + seconds(.05), seconds(.12), k ? 1125 : 750) > 2 * at(out[0], from + seconds(.05), seconds(.12), 1000)), 1, 0);
  }
  one(UR_E_DELAY); set(0, 0); set(4, 0); set(5, .5);
  expect("delay", "time 0 still sounds, dB", 0, gain(1000, .5) > -12, 1, 0);
}

/* ---- reverb ---- */

static double band[2][MOST];
static void band_pass(const short *x, int n, double hz, double *y) { /* a third of an octave, or all */
  int k, i;
  for (i = 0; i < n; i++) y[i] = x[i];
  for (k = 0; hz > 0 && k < 2; k++) {
    const double w = 2 * PI * hz / rate, alpha = sin(w) / 2 / 4.3, a0 = 1 + alpha;
    double x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (i = 0; i < n; i++) {
      const double x0 = y[i], y0 = (alpha * (x0 - x2) + 2 * cos(w) * y1 - (1 - alpha) * y2) / a0;
      x2 = x1; x1 = x0; y2 = y1; y1 = y0; y[i] = y0;
    }
  }
}
/* from the slope between -5 and -35 dB of the energy that is left after a burst of noise */
static double decay(double hz, int from, int n) {
  double all = 0, left = 0;
  int i, a = 0, b = 0;
  band_pass(out[0], from + n, hz, band[0]);
  for (i = from; i < from + n; i++) all += band[0][i] * band[0][i];
  left = all;
  for (i = from; i < from + n; i++) {
    left -= band[0][i] * band[0][i];
    if (!a && left < all * .3162) a = i;
    if (!b && left < all * .000316) { b = i; break; }
  }
  return b ? 2.0 * (b - a) / rate : -1;
}
static double level_of(double hz, int from, int n) {
  double s = 0;
  int i;
  band_pass(out[0], from + n, hz, band[0]);
  for (i = from; i < from + n; i++) s += band[0][i] * band[0][i];
  return 10 * log10(s / n / hz + 1e-12); /* white noise puts more in a wider band */
}
static void reverbs(void) {
  static const double times[7] = {0, .25, .5, .6, .75, .9, 1}, hz[4] = {0, 250, 1000, 3000};
  static const double lengths[4][7] = {{.28, .72, 1.56, 2.12, 3.76, 5.96, 8.32}, {.28, .76, 1.68, 2.40, 4.12, 6.08, 8.68},
    {.28, .68, 1.64, 2.32, 3.84, 5.80, 7.96}, {.24, .56, 1.24, 1.56, 2.40, 3.52, 4.32}};
  static const double tones[9] = {63, 250, 500, 1000, 2000, 3000, 4000, 5000, 6000}, colour[9] = {-3.2, -3.7, -3, -3.8, -5.1, -6.3, -7.8, -9.2, -10.3};
  double levels[9], offset = 0;
  int i, k, burst = seconds(1), n;
  for (i = 0; i < 7; i++) {
    double cross_sum = 0, a = 0, b = 0;
    n = seconds(lengths[0][i] * .8 + .3);
    one(UR_E_REVERB); set(0, 0); set(1, 1); set(2, times[i]);
    silence(0, burst + n); noise(0, burst, .9); run(0, burst + n);
    for (k = 0; k < 4; k++) {
      static const char *names[4] = {"decay at time %g, s", "decay of 250 Hz at time %g, s", "decay of 1 kHz at time %g, s", "decay of 3 kHz at time %g, s"};
      expect("reverb", names[k], times[i], decay(hz[k], burst, n), lengths[k][i], fmax(lengths[k][i] * .25, .1));
    }
    if (times[i] == .6) expect("reverb", "level of steady noise at time %g, dB", times[i], db(rms(out[0], burst / 2, burst / 2) / rms(in[0], burst / 2, burst / 2)), rate > 40000 ? -12.5 : -9.6, 2);
    if (times[i] == 0 || times[i] == 1) {
      for (k = burst / 4; k < burst + n; k++) { cross_sum += (double)out[0][k] * out[1][k]; a += (double)out[0][k] * out[0][k]; b += (double)out[1][k] * out[1][k]; }
      expect("reverb", "left and right alike at time %g", times[i], cross_sum / sqrt(a * b), times[i] ? .3 : .03, .12);
    }
  }
  n = seconds(12);
  for (k = 0; k < 2; k++) {
    one(UR_E_REVERB); set(0, 0); set(1, 1); set(3, k ? .5 : 1);
    noise(0, n, .9); run(0, n);
    if (!k) {
      for (i = 0; i < 9; i++) { levels[i] = level_of(tones[i], n / 8, n - n / 8); offset += (levels[i] - colour[i]) / 9; }
      for (i = 0; i < 9; i++) expect("reverb", "colour at %g Hz, dB", tones[i], levels[i] - offset, colour[i], 3);
    } else expect("reverb", "notch of 1 kHz at spring .5, dB", 0, level_of(1000, n / 8, n - n / 8) - levels[3], -11.2, 4);
  }
  for (k = 0; k < 2; k++) {
    int first = 0, top;
    one(UR_E_REVERB); set(0, 0); set(1, 1); set(3, k);
    n = seconds(.3); silence(0, n); in[0][0] = in[1][0] = 32767; run(0, n);
    top = peak(out[0], 0, n);
    while (abs(out[0][first]) * 20 < top) first++;
    expect("reverb", "first arrival at spring %g, ms", k, first * 1000.0 / rate, k ? 18.4 : 17.9, 3);
  }
}

/* ---- the others ---- */

static void harmonies(void) {
  static const double ratios[4] = {.5, 1, 1.5, 2}, levels[4] = {-6.8, -2.5, -6.8, -5.5}; /* 1: a clean unison is wanted, not a comb */
  const int n = seconds(4), from = seconds(.5);
  int i, lag, best = 0;
  double most = 0;
  for (i = 0; i < 4; i++) {
    one(UR_E_HARMONY); set(1, ratios[i]);
    noise(0, from + n, .5); run(0, from + n);
    expect("harmony", "level of noise at ratio %g, dB", ratios[i], db(rms(out[0], from, n) / rms(in[0], from, n)), levels[i], 1.2);
  }
  one(UR_E_HARMONY); set(1, 2);
  tone(0, from + n, 200, .5, .5); run(0, from + n);
  {
    double hz, top = 0, where = 0, side;
    for (hz = 340; hz < 480; hz += .5) { const double a = at(out[0], from, n, hz); if (a > top) { top = a; where = hz; } }
    expect("harmony", "200 Hz an octave up, Hz", 0, where, 400, 18);
    side = at(out[0], from, n, where + 70.3) / top;
    yes("harmony", "one clear tone, the rest 15 dB down", 0, db(side) < -15);
  }
  /* the dry sound comes at once */
  one(UR_E_HARMONY); set(0, 1); set(1, 1);
  silence(0, from); in[0][100] = in[1][100] = 20000; run(0, from);
  for (lag = 0; lag < from; lag++) if (abs(out[0][lag]) > most) { most = abs(out[0][lag]); best = lag; }
  yes("harmony", "dry sound without delay", 0, best == 100 && most == 20000);
}

static void drives(void) {
  static const double amounts[5] = {1, 4, 8, 10, 15.9}, small_gain[5] = {3.63, 3.63, 6.64, 7.61, 9.62};
  static const double full[6] = {1, 2, 4, 8, 10, 15.9}, peaks[6] = {1, .503, .254, .184, .166, .135};
  static const double parts[6] = {-14.9, -24.4, -29.2, -32.9, -36.4, -39.8};
  int i;
  for (i = 0; i < 5; i++) {
    one(UR_E_DIST); set(0, amounts[i]);
    expect("drive", "small signals at amount %g, dB", amounts[i], gain(1000, .004), small_gain[i], .4);
  }
  for (i = 0; i < 6; i++) {
    one(UR_E_DIST); set(0, full[i]);
    tone(0, seconds(1), 200, 1, 1); run(0, seconds(1));
    expect("drive", "peak of a full tone at amount %g", full[i], peak(out[0], seconds(.5), seconds(.5)) / 32768.0, peaks[i], peaks[i] * .1);
  }
  one(UR_E_DIST); set(0, 10);
  tone(0, seconds(1), 1000, .5, .5); run(0, seconds(1));
  for (i = 0; i < 6; i++) if ((2 * i + 1) * 1000 < rate * .3)
    expect("drive", "overtone %g at amount 10, dB", 2 * i + 1, db(at(out[0], seconds(.5), seconds(.4), 1000 * (2 * i + 1))), parts[i], 1);
  expect("drive", "even overtones, dB", 0, db(at(out[0], seconds(.5), seconds(.4), 2000)) < -75, 1, 0);
  {
    double before, after;
    one(UR_E_DIST); set(0, 15.9); before = gain(1000, .3);
    one(UR_E_DIST); set(0, 16.1); after = gain(1000, .3);
    expect("drive", "no step of level at amount 16, dB", 0, after - before, 0, .2);
  }
  one(UR_E_DIST); expect("drive", "20 Hz against 1 kHz, dB", 0, gain(20, .004), 6.64 - 7.3, 1.5);
}

static void moved(void) {
  static const double hz[9] = {100, 200, 300, 400, 600, 1000, 2000, 5000, 10000};
  static const double wanted[9] = {-4.3, -2.8, -1.7, -.9, .3, .7, -.3, -.4, -1.4}, other[9] = {-8.2, -11.1, -14.9, -20.4, -26.7, -19.9, -19, -11.3, -5.5};
  const int from = seconds(.2), n = seconds(1);
  int i;
  one(UR_E_RING); set(0, 300);
  tone(0, from + n, 1000, .5, .25); run(0, from + n);
  expect("ring", "difference tone, dB", 0, db(at(out[0], from, n, 700) / .5), -6.02, .1);
  expect("ring", "sum tone, dB", 0, db(at(out[0], from, n, 1300) / .5), -6.02, .1);
  expect("ring", "sum tone right, dB", 0, db(at(out[1], from, n, 1300) / .25), -6.02, .1);
  yes("ring", "the tone itself is gone", 0, db(at(out[0], from, n, 1000) / .5) < -70);
  set(1, .5); run(0, from + n);
  expect("ring", "half mix leaves half of the tone, dB", 0, db(at(out[0], from, n, 1000) / .5), -6.02, .1);
  for (i = 0; i < 9; i++) {
    if (rate < 40000 && (hz[i] < 300 || hz[i] > 2000)) continue;
    one(UR_E_SSB); set(0, 300);
    tone(0, from + n, hz[i], .5, .5); run(0, from + n);
    expect("shifter", "wanted side of %g Hz, dB", hz[i], db(at(out[0], from, n, hz[i] + 300) / .5), wanted[i], rate > 40000 ? 1 : 1.5);
    if (hz[i] == 300) continue; /* the other side stands still at 0 Hz */
    if (rate > 40000) expect("shifter", "other side of %g Hz, dB", hz[i], db(at(out[0], from, n, fabs(hz[i] - 300)) / .5), other[i], 3);
    else yes("shifter", "other side of %g Hz stays below", hz[i], at(out[0], from, n, fabs(hz[i] - 300)) < .1);
  }
  one(UR_E_SSB); set(0, -300);
  tone(0, from + n, 1000, .5, .5); run(0, from + n);
  expect("shifter", "1 kHz shifted down, dB", 0, db(at(out[0], from, n, 700) / .5), .7, rate > 40000 ? 1 : 1.5);
  yes("shifter", "both sides equal", 0, !memcmp(out[0], out[1], (size_t)(from + n) * 2));
  for (i = 0; i <= 4; i++) {
    const double b = i / 4.0;
    one(UR_E_BALANCE); set(0, b);
    tone(0, from, 1000, .5, .5); run(0, from);
    expect("balance", "left at %g", b, at(out[0], from / 2, from / 2, 1000) / .5, b <= .5 ? 1 : 2 - 2 * b, .01);
    expect("balance", "right at %g", b, at(out[1], from / 2, from / 2, 1000) / .5, b <= .5 ? 2 * b : 1, .01);
  }
}

static short pcm[44100];
static int last_sound(int n) { while (n > 0 && !out[0][n - 1]) n--; return n; }
static void samples(void) {
  static const double speed[6] = {.5, 1, 1, 1, 4, 4}, pitch[6] = {0, 0, 7, 12, 0, 24}, hz[6] = {50, 100, 149.8, 200, 400, 1600};
  const int n = seconds(1.5);
  int i;
  for (i = 0; i < 44100; i++) pcm[i] = to16(.5 * sin(2 * PI * 100 * i / 44100));
  silence(0, n);
  for (i = 0; i < 6; i++) {
    one(UR_E_SAMPLE); set(0, speed[i]); set(1, pitch[i]); set(2, 1);
    ur_voice_sample(&v, 0, pcm, 44100, 1, 44100, UR_MODE_ONESHOT, 1, 0);
    ur_voice_trigger(&v, 0, 1); run(0, n);
    expect("sample", "level of the tone at %g Hz", hz[i], at(out[0], 0, seconds(1), hz[i]), .5, .03);
  }
  one(UR_E_SAMPLE);
  ur_voice_sample(&v, 2, pcm, 22050, 1, 44100, UR_MODE_ONESHOT, 0, 0);
  ur_voice_trigger(&v, 2, 1); run(0, 100); ur_voice_trigger(&v, 2, 0); run(100, n - 100);
  expect("sample", "one-shot of half a second lasts, s", 0, (double)last_sound(n) / rate, .5, .004);
  expect("sample", "start level is half", 0, at(out[0], 0, seconds(.4), 100), .25, .01);
  ur_voice_sample(&v, 1, pcm, 44100, 1, 44100, UR_MODE_HOLD, 0, 6000);
  ur_voice_trigger(&v, 1, 1); run(0, 8000); ur_voice_trigger(&v, 1, 0); run(8000, n - 8000);
  expect("sample", "a held sample ends with the hand, samples", 0, last_sound(n), 8000, 80);
  ur_voice_sample(&v, 3, pcm, 44100, 1, 44100, UR_MODE_STARTSTOP, 1, 6000);
  tone(0, n, 1000, .5, .5);
  ur_voice_trigger(&v, 3, 1); run(0, n);
  expect("sample", "the voice is turned down while it plays", 0, at(out[0], n / 2, n / 4, 1000), .2, .01);
  ur_voice_trigger(&v, 3, 1); run(0, n);
  expect("sample", "and comes back", 0, at(out[0], n / 2, n / 4, 1000), .5, .01);
}

static void controllers(void) {
  /* a balance moved by the LFO shows its value as right minus left */
  static const double sine_at[8] = {.383, .924, .924, .383, -.383, -.924, -.924, -.383};
  const int cycle = seconds(1), n = 9 * cycle;
  int shape, i, values = 0, last = 1 << 20;
  for (i = 0; i < n; i++) in[0][i] = in[1][i] = 10000;
  for (shape = 0; shape < 4; shape++) {
    one(UR_E_BALANCE); set(0, .5);
    ur_voice_target(&v, UR_VOICE_LFO, 0, 0, UR_ONE / 2, 0);
    ur_voice_lfo(&v, shape, UR_ONE, 0);
    run(0, n);
    for (i = 0; i < 8; i++) {
      const int p = 8 * cycle + cycle * (2 * i + 1) / 16;
      const double now = (out[1][p] - out[0][p]) / 10000.0;
      if (shape == UR_SHAPE_SINE) expect("LFO", "sine, eighth %g", i, now, sine_at[i], .04);
      if (shape == UR_SHAPE_SQUARE) expect("LFO", "square, eighth %g", i, now, i < 4 ? 1 : -1, .02);
      if (shape == UR_SHAPE_SAWTOOTH) expect("LFO", "saw, eighth %g", i, now, 1 - (2 * i + 1) / 8.0, .04);
      if (shape == UR_SHAPE_RANDOM) {
        const int a = out[1][(i + 1) * cycle + cycle / 4] - out[0][(i + 1) * cycle + cycle / 4], b = out[1][(i + 1) * cycle + cycle * 3 / 4] - out[0][(i + 1) * cycle + cycle * 3 / 4];
        yes("LFO", "random holds through cycle %g", i, abs(a - b) < 40);
        if (abs(a - last) > 100) values++;
        last = a;
      }
    }
  }
  yes("LFO", "random changes from cycle to cycle", 0, values >= 6);
  one(UR_E_BALANCE); set(0, 0);
  ur_voice_target(&v, UR_VOICE_HANDLE, 0, 0, UR_ONE, 0);
  ur_voice_handle(&v, 5000); run(0, cycle);
  expect("LFO", "handle half way", 0, out[1][cycle - 1], 10000, 30);
  yes("LFO", "the stored value stays", 0, ur_voice_get(&v, 0, 0) == 0);
  ur_voice_handle(&v, 0); run(0, cycle);
  ur_voice_target(&v, UR_VOICE_SHAKE, 0, 0, UR_ONE / 2, 0);
  ur_voice_shake(&v, UR_ONE); run(0, cycle);
  for (i = 0; i < cycle && out[1][i] < 5000; i++);
  values = i;
  ur_voice_shake(&v, 0); run(0, cycle);
  for (i = 0; i < cycle && out[1][i] > 5000; i++);
  expect("LFO", "shake falls in twice the time it rises", 0, (double)(i - seconds(.004)) / (values - seconds(.004)), 2, .4);
}

/* ---- for every effect ---- */

/* settings at which each value can be heard */
static void audible(int e, int p) {
  static short tone_pcm[2000];
  int i;
  one(e);
  if (e == UR_E_HIGHPASS || e == UR_E_LOWPASS || e == UR_E_EQUALIZER) set(0, .5);
  if (e == UR_E_EQUALIZER) set(2, .7);
  if (e == UR_E_DELAY) { set(0, .05); set(5, p == 6 ? 0 : .6); }
  if (e == UR_E_SAMPLE) {
    for (i = 0; i < 2000; i++) tone_pcm[i] = to16(.3 * sin(2 * PI * i / 100));
    ur_voice_sample(&v, 0, tone_pcm, 2000, 1, 22050, UR_MODE_ONESHOT, 1, 3000);
    ur_voice_trigger(&v, 0, 1);
  }
}
/* The third difference: next to nothing for a tone of any loudness, three times the height for a jump. */
static int roughest(int from, int n) {
  int i, c, most = 0;
  for (c = 0; c < 2; c++) for (i = from; i < from + n; i++) {
    const int d = abs(out[c][i] - 3 * out[c][i - 1] + 3 * out[c][i - 2] - out[c][i - 3]);
    if (d > most) most = d;
  }
  return most;
}
static void every(void) {
  static short kept[2][MOST];
  static char name[120];
  const int n = seconds(.5);
  int e, p, k, i;
  for (e = 1; e < UR_VOICE_EFFECTS; e++) {
    const ur_voice_effect *effect = ur_voice_effects + e;
    one(e); silence(0, seconds(1)); run(0, seconds(1));
    snprintf(name, sizeof name, "%s: silence stays silence", effect->name);
    yes("every effect", name, 0, !peak(out[0], 0, seconds(1)) && !peak(out[1], 0, seconds(1)));
    if (e != UR_E_SAMPLE) {
      audible(e, 0);
      noise(0, n, 1); run(0, n); silence(0, seconds(6)); run(0, seconds(6));
      snprintf(name, sizeof name, "%s: ends after the sound, peak", effect->name);
      expect("every effect", name, 0, peak(out[0], seconds(5), seconds(1)), 0, 2);
    }
    for (p = 0; p < UR_VALUES && effect->params[p].key; p++) {
      const ur_voice_param *q = effect->params + p;
      int rough[2] = {0, 0}, differ;
      for (k = 0; k < 2; k++) {
        audible(e, p);
        ur_voice_set(&v, 0, p, k ? q->high : q->low);
        tone(0, n, 300, .3, .2); run(0, n);
        rough[k] = roughest(n / 2, n / 2);
        if (!k) memcpy(kept, out, sizeof kept);
      }
      /* half the rate is the most a shift can be, up or down */
      differ = (e == UR_E_SSB && rate < 40000) || memcmp(kept[0], out[0], (size_t)n * 2) || memcmp(kept[1], out[1], (size_t)n * 2);
      snprintf(name, sizeof name, "%s %s: both ends work and differ", effect->name, q->key);
      yes("every effect", name, 0, differ && (peak(out[0], 0, n) || peak(out[1], 0, n)));
      /* there and back while a tone sounds: nothing is much rougher than the two settled sounds */
      for (k = 0; k < 2; k++) {
        const int limit = (rough[0] > rough[1] ? rough[0] : rough[1]) * 3 / 2 + 400;
        audible(e, p);
        ur_voice_set(&v, 0, p, k ? q->high : q->low);
        tone(0, 2 * n, 300, .3, .2); run(0, n + 77);
        ur_voice_set(&v, 0, p, k ? q->low : q->high);
        run(n + 77, n - 77);
        i = roughest(n, n);
        snprintf(name, sizeof name, "%s %s: no click on the way %s (%d of %d)", effect->name, q->key, k ? "down" : "up", i, limit);
        yes("every effect", name, 0, i <= limit);
      }
      /* full scale at both ends; an overflow stops this program */
      for (k = 0; k < 4; k++) {
        audible(e, p);
        ur_voice_set(&v, 0, p, k & 1 ? q->high : q->low);
        if (e == UR_E_DELAY && p != 5 && p != 6) { set(5, 1); set(6, 1); }
        if (e == UR_E_DIST && p) set(0, 40);
        if (k & 2) noise(0, n, 1.2); else for (i = 0; i < n; i++) in[0][i] = in[1][i] = (short)(i / 43 & 1 ? 32767 : -32768);
        run(0, n);
      }
    }
    snprintf(name, sizeof name, "%s: full scale never wraps", effect->name);
    yes("every effect", name, 0, 1);
  }
  /* a wrap would turn the top of a wave over: loud low passes must follow the tone's sign */
  one(UR_E_EQUALIZER); set(0, .5); set(2, 1);
  tone(0, n, 650, 1, 1); run(0, n);
  for (i = n / 2, k = 0; i < n; i++) if (abs(in[0][i]) > 16000 && (in[0][i] > 0) != (out[0][i] > 0)) k++;
  expect("every effect", "loudest equalizer keeps its sign, turned samples", 0, k, 0, 0);
}

static void chains(void) {
  int effects[UR_VOICE_ROWS], i, k, n = seconds(1), top;
  chain2(UR_E_BALANCE, 2, UR_E_BALANCE, 1, 2); set(0, 0);
  tone(0, n, 1000, .25, .25); run(0, n);
  expect("chain", "side bus comes back, left", 0, at(out[0], n / 2, n / 2, 1000), .5, .01);
  expect("chain", "side bus comes back, right", 0, at(out[1], n / 2, n / 2, 1000), .25, .01);
  chain2(UR_E_BALANCE, 2, 0, 0, 1); set(0, 0); run(0, n);
  yes("chain", "bus 2 leaves the main sound alone", 0, !memcmp(in[0], out[0], (size_t)n * 2) && !memcmp(in[1], out[1], (size_t)n * 2));
  for (i = 0; i < UR_VOICE_ROWS; i++) effects[i] = UR_E_DELAY;
  ur_voice_init(&v, memory, room, rate);
  yes("chain", "16 delays fit in UR_VOICE_MEMORY", 0, ur_voice_chain(&v, UR_VOICE_ROWS, effects, 0));
  for (i = 0; i < UR_VOICE_ROWS; i++) effects[i] = 1 + i % (UR_VOICE_EFFECTS - 1);
  yes("chain", "16 effects in series", 0, ur_voice_chain(&v, UR_VOICE_ROWS, effects, 0));
  noise(0, n, 1.2); run(0, n);
  ur_voice_init(&v, memory, 100, rate);
  effects[0] = UR_E_DELAY;
  yes("chain", "too little memory is told", 0, !ur_voice_chain(&v, 1, effects, 0));
  tone(0, n, 1000, .25, .25); run(0, n);
  yes("chain", "and the sound passes", 0, !memcmp(in[0], out[0], (size_t)n * 2));
  for (k = 0; k < UR_PRESETS; k++) {
    const ur_preset *p = ur_voice_presets + k;
    int row, param, right = 1;
    ur_voice_init(&v, memory, room, rate);
    yes("preset", "preset %g loads", k, ur_voice_preset(&v, p));
    for (row = 0; row < p->rows; row++) for (param = 0; param < UR_VALUES; param++)
      if (p->row[row].given >> param & 1 && (!ur_voice_effects[p->row[row].effect].params[param].key || ur_voice_get(&v, row, param) != p->row[row].values[param])) right = 0;
    yes("preset", "preset %g holds only values in range", k, right);
    for (i = 0; i < 3; i++) {
      ur_voice_handle(&v, i == 1 ? UR_ONE : 0); ur_voice_shake(&v, i == 2 ? UR_ONE : 0);
      run(0, n);
      top = peak(out[0], n / 2, n / 2);
      yes("preset", i == 0 ? "preset %g sounds and stays below full scale" : i == 1 ? "preset %g with the handle pressed" : "preset %g shaken", k, top > 1500 && top < 32000);
    }
  }
  /* a new chain while a tone sounds */
  ur_voice_init(&v, memory, room, rate);
  n -= n % 10;
  tone(0, n, 300, .3, .3);
  for (i = 0; i < 10; i++) { ur_voice_preset(&v, ur_voice_presets + i % 4); run(i * n / 10, n / 10); }
  expect("preset", "roughness while the presets change", 0, roughest(3, n - 3), 0, 1500);
}

int main(int count, char **words) {
  if (count > 1) rate = atoi(words[1]);
  room = UR_VOICE_MEMORY(rate, UR_VOICE_ROWS);
  memory = (int *)malloc((size_t)room);
  filters(); delays(); reverbs(); harmonies(); drives(); moved(); samples(); controllers(); every(); chains();
  free(memory);
  puts("end|end|0|0|0");
  return 0;
}
