/* ur_voice.h - the voice section of Up Rough Ting: up to 16 effects in series behind a microphone or any other sound.
 * Portable C for the browser and the 68060: no floating point, no allocation; the sound path multiplies 32 bits at most.
 * Values are those of a pack times UR_ONE; the parameter numbers of an effect are those of ur_voice_effects[] (the same
 * order as ur_effects[] in ur_pack.c). Sound inside is 32 bits with 1.0 = 2^24, held to +/-8.0 between two effects. */
#ifndef UR_VOICE_H
#define UR_VOICE_H

#include "ur_pack.h"

#define UR_VOICE_ROWS 16
#define UR_VOICE_BLOCK 32                 /* controls move once in so many samples */
#define UR_E_EQUALIZER UR_EFFECTS         /* not in the packs' own list */
#define UR_VOICE_EFFECTS (UR_EFFECTS + 1)

/* Bytes that always do for `rows` rows. A delay needs the most; less memory is fine for a chain without one. */
#define UR_VOICE_MEMORY(rate, rows) ((rows) * (((rate) / 10 * 11 + 32) * 4))

typedef struct { const char *key; int low, high, start; } ur_voice_param;
typedef struct { const char *name; ur_voice_param params[UR_VALUES]; } ur_voice_effect;
extern const ur_voice_effect ur_voice_effects[UR_VOICE_EFFECTS];
extern const ur_preset ur_voice_presets[UR_PRESETS]; /* our own start presets */

typedef struct { int m, s; } ur_coef;                       /* m / 32768 / 2^s, m from 16384 to 32768 */
typedef struct { int cutoff, q, left, at[2], step[2], grow, most; ur_coef now[3], to[3]; } ur_tuning; /* g, g + k, 1 / (1 + g(g + k)) */
typedef struct { int low, band, r1, r2; } ur_filter;
typedef struct { int v, goal, step; } ur_ramp;               /* a gain x 2^23 */
typedef struct { int *at0, *end, *at; } ur_line;

typedef struct {
  int effect, bus, fresh, dead;                              /* dead: no memory was left for it, the sound passes */
  int base[UR_VALUES], now[UR_VALUES];
  ur_tuning low, high, tone;
  ur_filter f[4];
  ur_ramp ramp[6];
  short *mem;
  int at, length;                                            /* place in mem */
  int glide;                                                 /* delay: samples x 4096 */
  int whole;                                                 /* delay: 1 = the first repeat is as loud as the sound, not times echo */
  ur_u32 phase;
  int block;                                                 /* drive: the still part of the signal */
  struct { int on, pos, step; } grain[3];
  /* reverb */
  int count, alike, spring[25], damp[4], back[4], clear[4];
  ur_line diffuse[4], line[4];
  short up[2][24];                                           /* a ring kept twice in a row */
  int newest, ahead[8][2];                                   /* place in up; what comes out before its next one */
  int open;                                                  /* delay: how far the low pass is left out, to UR_VOICE_BLOCK */
} ur_voice_row;

typedef struct { const short *pcm; int frames, channels, rate, mode, loop, duck; } ur_voice_slot;

typedef struct {
  int rate, bytes, used;
  ur_u8 *memory;
  int rows;
  ur_voice_row row[UR_VOICE_ROWS];
  ur_target target[3];                                       /* handle, shake, LFO */
  int handle, shake, shake_goal;
  int shape, speed, start;
  ur_u32 phase, seed, turn;
  int held;                                                  /* value of the random shape */
  ur_voice_slot slot[UR_SLOTS];
  int trigger, playing, slot_now, pos, part, last[2], gone[2];
  ur_ramp gain;
  int out[2], rest[2], lead;                                 /* covers the jump when the chain changes */
  int cutoffs[130], tank_cutoffs[130];                       /* at rate, and at rate / down */
  short sine[1025];
  int down;                                                  /* the reverb runs at rate / down */
  short taps[12 * 8], split[12 * 8];                         /* its low pass, and the same by place between two of its samples */
} ur_voice;

enum { UR_VOICE_HANDLE, UR_VOICE_SHAKE, UR_VOICE_LFO };

/* `memory` stays the caller's and is aligned to 4 bytes. rate: 8000 to 96000. */
void ur_voice_init(ur_voice *v, void *memory, int bytes, int rate);
/* Loads a chain; 0 = memory was too small for at least one row, which then lets the sound pass. */
int ur_voice_preset(ur_voice *v, const ur_preset *p);
/* The same for a chain of up to 16 rows made by hand; all values start at the start values of the effect. */
int ur_voice_chain(ur_voice *v, int rows, const int *effects, const int *buses);
void ur_voice_set(ur_voice *v, int row, int param, int value);
int ur_voice_get(const ur_voice *v, int row, int param);
/* Where handle, shake or LFO go, and with what depth. */
void ur_voice_target(ur_voice *v, int which, int row, int param, int depth, int lfo);
void ur_voice_lfo(ur_voice *v, int shape, int speed, int phase); /* speed in Hz and phase in cycles, times UR_ONE */
void ur_voice_handle(ur_voice *v, int position);             /* 0 to UR_ONE */
void ur_voice_shake(ur_voice *v, int position);              /* 0 to UR_ONE; rises twice as fast as it falls */
/* pcm stays the caller's while it is set. duck: how much of the voice goes away while it plays, 0 to UR_ONE. */
void ur_voice_sample(ur_voice *v, int slot, const short *pcm, int frames, int channels, int rate, int mode, int loop, int duck);
void ur_voice_trigger(ur_voice *v, int slot, int on);
/* left and right may be the same buffer, or null for silence. */
void ur_voice_render(ur_voice *v, const short *left, const short *right, short *out_left, short *out_right, int frames);

#endif
