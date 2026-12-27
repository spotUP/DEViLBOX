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
  /* the overload rule, see tg_load */
  int turn[7], turns;           /* when each effect was switched on: the highest is the newest */
  int keep;                     /* 1 = the rule is off (Help) */
  int stopped;                  /* effects that are set but held off by the rule */
  int ever, stops;              /* for the host's numbers, which sets them to 0: effects it stopped, and how often */
  int last, window, again;      /* the effect that stopped or came back last; blocks left of measuring what a stop saved; failed returns */
  ur_u32 load8, before, after, calm, trial, cost[7]; /* in the host's unit of time; load8 is 8 times the smoothed time of a block */
} tg_play;

/* `file` is a kit of tools/up-rough-ting-amiga.py. 1 = ready, 0 = no such kit or not enough memory. */
int tg_init(tg_play *t, ur_u8 *ram, ur_u32 base, ur_u32 end, ur_call *call, void *host, const ur_u8 *file, ur_u32 length);
int tg_key(tg_play *t, int raw);       /* a raw key code of the Amiga, bit 7 = let go. 1 = the load is another now: measure anew */
void tg_block(tg_play *t, ur_u8 *out); /* four Paula channels of TG_BLOCK bytes, in the order of ur_render */
int tg_sounding(const tg_play *t);     /* voices of the 68k core that sound */

/* The overload rule (owner, 2026-12-27: the newest effect tail stops, not a block). The host calls it after each block it has timed:
 * `took` is the time of the work, `whole` the time a block sounds, in the same unit. Never called = no rule (the byte check).
 * Stops: when a block took longer than it sounds, or the smoothed load is over 15/16, the effect that was switched on last stops
 * (t->stopped); voices and older effects play on. Still too much 4 blocks later: the next newest.
 * Comes back: the one stopped last first, when the smoothed load plus what its stop saved (measured over those 4 blocks) has been
 * under 3/4 for 100 blocks (2 s) without a break; the cost counts as half a block at most. A return that is stopped again within that time counts the block that ran
 * over as its cost and doubles the wait, up to 64 s; a key that changes the load makes the wait 2 s again. So it cannot flutter. */
void tg_load(tg_play *t, ur_u32 took, ur_u32 whole);

#endif
