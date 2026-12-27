/* tg_play.h - the engine test of Up Rough Ting without a machine: a kit file, a short song, test voices, one block at a time.
 * The Amiga program and the check of tools/up-rough-ting-amiga.py (the same C as wasm) both run this file. */
#ifndef TG_PLAY_H
#define TG_PLAY_H

#include "ur_kit.h"

#define TG_BLOCK 572
#define TG_CHANNELS 4
#define TG_TEST_VOICES 12

typedef struct {
  ur_kit kit;
  int effects;                  /* UR_MASTER_EFFECTS as set */
  int voices, sent;             /* test voices, and how many of them go to the effect */
  ur_u8 test[TG_TEST_VOICES];   /* the pad each one plays + 1, 0 = none */
  int song, row, wait;          /* 1 = plays; the row that comes; blocks until then */
} tg_play;

/* `file` is a kit of tools/up-rough-ting-amiga.py. 1 = ready, 0 = no such kit or not enough memory. */
int tg_init(tg_play *t, ur_u8 *ram, ur_u32 base, ur_u32 end, ur_call *call, void *host, const ur_u8 *file, ur_u32 length);
int tg_key(tg_play *t, int raw);       /* a raw key code of the Amiga, bit 7 = let go. 1 = the load is another now: measure anew */
void tg_block(tg_play *t, ur_u8 *out); /* four Paula channels of TG_BLOCK bytes, in the order of ur_render */
int tg_sounding(const tg_play *t);     /* voices of the 68k core that sound */

#endif
