/* ur_fx.c - see ur_fx.h. In a row, always in this order: Distortion, Compressor, Filter, Phaser, Chorus, Delay,
 * Reverb. What each effect is and what its two controls are called is known from the box's guide and from ep-series-sysex (MIT,
 * Kevin Morrill). How the controls sit on the effects is ours: the box's divisions and ranges are not known. */
#include <string.h>

#include "ur_fx.h"

/* parameter numbers of ur_voice_effects[] */
enum { DELAY_TIME = 0, DELAY_WET = 3, DELAY_DRY = 4, DELAY_ECHO = 5, REVERB_DRY = 0, REVERB_WET = 1, REVERB_TIME = 2, REVERB_LOW = 5, REVERB_HIGH = 6 };
enum { CUTOFF = 0, Q = 1 }; /* of the low and the high pass */
#define LONGEST (11 * UR_ONE / 10) /* seconds in the delay line */

/* Our rule: eight steps of the beat, 1/32, 1/16, 1/8 triplet, 1/8, 1/8 dotted, 1/4, 1/4 dotted, 1/2. Too long for the line at
 * a slow tempo: half of it, which is still in step. */
static int delay_time(int knob, int tempo) {
  static const int parts[8] = {3, 6, 8, 12, 18, 24, 36, 48}; /* 1/24 of a beat */
  int time = 2500000 * parts[knob >> 5] / tempo;
  while (time > LONGEST) time /= 2;
  return time;
}

/* ---- the four effects that are not in the voice section: 16 bits in place, 16384 = 1.0 ---- */

#define FULL 32767
#define WHOLE 16384 /* an effect that is all the way in */
#define STILL 23170 /* 32768 / root 2: the sound and its copy, side by side */

static int limit(int v, int low, int high) { return v < low ? low : v > high ? high : v; }
/* a * c / 32768 to the nearest, |c| to 32768. On the 68060 the 8 instructions of ur_voice.c; the compiler takes 12 and more. */
#if defined(__GNUC__) && (defined(__mc68020__) || defined(__mc68030__) || defined(__mc68040__) || defined(__mc68060__))
static inline int mul(int a, int c) {
  int part = a;
  __asm__("and.l #32767,%1\n\tmuls.l %2,%1\n\tadd.l #16384,%1\n\tasr.l %3,%1\n\tasr.l %3,%0\n\tmuls.l %2,%0\n\tadd.l %1,%0"
    : "+&d"(a), "+&d"(part) : "dmi"(c), "d"(15) : "cc");
  return a;
}
#else
static int mul(int a, int c) { return (a >> 15) * c + (((a & 32767) * c + 16384) >> 15); }
#endif

/* One product for the all-passes of the Phaser: the sound loses 10 bits, the number 2. |a| up to 2^28, |c| below 32768. */
static inline int mulp(int a, int c) { return (((a + 512) >> 10) * (c >> 2)) >> 3; }

/* base * 2^(octaves * control / 255); base up to 2^16, the result up to 2^22. A parabola between the octaves, .3 percent off. */
static int curve(int base, int octaves, int control) {
  const int x = octaves * control * 4096 / 255, whole = x >> 12, f = x & 4095;
  const int part = 16384 + ((f * (10756 + ((5628 * f) >> 12))) >> 12);
  const int y = (base >> 8) * part + (((base & 255) * part) >> 8); /* base * part / 256 */
  return whole >= 6 ? y << (whole - 6) : y >> (6 - whole);
}

/* A control goes to its goal softly, in a straight line through each block; 8 bits more than the value. */
static void glide(ur_ramp *r, int goal, int n, int slow) {
  const int d = goal * 256 - r->goal;
  r->v = r->goal;
  r->goal += (d + (d > 0 ? slow - 1 : 1 - slow)) / slow;
  r->step = (r->goal - r->v) / n;
}
static int next(ur_ramp *r) { r->v += r->step; return r->v >> 8; }

static int sine(const ur_voice *v, ur_u32 phase) {
  const short *s = v->sine + (phase >> 22);
  return s[0] + (((s[1] - s[0]) * (int)((phase >> 7) & 32767)) >> 15);
}

#ifdef UR_FX_ASM
/* The loops over the samples by hand for the 68060, ../amiga/tg_fx.s: the same bits, see tools/up-rough-ting-fx-check.py. */
#include <stddef.h>
void tg_distortion(ur_fx_part *f, short *left, int n);
void tg_chorus(short *lines, int length, int middle, ur_fx_part *f, short *left, int n);
int tg_peak(const short *left, const short *right, int n);
void tg_gain(ur_fx_part *f, short *left, short *right, int n, int steps); /* right: 0 = only the left */
void tg_phaser(ur_fx_part *f, short *left, int n);
void tg_side_split(short *left, short *right, int n);
void tg_side_join(short *left, short *right, int n);
typedef char tg_fx_places[offsetof(ur_fx_part, fresh) == 0 && offsetof(ur_fx_part, goal) == 24 && offsetof(ur_fx_part, ramp) == 40
  && offsetof(ur_fx_part, side) == 96 && offsetof(ur_fx_part, at) == 104 && offsetof(ur_fx_part, stage) == 108
  && offsetof(ur_fx_part, corner) == 156 && sizeof(ur_ramp) == 12 ? 1 : -1];
