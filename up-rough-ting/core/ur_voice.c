/* ur_voice.c - see ur_voice.h. Written from measured behaviour; the maths is textbook: a state variable filter solved for
 * each sample, a Hilbert filter with a plain window, overlapping grains, and four crossed delay lines. */
#include <string.h>

#include "ur_voice.h"

typedef long long wide; /* only where controls are worked out, never for each sample */
#define ONE (1 << 24)
#define ROOM (8 * ONE)
#define COUNT(x) ((int)(sizeof(x) / sizeof(x)[0]))

#define U UR_ONE
const ur_voice_effect ur_voice_effects[UR_VOICE_EFFECTS] = {
  {"", {{0, 0, 0, 0}}},
  {"HIGHPASS", {{"cutoff", 0, U, 0}, {"Q", 0, U, 0}}},
  {"LOWPASS", {{"cutoff", 0, U, U}, {"Q", 0, U, 0}}},
  {"DIST", {{"amount", 0, 40 * U, 8 * U}, {"lowpass-cutoff", 0, U, U}, {"highpass-cutoff", 0, U, 0}, {"mix", 0, U, U}}},
  {"SSB", {{"frequency", -20000 * U, 20000 * U, 5 * U}}},
  {"RING", {{"frequency", 0, 20000 * U, 100 * U}, {"mix", 0, U, U}}},
  {"REVERB", {{"dry-level", 0, U, U}, {"wet-level", 0, U, U / 2}, {"time", 0, U, U / 2}, {"spring-mix", 0, U, U}, {"highpass-cutoff", 0, U, 0},
    {"tone-lowpass", 0, U, U}, {"tone-highpass", 0, U, 0}}}, /* the Colour of the main Reverb; no pack has these keys */
  {"HARMONY", {{"dry-level", 0, U, 0}, {"pitch", U / 2, 2 * U, U}}},
  {"DELAY", {{"time", 0, 11 * U / 10, U / 4}, {"lowpass-cutoff", 0, U, U}, {"highpass-cutoff", 0, U, 0}, {"wet-level", 0, U, U},
    {"dry-level", 0, U, U}, {"echo", 0, U, 0}, {"cross-feed", 0, U, 0}, {"balance", 0, U, U / 2}}},
  {"BALANCE", {{"balance", 0, U, U / 2}}},
  {"SAMPLE", {{"speed", 0, 4 * U, U}, {"pitch", -24 * U, 24 * U, 0}, {"level", 0, U, U / 2}, {"balance", 0, U, U / 2}}},
  {"EQUALIZER", {{"cutoff", 0, U, 0}, {"Q", 0, U, 0}, {"gain", -U, U, 0}}},
};
enum { DI_AMOUNT, DI_LOW, DI_HIGH, DI_MIX };
enum { RE_DRY, RE_WET, RE_TIME, RE_SPRING, RE_HIGH, RE_TONE_LOW, RE_TONE_HIGH };
enum { DE_TIME, DE_LOW, DE_HIGH, DE_WET, DE_DRY, DE_ECHO, DE_CROSS, DE_BALANCE };
enum { SA_SPEED, SA_PITCH, SA_LEVEL, SA_BALANCE };

#define NOWHERE {UR_NONE, 0, 0, 0}
const ur_preset ur_voice_presets[UR_PRESETS] = {
  {1, "Yard Echo", "Handle opens the repeats, shake throws them", 2, {
    {UR_E_DELAY, 0, 255, {3750, 6600, 3300, 4200, U, 4500, 0, 5000}},
    {UR_E_SAMPLE, 0, 15, {U, 0, 6000, 5000}}},
    {0, DE_LOW, 2400, 0}, {0, DE_ECHO, 4800, 0}, {0, DE_TIME, 12, 0}, UR_SHAPE_SINE, 4 * U / 10, 0, 1},
  {1, "Tin Roof", "Handle fills the tank, shake bends the spring", 3, {
    {UR_E_DIST, 0, 15, {22000, 7800, 2200, 3500}},
    {UR_E_REVERB, 0, 31, {9000, 1200, 6800, 9000, 3000}},
    {UR_E_SAMPLE, 0, 15, {U, 0, 6000, 5000}}},
    {1, RE_WET, 7800, 0}, {1, RE_SPRING, -4000, 0}, NOWHERE, UR_SHAPE_SINE, U, 0, 2},
  {1, "Duppy Choir", "Handle takes the voice from low to high, shake brings the real one back", 4, {
    {UR_E_HARMONY, 0, 3, {0, 6670}},
    {UR_E_EQUALIZER, 0, 7, {6200, 1000, 3500}},
    {UR_E_REVERB, 0, 31, {8500, 2600, 5400, 7000, 3400}},
    {UR_E_SAMPLE, 0, 15, {U, 0, 6000, 5000}}},
    {0, 1, 8330, 0}, {0, 0, 9000, 0}, NOWHERE, UR_SHAPE_SINE, U, 0, 3},
  {1, "Wire Wobble", "Handle shifts the voice, shake starts the ping-pong", 4, {
    {UR_E_RING, 0, 3, {47 * U, 4500}},
    {UR_E_SSB, 0, 1, {-140 * U}},
    {UR_E_DELAY, 0, 255, {2800, 8200, 3700, 1000, U, 1500, 5500, 9000}},
    {UR_E_SAMPLE, 0, 15, {U, 0, 6000, 5000}}},
    {1, 0, 420 * U, 0}, {2, DE_WET, 7500, 0}, {0, 0, 18 * U, 0}, UR_SHAPE_RANDOM, 6 * U, 0, 3},
};

/* ---- numbers ---- */

#ifdef __m68k__ /* a small loop that runs for each sample, written out n times: on a 68060 its counting costs as much as its work */
#define WRITE_OUT_(x) _Pragma(#x)
#define WRITE_OUT(n) WRITE_OUT_(GCC unroll n)
#else
#define WRITE_OUT(n)
#endif

static int limit(int v, int low, int high) { return v < low ? low : v > high ? high : v; }
static int hold(int v) { return limit(v, -ROOM, ROOM); }

/* a * c / 32768 to the nearest, c from -32768 to 32768. */
#if defined(__GNUC__) && (defined(__mc68020__) || defined(__mc68030__) || defined(__mc68040__) || defined(__mc68060__))
/* The line below in 8 instructions; the compiler takes 12 and more, and the effects do little else. */
static inline int mul(int a, int c) {
  int part = a;
  __asm__("and.l #32767,%1\n\tmuls.l %2,%1\n\tadd.l #16384,%1\n\tasr.l %3,%1\n\tasr.l %3,%0\n\tmuls.l %2,%0\n\tadd.l %1,%0"
    : "+&d"(a), "+&d"(part) : "dmi"(c), "d"(15) : "cc");
  return a;
}
#else
static int mul(int a, int c) { return (a >> 15) * c + (((a & 32767) * c + 16384) >> 15); }
#endif

/* One product for the two of mul(), which is what a multiplication costs on a 68060 (2 cycles, but mul() is 9): the sound
 * loses 9 bits, half a step of the 14 bit output, to the nearest, and the number 4. |a| below 2^29, and 32768 is not 1.
 * Never in a loop that feeds itself and must fall silent (the repeats of the Delay, the lines of the tank): what is rounded
 * comes back and the tail does not end. thoughts/spot/reports/ting-one-product-2026-12-27.md */
static inline int mulq(int a, int c) { return (((a + 256) >> 9) * (c >> 4)) >> 2; }
#define ALWAYS static inline __attribute__((always_inline))
ALWAYS int product(int a, int c, int exact) { return exact ? mul(a, c) : mulq(a, c); }

ALWAYS int scale(int a, ur_coef c, int exact) {
  a = product(a, c.m, exact);
  return c.s > 0 ? (a + (1 << (c.s - 1))) >> c.s : a * (1 << -c.s);
}
/* The same for an integrator: what is rounded away comes back with the next sample, so a low filter does not stop early. */
ALWAYS int step_of(int a, ur_coef c, int *rest, int exact) {
  a = product(a, c.m, exact);
  if (c.s <= 0) return a * (1 << -c.s);
  a += *rest;
  *rest = a & ((1 << c.s) - 1);
  return a >> c.s;
}
static ur_coef coef(wide v) { /* v x 2^24 */
  ur_coef c = {0, 0};
  if (v <= 0) return c;
  while (v >= ONE) { v >>= 1; c.s--; }
  while (v < ONE / 2) { v <<= 1; c.s++; }
  c.m = (int)((v + 256) >> 9);
  return c;
}

