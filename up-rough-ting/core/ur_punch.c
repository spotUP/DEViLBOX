/* ur_punch.c - see ur_punch.h. What each punch does and what pressure changes is known from the box's guide and from a teacher's
 * videos (thoughts/spot/ting-tutorial-facts-2026-12-26.md, 118 to 128). All amounts, divisions and times are ours. */
#include <string.h>

#include "ur_punch.h"

enum { READ, PITCH, BITS, FILTER, PAN }; /* of mix */
enum { CUTOFF = 0 };                     /* of the low and the high pass */
#define FULL 8191
#define ONE 32768
#define UNITY 65536 /* speed as recorded */
#define CROSS 64    /* samples from one place of the recording to another */
#define GRAIN_MASK ((ur_u32)UR_PUNCH_GRAIN * 65536 - 1)

static int limit(int v, int low, int high) { return v < low ? low : v > high ? high : v; }

/* ---- the recording ---- */

void ur_record_init(ur_record *r, void *memory, ur_u32 frames) {
  memset(memory, 0, UR_RECORD_MEMORY(frames));
  r->memory = (short *)memory;
  r->frames = frames;
  r->at = r->filled = 0;
}

void ur_record_write(ur_record *r, const short *left, const short *right, int n) {
  const ur_u32 mask = r->frames - 1;
  int i;
  for (i = 0; i < n; i++) {
    short *to = r->memory + ((r->at + (ur_u32)i) & mask) * 2;
    to[0] = left[i];
    to[1] = right[i];
  }
  r->at += (ur_u32)n;
  r->filled += (ur_u32)n;
  if (r->filled > r->frames) r->filled = r->frames;
}

void ur_record_play(const ur_record *r, ur_head *h, int speed, int bend, short *left, short *right, int n) {
  const ur_u32 mask = r->frames - 1;
  ur_u32 at = h->at;
  int part = h->part, i;
  if (!part && !bend && speed == UNITY) {
    for (i = 0; i < n; i++) {
      const short *a = r->memory + ((at + (ur_u32)i) & mask) * 2;
      left[i] = a[0];
      right[i] = a[1];
    }
    h->at = at + (ur_u32)n;
    return;
  }
  for (i = 0; i < n; i++) {
    const short *a = r->memory + (at & mask) * 2, *b = r->memory + ((at + 1) & mask) * 2;
    const int f = part >> 1;
    left[i] = (short)(a[0] + (((b[0] - a[0]) * f) >> 15));
    right[i] = (short)(a[1] + (((b[1] - a[1]) * f) >> 15));
    speed += bend;
    part += speed;
    at += (ur_u32)(part >> 16);
    part &= 65535;
  }
  h->at = at;
  h->part = part;
}

/* ---- the punches ---- */

void ur_punch_init(ur_punch_stage *p, void *memory, int rate) {
  static const int chain[2] = {UR_E_LOWPASS, UR_E_HIGHPASS};
  memset(p, 0, sizeof *p);
  p->rate = rate;
  p->fade = ONE * 200 / rate;
  p->fresh = 1;
  p->way = 1;
  p->speed = p->fall = p->ratio = UNITY;
  p->side[0] = p->side[1] = ONE;
  ur_record_init(&p->tape, memory, UR_PUNCH_FRAMES);
  ur_record_init(&p->line, (short *)memory + UR_PUNCH_FRAMES * 2, 2 * UR_PUNCH_GRAIN);
  ur_voice_init(&p->filter, 0, 0, rate);
  ur_voice_chain(&p->filter, 2, chain, 0);
  ur_voice_set(&p->filter, 0, CUTOFF, UR_ONE);
  ur_voice_set(&p->filter, 1, CUTOFF, 0);
  p->filter.row[0].dead = p->filter.row[1].dead = 1; /* passes, and costs nothing, until its pad is held */
}

void ur_punch_set(ur_punch_stage *p, int punch, int pressure) {
  if (punch < 0 || punch >= UR_PUNCHES_BUILT) return;
  p->press[punch] = pressure = limit(pressure, 0, 255);
  if (pressure && punch != UR_PUNCH_MAIN_EFFECT) p->runs = 1;
  /* down to 115 Hz, up to 1.6 kHz: the ends of the kit's own Filter effect */
  if (punch == UR_PUNCH_LOW_PASS) ur_voice_set(&p->filter, 0, CUTOFF, pressure ? 7000 - pressure * 4500 / 255 : UR_ONE);
  if (punch == UR_PUNCH_HIGH_PASS) ur_voice_set(&p->filter, 1, CUTOFF, pressure ? 2000 + pressure * 4300 / 255 : 0);
}