#endif

/* ramp 0: drive x 256, 1: level. A soft bend, 1.5x - .5x^3, the same one as the voice section's. One side: the sum of both. */
static void distortion(ur_fx_part *f, short *out, int n) {
#ifdef UR_FX_ASM
  tg_distortion(f, out, n);
#else
  int i;
  for (i = 0; i < n; i++, out++) {
    const int drive = next(f->ramp), level = next(f->ramp + 1);
    int x = limit((*out * drive) >> 8, -16384, 16384) * 2;
    x = (x * ((98304 - ((x * x) >> 15)) >> 1)) >> 15;
    x = (x * level) >> 16;
    x -= (f->side[0] + 16384) >> 15; /* a high pass at 9 Hz: an uneven wave stands beside the middle once it is bent */
    f->side[0] += x * 64;
    *out = (short)limit(x, -FULL, FULL);
  }
#endif
}

/* ramp 0: feedback, 1: what goes into the line, 2: depth, samples x 4096; goal 3: the lows, below 80 Hz, go past it, for the
 * copies would take them away by up to 8 dB. Two copies, half a turn apart, of the middle; chain() leads the side around it. */
#define CHORUS_LENGTH(rate) ((rate) / 64) /* 15.6 ms; they move by 5 ms at most around 8 ms */
#define THIRD 18918 /* 32768 / root 3: the sound and its two copies */
static void chorus(const ur_voice *v, short *line, ur_fx_part *f, short *out, int n) {
  const int length = CHORUS_LENGTH(v->rate), middle = v->rate / 125 * 4096;
  int i, k, far; /* corner: how far the copies are from the middle */
  f->phase += f->turn * (ur_u32)n;
  far = mul(f->ramp[2].goal >> 8, sine(v, f->phase));
  f->corner->v = f->fresh ? far : f->corner->goal;
  f->corner->goal = far;
  f->corner->step = (far - f->corner->v) / n;
#ifdef UR_FX_ASM
  (void)i; (void)k;
  tg_chorus(line, length, middle, f, out, n);
#else
  for (i = 0; i < n; i++, out++) {
    const int back = next(f->ramp), in = next(f->ramp + 1), away = f->corner->v += f->corner->step;
    int wet[2], low, high;
    if (f->fresh && !i) f->side[0] = *out * 4096;
    f->side[0] += mul(*out * 4096 - f->side[0], f->goal[3]);
    low = f->side[0] / 4096;
    high = *out - low;
    for (k = 0; k < 2; k++) {
      const int place = k ? middle - away : middle + away;
      int a = f->at - ((place + 2048) >> 12); /* the nearest sample of the line, nothing between two */
      if (a < 0) a += length;
      wet[k] = line[a];
    }
    line[f->at] = (short)limit(mul(high * 2, in / 2) + wet[0] * back / 32768, -FULL, FULL); /* cut towards zero, so it ends */
    *out = (short)limit(low + mul(high + wet[0] + wet[1], THIRD), -FULL, FULL);
    if (++f->at == length) f->at = 0;
  }
#endif
}

/* ramp 0: drive x 256, 1: drive times level x 4096, 2: what the compressor leaves; goal 2 and 3: how fast
 * it hears a louder and a softer sound, of 32768 in a block. One loudness for both sides, so the picture
 * stands still. Above half of full scale the sound comes nearer and nearer to twice that and never passes it.
 * level: 0 = the main effect; else this is the output, with its volume in the sound already, 256 = 1. The volume must not
 * change how much is taken away, and no hit may pass full scale. right: 0 = one side only. */
#define KNEE 8192
static void compressor(ur_fx_part *f, short *left, short *right, int n, int level) {
  int i, c, peak = 0, loud, gain, way, steps, most = 0, speed;
#ifdef UR_FX_ASM
  (void)i; (void)c;
  peak = tg_peak(left, right ? right : left, n);
#else
  for (i = 0; i < n; i++) {
    const int l = left[i] < 0 ? -left[i] : left[i], r = !right ? 0 : right[i] < 0 ? -right[i] : right[i];
    if (l > peak) peak = l;
    if (r > peak) peak = r;
  }
#endif
  if (level) {
    peak = limit(peak * 256 / level, 0, 2 * KNEE);
    most = (peak * (f->ramp[1].goal >> 8) >> 8) - KNEE * 16; /* from this loudness on the gain keeps the peak in full scale */
  }
  peak = peak * (f->ramp[0].goal >> 8) >> 4; /* x 16 */
  speed = f->goal[peak > f->side[0] ? 2 : 3];
  if (level) speed = (speed * n + UR_VOICE_BLOCK - 1) / UR_VOICE_BLOCK; /* the sidechain makes short blocks */
  loud = f->side[0] + mul(peak - f->side[0], speed);
  if (peak / 2 > loud) loud = peak / 2; /* a slow attack lets a hit through, but not further than 6 dB */
  if (most > loud) loud = most;
  f->side[0] = loud;
  loud /= 16;
  gain = loud > KNEE ? KNEE * 2 * 32768 / (loud + KNEE) : 32768;
  /* down in 8 samples at a hit: later, and it is cut off flat; at once, and it clicks */
  f->ramp[2].v = f->ramp[2].goal;
  way = gain * 256 - f->ramp[2].v;
  if (f->fresh) { f->ramp[2].v += way; way = 0; }
  if (way < 0 && n < 8) way = way / 8 * n;
  steps = way < 0 && n > 8 ? 8 : n;
  f->ramp[2].goal = f->ramp[2].v + way;
  f->ramp[2].step = way / steps;
#ifdef UR_FX_ASM
  tg_gain(f, left, right, n, steps);
#else
  for (i = 0; i < n; i++) {
    if (i == steps) f->ramp[2].step = 0;
    const int all = ((next(f->ramp + 1) >> 1) * next(f->ramp + 2)) >> 14;
    for (c = 0; c < (right ? 2 : 1); c++) {
      short *out = (c ? right : left) + i;
      *out = (short)limit((*out * all) >> 12, -FULL, FULL);
    }
  }
#endif
}

