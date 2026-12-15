/* SPDX-License-Identifier: MIT */
/* DEViLBOX wrapper around braids.h (LOOM-8's port of Mutable Instruments Braids' physical models and voices).
 * Polyphony: CN_SLOTS voices, voice i owns cane line slot i. braids.h renders mono; the wrapper adds the amp
 * envelope, velocity and volume, and writes the same signal to both channels.
 * One instance per WASM module: braids.h's cn_mem pool is static, so each worklet loads its own module. */
#include <stdlib.h>
#include <string.h>
#include "braids_shim.h"

float braids_sr = 48000.0f;

#include "braids.h"

/* braids_macro.cc: upstream Braids MacroOscillator shapes, models NLOOM.. */
int bm_num_shapes(void);
void *bm_create(void);
void bm_destroy(void *h);
void bm_strike(void *h);
void bm_config(void *h, int shape, float note, float timbre, float color);
void bm_render(void *h, float *out, int n, float sample_rate);

enum {
    BP_MODEL,      /* 0..9: pluck bow reed flute bell drum (cane), vosim vowel choir whisper (voile); 10..: upstream shapes */
    BP_TIMBRE,     /* 0..1 */
    BP_COLOR,      /* 0..1 */
    BP_DAMP,       /* 0..1: cane damping, voile breath */
    BP_ATTACK,     /* 0..1 */
    BP_DECAY,
    BP_SUSTAIN,
    BP_RELEASE,
    BP_VOLUME,
    BP_NUM
};
#define NLOOM (NCANE + NVOILE)
#define BRAIDS_NMODELS (NLOOM + bm_num_shapes())
#define NV CN_SLOTS

enum { EV_OFF, EV_ATTACK, EV_DECAY, EV_SUSTAIN, EV_RELEASE };

typedef struct {
    voice_t v;
    void *bm;          /* upstream MacroOscillator voice */
    int family;        /* -1 none yet, 0 cane, 1 voile, 2 upstream */
    int note, held, stage, pos;
    float level, vel;
    uint32_t age;
} bvoice_t;

typedef struct {
    float p[BP_NUM];
    bvoice_t vc[NV];
    uint32_t clock;
} braids_t;

static const float DEFAULTS[BP_NUM] = {0.0f, 0.5f, 0.5f, 0.5f, 0.0f, 0.5f, 1.0f, 0.3f, 0.8f};

/* Per-model output trim (dB), measured by test/braids_host_test.cc at A4, timbre/color 0.5: brings each model's
 * RMS over the first 0.4 s to within 2.5 dB of the median (-12.6 dBFS) without its peak above -1 dBFS (so
 * percussive models with a high crest factor, pluck, bell, drum, kick, snare, swarm, particle, stay quieter in
 * RMS). A boost never takes the model's worst peak over timbre x color {0, 0.5, 1} above 0 dBFS (the test's
 * [PEAK] lines): reed, bell, filtered noise, particle noise and question mark stay under the median for that.
 * One entry per model index, append with the model list. */
static const float MODEL_TRIM_DB[] = {
    -5, 0, 8.5f, 0, 0, 1.5f, 0, 0, 0, 0,                                 /* 0..9 LOOM */
    0, -4.5f, 0, 0, -3, -6, 0, -0.5f, 0, -0.5f, -5.5f, -1, -3, 5.5f, 3,  /* 10..24 */
    -1, 0, 0, 0, 0, 0, 7, 3, -3, -3, -2.5f, 11.5f, 5.5f, 3, -1,          /* 25..39 */
    -1.5f, 0, 5.5f, 4, 0, -1, 3.5f, 8, -3, 4,                          /* 40..49 */
};
#define NTRIM ((int)(sizeof(MODEL_TRIM_DB) / sizeof(MODEL_TRIM_DB[0])))

static int model_index(const braids_t *s)
{
    int m = (int)(s->p[BP_MODEL] + 0.5f);
    return m < 0 ? 0 : m >= BRAIDS_NMODELS ? BRAIDS_NMODELS - 1 : m;
}

static float model_trim(int m) { return m < NTRIM ? exp2f(MODEL_TRIM_DB[m] * (1.0f / 6.0206f)) : 1.0f; }

/* knob 0..1 to seconds, 1 ms .. 8 s, exponential */
static float knob_sec(float k) { return 0.001f * exp2f(k * 13.0f); }

static void voice_config(braids_t *s, bvoice_t *b)
{
    int m = model_index(s);
    int fam;
    if (m >= NLOOM) {
        b->family = 2;
        bm_config(b->bm, m - NLOOM, (float)b->note, s->p[BP_TIMBRE], s->p[BP_COLOR]);
        return;
    }
    fam = m >= NCANE;
    if (fam != b->family) {
        if (fam) vo_init(&b->v); else cn_init(&b->v);
        b->family = fam;
    }
    b->v.c.ek[0] = (float)(fam ? m - NCANE : m);
    b->v.c.e[1] = s->p[BP_TIMBRE];
    b->v.c.e[2] = s->p[BP_COLOR];
    b->v.c.e[3] = s->p[BP_DAMP];
}

void *braids_create(float sample_rate)
{
    braids_t *s = (braids_t *)calloc(1, sizeof(braids_t));
    int i;
    if (!s) return 0;
    braids_sr = sample_rate > 8000.0f ? sample_rate : 48000.0f;
    memcpy(s->p, DEFAULTS, sizeof(DEFAULTS));
    for (i = 0; i < NV; i++) {
        s->vc[i].v.tws = (uint8_t)i;
        s->vc[i].v.rng = 0x9E3779B9u ^ (uint32_t)(i * 2654435761u) ^ 1u;
        s->vc[i].family = -1;
        s->vc[i].note = -1;
        s->vc[i].bm = bm_create();
        if (!s->vc[i].bm) { while (i--) bm_destroy(s->vc[i].bm); free(s); return 0; }
    }
    return s;
}

