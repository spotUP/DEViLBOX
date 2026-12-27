/* ur_fx.c - see ur_fx.h. What each effect is and what its two controls are called is known from the box's guide and from
 * ep-series-sysex (MIT, Kevin Morrill). How the controls sit on the effects is ours: the box's divisions and ranges are not known. */
#include <string.h>

#include "ur_fx.h"

/* parameter numbers of ur_voice_effects[] */
enum { DELAY_TIME = 0, DELAY_WET = 3, DELAY_DRY = 4, DELAY_ECHO = 5, REVERB_DRY = 0, REVERB_WET = 1, REVERB_TIME = 2 };
enum { CUTOFF = 0, Q = 1 }; /* of the low and the high pass */
#define LONGEST (11 * UR_ONE / 10) /* seconds in the delay line */

/* Our rule: eight steps of the beat, 1/32, 1/16, 1/8 triplet, 1/8, 1/8 dotted, 1/4, 1/4 dotted, 1/2. Too long for the line at
 * a slow tempo: half of it, which is still in step. */
static int delay_time(const int *master) {
  static const int parts[8] = {3, 6, 8, 12, 18, 24, 36, 48}; /* 1/24 of a beat */
  int time = 2500000 * parts[master[UR_MASTER_DELAY_TIME] >> 5] / master[UR_MASTER_TEMPO];
  while (time > LONGEST) time /= 2;
  return time;
}

/* ---- the four effects that are not in the voice section: 16 bits in place, 16384 = 1.0 ---- */

#define FULL 32767
#define STILL 23170 /* 32768 / root 2: the sound and its copy, side by side */

static int limit(int v, int low, int high) { return v < low ? low : v > high ? high : v; }
static int mul(int a, int c) { return (a >> 15) * c + (((a & 32767) * c + 16384) >> 15); } /* a * c / 32768, |c| to 32768 */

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

/* ramp 0: drive x 256, 1: level. A soft bend, 1.5x - .5x^3, the same one as the voice section's, but left and right apart. */
static void distortion(ur_fx *f, short *left, short *right, int n) {
  int i, c;
  for (i = 0; i < n; i++) {
    const int drive = next(f->ramp), level = next(f->ramp + 1);
    for (c = 0; c < 2; c++) {
      short *out = (c ? right : left) + i;
      int x = limit((*out * drive) >> 8, -16384, 16384) * 2;
      x = (x * ((98304 - ((x * x) >> 15)) >> 1)) >> 15;
      x = (x * level) >> 16;
      x -= (f->side[c] + 16384) >> 15; /* a high pass at 9 Hz: an uneven wave stands beside the middle once it is bent */
      f->side[c] += x * 64;
      *out = (short)limit(x, -FULL, FULL);
    }
  }
}

/* ramp 0: feedback, 1: what goes into the line, 2: depth, samples x 4096. */
#define CHORUS_LENGTH(rate) ((rate) / 64) /* 15.6 ms; it moves by 3 ms at most around 8 ms */
static void chorus(ur_fx *f, short *left, short *right, int n) {
  const int length = CHORUS_LENGTH(f->host.rate), middle = f->host.rate / 125 * 4096;
  int i, c;
  f->phase += f->turn * (ur_u32)n;
  /* the right side a quarter turn behind the left; ramp 3 and corner: the two places */
  for (c = 0; c < 2; c++) {
    const int depth = f->ramp[2].goal >> 8, place = middle + mul(depth, sine(&f->host, f->phase - (c ? 0x40000000u : 0)));
    f->corner[c].v = f->fresh ? place : f->corner[c].goal;
    f->corner[c].goal = place;
    f->corner[c].step = (place - f->corner[c].v) / n;
  }
  for (i = 0; i < n; i++) {
    const int back = next(f->ramp), in = next(f->ramp + 1);
    for (c = 0; c < 2; c++) {
      short *out = (c ? right : left) + i, *line = (short *)f->host.memory + c * length;
      const int place = f->corner[c].v += f->corner[c].step;
      int a = f->at - (place >> 12), b, wet;
      if (a < 0) a += length;
      b = a ? a - 1 : length - 1;
      wet = line[a] + (((line[b] - line[a]) * (place & 4095)) >> 12);
      line[f->at] = (short)limit((*out * in + wet * back) / 32768, -FULL, FULL); /* cut towards zero, so it ends */
      *out = (short)limit(((*out + wet) * STILL) >> 15, -FULL, FULL);
    }
    if (++f->at == length) f->at = 0;
  }
}