/* The loop of phaser(). y = a (x - y before) + x before: an all-pass with one product for two. stage[k] = what went into stage k
 * last, which is what came out of the stage before it; side = what came out of the last. */
static inline __attribute__((always_inline)) void stages(ur_fx_part *f, short *out, int n, int (*const times)(int, int)) {
  int i, k;
  for (i = 0; i < n; i++, out++) {
    const int back = next(f->ramp), in = next(f->ramp + 1), a = next(f->corner);
    int x = limit(*out * in / 32 + times(f->side[0], back), -(1 << 27), 1 << 27); /* 1.0 = 2^24 */
    for (k = 0; k < 4; k++) {
      const int y = limit(times(x - (k < 3 ? f->stage[0][k + 1] : f->side[0]), a) + f->stage[0][k], -(1 << 27), 1 << 27);
      f->stage[0][k] = x;
      x = y;
    }
    f->side[0] = x;
    *out = (short)limit(((*out + limit((x + 512) >> 10, -FULL, FULL)) * STILL) >> 15, -FULL, FULL);
  }
}
/* ramp 0: feedback, 1: what goes in. Four all-passes of the first order, so two notches, that go from 120 Hz to 4.4 kHz. On the middle, as the Chorus. */
static void phaser(const ur_voice *v, ur_fx_part *f, short *out, int n) {
  int i;
  f->phase += f->turn * (ur_u32)n;
  {
    /* a place in the table of the filters, 1/12.7 octave each, x 256 */
    const int place = 66 * 256 + ((33 * 256 * sine(v, f->phase)) >> 15), at = place >> 8;
    const int *g = v->cutoffs + at;
    const int t = limit((g[0] >> 9) + ((((g[1] >> 9) - (g[0] >> 9)) * (place & 255)) >> 8), 0, 95000); /* the tangent x 32768 */
    const int a = (t - 32768) * 32768 / (t + 32768) * 256;
    f->corner->v = f->fresh ? a : f->corner->goal;
    f->corner->goal = a;
    f->corner->step = (a - f->corner->v) / n;
  }
  /* What mulp() rounds away keeps the stages humming for ever once the sound is over (up to 6 steps at 96 kHz, measured), so
   * a block of silence takes the exact product and the tail ends. */
  for (i = 0; i < n && !out[i]; i++);
  if (i == n) { stages(f, out, n, mul); return; }
#ifdef UR_FX_ASM
  tg_phaser(f, out, n);
#else
  stages(f, out, n, mulp);
#endif
}

/* ---- the chain ---- */

/* The voice sections: one each, so that a tail goes on while another effect comes or goes. */
enum { DELAY, REVERB, COLOUR, FILTER };

/* What the voice section gives, up or down; ramp 0: gain x 4096. right: 0 = one side only. */
static void level(ur_fx_part *p, short *left, short *right, int n) {
  int i;
  if (!p->ramp->step) {
    const short gain = (short)(p->ramp->v >> 8);
    for (i = 0; i < n; i++) left[i] = (short)limit((left[i] * gain) >> 12, -FULL, FULL);
    if (right) for (i = 0; i < n; i++) right[i] = (short)limit((right[i] * gain) >> 12, -FULL, FULL);
    return;
  }
  for (i = 0; i < n; i++) {
    const int gain = next(p->ramp);
    left[i] = (short)limit((left[i] * gain) >> 12, -FULL, FULL);
    if (right) right[i] = (short)limit((right[i] * gain) >> 12, -FULL, FULL);
  }
}

/* The effects run at half the rate: `full` is the rate of the sound, as the caller knows it. The memory is laid out for half. */
void ur_fx_init(ur_fx *f, void *memory, int full) {
  const int rate = full / 2;
  const int chorus_bytes = CHORUS_LENGTH(rate) * 4, delay_bytes = UR_VOICE_MEMORY(rate, 1);
  ur_u8 *at = (ur_u8 *)memory;
  memset(f, 0, sizeof *f);
  ur_voice_init_cheap(f->host + DELAY, at, delay_bytes, rate);
  ur_voice_init_cheap(f->host + REVERB, at + delay_bytes, UR_FX_MEMORY(rate) - delay_bytes - chorus_bytes, rate);
  ur_voice_init_cheap(f->host + COLOUR, at, 0, rate); /* filters need none */
  ur_voice_init_cheap(f->host + FILTER, at, 0, rate);
  memset(memory, 0, (size_t)UR_FX_MEMORY(rate)); /* once, here: a start in the middle of the sound has no time for it */
  f->host[DELAY].clean = f->host[REVERB].clean = 1;
  f->host[COLOUR].mono = f->host[FILTER].mono = 1;
  f->line = (short *)(at + UR_FX_MEMORY(rate) - chorus_bytes);
  f->rate = full;
  f->end = f->quiet = full / 10 * 12; /* longer than the delay line */
}

