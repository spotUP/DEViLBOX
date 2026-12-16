/* SPDX-License-Identifier: MIT */
/* The fm_* math LOOM-8's acid engine (upstream/bass303.c) expects from fm1-base's fastmath.h, mapped to libm
 * (copied from tulle-wasm/src/fastmath.h, plus fm_logf / fm_powf). */
#ifndef BASS303_FASTMATH_H
#define BASS303_FASTMATH_H
#include <stdint.h>
#include <math.h>

#define FM_PI 3.14159265358979f
#define FM_TWO_PI 6.28318530717959f
#define FM_LN2 0.69314718056f


static inline float fm_flush(float x) { return fabsf(x) < 1e-20f ? 0.0f : x; }
static inline float fm_minf(float a, float b) { return a < b ? a : b; }
static inline float fm_maxf(float a, float b) { return a > b ? a : b; }
static inline float fm_clampf(float x, float lo, float hi) { return x < lo ? lo : x > hi ? hi : x; }
#define fm_exp2f exp2f
#define fm_log2f log2f
#define fm_sinf sinf
#define fm_cosf cosf
#define fm_tanf tanf
#define fm_tanhf tanhf
#define fm_floorf floorf
#define fm_fabsf fabsf
#define fm_sqrtf sqrtf
#define fm_expf expf
#define fm_logf logf
#define fm_powf powf
static inline float fm_sin_turns(float x) { return sinf(FM_TWO_PI * x); }
static inline float fm_rsqrtf(float x) { return 1.0f / sqrtf(x); }
static inline float fm_db2lin(float db) { return powf(10.0f, db * 0.05f); }
#endif
