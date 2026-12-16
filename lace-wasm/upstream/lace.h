/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
 * distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/ (also lace-wasm/upstream/LICENSE).
 *
 * lace, LOOM-8's modal resonator, Copyright (c) 2026 Charles Vestal (github.com/charlesvestal/fm1-loom, app/dsp/synth.c
 * EG_LACE and its defines from app/dsp/synth.h, commit 800b5ee7). Verbatim; the definitions it reads from synth.h
 * (voice_t, cfg_t, SUB, SY_SR, fm_*) come from braids-wasm/src/braids_shim.h. Static code on voice_t, included by
 * lace-wasm/src/lace_synth.c only. */
#ifndef LACE_H
#define LACE_H
#define NLACE 9
#define LC_MODES 12
enum { LX_MALLET, LX_NOISE, LX_BOW, NLX };

/* lace: a modal resonator (synth.h EG_LACE). LC_MODES two-pole resonators (y = a1 y1 - a2 y2 + g x: a mode's impulse
 * response its level times sin((n + 1) w) r^n, its input scaled by sin w), each a mode of the material at its ratio
 * (stretched), its level by bright (a tilt on the ratio) and position (a comb: |sin(pi k pos)|), its decay by damp and
 * the material (the higher modes sooner), the levels' power normalised. The exciters: mallet (a raised-cosine pulse,
 * shorter by hardness and velocity), noise (white noise through a one-pole, brighter by hardness: the modes' inputs
 * scaled by 2 sqrt(1 - r), so a long-ringing mode does not swell above the rest), bow (STK's bow table on the bow's
 * speed less the modes' velocity, their summed output's step: hardness its pressure; the force's DC taken out: a bell's
 * hum took it). The even modes left, the odd right, by spread. At most CN_SLOTS of its voices, the resonators' state
 * and coefficients in their slot (lc_mem), made again only when what makes them moved (key). o[0] samples since the
 * strike, o[1] the noise's low-pass, o[2] the last output, o[3] the one before, o[4] the bow force's mean. ex[0] the
 * mallet's length (samples), ex[1] the noise's coefficient, ex[2] the bow's slope, ex[3] the exciter, ex[4] spread,
 * ex[5] the modes running, ex[6] the bow's feedback scale, ex[10..13] the Exciter page (voice_chunk) */
static const float LC_LRATIO[NLACE][LC_MODES] = {   /* the modes' ratios to the note, as log2 */
    {0.0000f, 1.4626f, 2.4340f, 3.1591f, 3.7377f, 4.2203f, 4.6328f, 4.9941f, 5.3151f, 5.6029f, 5.8654f, 6.1064f},   /* bar (free beam) */
    {0.0000f, 1.9964f, 3.3147f, 4.1375f, 4.7655f, 5.2403f, 5.6294f, 5.9565f, 6.2403f, 6.4919f, 6.7142f, 6.9189f},   /* marimba (tuned) */
    {-2.0000f, -1.0000f, -0.7370f, -0.4150f, 0.0000f, 0.3334f, 0.4114f, 0.5850f, 1.0566f, 1.4436f, 1.7655f, 2.0391f},   /* church (its hum two octaves
                                                                                                    * down) */
    {0.0000f, 1.2141f, 2.0875f, 2.7290f, 3.2296f, 3.6554f, 4.0090f, 4.3219f, 4.5969f, 4.8480f, 5.0747f, 5.2854f},   /* glass */
    {0.0000f, 0.6690f, 1.0976f, 1.2016f, 1.4060f, 1.5460f, 1.6599f, 1.8074f, 1.8480f, 2.0215f, 2.0531f, 2.2079f},   /* plate */
    {0.0000f, 1.0000f, 1.5850f, 2.0000f, 2.3219f, 2.5850f, 2.8074f, 3.0000f, 3.1699f, 3.3219f, 3.4594f, 3.5850f},   /* string */
    {0.0000f, 1.3618f, 2.0738f, 2.5509f, 2.8718f, 3.1538f, 3.4060f, 3.6088f, 3.7970f, 3.9635f, 4.1127f, 4.2479f},   /* wood */
    {0.0000f, 0.2141f, 0.5059f, 0.6135f, 0.8156f, 1.0144f, 1.1110f, 1.3045f, 1.4222f, 1.5558f, 1.7268f, 1.8197f},   /* gong */
    {0.0000f, 0.0043f, 1.4647f, 1.4699f, 2.3785f, 2.3827f, 3.0531f, 3.0566f, 3.5969f, 3.6005f, 4.0531f, 4.0575f}};   /* bowl (a singing bowl: its modes in pairs
                                                                                                    * that beat) */
