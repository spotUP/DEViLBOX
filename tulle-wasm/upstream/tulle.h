/* SPDX-License-Identifier: MPL-2.0 */
/* Vendored verbatim from charlesvestal/fm1-loom app/dsp/synth.c (see SOURCE.txt): tulle, lines 1328-1765, then
 * the card-stream half tl_card / tl_card_rd, lines 2823-2901 (compiled only with FM1B_SD, as upstream). Include
 * after braids_shim.h and sample.h; TL_POOL and TL_VOICE_MAX are synth.h lines 90-97. */
#ifndef TULLE_H
#define TULLE_H
/* EG_TULLE (2026-11-23): grains of a sample of the bank. Its Engine page the playhead: E1 the sample, E2 position (where
 * in it), E3 spray (each grain's position jittered, and its start in time: regular at 0, random at the top), E4 scan
 * (the position moving on its own: 0 frozen); its Sub page (TP_X1..X4) the grains: size (a grain's length, 10 .. 500
 * ms), density (grains a second, 2 .. 60), pitch (each grain detuned at random, up to an octave), width (the grains
 * across the stereo field). At most CN_SLOTS of its voices (cane's slots: a cap), their grains from one pool of
 * TL_POOL, each with its own decode window */
#define TL_POOL (8 * CN_SLOTS)                      /* eight a note: its slot's own (TL_POOL / CN_SLOTS) */
#define TL_VOICE_MAX 8                               /* a note's grains at most (its voice on one core: the FM-1's budget) */
/* tulle: grains of a sample (synth.h EG_TULLE). At most CN_SLOTS of its voices (cane's slot logic: cn_find, cn_reserve:
 * a cap only); their grains come from one pool of TL_POOL (tl_mem), a slot's range each note's. A grain
 * reads the sample from its start position at the note's pitch (the sample engine's rate, detuned at random by pitch),
 * a block at a time (smp_play, its own decode window: dsp/sample.h smp_cache_t), under a sine-squared window (as
 * (4p(1-p))^2), panned at random by width; a note's grains at most TL_VOICE_MAX (its voice runs on one core). A new
 * grain after an interval (density): regular at spray 0, random (exponential, a cloud: Poisson) at its top, between
 * them a mix; its position the knob's plus the scan's offset plus spray's jitter, kept so the grain ends inside the
 * sample. Their level kept steady by their windows' summed power (tl_run). o[0] samples to the next grain, o[1] the
 * scan's offset (0..1), o[2] 1: a new note (its grains let go at the next run), o[3] its grain clock's rate (+-6 %). ex[0] the rate (the sample engine's), ex[1] the sample's
 * length, ex[2] position, ex[3] a grain's length (output samples), ex[4] the interval, ex[5] spray, ex[6] the sample,
 * ex[7] the scan a sample, ex[8] pitch, ex[9] width, ex[10..13] the Sub page's (voice_chunk), ex[14] the gain, ex[15]
 * the overlap (grains sounding at once, about: its cost) */