static int toward(int v, int goal, int most) { return goal > v + most ? v + most : goal < v - most ? v - most : goal; }

/* The sound becomes the wet one, or itself again, in 5 ms. */
static void blend(ur_punch_stage *p, int stage, int on, short *left, short *right, const short *wet_left, const short *wet_right, int n) {
  int mix = p->mix[stage], i;
  if (on && mix == ONE) {
    memcpy(left, wet_left, (size_t)n * sizeof *left);
    memcpy(right, wet_right, (size_t)n * sizeof *right);
    return;
  }
  for (i = 0; i < n; i++) {
    mix = toward(mix, on ? ONE : 0, p->fade);
    left[i] = (short)(left[i] + (((wet_left[i] - left[i]) * mix) >> 15));
    right[i] = (short)(right[i] + (((wet_right[i] - right[i]) * mix) >> 15));
  }
  p->mix[stage] = mix;
}

static void jump(ur_punch_stage *p, ur_u32 to) {
  p->old = p->head;
  p->cross = p->mix[READ] ? CROSS : 0;
  p->head.at = to;
  p->head.part = 0;
}

/* How much sound there is. shortcut: each fourth sample, so a lone tone of exactly R / 4 can be misjudged; read all if one matters. */
static ur_u32 loudness(const ur_record *r, ur_u32 from, ur_u32 n) {
  const ur_u32 mask = r->frames - 1;
  ur_u32 sum = 0, i;
  for (i = 0; i < n; i += 4) {
    const short *a = r->memory + ((from + i) & mask) * 2;
    sum += (ur_u32)(a[0] < 0 ? -a[0] : a[0]) + (ur_u32)(a[1] < 0 ? -a[1] : a[1]);
  }
  return sum;
}

/* The first of `count` slices, `way` apart, that no other one is more than twice as loud as. */
static ur_u32 loud_slice(const ur_record *r, ur_u32 from, int way, ur_u32 length, ur_u32 count, ur_u32 *level) {
  ur_u32 best = from;
  *level = loudness(r, from, length);
  while (--count) {
    ur_u32 is;
    from += (ur_u32)way;
    is = loudness(r, from, length);
    if (is / 2 > *level) { best = from; *level = is; }
  }
  return best;
}

/* Stutter and beat repeat play the last slice of the last beat that holds a hit again, on its place in the beat, so a pad that is
 * hit late is still in time. At once; only when the hit is in the slice that runs, that one goes on to its end first. Which slice
 * the box takes is not known.
 * A slice is a beat, 1/2, 1/4 or 1/8 of it; stutter 1/4 to 1/32. Harder = half as long, the part with the hit. The shorter one wins.
 * Gives the samples until the slice begins again, at most n. */
static int slice(ur_punch_stage *p, ur_u32 beat, ur_u32 step, int n) {
  const int stutter = p->press[UR_PUNCH_STUTTER], repeat = p->press[UR_PUNCH_BEAT_REPEAT];
  ur_u32 mask, length, place, until;
  int parts = repeat ? repeat >> 6 : -1;
  if (stutter && 2 + (stutter >> 6) > parts) parts = 2 + (stutter >> 6);
  if (parts < 0) {
    if (p->looping && p->slowing) jump(p, p->tape.at);
    p->looping = p->waits = 0;
    if (p->slowing || !p->mix[READ]) p->keep = 0;
    return n;
  }
  mask = 0xffffffffu >> parts;
  length = mask / step;
  /* a slow tempo: half as long, which is still in time; a longer slice than the caught one: when it has been recorded */
  while (length > UR_PUNCH_FRAMES / 2 || (p->looping && length > p->tape.at - p->from)) { mask >>= 1; length >>= 1; }
  place = (beat & mask) / step;
  if (!p->looping) {
    if (p->tape.filled >= place + length && (!p->waits || (beat & mask) < (p->was & mask))) {
      const ur_u32 whole = (p->tape.filled - place) / length, count = 0xffffffffu / mask;
      ur_u32 level;
      p->from = loud_slice(&p->tape, p->tape.at - place - length, -(int)length, length, count < whole ? count : whole, &level);
      p->waits = loudness(&p->tape, p->tape.at - place, place) / 2 > level;
      if (!p->waits) {
        p->looping = p->keep = 1;
        p->caught = p->mask = mask;
        p->part = 0;
        jump(p, p->from + place);
      }
    }
  } else if ((beat & mask) < (p->was & mask) && !p->cross) {
    if (mask != p->mask) {
      ur_u32 level;
      p->part = mask < p->caught ? loud_slice(&p->tape, p->from, (int)length, length, p->caught / mask, &level) - p->from : 0;
      p->mask = mask;
    }
    jump(p, p->from + p->part + place);
  }
  until = (mask - (beat & mask)) / step + 1;
  return until < (ur_u32)n ? (int)until : n;
}