/* 2^(x / 65536), x 2^24 */
static wide power(int x) {
  const int whole = x >> 16, f = x & 65535;
  wide p = 1431684;
  p = 10327388 + ((p * f) >> 16);
  p = 59597082 + ((p * f) >> 16);
  p = 257941252 + ((p * f) >> 16);
  p = 744261118 + ((p * f) >> 16);
  p = (1 << 30) + ((p * f) >> 16);
  return whole >= 6 ? p << (whole - 6) : p >> (6 - whole);
}
/* tan(pi * hz / rate) x 2^24; hz x 2^14. By the half angle, so five terms are enough. */
static int tangent(wide hz, int rate) {
  const wide h = hz * 1686629713 / rate >> 14, y = (h * h) >> 30;
  wide t = 23482166;                      /* 62/2835, 17/315, 2/15, 1/3 x 2^30 */
  t = 57948289 + ((t * y) >> 30);
  t = 143165577 + ((t * y) >> 30);
  t = 357913941 + ((t * y) >> 30);
  t = (1 << 30) + ((t * y) >> 30);
  t = (t * h) >> 30;
  return (int)(((2 * t) << 24) / ((1 << 30) - ((t * t) >> 30)));
}
static int sine(const ur_voice *v, ur_u32 phase) {
  const short *s = v->sine + (phase >> 22);
  return s[0] + (((s[1] - s[0]) * (int)((phase >> 7) & 32767)) >> 15);
}
static ur_u32 per_sample(const ur_voice *v, int hz) { /* hz x UR_ONE; more than half the rate would only fold back */
  const int top = v->rate / 2 < 20000 ? v->rate / 2 * UR_ONE : 20000 * UR_ONE;
  return (ur_u32)(((wide)limit(hz, -top, top) << 32) / ((wide)v->rate * UR_ONE));
}

/* ---- gains that move in a straight line through a block ---- */

static int part(int value) { return value * 2048 / (UR_ONE / 16); } /* UR_ONE = 32768 */
static void ramp(ur_ramp *r, int gain, int n, int fresh) {
  r->v = r->goal;
  r->goal = gain * 256;
  if (fresh) r->v = r->goal;
#ifdef UR_FX_ASM /* a ramp that stands: no divide on the 68060, the same 0 */
  if (r->goal == r->v) { r->step = 0; return; }
#endif
  r->step = (r->goal - r->v) / n;
}
static int next(ur_ramp *r) { r->v += r->step; return r->v >> 8; }
/* 1 = the gain is this one for the whole block; mul() by 0 gives 0 and by 32768 the same number, so it can be left out. */
static int still(const ur_ramp *r, int gain) { return !r->step && r->v == gain * 256; }
/* In the middle both sides are as they were; away from it only one side goes down. */
static void ramp_balance(ur_ramp *r, int balance, int level, int n, int fresh) {
  ramp(r, part((int)((wide)level * limit(2 * UR_ONE - 2 * balance, 0, UR_ONE) / UR_ONE)), n, fresh);
  ramp(r + 1, part((int)((wide)level * limit(2 * balance, 0, UR_ONE) / UR_ONE)), n, fresh);
}

/* ---- filters ---- */

enum { CUT, BELL };
/* Each 1/128 of the control is 5.6 percent of frequency. With Q at 0 it is a Butterworth filter whose corner is 1.41 times
 * that frequency; from Q .25 on the peak stands on the frequency itself. Between the two it moves without a jump. */
static void tune_from(const ur_voice *v, const int *cutoffs, ur_tuning *t, int cutoff, int q, int kind) { /* cutoffs: the table of the rate the filter runs at */
  const int p = cutoff * 2048 / (UR_ONE / 16), i = p >> 8;
  int n;
  wide g, k;
  if (t->now[0].m && t->cutoff == cutoff && t->q == q) return;
  t->cutoff = cutoff; t->q = q; t->grow = 0; t->block = v->step;
  g = cutoffs[i] + (((wide)cutoffs[i + 1] - cutoffs[i]) * (p & 255) >> 8);
  if (kind == BELL) k = 9646899 * power(-(int)((wide)q * 5 * 65536 / UR_ONE)) >> 24; /* .575 */
  else {
    const int low = limit(q, 0, UR_ONE / 4), more = q - low;
    k = power(32768 - (int)((wide)low * 536084 / UR_ONE) - limit((int)((wide)more * 642253 / UR_ONE), 0, 461257));
    g = g * (23726566 - (wide)low * 4 * (23726566 - ONE) / UR_ONE) >> 24;
  }
  if (g > (wide)6 * ONE) g = (wide)6 * ONE;
  t->to[0] = coef(g);
  t->to[1] = coef(g + k);
  t->to[2] = coef(((wide)ONE << 24) / (ONE + (g * (g + k) >> 24)));
  if (!t->now[0].m) { memcpy(t->now, t->to, sizeof t->now); return; }
  t->left = v->step;
  for (n = 0; n < 2; n++) { /* in a straight line, both ends on the coarser scale */
    ur_coef *c = t->now + n;
    const int s = c->s < t->to[n].s ? c->s : t->to[n].s;
    t->at[n] = (c->m << 8) >> (c->s - s);
    t->step[n] = (((t->to[n].m << 8) >> (t->to[n].s - s)) - t->at[n]) / v->step;
    c->s = s; c->m = t->at[n] >> 8;
  }
}
static void tune(const ur_voice *v, ur_tuning *t, int cutoff, int q, int kind) { tune_from(v, v->cutoffs, t, cutoff, q, kind); }
/* Once in each sample, so a high pass or a bell does not step. The third number must fit the other two exactly or the filter
 * is not stable, so it takes one 32 bit division, only while a filter moves. */
static void slide(ur_tuning *t) {
  int n;
  if (!t->left) return;
  if (!--t->left) { memcpy(t->now, t->to, sizeof t->now); t->grow = 0; return; }
  for (n = 0; n < 2; n++) t->now[n].m = (t->at[n] += t->step[n]) >> 8;
  n = (t->at[0] >> (11 + t->now[0].s)) * (t->at[1] >> (11 + t->now[1].s)); /* 4096 * 4096 */
  t->now[2].m = (1 << 30) / ((n + ONE) >> 9);
  t->now[2].s = 0;
}
enum { LOW, BAND, HIGH };
ALWAYS int filter_as(ur_filter *f, const ur_tuning *t, int x, int which, int exact) { /* |x| up to ROOM */
  /* One product only where what goes in is held to ROOM (band, b). The sum before the highs and the highs themselves can be
   * several times ROOM, more than mulq() takes (found by the overflow check of upRoughTingReverbBits.test.ts): mul(). */
  const int h = scale(x - scale(f->band, t->now[1], exact) - f->low, t->now[2], 1);
  int step = step_of(h, t->now[0], &f->r1, 1), y;
  const int b = hold(f->band + step);
  f->band = hold(f->band + 2 * step);
  step = step_of(b, t->now[0], &f->r2, exact);
  y = which == HIGH ? h : which == BAND ? b : f->low + step;
  f->low = hold(f->low + 2 * step);
  return hold(y);
}
static int filter(ur_filter *f, const ur_tuning *t, int x, int which) { return filter_as(f, t, x, which, 0); }
static int filter_exact(ur_filter *f, const ur_tuning *t, int x, int which) { return filter_as(f, t, x, which, 1); }

/* A high pass at 0 is left out and a shift takes the rumble from f->low. What it held goes on there and it finds itself at rest
 * when the knob comes back: no jump either way. */
static void settle(ur_filter *f, const ur_tuning *t) {
  if (f->band) f->low += scale(f->band, t->now[1], 1);
  f->band = f->r1 = f->r2 = 0;
}

/* The same for n samples, up to a block, while the filter stands still, in place: most of the work of a reverb. Gives the same
 * bits as filter(). */
ALWAYS int held(int v, int bound) { return bound ? hold(v) : v; }
/* bound: 0 = no value can reach ROOM. up: g and g + k are 1/2 and more, so nothing is rounded away (g.s, k.s
 * up to 0). even: 1 / (1 + g(g + k)) is 1/2 and more (d.s is 0), which also happens with up, for g up to about .8. */
ALWAYS void filter_run(ur_filter *f, const ur_tuning *t, int *x, int n, int which, int bound, int up, int even, int exact) {
  const ur_coef g = t->now[0], k = t->now[1], d = t->now[2];
  const int mask = up ? 0 : (1 << g.s) - 1, shift = up ? -g.s : g.s, half = even ? 0 : 1 << (d.s - 1);
  int low = f->low, band = f->band, r1 = f->r1, r2 = f->r2;
  const int *end = x + n;
  do {
    int h = band, step, b;
    h = product(h, k.m, exact) << -k.s;
    h = mul(*x - h - low, d.m); /* as in filter_as() */
    if (!even) h = (h + half) >> d.s;
    if (which == HIGH) *x++ = held(h, bound);
    step = mul(h, g.m);
    if (up) step <<= shift; else { step += r1; r1 = step & mask; step >>= shift; }
    b = held(band + step, bound);
    band = held(band + 2 * step, bound);
    step = product(b, g.m, exact);
    if (up) step <<= shift; else { step += r2; r2 = step & mask; step >>= shift; }
    low += step;
    if (which == LOW) *x++ = held(low, bound);
    low = held(low + step, bound);
  } while (x != end);
  f->low = low; f->band = band; f->r1 = r1; f->r2 = r2;
}
/* 1 = nothing in the next n samples, up to a block, can reach ROOM, so it need not be looked at each time. With e = low^2 +
 * band^2 a sample x adds at most x^2 g / k to e, and nothing is larger than |x| + (1 + k) root e. Counted in 1/2048 of 1.0, up to
 * 7.0; the rest is for the rounding. peak: 1 = |x| is known to be 2.0 at most. */
