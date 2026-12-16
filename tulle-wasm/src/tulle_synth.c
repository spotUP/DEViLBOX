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
} tulle_t;

/* upstream tulle.py's "tulle" preset: sample bowl (SMP_TEXTURE), position 40, spray 30, scan 12, x (80, 70, 0, 90),
 * grain (0, 0), amp (60, 90, 118, 90), volume 100 */
static const float DEFAULTS[TP_NUM] = {(float)SMP_TEXTURE, 40.0f / 127.0f, 30.0f / 127.0f, 12.0f / 127.0f,
                                       80.0f / 127.0f, 70.0f / 127.0f, 0.0f, 90.0f / 127.0f, 0.0f, 0.0f,
                                       60.0f / 127.0f, 90.0f / 127.0f, 118.0f / 127.0f, 90.0f / 127.0f,
                                       100.0f / 127.0f};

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

void tulle_process(void *h, float *outL, float *outR, int n)
{
    tulle_t *s = (tulle_t *)h;
    float bl[SUB], br[SUB];
    int i, k;
    if (!s) return;
    memset(outL, 0, sizeof(float) * (size_t)n);
    memset(outR, 0, sizeof(float) * (size_t)n);
    tl_voices = s->v;
    for (i = 0; i < NV; i++) {
        voice_t *v = &s->v[i];
        tstate_t *b = &s->st[i];
        int done = 0;
        while (done < n && b->stage != EV_OFF) {
            int m = n - done;
            float g = v->vel * s->p[TP_VOLUME];
            if (b->pos == 0) {                   /* control rate: knobs into the engine, prep */
                voice_config(s, v);
                tl_prep(v);
            }
            if (m > SUB) m = SUB;
            if (m > SY_CHUNK - b->pos) m = SY_CHUNK - b->pos;
            tl_run(v, bl, br, m);
            for (k = 0; k < m; k++) {
                float e = env_step(s, b) * g;
                outL[done + k] += bl[k] * e;
                outR[done + k] += br[k] * e;
            }
            done += m;
            b->pos = (b->pos + m) % SY_CHUNK;
        }
        if (b->stage == EV_OFF) v->amp.stage = ENV_OFF;   /* rung out: its grains free */
    }
}