/* The lines of Delay, Reverb and Chorus, 61 kB at 22 kHz. Clearing them in the block where the effect starts was a third
 * of that block's extra load on the Amiga, so they are cleared ahead: all at the start, and after an effect has gone off a
 * little in every call. A start finds zeroes either way, so the sound is the same. */
static ur_u8 *lines(ur_fx *f, int kind) {
  return kind == UR_FX_DELAY ? f->host[DELAY].memory : kind == UR_FX_REVERB ? f->host[REVERB].memory : kind == UR_FX_CHORUS ? (ur_u8 *)f->line : 0;
}
static void sweep(ur_fx *f, int bytes) {
  static const signed char with[3] = {UR_FX_DELAY, UR_FX_REVERB, UR_FX_CHORUS};
  int i;
  for (i = 0; i < 3 && bytes; i++) {
    const int kind = with[i], n = f->stale[kind] < bytes ? f->stale[kind] : bytes;
    if (!n || f->mix[kind] || f->on >> (kind - 1) & 1) continue; /* it still sounds */
    f->stale[kind] -= n; bytes -= n;
    memset(lines(f, kind) + f->stale[kind], 0, (size_t)n);
  }
}

/* An effect that comes in knows nothing of the last time it was on. */
static void begin(ur_fx *f, int kind) {
  static const struct { signed char host, rows; int effect[3]; } chain[8] = {{-1, 0, {0}}, {DELAY, 1, {UR_E_DELAY}},
    {REVERB, 1, {UR_E_REVERB}}, {COLOUR, 1, {UR_E_LOWPASS}}, {-1, 0, {0}},
    {FILTER, 2, {UR_E_LOWPASS, UR_E_HIGHPASS}}, {-1, 0, {0}}, {-1, 0, {0}}};
  memset(f->part + kind, 0, sizeof f->part[kind]);
  f->part[kind].fresh = 1;
  if (lines(f, kind)) memset(lines(f, kind), 0, (size_t)f->stale[kind]); /* what sweep() has not reached yet */
  if (kind == UR_FX_CHORUS) f->stale[kind] = CHORUS_LENGTH(f->host[0].rate) * 4;
  if (chain[kind].host >= 0) {
    ur_voice *v = f->host + chain[kind].host;
    v->rows = 0; /* or it would lead the old sound over */
    ur_voice_chain(v, chain[kind].rows, chain[kind].effect, 0);
    f->stale[kind] = v->used;
  }
}

/* Chorus and Phaser: the slow sine, and the feedback, .85 at most, with less going in so that it does not grow loud. The
 * first half of the knob goes further than the second: what is heard is how near it comes to 1. */
static void turning(ur_fx_part *p, int hz, int rate, int feedback) { /* hz x 256 */
  const int back = (510 - feedback) * feedback / 255 * 27853 / 255, square = back * back >> 15;
  p->turn = (ur_u32)((1 << 24) / rate) * (ur_u32)hz;
  p->goal[0] = back;
  p->goal[1] = 32768 - square / 2 - (square * square >> 18); /* root of 1 - feedback ^ 2 */
}

/* The compressor of the output is the only one at the rate of the sound. */
static int rate_of(const ur_fx *f, int kind) { return kind == UR_FX_OFF ? f->rate : f->host[0].rate; }
/* These work on the middle of the sound. Phaser and Chorus lead the side around themselves, the other three drop it. */
#define ONE_SIDE(kind) ((kind) >= UR_FX_DISTORTION)
#define KEEPS_SIDE(kind) ((kind) == UR_FX_PHASER || (kind) == UR_FX_CHORUS)