static int small_enough(const ur_filter *f, ur_tuning *t, const int *x, int n, int which, int peak) {
  const int low = f->low >> 13, band = f->band >> 13;
  int spare, top, all = 0;
  if (!t->grow) { /* what a block of 1.0 adds to e, and the largest e */
    const int g = (t->now[0].s > 0 ? t->now[0].m >> t->now[0].s : t->now[0].m << -t->now[0].s) / 32 + 1;
    const int k = (t->now[1].m << -t->now[1].s) / 32 - g, most = 10240 * 1024 / (1025 + k);
    const int one = k < 512 ? 1 << 30 : (t->block << 22) / k;
    t->grow = g > (1 << 30) / one ? 1 << 30 : one * g; /* 1 << 30 is more than any spare: every value is looked at */
    t->most = most * most;
  }
  spare = (which == HIGH ? t->most : 14336 * 14336) - low * low - band * band;
  if (spare >> 2 >= t->grow) top = 2 * ONE;
  else if (spare >= t->grow) top = ONE;
  else if (spare >= t->grow >> 2) top = ONE / 2;
  else return 0;
#ifdef UR_FX_ASM
  if (peak == 2 && top >= ONE) return 1; /* a short x 512 lies in -1.0 to below 1.0: nothing to look at */
#endif
  if (peak && top == 2 * ONE) return 1;
  {
    int i;
    WRITE_OUT(8)
    for (i = 0; i < n; i++) all |= x[i] + top;
  }
  return !(all & -2 * top);
}
#ifdef UR_FX_ASM
/* filter_run() with mul() by hand for the 68060, ../amiga/tg_fx.s: the same bits. flags: 1 HIGH, 2 bound, 4 up, 8 even. */
void tg_filter(ur_filter *f, const ur_tuning *t, int *x, int n, int flags);
typedef char filter_places[sizeof(ur_filter) == 16 && __builtin_offsetof(ur_tuning, now) == 36 && sizeof(ur_coef) == 8 ? 1 : -1];
#endif
ALWAYS void filter_still_as(ur_filter *f, ur_tuning *t, int *x, int n, int which, int peak, int exact) {
  const int up = t->now[0].s <= 0, even = !t->now[2].s;
  int i;
  if (t->now[1].s > 0 || t->now[2].s < 0) { for (i = 0; i < n; i++) x[i] = filter_as(f, t, x[i], which, exact); return; }
#ifdef UR_FX_ASM
  /* what a filter keeps is held to ROOM by every path but settle(); tg_filter counts on it where it holds values */
  if (exact && (unsigned)(f->low + ROOM) <= 2u * ROOM && (unsigned)(f->band + ROOM) <= 2u * ROOM) {
    tg_filter(f, t, x, n, (which == HIGH) | (small_enough(f, t, x, n, which, peak) ? 0 : 2) | up << 2 | even << 3);
    return;
  }
#endif
  if (!small_enough(f, t, x, n, which, peak)) {
    if (which == HIGH) filter_run(f, t, x, n, HIGH, 1, up, even, exact); else filter_run(f, t, x, n, LOW, 1, up, even, exact);
  } else if (which == HIGH) {
    if (up && even) filter_run(f, t, x, n, HIGH, 0, 1, 1, exact);
    else if (up) filter_run(f, t, x, n, HIGH, 0, 1, 0, exact);
    else if (even) filter_run(f, t, x, n, HIGH, 0, 0, 1, exact);
    else filter_run(f, t, x, n, HIGH, 0, 0, 0, exact);
  } else {
    if (up && even) filter_run(f, t, x, n, LOW, 0, 1, 1, exact);
    else if (up) filter_run(f, t, x, n, LOW, 0, 1, 0, exact);
    else if (even) filter_run(f, t, x, n, LOW, 0, 0, 1, exact);
    else filter_run(f, t, x, n, LOW, 0, 0, 0, exact);
  }
}

static void filter_still(ur_filter *f, ur_tuning *t, int *x, int n, int which, int peak) { filter_still_as(f, t, x, n, which, peak, 0); }
/* with mul(): the Delay, whose repeats go through it */
static void filter_still_exact(ur_filter *f, ur_tuning *t, int *x, int n, int which, int peak) { filter_still_as(f, t, x, n, which, peak, 1); }

/* Both sides through the same filter, moving or not. */
ALWAYS void filter_pair(ur_filter *f, ur_tuning *t, int *l, int *r, int n, int which, int peak, int exact) {
  if (t->left) for (; n; n--, l++) { /* r: 0 = only one side */
    slide(t);
    if (exact) { *l = filter_exact(f, t, *l, which); if (r) { *r = filter_exact(f + 1, t, *r, which); r++; } }
    else { *l = filter(f, t, *l, which); if (r) { *r = filter(f + 1, t, *r, which); r++; } }
  } else if (exact) { filter_still_exact(f, t, l, n, which, peak); if (r) filter_still_exact(f + 1, t, r, n, which, peak); }
  else { filter_still(f, t, l, n, which, peak); if (r) filter_still(f + 1, t, r, n, which, peak); }
}
/* to[] = x[] at this gain, or that much more with `more`; the ramp is a copy, so both sides move alike. */
#ifdef UR_FX_ASM
/* the loop of scaled() for a gain that stands, ../amiga/tg_fx.s: the same bits */
void tg_scaled(int *to, const int *x, int gain, int n);
void tg_scaled_more(int *to, const int *x, int gain, int n);
/* the way in and out of ur_voice_render: to[] = in[] * 512; out[] = (x[] + 256) >> 9 held to a short */
void tg_in(int *to, const short *in, int n);
void tg_out(short *out, const int *x, int n);
/* 2 for the first row: it hears what came in, a short x 512 (the lead only makes it smaller), which small_enough() need not read */
#define STRAIGHT(v, e) ((e) == (v)->row ? 2 : 0)
#else
#define STRAIGHT(v, e) 0
#endif
ALWAYS void scaled(int *to, const int *x, ur_ramp r, int n, int more) {
  const int *const end = x + n, gain = r.v >> 8;
#ifdef UR_FX_ASM
  if (!r.step) { if (more) tg_scaled_more(to, x, gain, n); else tg_scaled(to, x, gain, n); return; }
#endif
  if (r.step) for (; x != end; x++, to++) { const int y = mul(*x, next(&r)); *to = more ? *to + y : y; }
  else for (; x != end; x++, to++) { const int y = mul(*x, gain); *to = more ? *to + y : y; }
}

/* ---- the effects; l and r in place ---- */

/* gives 1: the sound is held to ROOM already */
static int cut_effect(ur_voice *v, ur_voice_row *e, int *l, int *r, int n) {
  const int pass = e->effect == UR_E_HIGHPASS;
  tune(v, &e->low, e->now[0], e->now[1], CUT);
  ramp(e->ramp, pass ? 32768 - 16384 * limit(e->now[1], 0, UR_ONE / 4) / (UR_ONE / 4) : 32768, n, e->fresh);
  if (v->mono) r = 0;
  if (pass) filter_pair(e->f, &e->low, l, r, n, HIGH, STRAIGHT(v, e), 1); else filter_pair(e->f, &e->low, l, r, n, LOW, STRAIGHT(v, e), 1);
  if (!still(e->ramp, 32768)) { scaled(l, l, *e->ramp, n, 0); if (r) scaled(r, r, *e->ramp, n, 0); }
  return 1;
}

static void equalizer(ur_voice *v, ur_voice_row *e, int *l, int *r, int n) {
  int i;
  wide m;
  tune(v, &e->low, e->now[0], e->now[1], BELL);
  /* 18 dB up or down; gain * damping of the band, as a quarter */
  m = power((int)((wide)e->now[2] * 195953 / UR_ONE)) - ONE;
  m = (m * 9646899 >> 24) * power(-(int)((wide)e->now[1] * 5 * 65536 / UR_ONE)) >> 24;
  ramp(e->ramp, (int)(m >> 11), n, e->fresh);
  for (i = 0; i < n; i++) {
    const int gain = next(e->ramp);
    slide(&e->low);
    l[i] += mul(filter_exact(e->f, &e->low, l[i], BAND), gain) * 4;
    r[i] += mul(filter_exact(e->f + 1, &e->low, r[i], BAND), gain) * 4;
  }
}