/* Gives how much the speed bends in each sample. */
static int slow_down(ur_punch_stage *p, int n) {
  const int press = p->press[UR_PUNCH_TAPE];
  int before, away, bend;
  if (press && !p->slowing) {
    p->slowing = 1;
    if (!p->mix[READ]) p->speed = UNITY;
    if (!p->looping) jump(p, p->tape.at);
  }
  if (!p->slowing) return 0;
  before = p->speed;
  /* to .7 of the speed, or .2 at full pressure, never to a stop; down with .35 s, back up with .08 */
  away = (press ? 45875 - press * 32768 / 255 : UNITY) - before;
  bend = away / (p->rate * (press ? 35 : 8) / 100);
  if (!bend) bend = away >= n ? 1 : away <= -n ? -1 : 0;
  if (!press && before > 64200) { p->slowing = 0; p->speed = UNITY; return 0; }
  p->speed = before + bend * n;
  /* held until the recording ends: half the way back to now */
  if (!p->looping && p->tape.at - p->head.at > UR_PUNCH_FRAMES - 1024) jump(p, p->head.at + (p->tape.at - p->head.at) / 2);
  return bend;
}

/* The gain of a head of the pitch at its lag: 0 near both ends, where it jumps; the two heads together give 1. */
static int grain_gain(ur_u32 lag) {
  const int t = (int)(lag >> 11), near = t < 16384 ? t * 2 : 65536 - t * 2;
  return limit(near * 2 - 16384, 0, ONE);
}

/* Two heads that run faster or slower than the sound and jump back when the other one is heard. */
static void pitch(ur_punch_stage *p, short *left, short *right, int n) {
  const int on = p->press[UR_PUNCH_OCTAVE_DOWN] || p->octave;
  short wet[2][UR_PUNCH_BLOCK], part[2][UR_PUNCH_BLOCK];
  ur_u32 base, next;
  int c, i;
  if (on && !p->mix[PITCH]) {
    ur_head h = {0, 0};
    /* what came in before; `left` itself is on the tape already */
    h.at = p->tape.at - (ur_u32)n - UR_PUNCH_GRAIN;
    for (i = 0; i < UR_PUNCH_GRAIN; i += UR_PUNCH_BLOCK) {
      ur_record_play(&p->tape, &h, UNITY, 0, part[0], part[1], UR_PUNCH_BLOCK);
      ur_record_write(&p->line, part[0], part[1], UR_PUNCH_BLOCK);
    }
    p->lag = (ur_u32)UR_PUNCH_GRAIN / 8 * 3 * 65536; /* the shortest one at which a head is heard alone */
    p->fall = UNITY;
  }
  if (on) { /* an octave down at full pressure; while it lets go the pitch stays where it was */
    const int goal = UNITY - p->press[UR_PUNCH_OCTAVE_DOWN] * 32768 / 255, d = goal - p->fall;
    p->fall += d * n / (p->rate / 10);
    p->ratio = p->octave > 0 ? p->fall * 2 : p->octave < 0 ? p->fall / 2 : p->fall;
  }
  base = p->line.at;
  ur_record_write(&p->line, left, right, n);
  next = p->lag + (ur_u32)((UNITY - p->ratio) * n);
  memset(wet, 0, sizeof wet);
  for (c = 0; c < 2; c++) {
    const ur_u32 lag = (p->lag + (ur_u32)c * (UR_PUNCH_GRAIN / 2) * 65536) & GRAIN_MASK;
    const int to = grain_gain((next + (ur_u32)c * (UR_PUNCH_GRAIN / 2) * 65536) & GRAIN_MASK);
    int gain = grain_gain(lag), step = (to - gain) / n;
    ur_head h;
    if (!gain && !to) continue;
    h.at = base + (ur_u32)(-(int)lag >> 16);
    h.part = -(int)lag & 65535;
    ur_record_play(&p->line, &h, p->ratio, 0, part[0], part[1], n);
    for (i = 0; i < n; i++, gain += step) {
      wet[0][i] = (short)(wet[0][i] + ((part[0][i] * gain) >> 15));
      wet[1][i] = (short)(wet[1][i] + ((part[1][i] * gain) >> 15));
    }
  }
  p->lag = next & GRAIN_MASK;
  blend(p, PITCH, on, left, right, wet[0], wet[1], n);
}