#if FM1B_SD
/* tulle on a card sample not kept whole (tl_card): its stream's window: the frames ready [lo, hi), its length win */
typedef struct { uint32_t lo, hi, win, back; uint8_t scat; } tl_cw_t;   /* (scat: grains from anywhere, asked for) */
static int tl_card(voice_t *v, const smp_t *sm, tl_cw_t *cw);
static void tl_card_rd(voice_t *v, uint32_t a);
extern cs_stream_t smp_cs[NCS];
void cs_bounce(uint8_t *b, uint32_t n);          /* (base cards card.c: the pump's read buffer, ours while on the drive) */
int cs_bounce_held(const uint8_t *b);
#else
typedef struct { uint32_t lo, hi, win, back; uint8_t scat; } tl_cw_t;
#endif
#define TL_REL 256                        /* (scat) a release's length at most where a grain's frames run short */
typedef struct {
    smp_cache_t c;
    int32_t pos;                      /* where it reads (a whole sample) */
    float fr, inc;                    /* the fraction, the step */
    float ph, dph;                    /* its window's phase (0..1), the step */
    float gl, gr;                     /* its pan */
    uint8_t on, own;                  /* sounding; its voice (vi) */
    uint8_t dl;                       /* where in the block it starts (a grain begun mid-block) */
    int8_t dir;                       /* forward 1, backwards -1 (reverse) */
    float att;                        /* its window's peak (0.5: the sine-squared; shape moves it toward the start) */
#if FM1B_SD
    uint16_t rl, rn;                  /* (scat) its release: samples left of rn, begun where its frames ran short */
#endif
} tl_grain_t;
#if FM1B_SD
#define TL_RN(g) ((g)->rn)
#define TL_RL(g) ((g)->rl)
#else
#define TL_RN(g) 0u                   /* (no card: no releases, and no RAM for them) */
#define TL_RL(g) 0u
#endif
/* a grain's window at phase ph, its peak at att: (4u(1-u))^2 of u, the phase stretched so u = 0.5 at att */
static inline float tl_win(float ph, float att)
{
    float u = ph < att ? 0.5f * ph / att : 0.5f + 0.5f * (ph - att) / (1.0f - att), w = 4.0f * u * (1.0f - u);
    return w * w;
}
#ifdef PLAT_HOST
static tl_grain_t tl_mem[TL_POOL];
#else
static tl_grain_t tl_mem[TL_POOL] __attribute__((section(".pool")));   /* the pool (zeroed at start, as .bss) */
#endif
static const voice_t *tl_voices;                 /* the synth's voices (a grain whose voice no longer plays tulle is free) */
static void tl_prep(voice_t *v)
{
    cfg_t *c = &v->c;
    int idx = (int)fm_clampf(fm_floorf(c->ek[0] + 0.5f), 0.0f, (float)(smp_slots() - 1));
    const smp_t *sm = smp_get(idx);
    float size, dens, ov;
    c->stereo = 1;
    c->ex[6] = (float)idx;
    if (!sm) {
        c->ex[0] = 0.0f;
        return;
    }
    c->ex[0] = fm_minf(c->freq / (440.0f * fm_exp2f(((float)sm->root - 69.0f) * (1.0f / 12.0f))) *
                       ((float)sm->rate / SY_SR), 8.0f);
    c->ex[1] = (float)sm->n;
    c->ex[2] = fm_minf(c->e[1], 0.99f);
    size = 0.01f * fm_exp2f(c->ex[10] * (5.643856f / 127.0f));   /* 10 ms .. 500 ms (its Sub page) */
    dens = 2.0f * fm_exp2f(c->ex[11] * (4.906891f / 127.0f));    /* 2 .. 60 a second */
    size = fm_minf(size, (float)TL_VOICE_MAX / dens);   /* (at most as long as keeps density's grains coming with a
                                                  * note's TL_VOICE_MAX at once: long grains at a high density were fewer
                                                  * a second, the cap's, 2026-12-08) */
    c->ex[3] = size * SY_SR;
    c->ex[4] = SY_SR / dens;
    c->ex[5] = c->e[2];                                          /* spray (its Engine page) */
    c->ex[7] = c->e[3] * c->e[3] * 0.5f * INV_SR;                /* scan: up to half the sample a second */
    c->ex[8] = c->ex[12] * c->ex[12] * (12.0f / (127.0f * 127.0f));           /* semitones, at most an octave */
    c->ex[9] = c->ex[13] * (1.0f / 127.0f);
    ov = fm_clampf(size * dens, 1.0f, (float)TL_VOICE_MAX);
    c->ex[14] = fm_rsqrtf(ov);
    c->ex[15] = ov;
}
static inline int tl_free(const tl_grain_t *g)   /* a grain no voice plays (its voice gone to another sound) */
{
    const voice_t *o;
    if (!g->on)
        return 1;
    o = tl_voices ? &tl_voices[g->own % NVOICE] : 0;
    return o && (o->engine != EG_TULLE || o->amp.stage == ENV_OFF);
}
#if FM1B_SD
/* (scat) another note's grain reads stream i (a voice's): its cache kept meanwhile (cs_rings) */
static int tl_reading(int i)
{
    for (int k = 0; k < TL_POOL; k++)
        if (tl_mem[k].on && tl_mem[k].c.st == (uint8_t)(i + 1) && tl_mem[k].own != (uint8_t)i && !tl_free(&tl_mem[k]))
            return 1;
    return 0;
}
#endif
/* the grains a voice may take: its slot's range of the pool, only. The two cores render voices at once, so no voice
 * reaches into another's range (a note borrowing an empty slot's range raced a note starting in it on the other core:
 * both took one grain, its decode window written by both: the FM-1 crashed in the decoder, 2026-11-23) */