static int root(ur_u32 x) {
  ur_u32 r = 0, bit = 1u << 30;
  while (bit > x) bit >>= 2;
  for (; bit; bit >>= 2) {
    if (x >= r + bit) { x -= r + bit; r = (r >> 1) + bit; } else r >>= 1;
  }
  return (int)r;
}
static void drive(ur_voice *v, ur_voice_row *e, int *l, int *r, int n) {
  const int amount = limit(e->now[DI_AMOUNT], UR_ONE, 40 * UR_ONE);
  /* the level: 1 / amount up to 4, then .5 / root of amount, without the step a constant would give */
  const int level = amount < 4 * UR_ONE ? (int)((wide)32768 * UR_ONE / amount) : 1638400 / root((ur_u32)amount);
  const int slow = 41 * 32768 / v->rate; /* a high pass at 6.5 Hz */
  int i;
  tune(v, &e->high, e->now[DI_HIGH], 0, CUT);
  tune(v, &e->low, e->now[DI_LOW], 0, CUT);
  ramp(e->ramp, (int)((wide)amount * 1024 / UR_ONE), n, e->fresh); /* amount x 64, and 4 bits for the ramp */
  ramp(e->ramp + 1, level, n, e->fresh);
  ramp(e->ramp + 2, part(e->now[DI_MIX]), n, e->fresh);
  for (i = 0; i < n; i++) {
    const int gain = next(e->ramp) >> 4, out = next(e->ramp + 1), mix = next(e->ramp + 2);
    int x;
    slide(&e->high); slide(&e->low);
    x = filter_exact(e->f, &e->high, (l[i] + r[i]) / 2, HIGH);
    x = limit((limit(x, -4 * ONE, 4 * ONE) >> 7) * gain, -(1 << 23), 1 << 23) >> 8;
    x = (x * ((98304 - ((x * x) >> 15)) >> 1)) >> 15; /* 1.5x - .5x^3, x 2^15 */
    x = filter_exact(e->f + 1, &e->low, mul(x * 512, out), LOW);
    x = limit(x, -2 * ONE, 2 * ONE);
    e->block += mul(x * 16 - e->block, slow);
    x -= e->block >> 4;
    l[i] += mul(x - l[i], mix);
    r[i] += mul(x - r[i], mix);
  }
}

static void ring(ur_voice *v, ur_voice_row *e, int *l, int *r, int n) {
  const ur_u32 step = per_sample(v, e->now[0]);
  int i;
  ramp(e->ramp, part(e->now[1]), n, e->fresh);
  for (i = 0; i < n; i++) {
    const int mix = next(e->ramp), gain = 32768 - mix + mul(sine(v, e->phase + 0x40000000u), mix);
    e->phase += step;
    l[i] = mul(l[i], gain);
    r[i] = mul(r[i], gain);
  }
}

/* 16 bits hold +/-2.0 */
static short small(int x) { return (short)((limit(x, -2 * ONE, 2 * ONE - 1024) + 512) >> 10); }
/* A ring kept twice in a row, so the newest n samples always lie in one piece, the newest first. */
static const short *push(ur_voice_row *e, int n, short x) {
  e->at = e->at ? e->at - 1 : n - 1;
  e->mem[e->at] = e->mem[e->at + n] = x;
  return e->mem + e->at;
}

#define HILBERT(rate) limit((16 * (rate) + 28125) / 56250, 4, 16) /* pairs of taps: the same tone at every rate */
/* The filter is short and its window plain, and at high rates the two halves stand one sample apart. So the other sideband
 * is heard at both ends of the range, which is a part of this sound. */
static void shift(ur_voice *v, ur_voice_row *e, int *l, int *r, int n) {
  const int pairs = HILBERT(v->rate), middle = 2 * pairs - 1, apart = v->rate > 40000;
  const ur_u32 step = per_sample(v, e->now[0]);
  int i, k, tap[16];
  for (k = 0; k < pairs; k++) tap[k] = 10430 / (2 * k + 1); /* 2 / pi / n */
  for (i = 0; i < n; i++) {
    const short *z = push(e, 4 * pairs, small((l[i] + r[i]) / 2)), *newer = z + middle - 1, *older = z + middle + 1;
    int sum = 0;
    for (k = 0; k < pairs; k++, newer -= 2, older += 2) sum += (*older - *newer) * tap[k];
    l[i] = r[i] = mul(z[middle + apart] * 1024, sine(v, e->phase + 0x40000000u)) - mul(sum >> 4, sine(v, e->phase));
    e->phase += step;
  }
}

#define HOP(rate) ((rate) * 8 / 225 * 2 / 5 * 2) /* 28.4 ms; even, so unison falls on whole samples */
/* Three grains of 85 ms under a raised cosine, one begins as another ends its first third. They begin where the input is,
 * not where the last one was in its wave: a held tone goes to a grid of 35 Hz. The middle of a grain is 43 ms old.
 * At ratio 1 the three run together, so unison is clean and 3 dB louder. The dry sound is not delayed. */
static void harmony(ur_voice *v, ur_voice_row *e, int *l, int *r, int n) {
  const int hop = HOP(v->rate), all = 3 * hop, length = 2 * all;
  const int ratio = (int)((wide)e->now[1] * 65536 / UR_ONE);
  const ur_u32 turn = 0xffffffffu / (ur_u32)all;
  int i, g;
  ramp(e->ramp, part(e->now[0]), n, e->fresh);
  for (i = 0; i < n; i++) {
    const int dry = next(e->ramp);
    int wet = 0;
    e->mem[e->at] = small((l[i] + r[i]) / 2);
    for (g = 0; g < 3; g++) {
      int j = e->count + g * hop, a, b, place;
      if (j >= all) j -= all;
      if (!j) {
        int from = (e->at - 2) * 65536 - ratio / 2 * all; /* ratio 2: the end of the grain meets the input */
        if (from < 0) from += length * 65536;
        e->grain[g].on = 1; e->grain[g].pos = from; e->grain[g].step = ratio;
      }
      if (!e->grain[g].on) continue;
      place = e->grain[g].pos >> 16;
      a = e->mem[place]; b = e->mem[place + 1 < length ? place + 1 : 0];
      a = a * 1024 + (((b - a) * ((e->grain[g].pos >> 2) & 16383)) >> 4);
      wet += mul(a, (32768 - sine(v, (ur_u32)j * turn + 0x40000000u)) >> 2);
      e->grain[g].pos += e->grain[g].step;
      if (e->grain[g].pos >= length * 65536) e->grain[g].pos -= length * 65536;
    }
    if (++e->count == all) e->count = 0;
    if (++e->at == length) e->at = 0;
    l[i] = wet + mul(l[i], dry);
    r[i] = wet + mul(r[i], dry);
  }
}

/* The low pass of the delay. Open, as the kit holds it, it only took a little above 10 kHz from each repeat and is left out.
 * It holds the sound back by half a sample, so it comes and goes over a block of samples, or it clicks. */
static void open_low(ur_voice_row *e, int x[2][UR_VOICE_BLOCK], int n, int open, int step) {
  int side, i, way = e->open;
  if (e->fresh) way = e->open = open ? step : 0;
  if (!open || way != step) {
    int plain[2][UR_VOICE_BLOCK];
    if (open || way) memcpy(plain, x, sizeof plain);
    filter_pair(e->f, &e->low, x[0], x[1], n, LOW, 0, 1);
    if (open || way) for (side = 0; side < 2; side++) for (way = e->open, i = 0; i < n; i++) {
      way = limit(way + (open ? 1 : -1), 0, step);
      x[side][i] += (plain[side][i] - x[side][i]) / step * way;
    }
    e->open = way;
  }
  if (way == step) for (side = 0; side < 2; side++) { /* where it starts when the knob comes back */
    e->f[side].low = x[side][n - 1];
    e->f[side].band = e->f[side].r1 = e->f[side].r2 = 0;
  }
}