/* ramp 0: drive x 256, 1: drive times level x 4096, 2: what the compressor leaves; goal 2 and 3: how fast
 * it hears a louder and a softer sound, of 32768 in a block. One loudness for both sides, so the picture
 * stands still. Above half of full scale the sound comes nearer and nearer to twice that and never passes it. */
#define KNEE 8192
static void compressor(ur_fx *f, short *left, short *right, int n) {
  int i, c, peak = 0, loud, gain;
  for (i = 0; i < n; i++) {
    const int l = left[i] < 0 ? -left[i] : left[i], r = right[i] < 0 ? -right[i] : right[i];
    if (l > peak) peak = l;
    if (r > peak) peak = r;
  }
  peak = peak * (f->ramp[0].goal >> 8) >> 4; /* x 16 */
  loud = f->side[0] + mul(peak - f->side[0], f->goal[peak > f->side[0] ? 2 : 3]);
  if (peak / 2 > loud) loud = peak / 2; /* a slow attack lets a hit through, but not further than 6 dB */
  f->side[0] = loud;
  loud /= 16;
  gain = loud > KNEE ? KNEE * 2 * 32768 / (loud + KNEE) : 32768;
  f->ramp[2].v = f->ramp[2].goal;
  f->ramp[2].goal = gain * 256;
  /* down at once at a hit, or its first millisecond would be cut off flat */
  if (f->fresh || f->ramp[2].v > f->ramp[2].goal) f->ramp[2].v = f->ramp[2].goal;
  f->ramp[2].step = (f->ramp[2].goal - f->ramp[2].v) / n;
  for (i = 0; i < n; i++) {
    const int all = (next(f->ramp + 1) * next(f->ramp + 2)) >> 15;
    for (c = 0; c < 2; c++) {
      short *out = (c ? right : left) + i;
      *out = (short)limit((*out * all) >> 12, -FULL, FULL);
    }
  }
}

/* ramp 0: feedback, 1: what goes in. Four all-passes of the first order, so two notches, that go from 190 Hz to 2.8 kHz. */
static void phaser(ur_fx *f, short *left, short *right, int n) {
  int i, c, k;
  f->phase += f->turn * (ur_u32)n;
  for (c = 0; c < 2; c++) {
    /* a place in the table of the filters, 1/12.7 octave each, x 256 */
    const int place = 66 * 256 + ((25 * 256 * sine(&f->host, f->phase - (c ? 0x40000000u : 0))) >> 15), at = place >> 8;
    const int *g = f->host.cutoffs + at;
    const int t = (g[0] >> 9) + ((((g[1] >> 9) - (g[0] >> 9)) * (place & 255)) >> 8); /* the tangent x 32768 */
    const int a = (t - 32768) * 32768 / (t + 32768) * 256;
    f->corner[c].v = f->fresh ? a : f->corner[c].goal;
    f->corner[c].goal = a;
    f->corner[c].step = (a - f->corner[c].v) / n;
  }
  for (i = 0; i < n; i++) {
    const int back = next(f->ramp), in = next(f->ramp + 1);
    for (c = 0; c < 2; c++) {
      short *out = (c ? right : left) + i;
      const int a = next(f->corner + c);
      int x = limit(*out * in / 32 + mul(f->side[c], back), -(1 << 27), 1 << 27); /* 1.0 = 2^24 */
      for (k = 0; k < 4; k++) {
        const int y = limit(mul(x, a) + f->stage[c][k], -(1 << 27), 1 << 27);
        f->stage[c][k] = x - mul(y, a);
        x = y;
      }
      f->side[c] = x;
      *out = (short)limit(((*out + limit((x + 512) >> 10, -FULL, FULL)) * STILL) >> 15, -FULL, FULL);
    }
  }
}

