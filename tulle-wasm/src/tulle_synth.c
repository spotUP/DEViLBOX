/* SPDX-License-Identifier: MPL-2.0 */
/* DEViLBOX wrapper around tulle.h (LOOM-8's grain engine, Charles Vestal, MPL-2.0). Same note shim and voice handling
 * as lace-wasm/src/lace_synth.c: CN_SLOTS voices, voice i owns tulle's pool range i (v->tws) and is grain owner i
 * (v->vi, tl_voices[i]), the engine at the AudioContext's rate. The grains read the upstream factory bank (sample.c,
 * samples.h: IMA ADPCM, decoded a window at a time by smp_fill / smp_play). The wrapper adds the amp envelope,
 * velocity and volume; a voice whose envelope has ended gets amp.stage ENV_OFF, which frees its grains (tl_free).
 * One instance per WASM module: tl_mem and the bank are static, so each worklet loads its own module. */
#include <stdlib.h>
#include <string.h>
#include "braids_shim.h"

float braids_sr = 48000.0f;

#include "sample.h"
#include "tulle.h"
#include "fx.h"
#include "efx.h"

enum {
    TP_SAMPLE,     /* 0..SMP_NFROWS-1: the factory bank's row */
    TP_POSITION,   /* 0..1 (its Engine page) */
    TP_SPRAY,
    TP_SCAN,
    TP_SIZE,       /* 0..1 (its Sub page, 0..127 upstream) */
    TP_DENSITY,
    TP_PITCH,
    TP_WIDTH,
    TP_SHAPE,      /* 0..1 (its Grain page) */
    TP_REVERSE,
    TP_ATTACK,     /* 0..1 */
    TP_DECAY,
    TP_SUSTAIN,
    TP_RELEASE,
    TP_VOLUME,
    TP_CUTOFF,     /* 0..1: upstream TP_CUT / 127, the voice's 24 dB low-pass (filter=("lp24", cut, res, 64, 64)) */
    TP_RESONANCE,  /* 0..1: TP_RES / 127 */
    TP_DELAY_SEND, /* 0..1: TP_SEND1 / 127, into FX I (the default project's delay) */
    TP_REVERB_SEND,/* 0..1: TP_SEND2 / 127, into FX II (the default project's lush S reverb) */
    TP_NUM
};
#define NV NVOICE

enum { EV_OFF, EV_ATTACK, EV_DECAY, EV_SUSTAIN, EV_RELEASE };

typedef struct {
    int note, held, stage, pos;
    float level;
    uint32_t age;
} tstate_t;

typedef struct {
    float p[TP_NUM];
    voice_t v[NV];                               /* one array: tl_voices indexes it by a grain's owner */
    tstate_t st[NV];
    uint32_t clock;
    float flt[NV][8];                            /* the voices' filter states, L f[0..3], R f[4..7] (synth.c v->f) */
    float fc[NV][6];                             /* their coefficients a1 a2 a3 b1 b2 b3 (synth.c v->a1..b3) */
} tulle_t;

/* Each factory sample's gain so the default patch (C4 held) plays it at sample 16's (bowl) RMS. Measured on the
 * native build of this wrapper (default patch, note 60, 0.5 s settle, 4 s measured, sends off), boost capped at
 * +36 dB (row 2, the quietest, needs +35.0 dB).
 * Upstream plays the rows as they are; this levels them so stepping the Sample knob keeps one loudness. */
static const float SAMPLE_GAIN[SMP_NFROWS] = {
    5.9700f, 34.0122f, 56.2964f, 40.8490f, 2.4023f, 2.4135f, 15.6880f, 1.6705f, 2.0920f,
    1.1070f, 4.9241f, 10.6313f, 4.0980f, 3.9227f, 3.3663f, 7.6109f, 1.0000f
};

/* the two sends, as the LOOM-8 default project sets them (app/project.c): FX I the delay at its defaults, high-pass
 * 40 (echoes from 130 Hz); FX II lush S (size 64, decay 64, tone 56, damp 48), high-pass 52 (from 230 Hz); low-pass
 * open, returns at unity (mix 100: tp_level_gain 1), wet only (app/engine.c fx_process into the return) */
static uint8_t fxmem[2][FXSLOT_BYTES] __attribute__((aligned(16)));
#define FXS(k) ((fxslot_t *)fxmem[k])
static int fx_nb[2];
#define FXN 128
static float snd[2][FXN];