#define DELAY_LENGTH(rate) ((rate) * 11 / 10 + 4)
static int tap_of(const short *m, int length, int at, int back) { /* back: samples x 4096 */
  int p = at * 4096 - back, i, f;
  if (p < 0) p += length * 4096;
  i = p >> 12; f = p & 4095;
  return m[i] * 1024 + (((m[i + 1 < length ? i + 1 : 0] - m[i]) * f) >> 2);
}
#ifdef UR_FX_ASM
/* ../amiga/tg_delay.s: old[] = the line x 1024, back[] = old[] at this gain; the same bits as the two loops it stands for */
void tg_delay_read(const short *start, const short *at, const short *end, int *old, int *back, int gain, int n);
#endif
/* gives 1 when the sound is held to ROOM already */
static int delay(ur_voice *v, ur_voice_row *e, int *l, int *r, int n) {
  const int *now = e->now, length = e->length;
  /* at time 0 it is a slap of 1 ms, not silence */
  const int goal = limit((int)((wide)now[DE_TIME] * v->rate / UR_ONE), v->rate / 1000, length - 2) * 4096;
  ur_ramp *echo = e->ramp, *cross = echo + 1, *wet = echo + 2, *dry = echo + 3;
  int whole, side, i;
  if (e->fresh) e->glide = goal;
  tune(v, &e->low, now[DE_LOW], 0, CUT);
  tune(v, &e->high, now[DE_HIGH], 0, CUT);
  ramp(echo, part(now[DE_ECHO]), n, e->fresh);
  ramp(cross, part(now[DE_CROSS]), n, e->fresh);
  ramp(wet, part(now[DE_WET]), n, e->fresh);
  ramp(dry, part(now[DE_DRY]), n, e->fresh);
  ramp_balance(e->ramp + 4, now[DE_BALANCE], UR_ONE, n, e->fresh);
  whole = still(dry, 0) && still(wet, 32768);
  while (n) { /* in pieces so short that nothing is read that the same piece writes: 7 samples and more, nearly always all of them */
    const int first = e->at, piece = limit((e->glide < goal ? e->glide : goal) / 4096 - 1, 1, n);
    int old[2][UR_VOICE_BLOCK], back[2][UR_VOICE_BLOCK], weighed = 0;
    if (e->glide == goal) for (side = 0; side < 2; side++) {
      const short *m = e->mem + side * length, *const end = m + length, *at = m + first - goal / 4096;
      int *to = old[side], *const stop = to + piece;
      if (at < m) at += length;
#ifdef UR_FX_ASM
      if (!echo->step && still(cross, 0)) { tg_delay_read(m, at, end, to, back[side], echo->v >> 8, piece); weighed = 1; continue; }
#endif
      do { *to++ = *at++ * 1024; if (at == end) at = m; } while (to != stop);
    } else for (i = 0; i < piece; i++) {
      const int at = first + i < length ? first + i : first + i - length;
      /* a new time is reached like on tape: 3/4 speed on the way up, 9/8 on the way down */
      if (e->glide < goal) e->glide = e->glide + 1024 < goal ? e->glide + 1024 : goal;
      else if (e->glide > goal) e->glide = e->glide - 512 > goal ? e->glide - 512 : goal;
      for (side = 0; side < 2; side++) old[side][i] = tap_of(e->mem + side * length, length, at, e->glide);
    }
    if (!weighed) for (side = 0; side < 2; side++) {
      scaled(back[side], old[side], *echo, piece, 0);
      if (!still(cross, 0)) scaled(back[side], old[!side], *cross, piece, 1);
    }
    open_low(e, back, piece, now[DE_LOW] == UR_ONE && !e->low.left, v->step);
    for (side = 0; side < 2; side++) {
      const ur_ramp *in = e->ramp + 4 + side;
      const int *x = side ? r : l, *y = back[side], *const stop = y + piece;
      short *m = e->mem + side * length, *const end = m + length, *at = m + first;
      int room[UR_VOICE_BLOCK];
      if (!still(in, 32768)) { scaled(room, x, *in, piece, 0); x = room; }
      /* cut towards zero, so the repeats end */
      do { *at++ = (short)(limit(*x++ + *y++, -2 * ONE, 2 * ONE - 1024) / 1024); if (at == end) at = m; } while (y != stop);
    }
    if ((e->at += piece) >= length) e->at -= length;
    {
      int (*const out)[UR_VOICE_BLOCK] = e->whole ? old : back;
      if (!now[DE_HIGH] && !e->high.left) for (side = 0; side < 2; side++) { /* as the kit holds it: the rumble goes by a shift, 18 Hz at 6 dB an octave */
        int *x = out[side], low;
        settle(e->f + 2 + side, &e->high);
        low = e->f[2 + side].low;
        for (i = 0; i < piece; i++) { low += (x[i] - low) >> 8; x[i] -= low; }
        e->f[2 + side].low = low;
      } else filter_pair(e->f + 2, &e->high, out[0], out[1], piece, HIGH, e->whole, 1);
      for (side = 0; side < 2; side++) {
        int *x = side ? r : l;
        if (whole) memcpy(x, out[side], (size_t)piece * sizeof *x);
        else { scaled(x, x, *dry, piece, 0); scaled(x, out[side], *wet, piece, 1); }
      }
    }
    for (i = 0; i < 6; i++) e->ramp[i].v += e->ramp[i].step * piece;
    l += piece; r += piece; n -= piece;
  }
  return whole;
}

static void balance(ur_voice_row *e, int *l, int *r, int n) {
  int i;
  ramp_balance(e->ramp, e->now[0], UR_ONE, n, e->fresh);
  for (i = 0; i < n; i++) { l[i] = mul(l[i], next(e->ramp)); r[i] = mul(r[i], next(e->ramp + 1)); }
}

/* ---- reverb: a chain of all-passes that lets low notes through first, then a tank at about 14 kHz ---- */

enum { SPREAD = 17367, SMEAR = 19661, DEEP = 8 }; /* .53, .6, samples the moving line moves */
static const short diffuse_length[4] = {41, 89, 149, 223}, line_length[4] = {229, 271, 797, 1051}; /* at 14062 Hz */
static int tank_samples(int n, int rate, int down) { return (int)((wide)n * rate / down / 14062); }

static inline void line(ur_line *d, int x) {
  int *at = d->at;
  *at++ = x;
  d->at = at == d->end ? d->at0 : at;
}
static inline int diffuse(ur_line *d, int x, int old) {
  const int in = limit(x + mulq(old, SMEAR), -ROOM, ROOM);
  line(d, in);
  return old - mulq(in, SMEAR);
}
#ifdef UR_FX_ASM
/* ../amiga/tg_tank.s: the same bits (tools/up-rough-ting-fx-check.py --tank). It knows these places from `count` on. */
void tg_tank(int *t, int x, int spring, int move);
#define TANK_PLACE(m) ((int)(__builtin_offsetof(ur_voice_row, m) - __builtin_offsetof(ur_voice_row, count)))
typedef char tank_places[TANK_PLACE(alike) == 4 && TANK_PLACE(spring) == 8 && TANK_PLACE(damp) == 108 && TANK_PLACE(back) == 124
  && TANK_PLACE(clear) == 140 && TANK_PLACE(diffuse) == 156 && TANK_PLACE(line) == 204 && TANK_PLACE(up) == 252
  && TANK_PLACE(newest) == 348 && TANK_PLACE(ahead) == 352 && sizeof(ur_line) == 12 && __builtin_offsetof(ur_line, end) == 4 && __builtin_offsetof(ur_line, at) == 8 ? 1 : -1];
/* The loop of reverb() over a block for the kit's tank, with the rumble by its shift: the sound into the ring, for every
 * second sample the two newest averaged, the rumble, the two tone filters of one pole (poles: their steps >> 4), the sine
 * for the moving line, the tank, and the wet sound in a straight line out of `ahead`. The first four lie as tg_tank takes
 * them; x and move are filled in there: 0. t[0] is the count, and *at and *phase move on. */
void tg_quick(int *t, int x, int spring, int move, ur_filter *f, const int *poles, int none,
  int *l, int *r, int *wet_l, int *wet_r, int n, short *mem, short **at, const short *sine, ur_u32 *phase, ur_u32 turn);
#define TANK_MOVE(v, e) ((32768 + sine(v, (e)->phase)) * (DEEP / 2))
#endif
/* The step of a filter with one pole, of 32768, from the g of a tuning, which does not glide. A high pass: 2g / (1 + g), good
 * for its low corners. That is 1 from g = 1 on, 1.3 kHz in the kit's tank, and Colour did nothing below its middle. A low pass takes
 * g / (1 + g), and 7/6 of it: all the way open where g ends (6), as the owner heard it with Colour in the middle, and dark as
 * the two poles were with Colour at 0 (3 kHz beside 500 Hz: .168 against .159). */
