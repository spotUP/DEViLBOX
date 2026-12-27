/* ur_fx.h - the main effect of the kit behind the sends of the groups. Delay, Reverb, Filter and the colour of Distortion are the
 * effects of the voice section (ur_voice.c), so there is one of each; Chorus, Compressor, Phaser and the drive are here. */
#ifndef UR_FX_H
#define UR_FX_H

#include "ur_core.h"
#include "ur_voice.h"

#define UR_FX_MEMORY(rate) UR_VOICE_MEMORY(rate, 1)

typedef struct {
  ur_voice host;
  int kind;              /* UR_FX_* */
  int quiet, end;        /* samples without a sound, and how many of them end the tail */
  /* Distortion, Chorus, Compressor and Phaser */
  int fresh;             /* 1 = the controls do not glide there */
  int goal[4];
  ur_ramp ramp[4];       /* the controls on their way, and one that moves with the sound */
  ur_u32 phase, turn;    /* of the slow sine, and its step in a sample */
  int side[2], at;       /* the still part, the loudness or the last sound of the stages; place in the chorus line */
  int stage[2][4];
  ur_ramp corner[2];
} ur_fx;

/* `memory` holds UR_FX_MEMORY(rate) bytes, aligned to 4, and stays the caller's. */
void ur_fx_init(ur_fx *f, void *memory, int rate);
/* Takes over the master controls, all of UR_MASTER_COUNT. */
void ur_fx_set(ur_fx *f, const int *master);
/* left and right, 14 bit, become the sound of the effect alone, up to twice full scale. `fed` = 0: nothing comes in, they are
 * only written. Gives 0, and leaves them alone, when nothing comes in and the tail has ended. */
int ur_fx_render(ur_fx *f, short *left, short *right, int frames, int fed);

#endif