static void fx_start(void)
{
    static const uint8_t RK[3] = {64, 64, 56}, RX[4] = {RV_LUSH_S, 48, 0, 0};
    fx_init(FXS(0));
    fx_init(FXS(1));
    fx_set(FXS(0), EF_DELAY, EFX[EF_DELAY].def, EFX[EF_DELAY].xdef);
    fx_set(FXS(1), EF_REVERB, RK, RX);
    fx_filter(FXS(0), 40, 127);
    fx_filter(FXS(1), 52, 127);
    fx_nb[0] = fx_need(FXS(0));
    fx_nb[1] = fx_need(FXS(1));
    if (fx_nb[0] + fx_nb[1] > EFX_NB) fx_nb[1] = EFX_NB - fx_nb[0];
}

/* upstream tulle.py's "tulle" preset: sample bowl (SMP_TEXTURE), position 40, spray 30, scan 12, x (80, 70, 0, 90),
 * grain (0, 0), amp (60, 90, 118, 90), volume 100, filter lp24 110 / 0, sends (0, 40) */
static const float DEFAULTS[TP_NUM] = {(float)SMP_TEXTURE, 40.0f / 127.0f, 30.0f / 127.0f, 12.0f / 127.0f,
                                       80.0f / 127.0f, 70.0f / 127.0f, 0.0f, 90.0f / 127.0f, 0.0f, 0.0f,
                                       60.0f / 127.0f, 90.0f / 127.0f, 118.0f / 127.0f, 90.0f / 127.0f,
                                       100.0f / 127.0f, 110.0f / 127.0f, 0.0f, 0.0f, 40.0f / 127.0f};

static float knob_sec(float k) { return 0.001f * exp2f(13.0f * k); }   /* 1 ms .. 8 s, as lace_synth.c */

static void voice_config(tulle_t *s, voice_t *v)
{
    cfg_t *c = &v->c;
    c->ek[0] = fm_clampf(fm_floorf(s->p[TP_SAMPLE] + 0.5f), 0.0f, (float)(SMP_NFROWS - 1));
    c->e[1] = s->p[TP_POSITION];
    c->e[2] = s->p[TP_SPRAY];
    c->e[3] = s->p[TP_SCAN];
    c->ex[10] = s->p[TP_SIZE] * 127.0f;
    c->ex[11] = s->p[TP_DENSITY] * 127.0f;
    c->ex[12] = s->p[TP_PITCH] * 127.0f;
    c->ex[13] = s->p[TP_WIDTH] * 127.0f;
    c->ex[16] = s->p[TP_SHAPE];
    c->ex[17] = s->p[TP_REVERSE];
}

void *tulle_create(float sample_rate)
{
    tulle_t *s = (tulle_t *)calloc(1, sizeof(tulle_t));
    int i;
    if (!s) return 0;
    braids_sr = sample_rate > 0.0f ? sample_rate : 48000.0f;
    memcpy(s->p, DEFAULTS, sizeof(DEFAULTS));
    fx_start();                                  /* (after braids_sr: the effects read it) */
    for (i = 0; i < NV; i++) {
        s->v[i].tws = (uint8_t)i;
        s->v[i].vi = (uint8_t)i;
        s->v[i].engine = EG_TULLE;
        s->v[i].amp.stage = ENV_OFF;
        s->v[i].rng = 0x9E3779B9u * (uint32_t)(i + 1);
    }
    memset(tl_mem, 0, sizeof(tl_mem));
    tl_voices = s->v;
    return s;
}

void tulle_destroy(void *h)
{
    tulle_t *s = (tulle_t *)h;
    if (s && tl_voices == s->v) tl_voices = 0;
    free(h);
}

void tulle_note_off(void *h, int note);

void tulle_note_on(void *h, int note, int velocity)
{
    tulle_t *s = (tulle_t *)h;
    int i, b = -1;
    voice_t *v;
    if (!s) return;
    if (velocity <= 0) { tulle_note_off(h, note); return; }
    for (i = 0; i < NV && b < 0; i++)            /* same key again: its voice, its grains afresh */
        if (s->st[i].stage != EV_OFF && s->st[i].note == note) b = i;
    for (i = 0; i < NV && b < 0; i++)
        if (s->st[i].stage == EV_OFF) b = i;
    if (b < 0) {                                 /* steal the oldest */
        b = 0;
        for (i = 1; i < NV; i++)
            if (s->st[i].age < s->st[b].age) b = i;
    }
    v = &s->v[b];
    memset(v->o, 0, sizeof(v->o));
    v->o[2] = 1.0f;                              /* upstream note start: a new note, its old grains let go (tl_run) */
    v->c.freq = 440.0f * exp2f((float)(note - 69) * (1.0f / 12.0f));
    v->vel = (float)velocity * (1.0f / 127.0f);
    v->amp.stage = 1;
    v->amp.level = 1.0f;
    s->st[b].note = note;
    s->st[b].held = 1;
    s->st[b].stage = EV_ATTACK;
    s->st[b].level = 0.0f;
    s->st[b].pos = 0;
    s->st[b].age = ++s->clock;
}