static int pole(ur_tuning *t, int which) {
  wide g;
  if (t->left) { memcpy(t->now, t->to, sizeof t->now); t->left = 0; }
  g = t->now[0].s >= 0 ? (wide)t->now[0].m >> t->now[0].s : (wide)t->now[0].m << -t->now[0].s;
  g = which == LOW ? g * 32768 * 7 / ((32768 + g) * 6) : 2 * g * 32768 / (32768 + g);
  return g > 32767 ? 32767 : (int)g;
}
static inline void tank(ur_voice *v, ur_voice_row *e, int x, int spring) {
  const int cheap = v->cheap, pairs = cheap ? 6 : 12;
  int i, s = x, y[4], sum = 0, *z = e->spring, was = *z;
#ifdef UR_FX_ASM /* tg_tank.s is the cheap tank only */
  if (cheap) { tg_tank(&e->count, x, spring, TANK_MOVE(v, e)); return; }
#endif
  WRITE_OUT(12)
  for (i = 0; i < pairs; i++, z += 2) { /* two of the 24 stages; what goes into one came out of the one before, so it is kept once */
    const int one = z[1], two = z[2], out = mulq(s - one, SPREAD) + was;
    z[0] = s; z[1] = out;
    s = mulq(out - two, SPREAD) + one;
    was = two;
  }
  *z = s;
  x = spring == 32768 ? s : x + mulq(s - x, spring);
  x = limit(x, -4 * ONE, 4 * ONE) >> 3; /* room for a long tail; also the level of the wet sound */
  x = diffuse(e->diffuse, x, *e->diffuse[0].at);
  x = diffuse(e->diffuse + 1, x, *e->diffuse[1].at);
  { /* moved by a slow sine */
    ur_line *d = e->diffuse + 2;
    const int move = (32768 + sine(v, e->phase)) * (DEEP / 2);
    const int *a = d->at + DEEP + 1 - (move >> 15), *b;
    if (a >= d->end) a -= d->end - d->at0;
    b = (a == d->at0 ? d->end : a) - 1;
    x = diffuse(d, x, cheap ? ((move & 32767) >= 16384 ? *b : *a) : *a + mulq(*b - *a, move & 32767));
  }
  x = hold(diffuse(e->diffuse + 3, x, *e->diffuse[3].at));
  for (i = 0; i < 4; i++) {
    const int damp = e->damp[i] += mul(*e->line[i].at - e->damp[i], e->clear[i]);
    sum += y[i] = mul(damp, e->back[i]); /* these two stay mul(): with one product the tail is 6 to 16 % shorter or never ends (measured) */
  }
  x -= sum / 2;
  for (i = 0; i < 4; i++) line(e->line + i, hold(x + y[i]));
  e->newest = e->newest ? e->newest - 1 : 11;
  for (i = 0; i < 2; i++) {
    short *up = e->up[i] + e->newest;
    up[0] = up[12] = small(i ? y[1] - y[3] + mulq(y[0] + y[2], e->alike) : y[0] + y[2]);
  }
}
/* The time to -60 dB, as a power of two of seconds x 65536, and how fast the highs go, at time 0, .25, .5, .75 and 1. */
static void tank_time(ur_voice *v, ur_voice_row *e) {
  static const int seconds[6] = {-120390, -31064, 42074, 125239, 200344, 200344}, dull[6] = {5900, 4420, 2160, 1980, 1570, 1570};
  const int p = e->now[RE_TIME] * 4, i = p / UR_ONE, f = p % UR_ONE, low = v->rate / v->down;
  const wide shorter = power(-(seconds[i] + (int)((wide)(seconds[i + 1] - seconds[i]) * f / UR_ONE)));
  const int d = dull[i] + (dull[i + 1] - dull[i]) * f / UR_ONE;
  int k;
  e->alike = e->now[RE_TIME]; /* long tails are a little less wide: .3 of 32768 at time 1 */
  for (k = 0; k < 4; k++) {
    const int length = (int)(e->line[k].end - e->line[k].at0);
    e->back[k] = (int)(power(-(int)((653119 * shorter >> 24) * length / low)) >> 9);
    e->clear[k] = 32768 - (int)((wide)d * length * 14062 / low / 700);
  }
}
static inline int weigh(const short *x, const short *t) { /* 12 of them */
  return x[0] * t[0] + x[1] * t[1] + x[2] * t[2] + x[3] * t[3] + x[4] * t[4] + x[5] * t[5]
    + x[6] * t[6] + x[7] * t[7] + x[8] * t[8] + x[9] * t[9] + x[10] * t[10] + x[11] * t[11];
}
static int reverb(ur_voice *v, ur_voice_row *e, int *l, int *r, int n) {
  const int *now = e->now, down = v->down, taps = 12 * down;
  const int spring = part(now[RE_SPRING]);
  /* The kit's tank, at half the rate of its sound: no low pass down to it and up from it, two samples averaged in and a
   * straight line out. The owner's choice of 2026-12-28, as the one pole of the tone filters. */
  const int quick = v->cheap && down == 2;
  int i, k, side, whole, rumble, one_low = 0, one_high = 0, room[2][UR_VOICE_BLOCK], *wet[2], count = e->count;
  int p, parts = 1, was[2][4], goal[2][4];
  short *mem = e->mem, *at = mem + e->at;
  if (e->fresh || e->block != now[RE_TIME]) {
    memcpy(was[0], e->back, sizeof was[0]); memcpy(was[1], e->clear, sizeof was[1]);
    tank_time(v, e); e->block = now[RE_TIME];
    if (!e->fresh) parts = v->step / UR_VOICE_STEP; /* a new time comes in steps of 32 samples: all of it at once in a block of 128 clicks */
    memcpy(goal[0], e->back, sizeof goal[0]); memcpy(goal[1], e->clear, sizeof goal[1]);
  }
  /* The three tone filters work on the one sound that goes into the tank, at its rate, not on left and right behind it. */
  tune_from(v, v->tank_cutoffs, &e->high, now[RE_HIGH], 0, CUT);
  tune_from(v, v->tank_cutoffs, &e->low, now[RE_TONE_LOW], 0, CUT);
  tune_from(v, v->tank_cutoffs, &e->tone, now[RE_TONE_HIGH], 0, CUT);
  rumble = !now[RE_HIGH] && !e->high.left;
  if (rumble) settle(e->f, &e->high);
  if (v->cheap) { one_low = pole(&e->low, LOW); one_high = pole(&e->tone, HIGH); }
  ramp(e->ramp, part(now[RE_DRY]), n, e->fresh);
  ramp(e->ramp + 1, part(now[RE_WET]), n, e->fresh);
  whole = still(e->ramp, 0) && still(e->ramp + 1, 32768);
  wet[0] = whole ? l : room[0]; wet[1] = whole ? r : room[1];
  for (p = 0; p < parts; p++) {
    const int from = n * p / parts, end = n * (p + 1) / parts;
    if (from == end) continue;
    if (parts > 1) for (k = 0; k < 4; k++) {
      e->back[k] = was[0][k] + (goal[0][k] - was[0][k]) * (p + 1) / parts;
      e->clear[k] = was[1][k] + (goal[1][k] - was[1][k]) * (p + 1) / parts;
    }
#ifdef UR_FX_ASM
    if (quick && rumble) { /* the loop below, all of it in tg_tank.s */
      short *place = at; int poles[2];
      poles[0] = one_low >> 4; poles[1] = one_high >> 4;
      tg_quick(&e->count, 0, spring, 0, e->f, poles, 0, l + from, r + from, wet[0] + from, wet[1] + from, end - from, mem, &place, v->sine, &e->phase, v->turn);
      at = place; count = e->count;
    } else
#endif
    for (i = from; i < end; i++) {
      if (at == mem) at += taps; /* a ring kept twice, as push() does */
      at--;
      at[0] = at[taps] = small(l[i] + r[i]);
      if (++count == down) {
        const short *z = at, *t = v->taps, *last = t + taps;
        int sum = 0;
        count = 0;
        if (quick) sum = (at[0] + at[1]) * 512;
        else { for (; t != last; z += 12, t += 12) sum += weigh(z, t); sum >>= 5; }
        /* the rumble, at 0 as the kit holds it: by a shift */
        if (rumble) { e->f[0].low += (sum - e->f[0].low) >> 7; sum -= e->f[0].low; }
        else { slide(&e->high); sum = filter_exact(e->f, &e->high, sum, HIGH); }
        if (v->cheap) { /* one pole each: a low pass, then a high pass */
          e->f[1].low += mulq(sum - e->f[1].low, one_low); sum = e->f[1].low;
          e->f[2].low += mulq(sum - e->f[2].low, one_high); sum -= e->f[2].low;
        } else {
          /* with mul(): with one product they never come to rest, and the tank keeps what they leave (measured: no silence) */
          slide(&e->low); sum = filter_exact(e->f + 1, &e->low, sum, LOW);
          slide(&e->tone); sum = filter_exact(e->f + 2, &e->tone, sum, HIGH);
        }
        tank(v, e, sum, spring);
        e->phase += v->turn;
        if (quick) for (side = 0; side < 2; side++) { /* halfway to the new sound, then the new sound; both are whole 1024s, so the half is exact */
          const int to = limit(e->up[side][e->newest] * 1024, -ONE, ONE);
          e->ahead[0][side] = (e->ahead[1][side] + to) >> 1; e->ahead[1][side] = to;
        }
        else for (side = 0; side < 2; side++) /* the sound up to its next one */
          for (k = 0; k < down; k++) e->ahead[k][side] = limit(weigh(e->up[side] + e->newest, v->split + 12 * k) >> 5, -ONE, ONE) * down;
      }
      wet[0][i] = e->ahead[count][0];
      wet[1][i] = e->ahead[count][1];
    }
  }
  e->at = (int)(at - mem); e->count = count;
  if (whole) return 1;
  for (i = 0; i < n; i++) {
    const int dry = next(e->ramp), gain = next(e->ramp + 1);
    l[i] = mul(l[i], dry) + mul(wet[0][i], gain);
    r[i] = mul(r[i], dry) + mul(wet[1][i], gain);
  }
  return 0;
}

/* ---- the sample slots ---- */

static int sample_at(const ur_voice_slot *s, int frame, int side) {
  if (frame >= s->frames) { if (!s->loop) return 0; frame -= s->frames; }
  return s->pcm[frame * s->channels + (side && s->channels > 1)];
}
static void sample(ur_voice *v, ur_voice_row *e, int *l, int *r, int n) {
  const ur_voice_slot *s = v->slot + v->slot_now;
  /* no ceiling: faster is always higher */
  const wide rate = ((wide)s->rate * e->now[SA_SPEED] / UR_ONE * power((int)((wide)e->now[SA_PITCH] * 65536 / (12 * UR_ONE))) >> 8) / v->rate;
  const int step = rate > 64 << 16 ? 64 << 16 : (int)rate;
  int i, side;
  /* the last 32 samples of the sound are its fade */
  if (v->playing && !s->loop && s->frames - v->pos <= (int)(((wide)step * 2 * n) >> 16)) v->playing = 0;
  ramp(&v->gain, v->playing && step ? 32768 : 0, n, 0);
  ramp_balance(e->ramp, e->now[SA_BALANCE], e->now[SA_LEVEL], n, e->fresh);
  for (i = 0; i < n; i++) {
    const int gain = next(&v->gain), voice = 32768 - mul(part(s->duck), gain);
    for (side = 0; side < 2; side++) {
      int *x = side ? r : l, y = 0;
      const int level = next(e->ramp + side);
      if (gain && s->pcm) {
        const int a = sample_at(s, v->pos, side), b = sample_at(s, v->pos + 1, side);
        y = mul(a * 512 + (((b - a) * (v->part >> 2)) >> 5), gain);
      }
      v->last[side] = y + v->gone[side];
      v->gone[side] -= v->gone[side] / 32;
      if (v->gone[side] < 32 && v->gone[side] > -32) v->gone[side] = 0;
      x[i] = mul(x[i], voice) + mul(v->last[side], level);
    }
    if (gain && s->pcm) {
      v->part += step;
      v->pos += v->part >> 16;
      v->part &= 65535;
      if (v->pos >= s->frames) { if (s->loop) v->pos %= s->frames; else v->pos = s->frames; }
    }
  }
}

