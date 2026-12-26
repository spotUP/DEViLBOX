/* SPDX-License-Identifier: GPL-3.0-only */
/* The words the silent screen module (fm1dub-ui-wasm) hands to the sound module for the panel's commands. A word is
 * amb.c's own queue word (command << 24 | a << 16 | b); the ones below carry what the queue itself does not. Both
 * modules include this after amb.c, so the command numbers and the random states cannot drift apart. */
#ifndef FM1DUB_RELAY_H
#define FM1DUB_RELAY_H

enum {
    RL_PING = 0x40,                              /* a = step of the packed ping loops, b = its byte (pings_pend) */
    RL_RNG,                                      /* a = 2 * state + half, b = 16 bits of it, low half first */
    RL_BASE                                      /* the state before PLAY is all here: take it */
};

/* what the music's choices are drawn from: the random states, and the slow movement whose timers draw from the same
 * numbers. The same at PLAY, the two engines make the same choices */
static void *const RL_STATE[] = {&rng, &lfo_dr[0].rng, &lfo_dr[1].rng, &gl_rng[0], &gl_rng[1],
                                 &mx_rng, &mo_rng, &ph_rng, &head_rng, &cl_rng,
                                 &arc, &arc_tgt, &arc_tau, &arc_left};
#define RL_NONE ((int)(sizeof(RL_STATE) / sizeof(RL_STATE[0])))
#define RL_NSTATE (RL_NONE + NMOD * 4)
_Static_assert(sizeof(mod[0]) == 16 && RL_NSTATE <= 128, "a state is four bytes, its number seven bits");

static void *rl_state(int i) { return i < RL_NONE ? RL_STATE[i] : (char *)mod + 4 * (i - RL_NONE); }
static uint32_t rl_get(int i) { uint32_t v; __builtin_memcpy(&v, rl_state(i), 4); return v; }
static void rl_put(int i, uint32_t v) { __builtin_memcpy(rl_state(i), &v, 4); }

#endif
