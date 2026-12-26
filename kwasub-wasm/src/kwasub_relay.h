/* SPDX-License-Identifier: GPL-3.0-only */
/* The words the silent screen module (KWasubUI) hands to the sound module (KWasub) for what the panel does. Both run
 * the whole firmware, so the sequencer, the drums, the ARP and FX LIVE only need the state the main loop writes for
 * the audio, and the main loop's events. A word is either ksub_dsp.c's own queue word (event | a << 8 | b << 16) or,
 * with bit 31 set, 16 bits of that state: RL_DATA | half << 16 | bits. Both modules include this after ksub.c, so the
 * event numbers and the blocks' layout cannot drift apart. The parameters are not here: the store carries them. */
#ifndef KWASUB_RELAY_H
#define KWASUB_RELAY_H

#define RL_DATA 0x80000000u
#define RL_CLOSE 0x40u                           /* the panel closes: its state goes with it */

static uint32_t rl_bpm10;                        /* the panel's tempo x 10: the sound follows the song's own at rest */

typedef struct { volatile void *p; uint32_t n; } rl_blk_t;
#define RL_B(x) {&(x), sizeof(x)}
static const rl_blk_t RL_BLK[] = {
    RL_B(perf), RL_B(sqx), RL_B(sqy), RL_B(dk), RL_B(pl),               /* patterns, chain, drums, locks, ARP, macros, EQ */
    RL_B(rl_bpm10), RL_B(sq_rec), RL_B(ks_click), RL_B(mc_val),
    RL_B(lfx_flt), RL_B(lfx_fres), RL_B(lfx_pump), RL_B(lfx_prate), RL_B(lfx_stut), RL_B(lfx_tape), RL_B(lfx_frz),
    RL_B(lfx_rev), RL_B(lfx_dive),                                      /* FX LIVE */
    RL_B(l3cfg), RL_B(ks_straight), RL_B(ks_norm), RL_B(ks_deep), RL_B(ks_sync),   /* the settings the audio reads */
};
#define RL_NBLK (sizeof RL_BLK / sizeof RL_BLK[0])
#define RL_MAX (sizeof perf + sizeof sqx + sizeof sqy + sizeof dk + sizeof pl + 256u)   /* bytes, the small ones in the 256 */
_Static_assert(RL_MAX / 2u <= 0x7FFFu, "a half's number has fifteen bits");

/* every block after the other, each on an even place, to or from b; returns the bytes used */
static uint32_t rl_copy(uint8_t *b, int out)
{
    uint32_t i, at = 0;
    for (i = 0; i < RL_NBLK; i++) {
        if (out) memcpy(b + at, (const void *)RL_BLK[i].p, RL_BLK[i].n);
        else memcpy((void *)RL_BLK[i].p, b + at, RL_BLK[i].n);
        at += (RL_BLK[i].n + 1u) & ~1u;
    }
    return at;
}

#endif