void braids_destroy(void *h)
{
    braids_t *s = (braids_t *)h;
    int i;
    if (!s) return;
    for (i = 0; i < NV; i++) bm_destroy(s->vc[i].bm);
    free(s);
}

void braids_note_on(void *h, int note, int velocity)
{
    braids_t *s = (braids_t *)h;
    bvoice_t *b = 0;
    int i;
    if (!s) return;
    if (velocity <= 0) { extern void braids_note_off(void *, int); braids_note_off(h, note); return; }
    for (i = 0; i < NV && !b; i++)               /* same key again: retrigger its voice */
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
    if (b->family == 2) bm_strike(b->bm);
    else if (b->family) vo_strike(&b->v); else cn_strike(&b->v, 1);
    b->held = 1;
    b->vel = (float)velocity * (1.0f / 127.0f);
    b->stage = EV_ATTACK;
    b->pos = 0;
    b->age = ++s->clock;
}

void braids_note_off(void *h, int note)
{
    braids_t *s = (braids_t *)h;
    int i;
    if (!s) return;
    for (i = 0; i < NV; i++)
        if (s->vc[i].held && s->vc[i].note == note) {
            s->vc[i].held = 0;
            if (s->vc[i].stage != EV_OFF) s->vc[i].stage = EV_RELEASE;
        }
}

void braids_all_notes_off(void *h)
{
    braids_t *s = (braids_t *)h;
    int i;
    if (!s) return;
    for (i = 0; i < NV; i++) {
        s->vc[i].held = 0;
        s->vc[i].stage = EV_OFF;
        s->vc[i].level = 0.0f;
    }
}

void braids_set_param(void *h, int index, float value)
{
    braids_t *s = (braids_t *)h;
    if (s && index >= 0 && index < BP_NUM) s->p[index] = value;
}

float braids_get_param(void *h, int index)
{
    braids_t *s = (braids_t *)h;
    return s && index >= 0 && index < BP_NUM ? s->p[index] : 0.0f;
}

int braids_get_num_params(void) { return BP_NUM; }
int braids_get_num_models(void) { return BRAIDS_NMODELS; }

int braids_get_active_voices(void *h)
{
    braids_t *s = (braids_t *)h;
    int i, n = 0;
    if (!s) return 0;
    for (i = 0; i < NV; i++) n += s->vc[i].stage != EV_OFF;
    return n;
}

/* one sample of the amp envelope: linear attack, exponential decay and release */
static float env_step(braids_t *s, bvoice_t *b)
{
    float sr = braids_sr;
    switch (b->stage) {
    case EV_ATTACK:
        b->level += 1.0f / (knob_sec(s->p[BP_ATTACK]) * sr);
        if (b->level >= 1.0f) { b->level = 1.0f; b->stage = EV_DECAY; }
        break;
    case EV_DECAY: {
        float sl = s->p[BP_SUSTAIN];
        b->level = sl + (b->level - sl) * expf(-5.0f / (knob_sec(s->p[BP_DECAY]) * sr));
        if (b->level - sl < 1e-4f) b->stage = EV_SUSTAIN;
        break;
    }
    case EV_SUSTAIN:
        b->level = s->p[BP_SUSTAIN];
        break;
    case EV_RELEASE:
        b->level *= expf(-5.0f / (knob_sec(s->p[BP_RELEASE]) * sr));
        if (b->level < 1e-4f) { b->level = 0.0f; b->stage = EV_OFF; }
        break;
    default: break;
    }
    return b->level;
}

void braids_process(void *h, float *outL, float *outR, int n)
{
    braids_t *s = (braids_t *)h;
    float buf[SUB];
    int i, k;
    if (!s) return;
    memset(outL, 0, sizeof(float) * (size_t)n);
    for (i = 0; i < NV; i++) {
        bvoice_t *b = &s->vc[i];
        int done = 0;
        if (b->stage == EV_OFF) continue;
        while (done < n && b->stage != EV_OFF) {
            int m = n - done;
            int mi = model_index(s);
            float g = b->vel * s->p[BP_VOLUME] * model_trim(mi);
            if (b->family == 2 || mi >= NLOOM) {
                if (m > SUB) m = SUB;
                voice_config(s, b);
                if (b->family == 2) {
                    bm_render(b->bm, buf, m, braids_sr);
                    for (k = 0; k < m; k++)
                        outL[done + k] += buf[k] * env_step(s, b) * g;
                    done += m;
                    continue;
                }
                b->pos = 0;  /* switched back to a braids.h model mid-note */
            }
            if (b->pos == 0) {                   /* control rate: knobs into the engine, prep, chunk */
                voice_config(s, b);
                if (b->family) { vo_prep(&b->v); vo_chunk(&b->v); }
                else { cn_prep(&b->v); cn_chunk(&b->v); }
            }
            if (m > SUB) m = SUB;
            if (m > SY_CHUNK - b->pos) m = SY_CHUNK - b->pos;
            if (b->family) vo_run(&b->v, buf, buf, m); else cn_run(&b->v, buf, buf, m);
            for (k = 0; k < m; k++)
                outL[done + k] += buf[k] * env_step(s, b) * g;
            done += m;
            b->pos = (b->pos + m) % SY_CHUNK;
        }
    }
    memcpy(outR, outL, sizeof(float) * (size_t)n);
}
