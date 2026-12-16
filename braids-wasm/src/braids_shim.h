/* SPDX-License-Identifier: MIT */
/* The definitions braids.h and lace.h expect from LOOM-8's synth.c / synth.h, cut to what the two engines read.
 * fm_* map to libm (LOOM-8's own fastmath.h is GPL-3.0-only and is not used). SY_SR is a runtime global so the
 * engines run at the AudioContext's rate; braids.h only reads it at runtime. */
#ifndef BRAIDS_SHIM_H
#define BRAIDS_SHIM_H
#include <stdint.h>
#include <math.h>

#define PLAT_HOST 1                    /* cn_mem as plain static storage, no .pool section */
#define SY_INLINE static inline
#define SUB 16                         /* run pieces (LOOM-8 synth.c) */
#define SY_CHUNK 64                    /* control rate: prep + chunk once per 64 samples */
#define NCANE 6
#define NVOILE 4
#define CN_SLOTS 5
#define CN_LEN 1536
#define FM_PI 3.14159265358979f
#define FM_TWO_PI 6.28318530717959f

extern float braids_sr;
#define SY_SR braids_sr
#define INV_SR (1.0f / braids_sr)

static inline float fm_flush(float x) { return fabsf(x) < 1e-20f ? 0.0f : x; }
static inline float fm_minf(float a, float b) { return a < b ? a : b; }
static inline float fm_maxf(float a, float b) { return a > b ? a : b; }
static inline float fm_clampf(float x, float lo, float hi) { return x < lo ? lo : x > hi ? hi : x; }
#define fm_exp2f exp2f
#define fm_log2f log2f
#define fm_sinf sinf
#define fm_cosf cosf
#define fm_tanhf tanhf
#define fm_floorf floorf
#define fm_fabsf fabsf
#define fm_sqrtf sqrtf
#define fm_expf expf
static inline float fm_sin_turns(float x) { return sinf(FM_TWO_PI * x); }   /* sin of x turns */
static inline float fm_rsqrtf(float x) { return 1.0f / sqrtf(x); }

static inline uint32_t xs(uint32_t *r)
{
    uint32_t x = *r;
    x ^= x << 13;
    x ^= x >> 17;
    x ^= x << 5;
    *r = x;
    return x;
}

static inline float frand(uint32_t *r) { return (float)(int32_t)xs(r) * (1.0f / 2147483648.0f); }   /* -1..1 */
static inline float step1(float p, float d) { p += d; return p >= 1.0f ? p - 1.0f : p; }    /* phase, wrapped */
static inline float blep(float t, float dt, float idt)   /* textbook PolyBLEP residual at phase t, step dt */
{
    if (t < dt) { t *= idt; return t + t - t * t - 1.0f; }
    if (t > 1.0f - dt) { t = (t - 1.0f) * idt; return t * t + t + t + 1.0f; }
    return 0.0f;
}

typedef struct {
    float freq;                        /* Hz */
    float e[4];                        /* engine knobs 0..1 (e[1] timbre, e[2] color, e[3] damp / breath) */
    float ek[4];                       /* raw: ek[0] the model index */
    float ex[23];                      /* derived values (prep) */
    uint8_t stereo;
} cfg_t;

typedef struct {
    float o[16];                       /* engine state */
    cfg_t c;
    uint32_t rng;
    uint8_t tws;                       /* cane line slot, 0..CN_SLOTS-1 */
    float vel;                         /* 0..1 (lace: the mallet's length) */
    struct { uint8_t stage; float level; } amp;   /* lace sets stage ENV_OFF once every mode has rung out */
    uint8_t vi;                        /* the voice's index in its synth's voice_t array (tulle: a grain's owner) */
    uint8_t engine;                    /* EG_* (tulle: a grain whose voice no longer plays EG_TULLE is free) */
} voice_t;
#define ENV_OFF 0
#define NVOICE CN_SLOTS                /* the voices a wrapper keeps in one voice_t array (tulle's tl_voices) */
#define EG_TULLE 1                     /* engine ids the vendored engines compare against */

#endif