/* 7 bits, and at full pressure 3. */
static void bits(ur_punch_stage *p, short *left, short *right, int n) {
  const int press = p->press[UR_PUNCH_BIT_CRUSH];
  short wet[2][UR_PUNCH_BLOCK];
  int i, half;
  if (press) p->bits = 7 + press * 5 / 256;
  half = 1 << (p->bits - 1);
  for (i = 0; i < n; i++) {
    wet[0][i] = (short)limit((left[i] + half) & -(half * 2), -FULL - 1, FULL);
    wet[1][i] = (short)limit((right[i] + half) & -(half * 2), -FULL - 1, FULL);
  }
  blend(p, BITS, press, left, right, wet[0], wet[1], n);
}

static void filters(ur_punch_stage *p, short *left, short *right, int n) {
  static const int open[2] = {UR_ONE, 0};
  ur_voice_row *row = p->filter.row;
  short wet[2][UR_PUNCH_BLOCK];
  int i, on = 0;
  for (i = 0; i < 2; i++) {
    const int held = p->press[UR_PUNCH_LOW_PASS + i] || row[i].now[CUTOFF] != open[i];
    if (held && row[i].dead) { memset(row[i].f, 0, sizeof row[i].f); row[i].dead = 0; }
    on |= held;
  }
  for (i = 0; i < n; i++) { wet[0][i] = (short)(left[i] * 2); wet[1][i] = (short)(right[i] * 2); }
  ur_voice_render(&p->filter, wet[0], wet[1], wet[0], wet[1], n);
  for (i = 0; i < n; i++) { wet[0][i] /= 2; wet[1][i] /= 2; }
  blend(p, FILTER, on, left, right, wet[0], wet[1], n);
  for (i = 0; i < 2; i++) /* the last one goes on until it is no longer heard */
    if (!p->press[UR_PUNCH_LOW_PASS + i] && row[i].now[CUTOFF] == open[i] && (on || !p->mix[FILTER])) row[i].dead = 1;
}

/* From the middle to the left, to the right and back in two beats. The far side goes down, to nothing at full pressure. */
static void pan(ur_punch_stage *p, short *left, short *right, int n, ur_u32 step) {
  int c, i, x;
  p->mix[PAN] = toward(p->mix[PAN], p->press[UR_PUNCH_PAN] * ONE / 255, p->fade * n);
  if (!p->press[UR_PUNCH_PAN] && !p->mix[PAN]) p->sweep = 0;
  else p->sweep += (step >> 1) * (ur_u32)n;
  x = (int)(p->sweep >> 15);                                    /* 0 to 4 quarters of 32768 */
  x = x < ONE ? x : x < 3 * ONE ? 2 * ONE - x : x - 4 * ONE;
  x = (x * ((98304 - ((x * x) >> 15)) >> 1)) >> 15;             /* nearly a sine */
  x = (x * (p->mix[PAN] >> 1)) >> 14;
  for (c = 0; c < 2; c++) {
    short *out = c ? right : left;
    const int away = c ? x : -x, to = away > 0 ? ONE - away : ONE, bend = (to - p->side[c]) / n;
    int gain = p->side[c];
    for (i = 0; i < n; i++) { gain += bend; out[i] = (short)((out[i] * gain) >> 15); }
    p->side[c] = to;
  }
}

