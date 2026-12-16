/* SPDX-License-Identifier: MPL-2.0 */
/* DEViLBOX: the FM-1 open-firmware engines render at EN_SR (44.1 kHz) into 24-bit int32 frames; this resamples them
 * to the AudioContext rate with 4-point Hermite interpolation. One header for every FM-1 shim (AMB-1 first; DUB-1 and
 * Chordism still carry their own copy of the same loop, see thoughts/spot/todos.md).
 *
 * shortcut: Hermite without a lowpass, so a context rate under 44.1 kHz aliases; add a decimating filter if one is
 * ever used (browsers run 44.1 / 48 kHz). */
#ifndef FM1_RESAMPLE_H
#define FM1_RESAMPLE_H
#include <stdint.h>
#include <string.h>

#define FM1_RS_BLK 128
#define FM1_RS_FULL_SCALE 8388608.0f            /* en_render's int32 at gain_q12 4096 */

typedef struct {
    float step, frac;
    float wl[4], wr[4];
    float bl[FM1_RS_BLK], br[FM1_RS_BLK];
    int bpos, blen;
} fm1_rs_t;

/* refill: render FM1_RS_BLK engine frames into rs->bl / rs->br and set rs->blen */
typedef void (*fm1_rs_refill_fn)(fm1_rs_t *rs);

static void fm1_rs_init(fm1_rs_t *rs, float engine_sr, float sample_rate)
{
    memset(rs, 0, sizeof(*rs));
    rs->step = engine_sr / (sample_rate > 8000.0f ? sample_rate : 48000.0f);
}

/* the int32 stereo frames en_render wrote, as the next block */
static void fm1_rs_load(fm1_rs_t *rs, const int32_t *lr, int n)
{
    int i;
    for (i = 0; i < n; i++) {
        rs->bl[i] = (float)lr[2 * i] * (1.0f / FM1_RS_FULL_SCALE);
        rs->br[i] = (float)lr[2 * i + 1] * (1.0f / FM1_RS_FULL_SCALE);
    }
    rs->bpos = 0;
    rs->blen = n;
}

static float fm1_rs_hermite(const float *y, float t)
{
    float c1 = 0.5f * (y[2] - y[0]);
    float c2 = y[0] - 2.5f * y[1] + 2.0f * y[2] - 0.5f * y[3];
    float c3 = 0.5f * (y[3] - y[0]) + 1.5f * (y[1] - y[2]);
    return ((c3 * t + c2) * t + c1) * t + y[1];
}

static void fm1_rs_process(fm1_rs_t *rs, fm1_rs_refill_fn refill, float *outL, float *outR, int n)
{
    int i;
    for (i = 0; i < n; i++) {
        while (rs->frac >= 1.0f) {
            if (rs->bpos >= rs->blen) refill(rs);
            rs->wl[0] = rs->wl[1]; rs->wl[1] = rs->wl[2]; rs->wl[2] = rs->wl[3]; rs->wl[3] = rs->bl[rs->bpos];
            rs->wr[0] = rs->wr[1]; rs->wr[1] = rs->wr[2]; rs->wr[2] = rs->wr[3]; rs->wr[3] = rs->br[rs->bpos];
            rs->bpos++;
            rs->frac -= 1.0f;
        }
        outL[i] = fm1_rs_hermite(rs->wl, rs->frac);
        outR[i] = fm1_rs_hermite(rs->wr, rs->frac);
        rs->frac += rs->step;
    }
}
#endif
