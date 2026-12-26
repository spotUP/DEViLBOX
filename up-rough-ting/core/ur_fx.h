/* ur_fx.h - the main effect of the kit: Delay or Reverb behind the sends of the groups. The sound work is that of the voice
 * section (ur_voice.c), so there is one delay and one reverb. */
#ifndef UR_FX_H
#define UR_FX_H

#include "ur_core.h"
#include "ur_voice.h"

#define UR_FX_MEMORY(rate) UR_VOICE_MEMORY(rate, 1)

typedef struct {
  ur_voice host;
  int kind;              /* UR_FX_*; an effect that is not built is UR_FX_OFF */
  int quiet, end;        /* samples without a sound, and how many of them end the tail */
} ur_fx;

/* `memory` holds UR_FX_MEMORY(rate) bytes, aligned to 4, and stays the caller's. */
void ur_fx_init(ur_fx *f, void *memory, int rate);
/* Takes over the master controls, all of UR_MASTER_COUNT. */
void ur_fx_set(ur_fx *f, const int *master);
/* left and right, 14 bit, become the sound of the effect alone, up to twice full scale. `fed` = 0: nothing comes in, they are
 * only written. Gives 0, and leaves them alone, when nothing comes in and the tail has ended. */
int ur_fx_render(ur_fx *f, short *left, short *right, int frames, int fed);

#endif