/* The octave shift starts and ends here only. First down, the next time up, and so on: the box's rule is not known. */
static void bar_line(ur_punch_stage *p) {
  if (!p->press[UR_PUNCH_OCTAVE_SHIFT]) p->octave = 0;
  else if (!p->octave) p->octave = p->way = -p->way;
}

int ur_punch_render(ur_punch_stage *p, short *left, short *right, int frames, unsigned long long phase, unsigned long long bar,
  unsigned long long pace) {
  const ur_u32 step = (ur_u32)(pace >> 8) | 1;
  int i;
  if (!p->runs) {
    ur_record_write(&p->tape, left, right, frames);
    p->fresh = 1;
    return 0;
  }
  if (p->fresh) p->was = (ur_u32)(phase >> 8);
  else if (phase + (1ull << 38) < p->phase) bar_line(p); /* it fell between two calls */
  p->phase = phase;
  p->fresh = 0;
  while (frames > 0) {
    const ur_u32 beat = (ur_u32)(p->phase >> 8);
    const int n = slice(p, beat, step, frames < UR_PUNCH_BLOCK ? frames : UR_PUNCH_BLOCK), bend = slow_down(p, n);
    const int speed = p->speed - bend * n;
    if (p->keep && p->tape.at + (ur_u32)n - p->from > UR_PUNCH_FRAMES) p->tape.filled = 0; /* full: the slice stays */
    else ur_record_write(&p->tape, left, right, n);
    if (p->looping || p->slowing || p->mix[READ]) {
      short wet[2][UR_PUNCH_BLOCK], old[2][UR_PUNCH_BLOCK];
      ur_record_play(&p->tape, &p->head, speed, bend, wet[0], wet[1], n);
      if (p->cross) {
        ur_record_play(&p->tape, &p->old, speed, bend, old[0], old[1], n);
        for (i = 0; i < n && p->cross; i++, p->cross--) {
          wet[0][i] = (short)(wet[0][i] + (old[0][i] - wet[0][i]) * p->cross / CROSS);
          wet[1][i] = (short)(wet[1][i] + (old[1][i] - wet[1][i]) * p->cross / CROSS);
        }
      }
      blend(p, READ, p->looping || p->slowing, left, right, wet[0], wet[1], n);
    }
    if (p->press[UR_PUNCH_OCTAVE_DOWN] || p->octave || p->mix[PITCH]) pitch(p, left, right, n);
    if (p->press[UR_PUNCH_BIT_CRUSH] || p->mix[BITS]) bits(p, left, right, n);
    if (p->press[UR_PUNCH_LOW_PASS] || p->press[UR_PUNCH_HIGH_PASS] || p->mix[FILTER]) filters(p, left, right, n);
    if (p->press[UR_PUNCH_PAN] || p->mix[PAN] || p->side[0] != ONE || p->side[1] != ONE) pan(p, left, right, n, step);
    p->was = beat;
    p->phase += pace * (unsigned)n;
    if (p->phase >= bar) { p->phase -= bar; bar_line(p); }
    left += n; right += n; frames -= n;
  }
  p->runs = p->looping || p->slowing || p->octave || p->side[0] != ONE || p->side[1] != ONE;
  for (i = 0; i < 5; i++) p->runs |= p->mix[i];
  for (i = 0; i < UR_PUNCHES_BUILT; i++) if (i != UR_PUNCH_MAIN_EFFECT) p->runs |= p->press[i];
  return 1;
}

int ur_punch_main(ur_punch_stage *p, short *left, short *right, short *send_left, short *send_right, int n, int fed, int level, int effect) {
  const int goal = effect ? p->press[UR_PUNCH_MAIN_EFFECT] * ONE / 255 : 0, up = level > 0 ? 65536 / level : 0;
  int i, c, gain = p->main;
  if (!goal && !gain) return fed;
  for (i = 0; i < n; i++) {
    gain = toward(gain, goal, p->fade);
    for (c = 0; c < 2; c++) {
      short *dry = (c ? right : left) + i, *send = (c ? send_right : send_left) + i;
      const int moved = (*dry * gain) >> 15;
      *send = (short)limit((fed ? *send : 0) + ((moved * up) >> 8), -FULL - 1, FULL);
      *dry = (short)(*dry - moved);
    }
  }
  p->main = gain;
  return 1;
}