static unsigned tl_ranges(const voice_t *v)
{
    return 1u << v->tws;
}
#if FM1B_SD
/* (scat) the tulle streams of file fs (every note's on it: their places shared) */
static int tl_scat_ok(const cs_stream_t *st, const cs_src_t *fs)
{
    return st->src == fs && fs && fs->fmt == CS_DD4 && st->scat && st->ring && CS_TILES_OK(st->cap);
}
/* (scat) the stream (its index) whose cache holds [at, at + span): the voice's own first, then another note's on the
 * same file; -1 none */
static int tl_scat_find(int own, const cs_src_t *fs, uint32_t at, uint32_t span)
{
    if (tl_scat_ok(&smp_cs[own], fs) && cs_scat_has(&smp_cs[own], at, span))
        return own;
    for (int j = 0; j < NVOICE; j++)
        if (j != own && tl_scat_ok(&smp_cs[j], fs) && cs_scat_has(&smp_cs[j], at, span))
            return j;
    return -1;
}
/* (scat) a place already in some note's cache that holds span frames, anywhere in a run of tiles there (not on a
 * tile's start: a grid), or -1; *si its stream */
static float tl_cached(int own, const cs_src_t *fs, float span, uint32_t *rng, int *si)
{
    int8_t on[NVOICE];
    int non = 0;
    for (int j = 0; j < NVOICE; j++)             /* (the notes on the file: its own and the others) */
        if (tl_scat_ok(&smp_cs[j], fs))
            on[non++] = (int8_t)j;
    for (int k = 0; k < 16 && non; k++) {     /* (the cache in short runs while grains stream: more tries) */
        const int j = k & 1 ? on[xs(rng) % (uint32_t)non] : own;   /* (its own every other try) */
        cs_stream_t *st = &smp_cs[j];
        if (!tl_scat_ok(st, fs))
            continue;
        const uint8_t *const rg = (const uint8_t *)st->ring;   /* (once each: the other core may change them) */
        const uint32_t cp = st->cap, wq = st->wq;
        if (!rg || !CS_TILES_OK(cp))
            continue;
        const cs_tiles_t *t = (const cs_tiles_t *)(const void *)(rg + cp * 512u);
        const uint32_t ns = wq < cp ? wq : cp;
        if (!ns)
            continue;
        const uint32_t r = xs(rng) % ns;
        if (!t->n[r])
            continue;
        const uint32_t run = cs_scat_run(st, t->L0[r], 1, 1u << 20), sp = (uint32_t)span;
        if (run < sp)
            continue;
        *si = j;
        return (float)(t->L0[r] + (run > sp ? xs(rng) % (run - sp + 1u) : 0u));
    }
    return -1.0f;
}
#endif
static __attribute__((noinline)) tl_grain_t *tl_spawn(voice_t *v, unsigned ranges, int mine, const tl_cw_t *cw)
{
    const cfg_t *c = &v->c;
    tl_grain_t *g = 0;
    float span, at, p, len = c->ex[3];
#if FM1B_SD
    int sfrom = -1;                              /* (scat: the stream its place is in) */
#endif
    if (mine >= TL_VOICE_MAX)                    /* (a note's grains at most: its core's budget) */
        return 0;
    for (int k = 0; k < TL_POOL && !g; k++)
        if (ranges >> (k / (TL_POOL / CN_SLOTS)) & 1u && tl_free(&tl_mem[k]))
            g = &tl_mem[k];
    if (!g)
        return 0;
    g->inc = c->ex[0] * (c->ex[8] > 0.0f ? fm_exp2f(frand(&v->rng) * c->ex[8] * (1.0f / 12.0f)) : 1.0f);
    span = c->ex[3] * g->inc + 2.0f;             /* the sample it reads */
    if (cw)                                      /* (and a window more: its reader may fetch the next) */
        span += 2.0f * SMP_WIN;
    g->dir = (int8_t)(c->ex[17] > 0.0f && (float)(xs(&v->rng) >> 8) * (1.0f / 16777216.0f) < c->ex[17] ? -1 : 1);
    if (cw && !cw->scat && span > 0.75f * (float)cw->win) {   /* (a card sample: no longer than 3/4 of the window;
                                                  * scattered, it streams as it plays: any length) */
        span = 0.75f * (float)cw->win;
        len = (span - 2.0f - 2.0f * SMP_WIN) / g->inc;
    }
    if (cw && !cw->scat && (float)(cw->hi - cw->lo) < span)
        return 0;                                /* (not a grain's frames there yet: the window starting) */
    at = c->ex[2] + v->o[1] + c->ex[5] * 0.5f * frand(&v->rng);
    at -= fm_floorf(at);
    at *= c->ex[1];
    if (at + span > c->ex[1] - 1.0f)
        at = fm_maxf(c->ex[1] - 1.0f - span, 0.0f);
    if (cw && !cw->scat)                         /* (inside the frames ready: spray reaches no further) */
        at = fm_clampf(at, (float)cw->lo, fm_maxf((float)cw->hi - span, (float)cw->lo));
#if FM1B_SD
    if (cw && cw->scat) {                        /* (its place asked of the card first: the grain when it is in) */
        static float pend[NVOICE];
        static uint8_t tries[NVOICE], has_pend[NVOICE];
        const int vi = v->vi % NVOICE;
        cs_stream_t *st = &smp_cs[vi];
        const cs_src_t *fs = st->src;
        /* (only its first frames needed to start: the rest streams in as it plays, tl_run's list) */
        const float lead = fm_minf(span, 2.0f * (float)fs->fps + 2.0f * SMP_WIN + 2.0f);
        const float back = g->dir < 0 ? span - lead : 0.0f;   /* (backwards: its first frames are its stretch's end) */
        int f;
        if (has_pend[vi]) {
            at = pend[vi];
            if (at + span > c->ex[1] - 1.0f)
                at = fm_maxf(c->ex[1] - 1.0f - span, 0.0f);
        }
        if ((f = tl_scat_find(vi, fs, (uint32_t)(at + back), (uint32_t)lead)) >= 0)
            has_pend[vi] = 0;
        else {
            if (!has_pend[vi]) {
                pend[vi] = at;
                has_pend[vi] = 1;
                tries[vi] = 0;
            } else if (++tries[vi] > 64u)        /* (never came: another place) */
                has_pend[vi] = 0;
            if (has_pend[vi] && !st->sw_n) {
                st->sw_at = (uint32_t)(at + back);
                st->sw_n = (uint32_t)lead;
            }
            const float x = tl_cached(vi, fs, lead, &v->rng, &f);   /* (meanwhile a grain from a place already in:
                                                  * the density kept, not one grain a fetch, 2026-12-08) */
            if (x < back || x - back + span > c->ex[1] - 1.0f)   /* (none; or its stretch would begin before the
                                                  * sample's start or end past its end: cut there, a click) */
                return 0;
            at = x - back;
        }
        sfrom = f;
    }
#endif
    smp_cache_reset(&g->c);
#if FM1B_SD
    if (cw)
        g->c.st = (uint8_t)((sfrom >= 0 ? sfrom : v->vi % NVOICE) + 1);   /* (its windows from the voice's stream,
                                                  * or another note's on the file holding its place: smp_fill) */
#endif
    g->att = 0.5f - 0.47f * c->ex[16];          /* shape: the peak from the middle to 3 % in (a pluck) */
    if (g->dir < 0)                              /* (backwards: from the stretch's end) */
        at += span - 2.0f;
    g->pos = (int32_t)at;
    g->fr = 0.0f;
    g->ph = 0.0f;
    g->dph = 1.0f / fm_maxf(len, 16.0f);
    p = frand(&v->rng) * c->ex[9];
    g->gl = (1.0f - p) * 0.7071f;                /* (the level: tl_run's, by the grains' windows) */
    g->gr = (1.0f + p) * 0.7071f;
    g->own = v->vi;
    g->dl = 0;
#if FM1B_SD
    g->rl = g->rn = 0;
#endif
    g->on = 1;
    return g;
}
#if FM1B_SD
static __attribute__((noinline)) void tl_scat_mark(const voice_t *v)
{
    cs_stream_t *st = &smp_cs[v->vi % NVOICE];
    const cs_src_t *const ssrc = st->src;    /* (each read once: the other core may stop it meanwhile) */
    void *const sring = st->ring;
    const uint32_t ns = st->cap;
    if (ssrc && ssrc->fmt == CS_DD4 && st->scat && sring && CS_TILES_OK(ns)) {   /* (tiles only on a packed file's ring) */
        cs_tiles_t *t = (cs_tiles_t *)(void *)((uint8_t *)sring + ns * 512u);
        const uint16_t mk = t->clk;   /* (once: the pump may move it meanwhile, on the other core) */
        uint32_t nrq = 0;
        for (int q = 0; q < TL_POOL; q++) {  /* (every grain reading this stream: any note's) */
            const tl_grain_t *g = &tl_mem[q];
            if (!g->on || g->c.st != (uint8_t)(v->vi % NVOICE + 1u))
                continue;
            const float fps = (float)ssrc->fps;
            const float left = (1.0f - g->ph) / fm_maxf(g->dph, 1e-6f) * g->inc + (float)SMP_WIN,
                        ah = fm_minf(left, (4.0f + fm_floorf(g->inc)) * fps);   /* (what it reads next: kept,
                                              * and asked for; tiles further on may go, and come again) */
            const float lo = g->dir < 0 ? (float)g->pos - ah : (float)g->pos - (float)SMP_WIN,
                        hi = g->dir < 0 ? (float)g->pos + (float)SMP_WIN : (float)g->pos + ah;
            const uint32_t a = lo > 0.0f ? (uint32_t)lo : 0u, b = (uint32_t)hi;
            for (uint32_t r = 0; r < ns; r++)
                if (t->n[r] && t->L0[r] < b && t->L0[r] + t->n[r] > a)
                    t->use[r] = mk;
            if (nrq < 8u && b > a && !cs_scat_has(st, a, b - a)) {
                const uint32_t s0 = a / ssrc->fps, s1 = (b - 1u) / ssrc->fps;
                t->rq_sec[nrq] = s0;
                t->rq_n[nrq] = (uint8_t)(s1 - s0 + 1u > 255u ? 255u : s1 - s0 + 1u);
                nrq++;
            }
        }
        t->nrq = (uint8_t)nrq;               /* (the grains' next sectors: the pump reads these first) */
        if (st->sw_n)
            for (uint32_t r = 0; r < ns; r++)
                if (t->n[r] && t->L0[r] < st->sw_at + st->sw_n && t->L0[r] + t->n[r] > st->sw_at)
                    t->use[r] = mk;
        for (uint32_t r = 0; r < ns; r++)    /* (long unread: kept within reach of the 16-bit clock) */
            if ((int16_t)(uint16_t)(mk - t->use[r]) > 8000)
                t->use[r] = (uint16_t)(mk - 8000u);
        t->mk = mk;                          /* (the pass done: tiles not marked now may be replaced) */
    }
}
#endif
static __attribute__((noinline)) void tl_run(voice_t *v, float *xl, float *xr, int m)
{
    const cfg_t *c = &v->c;
    const smp_t *sm = c->ex[0] > 0.0f ? smp_get((int)c->ex[6]) : 0;
    const int32_t end = (int32_t)c->ex[1] - 1;
    const uint8_t me = v->vi;
    float tmp[SY_CHUNK], ivl, pw = 0.0f;         /* (one buffer on the stack: the second core's is small) */
    int i, k, mine = 0, avail;
    unsigned ranges;
    for (i = 0; i < m; i++)
        xl[i] = xr[i] = 0.0f;
    if (!sm || v->tws >= CN_SLOTS)
        return;
    tl_cw_t cwin, *cw = 0;
#if FM1B_SD
    if (tl_card(v, sm, &cwin))
        cw = &cwin;
#else
    (void)cwin;
#endif
    ranges = tl_ranges(v);
    avail = TL_POOL / CN_SLOTS < TL_VOICE_MAX ? TL_POOL / CN_SLOTS : TL_VOICE_MAX;   /* the grains it may have */
    /* the interval: density's, or, when density and size ask for more grains at once than it may have, a grain's
     * length over them: the grains spread evenly (asked more, they bunched: each new one waited for an old one to end, so
     * they began together, a pulse at a few Hz) */
    ivl = fm_maxf(c->ex[4], c->ex[3] / (float)avail);
    for (k = 0; k < TL_POOL; k++)
        if (tl_mem[k].own == me && tl_mem[k].on) {
            if (v->o[2] != 0.0f)                 /* a new note: its old grains let go */
                tl_mem[k].on = 0;
            else
                mine++;
        }
    if (v->o[2] != 0.0f) {                       /* (and its grain clock from a point of its own, running a little
                                                  * faster or slower: a chord's notes never start their grains together,
                                                  * which pulsed at the grain rate) */
        v->o[0] = (0.5f + 0.5f * frand(&v->rng)) * ivl * 0.5f;
        v->o[3] = 1.0f + 0.06f * frand(&v->rng);
        v->o[2] = 0.0f;
    }
    while (v->o[0] < (float)m) {                 /* this block's new grains, each from its sample in the block: the
                                                  * next after an interval, regular or random by spray (exponential) */
        float u = (float)((xs(&v->rng) >> 8) + 1u) * (1.0f / 16777216.0f);
        tl_grain_t *g = tl_spawn(v, ranges, mine, cw);
        if (!g) {                                /* none free: again in a moment, not a whole interval on (a skipped
                                                  * grain at a steady rate is a pulse) */
            v->o[0] += 32.0f;
            continue;
        }
        g->dl = (uint8_t)(v->o[0] > 0.0f ? (int)v->o[0] : 0);
        mine++;
        v->o[0] += ivl * v->o[3] * ((1.0f - c->ex[5]) + c->ex[5] * -0.6931472f * fm_log2f(u));
    }
    v->o[0] -= (float)m;
    for (k = 0; k < TL_POOL; k++) {              /* each grain: its block read at once (the sample engine's reader),
                                                  * then its window (sin^2 as (4p(1-p))^2) and its pan */
        tl_grain_t *g = &tl_mem[k];
        int s, n;
        if (!g->on || g->own != me)
            continue;
        s = g->dl < m ? g->dl : m;
        g->dl = 0;
        int nb = m - s;                          /* (the samples it plays this block) */
#if FM1B_SD
        if (cw && cw->scat && !g->rn) {          /* (scat: its frames short of this block and 6 ms more: a release
                                                  * over what is there, not a cut, 2026-12-08 clicks) */
            cs_stream_t *gs = &smp_cs[(g->c.st ? g->c.st - 1u : v->vi) % NVOICE];
            const uint32_t want = (uint32_t)((float)(m - s + TL_REL) * g->inc) + 2u * SMP_WIN + 2u;
            const uint32_t run = g->pos < 0 || !tl_scat_ok(gs, smp_cs[v->vi % NVOICE].src) ? 0u   /* (its note's stream gone) */
                                 : cs_scat_run(gs, (uint32_t)g->pos, g->dir, want);
            if (run < want) {
                const float can = (float)(run > 2u * SMP_WIN + 2u ? run - 2u * SMP_WIN - 2u : 0u) / fm_maxf(g->inc, 1e-3f);
                const int r = can > 60000.0f ? 60000 : (int)can;
                if (r < 1) {                     /* (nothing there: no read) */
                    g->on = 0;
                    continue;
                }
                g->rl = g->rn = (uint16_t)r;
            }
        }
#endif
        if (TL_RN(g) && nb > (int)TL_RL(g))
            nb = (int)TL_RL(g);
        {   /* its window's power over the block (the level below), at the block's middle; a release's gain in it */
            float ph = g->ph + g->dph * (float)nb * 0.5f, w = ph < 1.0f ? tl_win(ph, g->att) : 0.0f;
            if (TL_RN(g))
                w *= ((float)TL_RL(g) - 0.5f * (float)nb) / (float)TL_RN(g);
            pw += w * w * (float)nb / (float)m;
        }
        n = smp_play(&g->c, sm, &g->pos, &g->fr, g->inc, g->dir, 0, end, tmp + s, nb);
        {
            const float rinv = TL_RN(g) ? 1.0f / (float)TL_RN(g) : 0.0f;
            float rg = TL_RN(g) ? (float)TL_RL(g) * rinv : 1.0f;
            for (i = s; i < s + n; i++) {
                float w = tl_win(g->ph, g->att) * rg, x;
                x = tmp[i] * w;
                xl[i] += x * g->gl;
                xr[i] += x * g->gr;
                rg -= rinv;
                g->ph += g->dph;
                if (g->ph >= 1.0f) {
                    g->on = 0;
                    break;
                }
            }
        }
#if FM1B_SD
        if (g->rn) {
            g->rl = (uint16_t)(g->rl > (uint32_t)n ? g->rl - (uint32_t)n : 0u);
            if (!g->rl)
                g->on = 0;
        }
#endif
        if (n < nb)                              /* (the sample's end) */
            g->on = 0;
    }
    if (pw > 1.0f) {                             /* the level: steady however the windows overlap (their power over
                                                  * the block summed: a cloud at one grain's level); a grain alone as it is */
        float n = fm_rsqrtf(pw);
        for (i = 0; i < m; i++) {
            xl[i] *= n;
            xr[i] *= n;
        }
    }
#if FM1B_SD
    if (cw && !cw->scat)
        tl_card_rd(v, cw->back);
    if (cw && cw->scat)                          /* (the tiles its grains will still read, and the place asked for) */
        tl_scat_mark(v);
#endif
    v->o[1] += c->ex[7] * (float)m;              /* the scan */
    v->o[1] -= fm_floorf(v->o[1]);
}
#if FM1B_SD
/* (tulle) tl_cw_t: the window of the card sample sm for voice v's grains, its stream started again where the grains'
 * place (position plus scan) left it. 1, or 0: not streamed (sm in flash, or kept whole) */