void tulle_note_off(void *h, int note)
{
    tulle_t *s = (tulle_t *)h;
    int i;
    if (!s) return;
    for (i = 0; i < NV; i++)
        if (s->st[i].held && s->st[i].note == note) {
            s->st[i].held = 0;
            if (s->st[i].stage != EV_OFF) s->st[i].stage = EV_RELEASE;
        }
}

void tulle_all_notes_off(void *h)
{
    tulle_t *s = (tulle_t *)h;
    int i;
    if (!s) return;
    for (i = 0; i < NV; i++) {
        s->st[i].held = 0;
        s->st[i].stage = EV_OFF;
        s->st[i].level = 0.0f;
        s->v[i].amp.stage = ENV_OFF;             /* its grains free (tl_free) */
    }
}

void tulle_set_param(void *h, int index, float value)
{
    tulle_t *s = (tulle_t *)h;
    if (s && index >= 0 && index < TP_NUM) s->p[index] = value;
}

float tulle_get_param(void *h, int index)
{
    tulle_t *s = (tulle_t *)h;
    return s && index >= 0 && index < TP_NUM ? s->p[index] : 0.0f;
}

int tulle_get_num_params(void) { return TP_NUM; }
int tulle_get_num_samples(void) { return smp_factory(); }
const char *tulle_get_sample_name(int i) { return i >= 0 && i < SMP_NFROWS ? smp_name(i) : ""; }
int tulle_get_sample_length(int i)
{
    const smp_t *sm = i >= 0 && i < SMP_NFROWS ? smp_get(i) : 0;
    return sm ? (int)sm->n : 0;
}

int tulle_get_active_voices(void *h)
{
    tulle_t *s = (tulle_t *)h;
    int i, n = 0;
    if (!s) return 0;
    for (i = 0; i < NV; i++) n += s->st[i].stage != EV_OFF;
    return n;
}

int tulle_get_active_grains(void)
{
    int k, n = 0;
    for (k = 0; k < TL_POOL; k++) n += !tl_free(&tl_mem[k]);
    return n;
}

/* the voice's 24 dB low-pass, app/dsp/synth.c (the cutoff: 50 Hz .. 20 kHz over the knob, keytrack 64, filter
 * envelope 64 = none, as every upstream tulle preset; the coefficients and FT_LP24's flt_loop verbatim) */
static void flt_coefs(tulle_t *s, int i)
{
    const float hk = 1.41421356f;
    float *c = s->fc[i], g, hz;
    float cut_oct = s->p[TP_CUTOFF] * 127.0f * (8.64385619f / 127.0f)
                    + 64.0f * (1.0f / 127.0f) * ((float)s->st[i].note - 60.0f) * (1.0f / 12.0f);
    float res = fm_clampf(s->p[TP_RESONANCE], 0.0f, 1.0f), kq = 2.0f * fm_exp2f(-res * 4.3f);   /* Q 0.5 .. 10 */
    hz = 50.0f * fm_exp2f(cut_oct);
    hz = hz > 20000.0f ? 20000.0f : hz < 50.0f ? 50.0f : hz;
    g = tanf(FM_PI * fm_minf(hz, 0.45f * SY_SR) * INV_SR);
    c[0] = 1.0f / (1.0f + g * (g + kq));
    c[1] = g * c[0];
    c[2] = g * c[1];
    c[3] = 1.0f / (1.0f + g * (g + hk));
    c[4] = g * c[3];
    c[5] = g * c[4];
}

static void flt_loop(const float *c, float *f, float *x, int k)
{
    const float a1 = c[0], a2 = c[1], a3 = c[2], b1 = c[3], b2 = c[4], b3 = c[5];
    float f0 = f[0], f1 = f[1], f2 = f[2], f3 = f[3];
    int j;
    for (j = 0; j < k; j++) {
        float y;
        float t3 = x[j] - f1, t1 = a1 * f0 + a2 * t3, t2 = f1 + a2 * f0 + a3 * t3;
        f0 = 2.0f * t1 - f0;
        f1 = 2.0f * t2 - f1;
        y = t2;
        {
            float w3 = y - f3, w1 = b1 * f2 + b2 * w3, w2 = f3 + b2 * f2 + b3 * w3;
            f2 = 2.0f * w1 - f2;
            f3 = 2.0f * w2 - f3;
            y = w2;
        }
        x[j] = y;
    }
    f[0] = fm_flush(f0);
    f[1] = fm_flush(f1);
    f[2] = fm_flush(f2);
    f[3] = fm_flush(f3);
}