static void controls(ur_fx *f, int kind) {
  ur_fx_part *p = f->part + kind;
  const int first = p->knob[0], second = p->knob[1];
  const int rate = rate_of(f, kind);
  if (kind == UR_FX_DELAY) {
    ur_voice *v = f->host + DELAY;
    v->row[0].whole = 1;
    ur_voice_set(v, 0, DELAY_DRY, 0);
    ur_voice_set(v, 0, DELAY_WET, UR_ONE);
    ur_voice_set(v, 0, DELAY_TIME, delay_time(first, f->tempo));
    ur_voice_set(v, 0, DELAY_ECHO, second * 9500 / 255); /* ours: .95 at most, so it always ends */
  } else if (kind == UR_FX_REVERB) {
    const int size = first, colour = second;
    ur_voice *v = f->host + REVERB;
    ur_voice_set(v, 0, REVERB_DRY, 0);
    ur_voice_set(v, 0, REVERB_WET, UR_ONE);
    ur_voice_set(v, 0, REVERB_TIME, size * UR_ONE / 255);
    ur_voice_set(v, 0, REVERB_LOW, 6 * UR_ONE / 10 + colour * 4000 / 255); /* low pass from 1.8 kHz to open, which the middle nearly is; */
    ur_voice_set(v, 0, REVERB_HIGH, limit(colour - 128, 0, 127) * 3500 / 127); /* from there on the lows go, up to 240 Hz */
    p->goal[0] = 10650 - size * 6964 / 255; /* a small room is a soft one: 8 dB more, to 1 dB less */
  } else if (kind == UR_FX_DISTORTION) {
    const int drive = first, colour = second;
    p->goal[0] = curve(171, 6, drive);                    /* 2/3, which the bend makes 1, to 36 dB more */
    p->goal[1] = (1 << 27) / curve(4096, 3, drive / 2);   /* 9 dB less of it at full drive */
    ur_voice_set(f->host + COLOUR, 0, CUTOFF, 5 * UR_ONE / 10 + colour * 5000 / 255); /* low pass from 660 Hz to open, */
    ur_voice_set(f->host + COLOUR, 0, Q, 2500 * limit(255 - colour, 0, 64) / 64);     /* with a peak that is gone when it is open */
  } else if (kind == UR_FX_CHORUS) {
    const int hz = curve(26, 6, first); /* .1 to 6.5 Hz, x 256 */
    turning(p, hz, rate, second);
    /* 5 ms, and less from .8 Hz on: then it never leaves the pitch by more than 43 cents */
    p->goal[2] = rate * 4096 / 1000 * 5 / limit(hz, 205, 1 << 16) * 205;
    p->goal[3] = 16471000 / rate; /* 2 pi 80 / rate, x 32768 */
  } else if (kind == UR_FX_FILTER) {
    /* To the left the highs go, down to 115 Hz, to the right the lows, up to 1.6 kHz. In the middle resonance takes both
     * ends away, with a peak on each; at 0 it is open there, 4 steps to both sides. */
    const int x = first - 128, away = limit((x < 0 ? -x : x) - 4, 0, 123), near = limit(32 - away, 0, 32);
    const int r = second, q = r * 3200 / 255; /* 14 dB at most */
    const int high = (510 - r) * r / 255 * 3500 / 255, low = r * 3000 / 255; /* to 1.4 kHz and up to 170 Hz */
    const int thin = x < 0 ? q * near / 32 : q;
    ur_voice *v = f->host + FILTER;
    ur_voice_set(v, 0, CUTOFF, UR_ONE - (x < 0 ? high + away * (7500 - high) / 123 : high * near / 32));
    ur_voice_set(v, 0, Q, x < 0 ? q : q * near / 32);
    ur_voice_set(v, 1, CUTOFF, x < 0 ? low * near / 32 : low + away * (6300 - low) / 123);
    ur_voice_set(v, 1, Q, thin);
    /* the high pass is down by this much for its peak; two peaks at once are loud, so up to 2.5 dB less for them */
    p->goal[0] = 4096 * 2500 / (2500 - limit(thin, 0, 2500) / 2) * (1020 - r * near / 32) / 1020;
  } else if (kind == UR_FX_COMPRESSOR || kind == UR_FX_OFF) { /* off: the one of the output, the same two controls */
    const int drive = first, speed = second;
    const int block = 1000 * UR_VOICE_BLOCK * 128 / rate * 256; /* a block in ms, x 32768 */
    p->goal[0] = curve(256, 5, drive);                    /* 0 to 30 dB into it */
    p->goal[1] = curve(4096, 15, drive / 4);              /* and 8 dB less behind it at full drive */
    p->goal[2] = limit(block / 32 * curve(256, 5, speed) / 256, 0, 32768);  /* up in 32 to 1 ms */
    p->goal[3] = limit(block / 512 * curve(256, 5, speed) / 256, 1, 32768); /* down in half a second to 16 ms */
  } else {
    turning(p, curve(26, 6, first), rate, second); /* .1 to 6.5 Hz */
  }
}