static int tl_card(voice_t *v, const smp_t *sm, tl_cw_t *cw)
{
    const int i = v->vi % NVOICE;
    cs_stream_t *st = &smp_cs[i];
    if (!SMP_CARD(sm) || ((const cs_ent_t *)(const void *)sm->adp2)->head_n >= sm->n) {
        if (st->src)
            cs_stop(st);
        return 0;
    }
    const cs_ent_t *e = (const cs_ent_t *)(const void *)sm->adp2;
    const cs_src_t *s = &e->src;
    const int mine = st->src == s && st->le == CS_NO_LOOP && st->rdv;
    const uint32_t cap = mine && st->ring ? st->cap : cs_cap_of(s, CS_RING_TL * EFX_INS_N * 2u);
    const uint32_t win = s->fmt == CS_DD4 ? (cap > 1u ? (cap - 1u) * s->fps : 0u) : cap;
    cw->scat = 0;
    if (s->fmt == CS_DD4) {                      /* a packed file: the ring a cache of the places the grains ask for,
                                                  * anywhere in it (spray across the whole file; a grain starts once
                                                  * its frames are in, tl_grain: 2026-12-08) */
        if (!mine || !st->scat) {
            cs_start_at(i, sm, e, 0u);
            st->rdv = 1;
            st->scat = 1;
            for (int k = 0; k < TL_POOL; k++)
                if (tl_mem[k].own == v->vi)
                    tl_mem[k].on = 0;
        }
        st->fps = (float)CS_SR;
        cw->lo = 0;
        cw->hi = s->frames;
        cw->win = st->cap > 1u ? (st->cap - 1u) * s->fps : (CS_TILES - 1u) * s->fps;
        cw->back = 0;
        cw->scat = 1;
        return 1;
    }
    float p = v->c.ex[2] + v->o[1];
    p -= fm_floorf(p);
    const uint32_t C = (uint32_t)(p * (float)s->frames);   /* the grains' place */
    const uint32_t a = (C > win / 4u ? C - win / 4u : 0u) & ~31u;
    if (!mine || C < st->rd || C >= st->rd + win) {   /* (a new note's stream, or the place jumped: again from there) */
        cs_start_at(i, sm, e, a);
        st->rdv = 1;
        for (int k = 0; k < TL_POOL; k++)        /* (its grains of the old place let go: their frames are gone) */
            if (tl_mem[k].own == v->vi)
                tl_mem[k].on = 0;
    }
    st->fps = fm_maxf(v->c.ex[7] * (float)s->frames * CS_SR, 0.05f * CS_SR);   /* (the scan's pace: the pump's urgency) */
    uint32_t hi = st->hi;
    const uint32_t he = st->h0 + st->head_n;
    if (st->rd >= st->h0 && st->rd < he && he > hi)
        hi = he;                                 /* (the kept start's frames are there too) */
    cw->lo = st->rd;
    cw->hi = hi > st->rd ? hi : st->rd;
    cw->win = win;
    cw->back = a;
    return 1;
}
/* (tulle, after its grains) the stream's rd: the earliest frame a grain of v's still reads, or a (the window's back),
 * never back */
static void tl_card_rd(voice_t *v, uint32_t a)
{
    cs_stream_t *st = &smp_cs[v->vi % NVOICE];
    uint32_t r = a;
    for (int k = 0; k < TL_POOL; k++) {
        const tl_grain_t *g = &tl_mem[k];
        if (!g->on || g->own != v->vi)
            continue;
        float lo = (float)g->pos;
        if (g->dir < 0)                          /* (backwards: down to where it ends) */
            lo -= (1.0f - g->ph) / g->dph * g->inc + 2.0f;
        const uint32_t l = lo > 0.0f ? (uint32_t)lo : 0u;
        if (l < r)
            r = l;
    }
    r = r > SMP_WIN ? (r - SMP_WIN) & ~(uint32_t)(SMP_WIN - 1) : 0u;
    if (st->rdv && r > st->rd)
        st->rd = r;
}
#endif
#endif