/* ---- the chain ---- */

static void *room(ur_voice *v, int bytes) {
  void *at = v->memory + v->used;
  bytes = (bytes + 3) & ~3;
  if (bytes > v->bytes - v->used) return 0;
  v->used += bytes;
  if (!v->clean) memset(at, 0, (size_t)bytes);
  return at;
}
static int make_row(ur_voice *v, int n, int effect, int bus) {
  ur_voice_row *e = v->row + n;
  int i, bytes = 0, *lines;
  memset(e, 0, sizeof *e);
  e->effect = effect > 0 && effect < UR_VOICE_EFFECTS ? effect : UR_E_UNKNOWN;
  e->bus = bus;
  e->fresh = 1;
  for (i = 0; i < UR_VALUES; i++) e->base[i] = ur_voice_effects[e->effect].params[i].start;
  if (e->effect == UR_E_DELAY) { e->length = DELAY_LENGTH(v->rate); bytes = e->length * 4; }
  if (e->effect == UR_E_HARMONY) bytes = HOP(v->rate) * 12;
  if (e->effect == UR_E_SSB) bytes = HILBERT(v->rate) * 16;
  if (e->effect == UR_E_REVERB) bytes = v->down * 48;
  if (bytes && !(e->mem = (short *)room(v, bytes))) { e->dead = 1; return 0; }
  if (e->effect != UR_E_REVERB) return 1;
  bytes = 0;
  for (i = 0; i < 4; i++) {
    bytes += (tank_samples(diffuse_length[i], v->rate, v->down) + tank_samples(line_length[i], v->rate, v->down)) * 4;
  }
  bytes += (DEEP + 1) * 4;
  if (!(lines = (int *)room(v, bytes))) { e->dead = 1; return 0; }
  for (i = 0; i < 8; i++) {
    ur_line *d = i < 4 ? e->diffuse + i : e->line + (i - 4);
    const int length = tank_samples(i < 4 ? diffuse_length[i] : line_length[i - 4], v->rate, v->down) + (i == 2 ? DEEP + 1 : 0);
    d->at0 = d->at = lines;
    d->end = lines += length;
  }
  return 1;
}

static void init(ur_voice *v, void *memory, int bytes, int rate, int cheap) {
  wide s = 0, c = 1 << 30, sum = 0, raw[12 * 8];
  int i, taps;
  memset(v, 0, sizeof *v);
  v->memory = (ur_u8 *)memory; v->bytes = bytes;
  v->rate = rate = limit(rate, 8000, 96000);
  v->cheap = cheap; v->step = cheap ? UR_VOICE_BLOCK : UR_VOICE_STEP;
  v->seed = 0x2f6e2b1u;
  v->trigger = UR_NONE;
  for (i = 0; i < 3; i++) v->target[i].row = UR_NONE;
  for (i = 0; i <= 1024; i++) { /* a point that turns by 1/1024 */
    const wide t = (s * 1073721611 + c * 6588356) >> 30;
    v->sine[i] = (short)limit((int)(s >> 15), -32767, 32767);
    c = (c * 1073721611 - s * 6588356) >> 30;
    s = t;
  }
  for (i = 0; i < 130; i++) { /* 20.1 Hz x 1.0559^i, up to 16400 Hz */
    wide hz = power(i * 51428 / 10) * 201 / 10 >> 10;
    if (hz > 16400 << 14) hz = 16400 << 14;
    if (hz > (wide)rate * 7372) hz = (wide)rate * 7372; /* .45 */
    v->cutoffs[i] = tangent(hz, rate);
  }
  v->down = limit((rate + 7031) / 14062, cheap ? 2 : 1, 8); /* the kit's tank: half the rate of its sound */
  v->turn = (ur_u32)((((wide)5 << 32) / 2) / (rate / v->down)); /* 2.5 Hz */
  for (i = 0; i < 130; i++) { /* the same scale for a filter that runs at the rate of the tank */
    const int low = rate / v->down;
    wide hz = power(i * 51428 / 10) * 201 / 10 >> 10;
    if (hz > (wide)low * 7372) hz = (wide)low * 7372; /* .45 */
    v->tank_cutoffs[i] = tangent(hz, low);
  }
  taps = 12 * v->down;
  for (i = 0; i < taps; i++) { /* a windowed low pass at half the tank's rate */
    const int x = 2 * i - taps + 1;
    raw[i] = (wide)sine(v, (ur_u32)x * (0x40000000u / (ur_u32)v->down)) * 65536 / x
      * (17695 - (15073 * sine(v, (ur_u32)(2 * i + 1) * (0x80000000u / (ur_u32)taps) + 0x40000000u) >> 15));
    sum += raw[i];
  }
  for (i = 0; i < taps; i++) v->taps[i] = (short)(raw[i] * 32768 / sum);
  for (i = 0; i < taps; i++) v->split[i % v->down * 12 + i / v->down] = v->taps[i];
}
void ur_voice_init(ur_voice *v, void *memory, int bytes, int rate) { init(v, memory, bytes, rate, 0); }
void ur_voice_init_cheap(ur_voice *v, void *memory, int bytes, int rate) { init(v, memory, bytes, rate, 1); }

static void change(ur_voice *v, int rows) { /* before a new chain */
  if (v->rows) { /* the old sound falls away while the new chain is led in */
    v->rest[0] = v->out[0]; v->rest[1] = v->out[1];
    v->lead = 64;
  }
  v->rows = limit(rows, 0, UR_VOICE_ROWS);
  v->used = 0;
  v->trigger = UR_NONE;
}
static void find_trigger(ur_voice *v) { /* the first sample row, if none is named */
  int i;
  if (v->trigger >= 0 && v->trigger < v->rows && v->row[v->trigger].effect == UR_E_SAMPLE) return;
  v->trigger = UR_NONE;
  for (i = v->rows - 1; i >= 0; i--) if (v->row[i].effect == UR_E_SAMPLE) v->trigger = i;
}
int ur_voice_chain(ur_voice *v, int rows, const int *effects, const int *buses) {
  int i, whole = 1;
  change(v, rows);
  for (i = 0; i < 3; i++) v->target[i].row = UR_NONE;
  for (i = 0; i < v->rows; i++) whole &= make_row(v, i, effects[i], buses ? buses[i] : 0);
  find_trigger(v);
  return whole;
}
int ur_voice_preset(ur_voice *v, const ur_preset *p) {
  int i, n, whole = 1;
  change(v, limit(p->rows, 0, UR_ROWS));
  for (i = 0; i < v->rows; i++) {
    whole &= make_row(v, i, p->row[i].effect, p->row[i].bus);
    for (n = 0; n < UR_VALUES; n++) if (p->row[i].given >> n & 1) ur_voice_set(v, i, n, p->row[i].values[n]);
  }
  v->target[UR_VOICE_HANDLE] = p->handle;
  v->target[UR_VOICE_SHAKE] = p->shake;
  v->target[UR_VOICE_LFO] = p->wobble;
  ur_voice_lfo(v, p->shape, p->speed, p->phase);
  v->phase = 0;
  v->trigger = p->trigger;
  find_trigger(v);
  return whole;
}
void ur_voice_set(ur_voice *v, int row, int param, int value) {
  const ur_voice_param *p;
  if (row < 0 || row >= v->rows || param < 0 || param >= UR_VALUES) return;
  p = ur_voice_effects[v->row[row].effect].params + param;
  if (p->key) v->row[row].base[param] = limit(value, p->low, p->high);
}
int ur_voice_get(const ur_voice *v, int row, int param) {
  return row < 0 || row >= v->rows || param < 0 || param >= UR_VALUES ? 0 : v->row[row].base[param];
}
void ur_voice_target(ur_voice *v, int which, int row, int param, int depth, int lfo) {
  const ur_target t = {row, param, depth, lfo};
  if (which >= 0 && which < 3) v->target[which] = t;
}
void ur_voice_lfo(ur_voice *v, int shape, int speed, int phase) {
  v->shape = shape; v->speed = speed; v->start = phase;
}
void ur_voice_handle(ur_voice *v, int position) { v->handle = limit(position, 0, UR_ONE); }
void ur_voice_shake(ur_voice *v, int position) { v->shake_goal = limit(position, 0, UR_ONE); }

