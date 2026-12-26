/* SPDX-License-Identifier: GPL-3.0-only
 * The screen module's engine: upstream's amb.c, unchanged, plus a reader of its command queue. The screen is silent;
 * the page hands the words read here to the sound module (fm1dub_command in ../fm1dub-wasm/src/fm1dub_shim.c), so
 * PLAY and every other panel command is heard. PLAY goes out with the engine's state from just before it (the knobs,
 * the scale, the ping loops, the random states), so the sound starts from what the screen starts from. */
#include "../../fm1dub-wasm/upstream/amb.c"
#include "../../fm1dub-wasm/src/fm1dub_relay.h"

#define BASE_MAX (P_NPARAMS + 1 + EN_PINGS_N + 2 + EN_NSIR * EN_NSK + EN_NMAC + 5 + 2 * RL_NSTATE + 1)

static uint32_t base[BASE_MAX], out[2 * (BASE_MAX + QN)];
static int base_n;
static uint32_t seen;                            /* the queue's words up to here are read */

static uint32_t word(uint32_t c, int a, int b) { return c << 24 | ((uint32_t)a & 0xFFu) << 16 | ((uint32_t)b & 0xFFFFu); }

static void capture(void)
{
    uint8_t loops[EN_PINGS_N];
    int i, n = 0;
    for (i = 0; i < P_NPARAMS; i++) base[n++] = word(C_SET, i, par[i]);
    base[n++] = word(C_POOL, 0, (int)pool);
    en_pings_get(loops);
    for (i = 0; i < EN_PINGS_N; i++) base[n++] = word(RL_PING, i, loops[i]);
    base[n++] = word(C_PINGS, 1, 0);
    base[n++] = word(C_PINGS, pings_have, 0);    /* (taken; whether a Regrow brings them back is the piece's) */
    for (i = 0; i < EN_NSIR * EN_NSK; i++) base[n++] = word(C_SIRSET, i, sv_set[i / EN_NSK][i % EN_NSK]);
    for (i = 0; i < EN_NMAC; i++) base[n++] = word(C_MACRO, i, mac[i] + 50);
    base[n++] = word(C_MUTE, (int)mutes, 0);
    base[n++] = word(C_PERF, 0, (int)perf);
    base[n++] = word(C_FX, 0, (int)fxm);
    base[n++] = word(C_FREEZE, en_frozen, 0);
    base[n++] = word(C_LOCK, lock, 0);
    for (i = 0; i < RL_NSTATE; i++) {
        base[n++] = word(RL_RNG, 2 * i, (int)(rl_get(i) & 0xFFFFu));
        base[n++] = word(RL_RNG, 2 * i + 1, (int)(rl_get(i) >> 16));
    }
    base[n++] = word(RL_BASE, 0, 0);
    base_n = n;
}

/* before the screen's time moves on: while it rests, the state a PLAY in this step will start from */
void ui_engine_before_tick(void) { if (!en_playing) capture(); }

/* everything read: what the boot posted is not the player's */
void ui_engine_skip(void) { seen = q_w; }

uint32_t *ui_engine_words(void) { return out; }

/* the commands posted since the last call. While the engine rests its knob, scale and loop words stay here: the knobs
 * reach the sound by the instrument store, and PLAY brings the rest */
int ui_engine_read(void)
{
    static uint8_t playing;                      /* as the words read so far leave it */
    int n = 0, i;
    if (q_w - seen > QN) {                       /* the ring went round unread: start again from the state now */
        seen = q_w;
        playing = en_playing;
        if (!playing) return 0;
        capture();
        for (i = 0; i < base_n; i++) out[n++] = base[i];
        return n;
    }
    if (seen == q_w) { playing = en_playing; return 0; }   /* (a song's own end stops it without a word) */
    for (; seen != q_w; seen++) {
        const uint32_t w = q[seen % QN], c = w >> 24;
        const int a = (int)(w >> 16 & 0xFFu);
        if (n + base_n + EN_PINGS_N + 2 > (int)(sizeof(out) / sizeof(out[0]))) break;   /* (the rest next time) */
        if (c == C_PLAY && a && !playing) {
            for (i = 0; i < base_n; i++) out[n++] = base[i];
            playing = 1;
        } else if (c == C_PLAY && !a) {
            playing = 0;
        } else if (!playing && (c == C_SET || c == C_POOL || c == C_PINGS || c == C_REGROW)) {
            continue;
        } else if (c == C_PINGS && a) {
            for (i = 0; i < EN_PINGS_N; i++) out[n++] = word(RL_PING, i, pings_pend[i]);
        }
        out[n++] = w;
    }
    return n;
}
