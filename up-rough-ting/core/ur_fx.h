/* ur_fx.h - the main effects of the kit behind the sends of the groups, any number of them at once and always in the same order.
 * Delay, Reverb, Filter and the colour of Distortion are the effects of the voice section (ur_voice.c), so there is one of
 * each; Chorus, Compressor, Phaser and the drive are here. */
#ifndef UR_FX_H
#define UR_FX_H

#include "ur_core.h"
#include "ur_voice.h"

/* The line of the delay, the lines of the reverb, the line of the chorus. */
#define UR_FX_MEMORY(rate) (UR_VOICE_MEMORY(rate, 1) + ((rate) / 4 + 128) * 4 + (rate) / 64 * 4)

/* What an effect keeps for itself. Delay needs none of it. */
typedef struct {
  int fresh;             /* 1 = the controls do not glide there */
  int knob[2], to[2];    /* where its two controls stand, and where they go */
  int turned;            /* 1 = the controls say something new */
  int goal[4];
  ur_ramp ramp[4];       /* the controls on their way, and one that moves with the sound */
  ur_u32 phase, turn;    /* of the slow sine, and its step in a sample */
  int side[2], at;       /* the still part, the lows, the loudness or the last sound of the stages; place in the chorus line */
  int stage[2][6];
  ur_ramp corner[2];
} ur_fx_part;

typedef struct {
  ur_voice host[4];      /* delay, reverb, colour of the distortion, filter */
  short *line;           /* of the chorus, left and then right */
  int on;                /* bit UR_FX_* - 1 for each effect that is on */
  int live;              /* 0 = all are off and faded out: the sound need not go through here */
  int tempo;             /* x 100 */
  int quiet, end;        /* samples without a sound, and how many of them end the tail */
  int mix[8];            /* by UR_FX_*: how far each is in, 0 to 16384; place 0 is the compressor of the output */
  ur_fx_part part[8];    /* by UR_FX_*, place 0 as in mix */
  int drive, level;      /* of the output: MASTER_DRIVE; the volume, 256 = 1, that is already in the sound */
} ur_fx;

/* `memory` holds UR_FX_MEMORY(rate) bytes, aligned to 4, and stays the caller's. */
void ur_fx_init(ur_fx *f, void *memory, int rate);
/* Takes over the master controls, all of UR_MASTER_COUNT. An effect comes and goes in 10 ms; the others do not notice.
 * After the last one goes off the sound must still come here until `live` is 0. */
void ur_fx_set(ur_fx *f, const int *master);
/* left and right, 14 bit, become the sound of the effects alone, up to twice full scale. `fed` = 0: nothing comes in, they are
 * only written. Gives 0, and leaves them alone, when nothing comes in and the tail has ended. */
int ur_fx_render(ur_fx *f, short *left, short *right, int frames, int fed);
/* The compressor of the output, on the whole sound, 14 bit, which it never leaves. With MASTER_DRIVE at 0 it gives 0 and
 * leaves the sound alone. */
int ur_fx_master(ur_fx *f, short *left, short *right, int frames);

#endif