/* All but Delay, Reverb and the output read and write the left side only: the caller has put the sum of both there. */
static void work(ur_fx *f, int kind, short *left, short *right, int n) { /* n up to UR_VOICE_BLOCK */
  static const signed char ramps[8] = {2, 0, 1, 2, 3, 1, 2, 2};
  const int slow = limit(UR_VOICE_SOFT(rate_of(f, kind) / 7031), 1, 16); /* as the voice section: blocks in 4.5 ms */
  ur_fx_part *p = f->part + kind;
  int i;
  /* A knob goes there in four blocks and more, 36 ms or so, or the reverb, the filter and the gain of the compressor would click. The time of the
   * delay has steps, and the voice section leads it over. */
  if (p->fresh || kind == UR_FX_DELAY) { p->knob[0] = p->to[0]; p->knob[1] = p->to[1]; }
  else for (i = 0; i < 2; i++) {
    const int d = p->to[i] - p->knob[i], soft = UR_VOICE_SOFT(limit(rate_of(f, kind) / 7031 * 3, 16, 48)); /* 4 or more: with 2 the filter clicks when its knob is thrown over */
    if (d) { p->knob[i] += (d + (d > 0 ? soft - 1 : 1 - soft)) / soft; p->turned = 1; }
  }
  if (p->fresh || p->turned) controls(f, kind);
  p->turned = 0;
  for (i = 0; i < ramps[kind]; i++) {
    glide(p->ramp + i, p->goal[i], n, p->fresh ? 1 : slow);
    if (p->fresh) { p->ramp[i].v = p->ramp[i].goal; p->ramp[i].step = 0; }
  }
  switch (kind) {
    case UR_FX_DELAY: ur_voice_render(f->host + DELAY, left, right, left, right, n); break;
    case UR_FX_REVERB: ur_voice_render(f->host + REVERB, left, right, left, right, n); level(p, left, right, n); break;
    case UR_FX_DISTORTION: distortion(p, left, n); ur_voice_render(f->host + COLOUR, left, 0, left, 0, n); break;
    case UR_FX_CHORUS: chorus(f->host, f->line, p, left, n); break;
    case UR_FX_FILTER: ur_voice_render(f->host + FILTER, left, 0, left, 0, n); level(p, left, 0, n); break;
    case UR_FX_COMPRESSOR: compressor(p, left, 0, n, 0); break;
    case UR_FX_OFF: compressor(p, left, right, n, limit(f->level, 1, 256)); break;
    default: phaser(f->host, p, left, n);
  }
  p->fresh = 0;
}

void ur_fx_set(ur_fx *f, const int *master) {
  static const unsigned char first[8] = {0, UR_MASTER_DELAY_TIME, UR_MASTER_REVERB_SIZE, UR_MASTER_DISTORTION_DRIVE,
    UR_MASTER_CHORUS_RATE, UR_MASTER_FILTER_CUTOFF, UR_MASTER_COMPRESSOR_DRIVE, UR_MASTER_PHASER_RATE};
  const int on = master[UR_MASTER_EFFECTS] & 127;
  int kind;
  f->tempo = master[UR_MASTER_TEMPO];
  f->level = master[UR_MASTER_VOLUME] + (master[UR_MASTER_VOLUME] >> 7);
  if (master[UR_MASTER_MASTER_DRIVE]) {
    if (!f->drive && !f->mix[UR_FX_OFF]) begin(f, UR_FX_OFF);
    f->part[UR_FX_OFF].to[0] = master[UR_MASTER_MASTER_DRIVE];
    f->part[UR_FX_OFF].to[1] = master[UR_MASTER_MASTER_SPEED];
    f->part[UR_FX_OFF].turned = 1;
  }
  f->drive = master[UR_MASTER_MASTER_DRIVE];
  for (kind = UR_FX_DELAY; kind <= UR_FX_PHASER; kind++) {
    if (!(on >> (kind - 1) & 1)) continue;
    if (!(f->on >> (kind - 1) & 1) && !f->mix[kind]) begin(f, kind);
    f->part[kind].to[0] = master[first[kind]];
    f->part[kind].to[1] = master[first[kind] + 1];
    f->part[kind].turned = 1;
  }
  f->on = on;
  if (on && !f->live) { f->odd = 0; memset(f->before, 0, sizeof f->before + sizeof f->behind + sizeof f->over); } /* nothing old into the new sound */
  if (on) f->live = 1;
}

static void side_split(short *left, short *right, int n);
static void side_join(short *left, short *right, int n);
/* One block of an effect that may be on its way in or out: from how far it is in to `goal`, in 10 ms at most. */
static void blend(ur_fx *f, int kind, int goal, short *const side[2], int n) {
  const int speed = WHOLE / (rate_of(f, kind) / 100), one = ONE_SIDE(kind), keeps = KEEPS_SIDE(kind);
  short dry[2][UR_VOICE_BLOCK], in[UR_VOICE_BLOCK], *const left = side[0], *const right = side[1];
  int i, moving, held, rest, mix = f->mix[kind];
  if (!mix && !goal) return;
  if (mix == goal && goal == WHOLE && !one) { work(f, kind, left, right, n); return; }
  /* what goes in fades too: a line that starts in the middle of a sound would give that edge back later. The output has no line.
   * Only the first `moving` samples are on the way. Behind them the effect is all the way in or out, where the mix is the wet
   * or the dry sound itself and needs no multiplication: the block of a start was 16 points dearer than the others on the Amiga. */
  for (i = 0; i < n && mix != goal; i++) in[i] = (short)(mix = mix < goal ? limit(mix + speed, 0, goal) : limit(mix - speed, goal, WHOLE));
  moving = goal == WHOLE || !goal ? i : n; /* the output's compressor may stay part of the way in */
  for (; i < n; i++) in[i] = (short)goal;
  held = goal == WHOLE ? moving : n; rest = n - moving;
  memcpy(dry[0], left, (size_t)held * 2); memcpy(dry[1], right, (size_t)held * 2);
  if (one) { /* the sum goes in, and comes out to both sides; the side waits on the right */
    for (i = 0; i < moving; i++) {
      const int middle = (left[i] + right[i]) >> 1;
      right[i] = (short)(keeps ? ((left[i] - middle) * in[i]) >> 14 : 0);
      left[i] = (short)((middle * in[i]) >> 14);
    }
    if (rest && !goal) { memset(left + moving, 0, (size_t)rest * 2); memset(right + moving, 0, (size_t)rest * 2); }
    else if (rest && keeps) side_split(left + moving, right + moving, rest);
    else if (rest) { for (i = moving; i < n; i++) left[i] = (short)((left[i] + right[i]) >> 1); memset(right + moving, 0, (size_t)rest * 2); }
  } else if (kind != UR_FX_OFF) {
    for (i = 0; i < moving; i++) { left[i] = (short)((left[i] * in[i]) >> 14); right[i] = (short)((right[i] * in[i]) >> 14); }
    if (rest && !goal) { memset(left + moving, 0, (size_t)rest * 2); memset(right + moving, 0, (size_t)rest * 2); }
  }
  work(f, kind, left, right, n);
  /* dry x (WHOLE - in) + wet x in, as dry x WHOLE + (wet - dry) x in: the same bits with one multiplication */
  if (one) {
    for (i = 0; i < moving; i++) {
      const int wet = left[i], kept = right[i];
      left[i] = (short)(dry[0][i] + (((limit(wet + kept, -FULL, FULL) - dry[0][i]) * in[i]) >> 14));
      right[i] = (short)(dry[1][i] + (((limit(wet - kept, -FULL, FULL) - dry[1][i]) * in[i]) >> 14));
    }
    if (rest && goal) side_join(left + moving, right + moving, rest);
  } else for (i = 0; i < moving; i++) {
    left[i] = (short)(dry[0][i] + (((left[i] - dry[0][i]) * in[i]) >> 14));
    right[i] = (short)(dry[1][i] + (((right[i] - dry[1][i]) * in[i]) >> 14));
  }
  if (rest && !goal) { memcpy(left + moving, dry[0] + moving, (size_t)rest * 2); memcpy(right + moving, dry[1] + moving, (size_t)rest * 2); }
  f->mix[kind] = mix;
}