static void work(ur_fx *f, short *left, short *right, int frames) {
  const int slow = limit(f->host.rate / 7031, 1, 16); /* as the voice section: blocks in 4.5 ms */
  const int ramps = f->kind == UR_FX_CHORUS ? 3 : 2;
  while (frames > 0) {
    const int n = frames < UR_VOICE_BLOCK ? frames : UR_VOICE_BLOCK;
    int i;
    for (i = 0; i < ramps; i++) {
      glide(f->ramp + i, f->goal[i], n, f->fresh ? 1 : slow);
      if (f->fresh) { f->ramp[i].v = f->ramp[i].goal; f->ramp[i].step = 0; }
    }
    switch (f->kind) {
      case UR_FX_DISTORTION: distortion(f, left, right, n); break;
      case UR_FX_CHORUS: chorus(f, left, right, n); break;
      case UR_FX_COMPRESSOR: compressor(f, left, right, n); break;
      default: phaser(f, left, right, n);
    }
    f->fresh = 0;
    left += n; right += n; frames -= n;
  }
}

void ur_fx_init(ur_fx *f, void *memory, int rate) {
  memset(f, 0, sizeof *f);
  ur_voice_init(&f->host, memory, UR_FX_MEMORY(rate), rate);
  f->end = f->quiet = rate / 10 * 12; /* longer than the delay line */
}

/* Chorus and Phaser: the slow sine, and the feedback, .8 at most, with less going in so that it does not grow loud. */
static void turning(ur_fx *f, int start, int octaves, int rate, int feedback) { /* start: Hz x 256 */
  const int back = feedback * 26214 / 255, square = back * back >> 15;
  f->turn = (ur_u32)((1 << 24) / f->host.rate) * (ur_u32)curve(start, octaves, rate);
  f->goal[0] = back;
  f->goal[1] = 32768 - square / 2 - (square * square >> 18); /* root of 1 - feedback ^ 2 */
}