static const float LC_DEC[NLACE] = {1.0f, 0.35f, 2.0f, 1.5f, 1.2f, 1.0f, 0.12f, 2.5f, 2.2f};   /* how long it rings */
static const float LC_HF[NLACE] = {0.15f, 0.3f, 0.25f, 0.1f, 0.4f, 0.3f, 0.6f, 0.3f, 0.08f};     /* its highs sooner */
static const float LC_GAIN[NLX] = {0.8f, 0.6f, 0.36f};
typedef struct {
    float y1[LC_MODES], y2[LC_MODES], a1[LC_MODES], a2[LC_MODES], g[LC_MODES];
    float key[8];                     /* what the coefficients were made from (a cleared slot: 0, never a note's) */
} lc_slot_t;
#ifdef PLAT_HOST
static lc_slot_t lc_mem[CN_SLOTS];
#else
static lc_slot_t lc_mem[CN_SLOTS] __attribute__((section(".pool")));   /* the pool (zeroed at start, as .bss) */
#endif
static inline int lc_mat(float k) { int m = (int)(k + 0.5f); return m < 0 ? 0 : m >= NLACE ? NLACE - 1 : m; }
/* mode k's ratio (stretched) and level (bright's tilt, position's comb), before the power's normalising */
static inline float lc_mode(int m, int k, float stretch, float bright, float pos, float *lvl)   /* (log2 of the ratio) */
{
    float lr = LC_LRATIO[m][k] * (1.0f + 0.15f * stretch), p = 2.5f * (1.0f - bright) - 0.3f;
    *lvl = fm_minf(fm_exp2f(-p * lr), 2.0f) *
           (0.15f + 0.85f * fm_fabsf(fm_sin_turns(0.5f * (float)(k + 1) * (0.03f + 0.47f * pos))));
    return lr;
}
static void lc_init(voice_t *v)
{
    int i;
    float *z = v->tws < CN_SLOTS ? (float *)&lc_mem[v->tws] : 0;
    for (i = 0; z && i < (int)(sizeof(lc_slot_t) / sizeof(float)); i++)
        z[i] = 0.0f;
    for (i = 0; i < 6; i++)
        v->o[i] = 0.0f;
}
static void lc_prep(voice_t *v)
{
    cfg_t *c = &v->c;
    lc_slot_t *sl = v->tws < CN_SLOTS ? &lc_mem[v->tws] : 0;
    int m = lc_mat(c->ek[0]), ex = (int)c->ex[10] % NLX, k, top = 0;
    float f = fm_clampf(c->freq, 16.0f, 12000.0f), hard = c->ex[13] * (1.0f / 127.0f), damp = c->e[2], t0, hfd, nrm = 0.0f;
    float stretch = (c->ex[11] - 64.0f) * (1.0f / 64.0f);
    c->stereo = 1;
    c->ex[0] = SY_SR * (0.0002f + 0.012f * (1.0f - hard) * (1.0f - hard) * (1.4f - 0.8f * v->vel));
    c->ex[1] = 0.05f + 0.9f * hard * hard;
    c->ex[2] = 5.0f - 4.0f * hard;
    c->ex[3] = (float)ex;
    c->ex[4] = 1.0f - c->ex[12] * (1.0f / 127.0f);
    c->ex[6] = 3.0f / (FM_TWO_PI * f * fm_exp2f(LC_LRATIO[m][0]) * INV_SR);
    if (!sl)
        return;
    if (sl->key[0] == f && sl->key[1] == (float)(m + 1) && sl->key[2] == c->e[1] && sl->key[3] == damp &&
        sl->key[4] == c->e[3] && sl->key[5] == stretch && sl->key[6] == (float)ex)
        return;
    sl->key[0] = f;
    sl->key[1] = (float)(m + 1);
    sl->key[2] = c->e[1];
    sl->key[3] = damp;
    sl->key[4] = c->e[3];
    sl->key[5] = stretch;
    sl->key[6] = (float)ex;
    t0 = 10.0f * fm_exp2f(-damp * 7.97f) * LC_DEC[m];   /* the lowest mode's ring: 10 s .. 40 ms */
    hfd = LC_HF[m] * (0.25f + 3.0f * damp);
    for (k = 0; k < LC_MODES; k++) {
        float lvl, r = fm_exp2f(lc_mode(m, k, stretch, c->e[1], c->e[3], &lvl)), fk = f * r, w, rr, t;
        if (fk > 0.45f * SY_SR) {                /* past the band: silent */
            sl->a1[k] = sl->a2[k] = sl->g[k] = 0.0f;
            sl->y1[k] = sl->y2[k] = 0.0f;
            continue;
        }
        w = fk * INV_SR;
        t = fm_maxf(t0 / (1.0f + hfd * (r - 1.0f)), 0.004f);
        rr = fm_expf(-6.9f * INV_SR / t);
        sl->a1[k] = 2.0f * rr * fm_cosf(FM_TWO_PI * w);
        sl->a2[k] = rr * rr;
        sl->g[k] = lvl * fm_sin_turns(w) * (ex == LX_NOISE ? 2.0f * fm_sqrtf(1.0f - rr) : 1.0f);
        nrm += lvl * lvl;
        top = k + 1;
    }
    nrm = nrm > 0.0f ? fm_rsqrtf(nrm) : 0.0f;
    for (k = 0; k < top; k++)
        sl->g[k] *= nrm;
    sl->key[7] = (float)top;
}
/* lace's modes over m samples into their side's accumulator, two samples a turn (the states trade places instead of
 * moving): one mode (lc_one), or two of one side (lc_two: the accumulator read and written once for both, the first's
 * sample added before the second's, as one at a time would). in: the exciter's x[] added */