/* ---- half the rate: a half band low pass of 15 taps, windowed (Hamming); every second tap but the middle one is 0 ---- */
static void half_down(const short *x, short *z, int first, int m) { /* weights 1 2 1: no multiplication */
  const short *q = x + first;
  for (; m; m--, q += 2) *z++ = (short)limit((q[-8] + 2 * q[-7] + q[-6]) >> 1, -FULL, FULL);
}
/* Two samples for each of the m at w[3], half as loud: one that was there and one halfway to the next. */
static void half_up(const short *w, short *out, int m) {
  for (; m; m--, w++) { *out++ = (short)(w[3] / 2); *out++ = (short)((w[3] + w[4]) / 4); }
}
/* left = middle and right = left - middle, and back: the left to the bit, the right to the bit or one step under it. */
static void side_split(short *left, short *right, int n) {
#ifdef UR_FX_ASM
  tg_side_split(left, right, n);
#else
  int i;
  for (i = 0; i < n; i++) { const int middle = (left[i] + right[i]) >> 1; right[i] = (short)(left[i] - middle); left[i] = (short)middle; }
#endif
}
static void side_join(short *left, short *right, int n) {
#ifdef UR_FX_ASM
  tg_side_join(left, right, n);
#else
  int i;
  for (i = 0; i < n; i++) { const int middle = left[i], kept = right[i]; left[i] = (short)limit(middle + kept, -FULL, FULL); right[i] = (short)limit(middle - kept, -FULL, FULL); }
#endif
}
/* A block at half the rate through the effects that are on, or on their way. The first five work on the sum of both sides. */
static void chain(ur_fx *f, short *const side[2], int n) {
  static const signed char order[7] = {UR_FX_DISTORTION, UR_FX_COMPRESSOR, UR_FX_FILTER, UR_FX_PHASER, UR_FX_CHORUS, UR_FX_DELAY, UR_FX_REVERB};
  int i, k, mono = 0; /* 1 = the sound is on the left only, 2 = and its side is kept on the right */
  for (k = 0; k < 7; k++) {
    const int kind = order[k], goal = f->on >> (kind - 1) & 1 ? WHOLE : 0;
    if (!f->mix[kind] && !goal) continue;
    if (ONE_SIDE(kind) && f->mix[kind] == WHOLE && goal == WHOLE) {
      if (!KEEPS_SIDE(kind)) {
        if (!mono) for (i = 0; i < n; i++) side[0][i] = (short)((side[0][i] + side[1][i]) >> 1);
        mono = 1;
      } else if (!mono) { side_split(side[0], side[1], n); mono = 2; }
      work(f, kind, side[0], side[1], n);
      continue;
    }
    if (mono == 2) side_join(side[0], side[1], n); else if (mono) memcpy(side[1], side[0], (size_t)n * 2);
    mono = 0;
    blend(f, kind, goal, side, n);
  }
  if (mono == 2) side_join(side[0], side[1], n); else if (mono) memcpy(side[1], side[0], (size_t)n * 2);
}

