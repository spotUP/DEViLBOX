/* SPDX-License-Identifier: MPL-2.0 */
/* DEViLBOX wrapper around lace.h (LOOM-8's modal resonator, Charles Vestal, MPL-2.0). Same note shim and voice
 * handling as braids-wasm/src/braids_synth.c: CN_SLOTS voices, voice i owns lace's resonator slot i, the engine at
 * the AudioContext's rate (lace's coefficients come from SY_SR). lace renders stereo; the wrapper adds the amp
 * envelope, velocity and volume, and frees a voice when lace reports every mode rung out (amp.stage ENV_OFF).
 * One instance per WASM module: lace.h's lc_mem pool is static, so each worklet loads its own module. */
#include <stdlib.h>
#include <string.h>
#include "braids_shim.h"

float braids_sr = 48000.0f;

#include "lace.h"

enum {
    LP_MATERIAL,   /* 0..8: bar marimba church glass plate string wood gong bowl */
    LP_BRIGHT,     /* 0..1 */
    LP_DAMP,       /* 0..1 */
    LP_POSITION,   /* 0..1 */
    LP_EXCITER,    /* 0..2: mallet noise bow */
    LP_STRETCH,    /* 0..1, 0.5 the material's own spacing */
    LP_SPREAD,     /* 0..1 */
    LP_HARDNESS,   /* 0..1 */
    LP_ATTACK,     /* 0..1 */
    LP_DECAY,
    LP_SUSTAIN,
    LP_RELEASE,
    LP_VOLUME,
    LP_NUM
};
#define NV CN_SLOTS

enum { EV_OFF, EV_ATTACK, EV_DECAY, EV_SUSTAIN, EV_RELEASE };

typedef struct {
    voice_t v;
    int note, held, stage, pos;
    float level;
    uint32_t age;
} lvoice_t;

typedef struct {
    float p[LP_NUM];
    lvoice_t vc[NV];
    uint32_t clock;
} lace_t;

/* upstream lace.py's "lace" preset (EG_DEF {0, 64, 50, 30}, x (mallet, 64, 64, 80), amp (0, 64, 127, 90), volume 110) */
static const float DEFAULTS[LP_NUM] = {0.0f, 64.0f / 127.0f, 50.0f / 127.0f, 30.0f / 127.0f, 0.0f, 64.0f / 127.0f,
                                       64.0f / 127.0f, 80.0f / 127.0f, 0.0f, 64.0f / 127.0f, 1.0f, 90.0f / 127.0f,
                                       110.0f / 127.0f};

static float knob_sec(float k) { return 0.001f * exp2f(13.0f * k); }   /* 1 ms .. 8 s, as braids_synth.c */

static void voice_config(lace_t *s, lvoice_t *b)
{
    cfg_t *c = &b->v.c;
    c->ek[0] = s->p[LP_MATERIAL];
    c->e[1] = s->p[LP_BRIGHT];
    c->e[2] = s->p[LP_DAMP];
    c->e[3] = s->p[LP_POSITION];
    c->ex[10] = (float)(int)(s->p[LP_EXCITER] + 0.5f);
    c->ex[11] = s->p[LP_STRETCH] * 127.0f;
    c->ex[12] = s->p[LP_SPREAD] * 127.0f;
    c->ex[13] = s->p[LP_HARDNESS] * 127.0f;
}

void *lace_create(float sample_rate)
{
    lace_t *s = (lace_t *)calloc(1, sizeof(lace_t));
    int i;
    if (!s) return 0;
    braids_sr = sample_rate > 0.0f ? sample_rate : 48000.0f;
    memcpy(s->p, DEFAULTS, sizeof(DEFAULTS));
    for (i = 0; i < NV; i++) {
        s->vc[i].v.tws = (uint8_t)i;
        s->vc[i].v.rng = 0x9E3779B9u * (uint32_t)(i + 1);
    }
    return s;
}

void lace_destroy(void *h) { free(h); }

void lace_note_off(void *h, int note);