void ur_voice_sample(ur_voice *v, int slot, const short *pcm, int frames, int channels, int rate, int mode, int loop, int duck) {
  ur_voice_slot *s;
  if (slot < 0 || slot >= UR_SLOTS) return;
  if (slot == v->slot_now) { v->playing = 0; v->gain.goal = 0; v->gone[0] = v->last[0]; v->gone[1] = v->last[1]; }
  s = v->slot + slot;
  s->pcm = frames > 0 && channels > 0 ? pcm : 0;
  s->frames = s->pcm ? frames : 0;
  s->channels = channels; s->rate = limit(rate, 1000, 192000); s->mode = mode; s->loop = loop;
  s->duck = limit(duck, 0, UR_ONE);
}
void ur_voice_trigger(ur_voice *v, int slot, int on) {
  const ur_voice_slot *s;
  if (slot < 0 || slot >= UR_SLOTS || !v->slot[slot].pcm) return;
  s = v->slot + slot;
  if (!on) { if (s->mode == UR_MODE_HOLD && slot == v->slot_now) v->playing = 0; return; }
  if (s->mode == UR_MODE_STARTSTOP && slot == v->slot_now && v->playing) { v->playing = 0; return; }
  v->gone[0] = v->last[0]; v->gone[1] = v->last[1]; /* what sounded falls away under the new start */
  v->slot_now = slot; v->playing = 1; v->pos = v->part = 0;
  v->gain.goal = 32768 * 256; /* the attack of the sample stays whole */
}

#ifdef UR_FX_ASM /* the 64 bit divide of per_sample() once for a speed and a rate, not in every block: the same number */
static ur_u32 lfo_step(const ur_voice *v, int hz) {
  static int of_hz = -1, of_rate;
  static ur_u32 step;
  if (hz != of_hz || v->rate != of_rate) { step = per_sample(v, hz); of_hz = hz; of_rate = v->rate; }
  return step;
}
#else
#define lfo_step per_sample
#endif
/* The LFO, -32768 to 32768, and one block on. */
static int wobble(ur_voice *v, int speed, int start, int n) {
  const ur_u32 at = v->phase + (ur_u32)(((wide)start << 32) / UR_ONE), step = lfo_step(v, limit(speed, 0, 200 * UR_ONE)) * (ur_u32)n;
  int y;
  switch (v->shape) {
    case UR_SHAPE_SQUARE: y = at < 0x80000000u ? 32768 : -32768; break;
    case UR_SHAPE_SAWTOOTH: y = 32768 - (int)(at >> 16); break;
    case UR_SHAPE_RANDOM: y = v->held; break;
    default: y = sine(v, at);
  }
  if (at + step < at) { v->seed = v->seed * 1664525u + 1013904223u; v->held = (int)(v->seed >> 16) - 32768; }
  v->phase += step;
  return y;
}
static void controls(ur_voice *v, int n) {
  int goal[UR_VOICE_ROWS][UR_VALUES], way[3], lfo[3], i, k;
  const int slow = limit((v->rate / 7031 * UR_VOICE_STEP + v->step / 2) / v->step, 1, 16); /* blocks in 4.5 ms, one at least: a value moves there softly, so nothing jumps */
  const int left = v->shake_goal * 256 - v->shake, time = left > 0 ? 20 : 10; /* 50 ms up, 100 ms down */
#ifdef UR_FX_ASM /* nothing left to go: no 64 bit divide on the 68060, the same 0 */
  const int move = left ? (int)((wide)left * n * time / v->rate) : 0;
#else
  const int move = (int)((wide)left * n * time / v->rate);
#endif
  v->shake = move ? v->shake + move : v->shake_goal * 256;
  way[UR_VOICE_HANDLE] = v->handle;
  way[UR_VOICE_SHAKE] = v->shake / 256;
  lfo[0] = v->target[UR_VOICE_LFO].depth; lfo[1] = v->speed; lfo[2] = v->start;
  for (i = 0; i < 2; i++) {
    const ur_target *t = v->target + i;
    if (t->lfo && t->param >= 0 && t->param < 3) lfo[t->param] += (int)((wide)t->depth * way[i] / UR_ONE);
  }
  way[UR_VOICE_LFO] = wobble(v, lfo[1], lfo[2], n);
  for (i = 0; i < v->rows; i++) memcpy(goal[i], v->row[i].base, sizeof goal[i]);
  for (i = 0; i < 3; i++) {
    const ur_target *t = v->target + i;
    const ur_voice_param *p;
    wide to;
    if (t->lfo || t->row < 0 || t->row >= v->rows || t->param < 0 || t->param >= UR_VALUES) continue;
    p = ur_voice_effects[v->row[t->row].effect].params + t->param;
    to = goal[t->row][t->param] + (i == UR_VOICE_LFO ? (wide)lfo[0] * way[i] / 32768 : (wide)t->depth * way[i] / UR_ONE);
    goal[t->row][t->param] = to < p->low ? p->low : to > p->high ? p->high : (int)to;
  }
  for (i = 0; i < v->rows; i++)
    for (k = 0; k < UR_VALUES; k++) {
      int *now = v->row[i].now + k;
      const int d = goal[i][k] - *now;
      if (v->row[i].fresh) *now = goal[i][k];
      else if (d) *now += (d + (d > 0 ? slow - 1 : 1 - slow)) / slow;
    }
}

/* gives 1 when the sound is held to ROOM already */
static int run(ur_voice *v, int row, int *l, int *r, int n) {
  ur_voice_row *e = v->row + row;
  int inside = 0;
  if (!e->dead) switch (e->effect) {
    case UR_E_HIGHPASS: case UR_E_LOWPASS: inside = cut_effect(v, e, l, r, n); break;
    case UR_E_DIST: drive(v, e, l, r, n); break;
    case UR_E_SSB: shift(v, e, l, r, n); break;
    case UR_E_RING: ring(v, e, l, r, n); break;
    case UR_E_REVERB: inside = reverb(v, e, l, r, n); break;
    case UR_E_HARMONY: harmony(v, e, l, r, n); break;
    case UR_E_DELAY: inside = delay(v, e, l, r, n); break;
    case UR_E_BALANCE: balance(e, l, r, n); break;
    case UR_E_SAMPLE: if (row == v->trigger) sample(v, e, l, r, n); break;
    case UR_E_EQUALIZER: equalizer(v, e, l, r, n); break;
    default: break;
  }
  e->fresh = 0;
  return inside;
}

void ur_voice_render(ur_voice *v, const short *left, const short *right, short *out_left, short *out_right, int frames) {
  while (frames > 0) {
    const int n = frames < v->step ? frames : v->step;
    const int sides = v->mono ? 1 : 2; /* mono: a chain of filters, and the right side is not there */
    int main_bus[2][UR_VOICE_BLOCK], side[2][UR_VOICE_BLOCK], apart[2][UR_VOICE_BLOCK], i, c, row;
    for (c = 0; c < sides; c++) {
      const short *in = c ? right : left;
#ifdef UR_FX_ASM
      if (in) tg_in(main_bus[c], in, n);
#else
      if (in) for (i = 0; i < n; i++) main_bus[c][i] = in[i] * 512;
#endif
      else memset(main_bus[c], 0, sizeof main_bus[c]);
    }
    for (i = 0; i < n && v->lead; i++, v->lead--) for (c = 0; c < sides; c++) main_bus[c][i] -= main_bus[c][i] / 64 * v->lead;
#ifdef UR_FX_ASM /* no row reads the side bus when none sends to it */
    for (i = 0, row = 0; row < v->rows; row++) i |= v->row[row].bus;
    if (i)
#endif
    memset(side, 0, sizeof side);
    controls(v, n);
    for (row = 0; row < v->rows; row++) {
      const int bus = v->row[row].bus;
      if (bus == 2) { /* to the side bus, the main signal stays */
        memcpy(apart, main_bus, sizeof apart);
        run(v, row, apart[0], apart[1], n);
        for (c = 0; c < 2; c++) for (i = 0; i < n; i++) side[c][i] = hold(side[c][i] + hold(apart[c][i]));
        continue;
      }
      if (!run(v, row, main_bus[0], main_bus[1], n)) for (c = 0; c < sides; c++) for (i = 0; i < n; i++) main_bus[c][i] = hold(main_bus[c][i]);
      if (bus != 1) continue;
      for (c = 0; c < 2; c++) for (i = 0; i < n; i++) main_bus[c][i] = hold(main_bus[c][i] + side[c][i]);
      memset(side, 0, sizeof side);
    }
    for (c = 0; c < sides; c++) {
      short *out = c ? out_right : out_left;
#ifdef UR_FX_ASM
      if (!v->rest[c]) tg_out(out, main_bus[c], n);
#else
      if (!v->rest[c]) for (i = 0; i < n; i++) out[i] = (short)limit((main_bus[c][i] + 256) >> 9, -32768, 32767);
#endif
      else for (i = 0; i < n; i++) {
        const int y = limit((main_bus[c][i] + v->rest[c] + 256) >> 9, -32768, 32767);
        out[i] = (short)y;
        v->rest[c] -= v->rest[c] / 64;
        if (v->rest[c] < 64 && v->rest[c] > -64) v->rest[c] = 0;
      }
      v->out[c] = out[n - 1] * 512;
    }
    if (left) left += n;
    if (right) right += n;
    out_left += n; if (out_right) out_right += n;
    frames -= n;
  }
}