/* one sample of the amp envelope: linear attack, exponential decay and release (lace_synth.c's) */
static float env_step(tulle_t *s, tstate_t *b)
{
    float sr = braids_sr;
    switch (b->stage) {
    case EV_ATTACK:
        b->level += 1.0f / (knob_sec(s->p[TP_ATTACK]) * sr);
        if (b->level >= 1.0f) { b->level = 1.0f; b->stage = EV_DECAY; }
        break;
    case EV_DECAY: {
        float sl = s->p[TP_SUSTAIN];
        b->level = sl + (b->level - sl) * expf(-5.0f / (knob_sec(s->p[TP_DECAY]) * sr));
        if (b->level - sl < 1e-4f) b->stage = EV_SUSTAIN;
        break;
    }
    case EV_SUSTAIN:
        b->level = s->p[TP_SUSTAIN];
        break;
    case EV_RELEASE:
        b->level *= expf(-5.0f / (knob_sec(s->p[TP_RELEASE]) * sr));
        if (b->level < 1e-4f) { b->level = 0.0f; b->stage = EV_OFF; }
        break;
    default: break;
    }
    return b->level;
}

static void process_block(tulle_t *s, float *outL, float *outR, int n)
{
    float bl[SUB], br[SUB];
    const float g1 = s->p[TP_DELAY_SEND], g2 = s->p[TP_REVERB_SEND];
    int i, k;
    memset(outL, 0, sizeof(float) * (size_t)n);
    memset(outR, 0, sizeof(float) * (size_t)n);
    memset(snd, 0, sizeof snd);
    tl_voices = s->v;
    for (i = 0; i < NV; i++) {
        voice_t *v = &s->v[i];
        tstate_t *b = &s->st[i];
        int done = 0;
        while (done < n && b->stage != EV_OFF) {
            int m = n - done;
            /* (1 - 0.6 res): synth.c's resonance make-up */
            float g = v->vel * s->p[TP_VOLUME] * SAMPLE_GAIN[(int)v->c.ek[0]] * (1.0f - 0.6f * s->p[TP_RESONANCE]);
            if (b->pos == 0) {                   /* control rate: knobs into the engine, prep */
                voice_config(s, v);
                tl_prep(v);
                flt_coefs(s, i);
                g = v->vel * s->p[TP_VOLUME] * SAMPLE_GAIN[(int)v->c.ek[0]] * (1.0f - 0.6f * s->p[TP_RESONANCE]);
            }
            if (m > SUB) m = SUB;
            if (m > SY_CHUNK - b->pos) m = SY_CHUNK - b->pos;
            tl_run(v, bl, br, m);
            flt_loop(s->fc[i], s->flt[i], bl, m);
            flt_loop(s->fc[i], s->flt[i] + 4, br, m);
            for (k = 0; k < m; k++) {
                float e = env_step(s, b) * g, ol = bl[k] * e, orr = br[k] * e, mono = (ol + orr) * 0.5f;
                outL[done + k] += ol;
                outR[done + k] += orr;
                snd[0][done + k] += mono * g1;   /* synth.c: the sends post amp and pan, mono */
                snd[1][done + k] += mono * g2;
            }
            done += m;
            b->pos = (b->pos + m) % SY_CHUNK;
        }
        if (b->stage == EV_OFF) v->amp.stage = ENV_OFF;   /* rung out: its grains free */
    }
    fx_memory(FXS(0), efx_pool[0], fx_nb[0]);
    fx_memory(FXS(1), efx_pool[fx_nb[0]], fx_nb[1]);
    fx_process(FXS(0), snd[0], outL, outR, (uint32_t)n);
    fx_process(FXS(1), snd[1], outL, outR, (uint32_t)n);
}

void tulle_process(void *h, float *outL, float *outR, int n)
{
    tulle_t *s = (tulle_t *)h;
    int o;
    if (!s) return;
    tl_voices = s->v;
    for (o = 0; o < n; o += FXN)
        process_block(s, outL + o, outR + o, n - o < FXN ? n - o : FXN);
}
