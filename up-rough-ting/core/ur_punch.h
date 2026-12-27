/* ur_punch.h - the ten punch effects on the whole output, held with a pad each, and the recording they repeat from.
 * Sound is 14 bit, left and right apart, as ur_kit.c gives it to ur_fx.c. ur_punch(ur, punch, pressure) is in ur_kit.c. */
#ifndef UR_PUNCH_H
#define UR_PUNCH_H

#include "ur_core.h"
#include "ur_voice.h"

/* The rest of the order in ur_core.h; pads 0 and ENTER stay empty (owner, 2026-12-26). */
enum { UR_PUNCH_LOW_PASS = 3, UR_PUNCH_HIGH_PASS, UR_PUNCH_MAIN_EFFECT, UR_PUNCH_BEAT_REPEAT, UR_PUNCH_TAPE, UR_PUNCH_PAN,
  UR_PUNCH_OCTAVE_SHIFT, UR_PUNCHES_BUILT };

/* ---- a recording of the last moments, for anything that repeats, slows down or echoes ---- */

/* `memory` holds `frames` pairs, left then right; frames is a power of two. Places count on for ever and wrap by themselves. */
typedef struct { short *memory; ur_u32 frames, at, filled; } ur_record; /* at: the next place; filled: how many before it are whole */
typedef struct { ur_u32 at; int part; } ur_head;                        /* a place to read, and 1/65536 of the way to the next */

#define UR_RECORD_MEMORY(frames) ((frames) * 4)
void ur_record_init(ur_record *r, void *memory, ur_u32 frames);
void ur_record_write(ur_record *r, const short *left, const short *right, int n);
/* n samples from the head on. speed: 65536 = as recorded, less is slower and lower, below 0 backwards; it changes by `bend` in
 * each sample. Write the block first: a head that starts at the place of its first sample then plays the sound as it is. */
void ur_record_play(const ur_record *r, ur_head *h, int speed, int bend, short *left, short *right, int n);

/* ---- the punch effects ---- */

#define UR_PUNCH_BLOCK 32
#define UR_PUNCH_FRAMES 65536 /* 2.3 s of the kit */
#define UR_PUNCH_GRAIN 1024   /* of the pitch, 36 ms */
#define UR_PUNCH_MEMORY (UR_RECORD_MEMORY(UR_PUNCH_FRAMES) + UR_RECORD_MEMORY(2 * UR_PUNCH_GRAIN))

typedef struct {
  int rate, fade;               /* fade: the way of a gain in one sample, 5 ms from 0 to 1 */
  int press[UR_PUNCHES_BUILT];
  int runs, fresh;              /* 0: only the recording goes on; the clock is not known yet */
  int mix[5];                   /* how much of repeat and tape, pitch, bits, filters and pan is heard, 32768 = all */
  unsigned long long phase;     /* in the bar */
  ur_u32 was;                   /* the place in the beat, one block ago */
  ur_record tape;               /* what came in */
  /* stutter, beat repeat, tape */
  int looping, keep, slowing;   /* keep: the recording from `from` on is still needed */
  int waits;                    /* the hit is in the slice that runs: caught at its end */
  ur_u32 from, part;            /* where the caught slice begins, and from there the part that is heard */
  ur_u32 caught, mask;          /* the lengths of both in the beat */
  ur_head head, old;
  int cross, speed;             /* cross: samples in which `old` is still heard */
  /* pitch fall, octave shift */
  ur_record line;
  ur_u32 lag;                   /* samples x 65536 */
  int fall, ratio, octave, way;
  int bits;
  ur_voice filter;
  ur_u32 sweep;
  int side[2];
  int main;
} ur_punch_stage;

/* `memory` holds UR_PUNCH_MEMORY bytes, aligned to 4, and stays the caller's. */
void ur_punch_init(ur_punch_stage *p, void *memory, int rate);
/* pressure 1 to 255; 0 lets go. Unknown punches do nothing. */
void ur_punch_set(ur_punch_stage *p, int punch, int pressure);
/* Main effect on everything. Between the mix and ur_fx_render: moves the held share of the sound into what goes to the effect.
 * `fed`: the send holds sound already, else it is only written. level: 0 to 256, the volume that is in the sound but not in the
 * send. effect 0: the kit has none, so the punch does nothing. Gives the new `fed`. */
int ur_punch_main(ur_punch_stage *p, short *left, short *right, short *send_left, short *send_right, int n, int fed, int level, int effect);
/* The other nine, in place. phase, bar and pace: the place in the bar, the length of the bar and the way in one sample, 2^40 = a
 * beat. Call it for every block, held or not: it records. Gives 0 when the sound was not touched. */
int ur_punch_render(ur_punch_stage *p, short *left, short *right, int frames, unsigned long long phase, unsigned long long bar,
  unsigned long long pace);

#endif