void ur_fx_set(ur_fx *f, const int *master) {
  /* The four effects of this file stand before the voice section, which leads one effect over into the next. */
  static const struct { int rows, effect[2]; } chain[8] = {{0, {0, 0}}, {1, {UR_E_DELAY, 0}}, {2, {UR_E_REVERB, UR_E_LOWPASS}},
    {1, {UR_E_LOWPASS, 0}}, {1, {UR_E_BALANCE, 0}}, {2, {UR_E_LOWPASS, UR_E_HIGHPASS}}, {1, {UR_E_BALANCE, 0}}, {1, {UR_E_BALANCE, 0}}};
  const int kind = limit(master[UR_MASTER_EFFECT], UR_FX_OFF, UR_FX_PHASER);
  ur_voice *v = &f->host;
  if (kind != f->kind) {
    f->kind = kind;
    ur_voice_chain(v, chain[kind].rows, chain[kind].effect, 0);
    f->fresh = 1;
    f->phase = 0;
    f->at = 0;
    memset(f->side, 0, sizeof f->side);
    memset(f->stage, 0, sizeof f->stage);
    if (kind == UR_FX_CHORUS) memset(v->memory, 0, (size_t)CHORUS_LENGTH(v->rate) * 4);
  }
  if (kind == UR_FX_DELAY) {
    v->row[0].whole = 1;
    ur_voice_set(v, 0, DELAY_DRY, 0);
    ur_voice_set(v, 0, DELAY_WET, UR_ONE);
    ur_voice_set(v, 0, DELAY_TIME, delay_time(master));
    ur_voice_set(v, 0, DELAY_ECHO, master[UR_MASTER_DELAY_FEEDBACK] * 9500 / 255); /* ours: .95 at most, so it always ends */
  } else if (kind == UR_FX_REVERB) {
    ur_voice_set(v, 0, REVERB_DRY, 0);
    ur_voice_set(v, 0, REVERB_WET, UR_ONE);
    ur_voice_set(v, 0, REVERB_TIME, master[UR_MASTER_REVERB_SIZE] * UR_ONE / 255);
    ur_voice_set(v, 1, 0, 6 * UR_ONE / 10 + master[UR_MASTER_REVERB_COLOUR] * 4000 / 255); /* low pass from 1.8 kHz to open */
  } else if (kind == UR_FX_DISTORTION) {
    const int drive = master[UR_MASTER_DISTORTION_DRIVE], colour = master[UR_MASTER_DISTORTION_COLOUR];
    f->goal[0] = curve(171, 6, drive);                    /* 2/3, which the bend makes 1, to 36 dB more */
    f->goal[1] = (1 << 27) / curve(4096, 3, drive / 2);   /* 9 dB less of it at full drive */
    ur_voice_set(v, 0, CUTOFF, 5 * UR_ONE / 10 + colour * 5000 / 255); /* low pass from 660 Hz to open, */
    ur_voice_set(v, 0, Q, 2500 * limit(255 - colour, 0, 64) / 64);     /* with a peak that is gone when it is open */
  } else if (kind == UR_FX_CHORUS) {
    const int hz = curve(26, 6, master[UR_MASTER_CHORUS_RATE]); /* .1 to 6.5 Hz, x 256 */
    turning(f, 26, 6, master[UR_MASTER_CHORUS_RATE], master[UR_MASTER_CHORUS_FEEDBACK]);
    /* 3 ms, and less from .8 Hz on: then it never leaves the pitch by more than 26 cents */
    f->goal[2] = v->rate * 4096 / 1000 * 3 / limit(hz, 205, 1 << 16) * 205;
  } else if (kind == UR_FX_FILTER) {
    /* open for 4 steps on both sides of the middle; to the left the highs go, down to 115 Hz, to the right the lows, up to 1.6 kHz */
    const int x = master[UR_MASTER_FILTER_CUTOFF] - 128, away = limit((x < 0 ? -x : x) - 4, 0, 123);
    const int q = master[UR_MASTER_FILTER_RESONANCE] * 3200 / 255 * limit(away, 0, 32) / 32; /* 14 dB at most */
    ur_voice_set(v, 0, CUTOFF, x < 0 ? UR_ONE - away * 7500 / 123 : UR_ONE);
    ur_voice_set(v, 0, Q, x < 0 ? q : 0);
    ur_voice_set(v, 1, CUTOFF, x < 0 ? 0 : away * 6300 / 123);
    ur_voice_set(v, 1, Q, x < 0 ? 0 : q);
  } else if (kind == UR_FX_COMPRESSOR) {
    const int drive = master[UR_MASTER_COMPRESSOR_DRIVE], speed = master[UR_MASTER_COMPRESSOR_SPEED];
    const int block = 1000 * UR_VOICE_BLOCK * 128 / v->rate * 256; /* a block in ms, x 32768 */
    f->goal[0] = curve(256, 4, drive);                    /* 0 to 24 dB into it */
    f->goal[1] = curve(4096, 3, drive);                   /* and 6 dB less behind it at full drive */
    f->goal[2] = limit(block / 32 * curve(256, 5, speed) / 256, 0, 32768);   /* up in 32 to 1 ms */
    f->goal[3] = limit(block / 1024 * curve(256, 4, speed) / 256, 1, 32768); /* down in 1 s to 64 ms */
  } else if (kind == UR_FX_PHASER) {
    turning(f, 13, 7, master[UR_MASTER_PHASER_RATE], master[UR_MASTER_PHASER_FEEDBACK]); /* .05 to 6.5 Hz */
  }
}

int ur_fx_render(ur_fx *f, short *left, short *right, int frames, int fed) {
  int i, sound = 0, given;
  if (fed && f->kind == UR_FX_OFF) fed = 0;
  given = fed;
  if (!fed && f->quiet >= f->end) return 0;
  if (f->quiet >= f->end) { /* no glide from a time of long ago */
    for (i = 0; i < f->host.rows; i++) f->host.row[i].fresh = 1;
    f->fresh = 1;
  }
  if (fed) for (i = 0; i < frames; i++) { left[i] = (short)(left[i] * 2); right[i] = (short)(right[i] * 2); }
  if (f->kind == UR_FX_DISTORTION || f->kind == UR_FX_CHORUS || f->kind == UR_FX_COMPRESSOR || f->kind == UR_FX_PHASER) {
    if (!fed) for (i = 0; i < frames; i++) left[i] = right[i] = 0;
    fed = 1;
    work(f, left, right, frames);
  }
  ur_voice_render(&f->host, fed ? left : 0, fed ? right : 0, left, right, frames);
  for (i = 0; i < frames; i++) sound |= (left[i] /= 2) | (right[i] /= 2);
  f->quiet = given || sound ? 0 : f->quiet + frames;
  return 1;
}