SY_INLINE void lc_one(lc_slot_t *sl, int k, const float *x, float *acc, int m, const int in)
{
    float y1 = sl->y1[k], y2 = sl->y2[k];
    const float a1 = sl->a1[k], a2 = sl->a2[k], gk = sl->g[k];
    int j;
    for (j = m >> 1; j > 0; j--, acc += 2, x += 2) {
        const float ya = in ? a1 * y1 - a2 * y2 + gk * x[0] : a1 * y1 - a2 * y2;
        const float yb = in ? a1 * ya - a2 * y1 + gk * x[1] : a1 * ya - a2 * y1;
        acc[0] += ya;
        acc[1] += yb;
        y2 = ya;
        y1 = yb;
    }
    if (m & 1) {
        const float y = in ? a1 * y1 - a2 * y2 + gk * x[0] : a1 * y1 - a2 * y2;
        y2 = y1;
        y1 = y;
        acc[0] += y;
    }
    sl->y1[k] = fm_flush(y1);
    sl->y2[k] = fm_flush(y2);
}
SY_INLINE void lc_two(lc_slot_t *sl, int ka, int kb, const float *x, float *acc, int m, const int in)
{
    float y1 = sl->y1[ka], y2 = sl->y2[ka], z1 = sl->y1[kb], z2 = sl->y2[kb];
    const float a1 = sl->a1[ka], a2 = sl->a2[ka], ga = sl->g[ka], b1 = sl->a1[kb], b2 = sl->a2[kb], gb = sl->g[kb];
    int j;
    for (j = m >> 1; j > 0; j--, acc += 2, x += 2) {
        const float ya = in ? a1 * y1 - a2 * y2 + ga * x[0] : a1 * y1 - a2 * y2;
        const float yb = in ? a1 * ya - a2 * y1 + ga * x[1] : a1 * ya - a2 * y1;
        const float za = in ? b1 * z1 - b2 * z2 + gb * x[0] : b1 * z1 - b2 * z2;
        const float zb = in ? b1 * za - b2 * z1 + gb * x[1] : b1 * za - b2 * z1;
        acc[0] = acc[0] + ya + za;
        acc[1] = acc[1] + yb + zb;
        y2 = ya;
        y1 = yb;
        z2 = za;
        z1 = zb;
    }
    if (m & 1) {
        const float y = in ? a1 * y1 - a2 * y2 + ga * x[0] : a1 * y1 - a2 * y2;
        const float z = in ? b1 * z1 - b2 * z2 + gb * x[0] : b1 * z1 - b2 * z2;
        y2 = y1;
        y1 = y;
        z2 = z1;
        z1 = z;
        acc[0] = acc[0] + y + z;
    }
    sl->y1[ka] = fm_flush(y1);
    sl->y2[ka] = fm_flush(y2);
    sl->y1[kb] = fm_flush(z1);
    sl->y2[kb] = fm_flush(z2);
}
static __attribute__((noinline)) void lc_run(voice_t *v, float *xl, float *xr, int m)
{
    const cfg_t *c = &v->c;
    lc_slot_t *sl = v->tws < CN_SLOTS ? &lc_mem[v->tws] : 0;
    int ex = (int)c->ex[3], nm = sl ? (int)sl->key[7] : 0, i, k;
    float x[SUB], ev[SUB], od[SUB], sp = c->ex[4], g = LC_GAIN[ex % NLX];
    for (i = 0; i < m; i++)
        ev[i] = od[i] = 0.0f;
    if (ex == LX_BOW && nm) {                    /* the bow: the force from the modes' velocity, a sample at a time */
        float last = v->o[2], prev = v->o[3], xm = v->o[4], kv = c->ex[6], sl_ = c->ex[2];
        for (i = 0; i < m; i++) {
            float d = 0.2f - (last - prev) * kv, b = fm_fabsf(d * sl_) + 0.75f, e = 0.0f, o = 0.0f, f;
            b *= b;
            f = d * fm_minf(1.0f / (b * b), 1.0f);
            xm += (f - xm) * (FM_TWO_PI * 10.0f * INV_SR);   /* (its DC out: 10 Hz) */
            f -= xm;
            for (k = 0; k < nm; k++) {
                float y = sl->a1[k] * sl->y1[k] - sl->a2[k] * sl->y2[k] + sl->g[k] * f;
                sl->y2[k] = sl->y1[k];
                sl->y1[k] = y;
                if (k & 1)
                    o += y;
                else
                    e += y;
            }
            prev = last;
            last = e + o;
            ev[i] = e;
            od[i] = o;
        }
        v->o[2] = fm_flush(last);
        v->o[3] = fm_flush(prev);
        v->o[4] = fm_flush(xm);
    } else if (nm) {
        int in = 1;
        if (ex == LX_MALLET) {                   /* a raised-cosine pulse of area 1 (2 sin^2 / L), then nothing */
            float n0 = v->o[0], len = c->ex[0], il = 1.0f / len;
            in = n0 < len;
            for (i = 0; i < m; i++) {            /* (the sine only while the pulse lasts: after it, nothing) */
                float n = n0 + (float)i, s;
                if (n < len) {
                    s = fm_sin_turns(0.5f * n * il);
                    x[i] = 2.0f * s * s * il;
                } else
                    x[i] = 0.0f;
            }
            v->o[0] = fm_minf(n0 + (float)m, 1e6f);
        } else {
            float lp = v->o[1], kn = c->ex[1];
            for (i = 0; i < m; i++) {
                lp += (frand(&v->rng) - lp) * kn;
                x[i] = lp;
            }
            v->o[1] = fm_flush(lp);
        }
        int on[2][LC_MODES], non[2] = {0, 0}, h;
        for (k = 0; k < nm; k++) {
            if (!in && fm_fabsf(sl->y1[k]) + fm_fabsf(sl->y2[k]) < 1e-6f) {   /* (rung out, nothing coming in: skipped) */
                sl->y1[k] = sl->y2[k] = 0.0f;
                continue;
            }
            on[k & 1][non[k & 1]++] = k;
        }
        if (!in && !non[0] && !non[1]) {         /* every mode rung out, nothing coming in: silent from here, the voice
                                                  * free (it lived on through the amp's release: 40 % of lace's voice
                                                  * time in the user's song, filter, amp and sends on silence) */
            v->amp.stage = ENV_OFF;
            v->amp.level = 0.0f;
        }
        for (h = 0; h < 2; h++) {                /* the even modes into ev, the odd into od, each in its order: two at a
                                                  * time (one pass over the accumulator), the last alone */
            float *acc = h ? od : ev;
            for (k = 0; k + 1 < non[h]; k += 2) {
                if (in)
                    lc_two(sl, on[h][k], on[h][k + 1], x, acc, m, 1);
                else
                    lc_two(sl, on[h][k], on[h][k + 1], x, acc, m, 0);
            }
            if (k < non[h]) {
                if (in)
                    lc_one(sl, on[h][k], x, acc, m, 1);
                else
                    lc_one(sl, on[h][k], x, acc, m, 0);
            }
        }
    }
    for (i = 0; i < m; i++) {
        xl[i] = (ev[i] + sp * od[i]) * g;
        xr[i] = (od[i] + sp * ev[i]) * g;
    }
}


#endif