void lace_note_on(void *h, int note, int velocity)
{
    lace_t *s = (lace_t *)h;
    lvoice_t *b = 0;
    int i;
    if (!s) return;
    if (velocity <= 0) { lace_note_off(h, note); return; }
    for (i = 0; i < NV && !b; i++)               /* same key again: restrike its voice */
        if (s->vc[i].stage != EV_OFF && s->vc[i].note == note) b = &s->vc[i];
    for (i = 0; i < NV && !b; i++)
        if (s->vc[i].stage == EV_OFF) b = &s->vc[i];
    if (!b) {                                    /* steal the oldest */
        b = &s->vc[0];
        for (i = 1; i < NV; i++)
            if (s->vc[i].age < b->age) b = &s->vc[i];
    }
    b->note = note;
    voice_config(s, b);
    b->v.c.freq = 440.0f * exp2f((float)(note - 69) * (1.0f / 12.0f));
    b->v.vel = (float)velocity * (1.0f / 127.0f);
    b->v.amp.stage = 1;
    b->v.amp.level = 1.0f;
    lc_init(&b->v);
    b->held = 1;
    b->stage = EV_ATTACK;
    b->level = 0.0f;
    b->pos = 0;
    b->age = ++s->clock;
}

void lace_note_off(void *h, int note)
{
    lace_t *s = (lace_t *)h;
    int i;
    if (!s) return;
    for (i = 0; i < NV; i++)
        if (s->vc[i].held && s->vc[i].note == note) {
            s->vc[i].held = 0;
            if (s->vc[i].stage != EV_OFF) s->vc[i].stage = EV_RELEASE;
        }
}

void lace_all_notes_off(void *h)
{
    lace_t *s = (lace_t *)h;
    int i;
    if (!s) return;
    for (i = 0; i < NV; i++) {
        s->vc[i].held = 0;
        s->vc[i].stage = EV_OFF;
        s->vc[i].level = 0.0f;
    }
}

void lace_set_param(void *h, int index, float value)
{
    lace_t *s = (lace_t *)h;
    if (s && index >= 0 && index < LP_NUM) s->p[index] = value;
}

float lace_get_param(void *h, int index)
{
    lace_t *s = (lace_t *)h;
    return s && index >= 0 && index < LP_NUM ? s->p[index] : 0.0f;
}

int lace_get_num_params(void) { return LP_NUM; }
int lace_get_num_materials(void) { return NLACE; }

int lace_get_active_voices(void *h)
{
    lace_t *s = (lace_t *)h;
    int i, n = 0;
    if (!s) return 0;
    for (i = 0; i < NV; i++) n += s->vc[i].stage != EV_OFF;
    return n;
}

/* one sample of the amp envelope: linear attack, exponential decay and release (braids_synth.c's) */
static float env_step(lace_t *s, lvoice_t *b)
{
    float sr = braids_sr;
    switch (b->stage) {
    case EV_ATTACK:
        b->level += 1.0f / (knob_sec(s->p[LP_ATTACK]) * sr);
        if (b->level >= 1.0f) { b->level = 1.0f; b->stage = EV_DECAY; }
        break;
    case EV_DECAY: {
        float sl = s->p[LP_SUSTAIN];
        b->level = sl + (b->level - sl) * expf(-5.0f / (knob_sec(s->p[LP_DECAY]) * sr));
        if (b->level - sl < 1e-4f) b->stage = EV_SUSTAIN;
        break;
    }
    case EV_SUSTAIN:
        b->level = s->p[LP_SUSTAIN];
        break;
    case EV_RELEASE:
        b->level *= expf(-5.0f / (knob_sec(s->p[LP_RELEASE]) * sr));
        if (b->level < 1e-4f) { b->level = 0.0f; b->stage = EV_OFF; }
        break;
    default: break;
    }
    return b->level;
}

void lace_process(void *h, float *outL, float *outR, int n)
{
    lace_t *s = (lace_t *)h;
    float bl[SUB], br[SUB];
    int i, k;
    if (!s) return;
    memset(outL, 0, sizeof(float) * (size_t)n);
    memset(outR, 0, sizeof(float) * (size_t)n);
    for (i = 0; i < NV; i++) {
        lvoice_t *b = &s->vc[i];
        int done = 0;
        while (done < n && b->stage != EV_OFF) {
            int m = n - done;
            float g = b->v.vel * s->p[LP_VOLUME];
            if (b->pos == 0) {                   /* control rate: knobs into the engine, prep */
                voice_config(s, b);
                lc_prep(&b->v);
            }
            if (m > SUB) m = SUB;
            if (m > SY_CHUNK - b->pos) m = SY_CHUNK - b->pos;
            lc_run(&b->v, bl, br, m);
            for (k = 0; k < m; k++) {
                float e = env_step(s, b) * g;
                outL[done + k] += bl[k] * e;
                outR[done + k] += br[k] * e;
            }
            done += m;
            b->pos = (b->pos + m) % SY_CHUNK;
            if (b->v.amp.stage == ENV_OFF) { b->stage = EV_OFF; b->level = 0.0f; }   /* every mode rung out */
        }
    }
}