int ur_fx_master(ur_fx *f, short *left, short *right, int frames) {
  /* The compressor bends loud sound also without drive, so the first eighth of the knob brings it in little by little. */
  const int goal = limit(f->drive, 0, 32) * (WHOLE / 32);
  int i, c, done;
  if (!goal && !f->mix[UR_FX_OFF]) return 0;
  for (c = 0; c < 2; c++) { short *at = c ? right : left; for (i = 0; i < frames; i++) at[i] = (short)(at[i] * 2); }
  for (done = 0; done < frames; done += UR_VOICE_BLOCK) {
    short *side[2];
    side[0] = left + done; side[1] = right + done;
    blend(f, UR_FX_OFF, goal, side, limit(frames - done, 0, UR_VOICE_BLOCK));
  }
  for (c = 0; c < 2; c++) { short *at = c ? right : left; for (i = 0; i < frames; i++) at[i] = (short)limit(at[i] / 2, -8191, 8191); }
  return 1;
}

int ur_fx_render(ur_fx *f, short *left, short *right, int frames, int fed) {
  const int speed = WHOLE / (f->rate / 100); /* 10 ms */
  int i, k, c, done, n, sound = 0, alive = 0;
  sweep(f, frames * 8); /* 3.5 kB in a block of 20 ms: all lines in a third of a second */
  if (!f->live) return 0;
  if (f->quiet >= f->end) {
    if (!fed) { /* nothing sounds that they would have to fade over: the next sound finds them all the way in */
      for (k = 1; k < 8; k++) f->mix[k] = f->on >> (k - 1) & 1 ? WHOLE : 0;
      f->live = f->on != 0;
      f->way = f->on ? WHOLE : 0;
      return 0;
    }
    /* no glide from a time of long ago */
    for (k = 0; k < 4; k++) for (i = 0; i < f->host[k].rows; i++) f->host[k].row[i].fresh = 1;
    for (k = 1; k < 8; k++) f->part[k].fresh = 1;
  }
  /* Two samples in make one for the effects, and that one makes two out: the sound comes 15 samples later. Any number of
   * frames: a sample without its pair waits for the next call, and so does the one made too early. */
  for (done = 0; done < frames; done += n) {
    short head[28], z[2][7 + UR_VOICE_BLOCK], two[2], *side[2], dry[2][2 * UR_VOICE_BLOCK];
    const int leads = f->way != WHOLE || !f->on; /* the bus comes 15 samples late: from the sound itself to it, and back, softly */
    const int odd = f->odd, m = ((n = frames - done < 2 * UR_VOICE_BLOCK ? frames - done : 2 * UR_VOICE_BLOCK) + 1 - odd) / 2;
    const int early = m < 7 ? m : 7, start = n < 14 ? n : 14, over = odd + 2 * m > n;
    for (c = 0; c < 2; c++) {
      /* The block is read where it lies. Only the first 7 samples made reach back before it: they are made from the 14 kept
       * and the start of the block, side by side in `head`. */
      const short *in = fed ? (c ? right : left) + done : 0;
      if (leads) { if (in) memcpy(dry[c], in, (size_t)n * 2); else memset(dry[c], 0, (size_t)n * 2); }
      memcpy(head, f->before[c], sizeof f->before[c]);
      if (in) memcpy(head + 14, in, (size_t)start * 2); else memset(head + 14, 0, (size_t)start * 2);
      memcpy(z[c], f->behind[c], sizeof f->behind[c]);
      half_down(head + 14, z[c] + 7, odd, early);
      if (m > early) { if (in) half_down(in, z[c] + 7 + early, odd + 2 * early, m - early); else memset(z[c] + 7 + early, 0, (size_t)(m - early) * 2); }
      if (n < 14) memcpy(f->before[c], head + n, sizeof f->before[c]);
      else if (in) memcpy(f->before[c], in + n - 14, sizeof f->before[c]);
      else memset(f->before[c], 0, sizeof f->before[c]);
      side[c] = z[c] + 7;
    }
    if (m) chain(f, side, m);
    for (c = 0; c < 2; c++) { /* written where it goes; a second sample that is one too many waits in `over` */
      short *to = (c ? right : left) + done;
      if (odd) to[0] = f->over[c];
      half_up(z[c], to + odd, m - over);
      if (over) { half_up(z[c] + m - 1, two, 1); to[n - 1] = two[0]; f->over[c] = two[1]; }
      memcpy(f->behind[c], z[c] + m, sizeof f->behind[c]);
    }
    f->odd = odd + 2 * m - n;
    if (leads) {
      int goal = f->on ? WHOLE : 0;
      for (k = 1; k < 8; k++) if (f->mix[k]) goal = WHOLE; /* each goes by itself first */
      for (i = 0; i < n && f->way != goal; i++) { /* behind the way there it is the bus itself, or the sound that came in */
        const int way = f->way = f->way < goal ? limit(f->way + speed, 0, goal) : limit(f->way - speed, goal, WHOLE);
        for (c = 0; c < 2; c++) { short *at = (c ? right : left) + done + i; *at = (short)(dry[c][i] + (((*at - dry[c][i]) * way) >> 14)); }
      }
      if (!goal) for (c = 0; c < 2; c++) memcpy((c ? right : left) + done + i, dry[c] + i, (size_t)(n - i) * 2);
    }
  }
  if (!fed) for (i = 0; i < frames && !sound; i++) sound = left[i] | right[i];
  for (k = 1; k < 8; k++) alive |= f->mix[k];
  f->live = f->on || alive || f->way;
  f->quiet = !f->live ? f->end : fed || sound ? 0 : f->quiet + frames;
  return 1;
}
