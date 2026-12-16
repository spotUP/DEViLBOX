/* Mini-Tone TB303 voice for DEViLBOX (GPL-3.0-only, as the vendored sources).
 *
 * upstream/eng_tb303.c (Stephane Schmitz) and upstream/dsp.c (Leo Kuroshita, Hugelton Instruments) are included
 * verbatim. This file supplies what they read from the firmware's core.h and tables.h, and the part of voice.c a
 * one-voice part runs: the ADSR (env_tick), the glide, the accent's cutoff add and voice_start's retrigger
 * (phases and engine_t.keep slots kept on a sounding voice). The firmware renders at 44100 Hz in control blocks of
 * CTL samples; the tables of tools/gen_tables.py are built here for the AudioContext rate instead, so times and
 * pitches hold at any rate. One voice (TB_POLY): a note while another is held slides to it (LEGATO on), the
 * tracker being the sequencer. */
#include <emscripten.h>
#include <math.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

/* ---- core.h: the parts the engine reads ---- */
#define CTL 32
#define NELEM(a) (sizeof(a) / sizeof((a)[0]))
enum { F_INT, F_PCT, F_BIPCT, F_TIME, F_LFOHZ, F_CUTOFF, F_DB, F_SEMI, F_ENUM };
typedef struct {
    const char *label;
    uint8_t fmt;
    int16_t min, max, def;
    const char *const *names;
    const char *unit;
} param_desc_t;
enum { P_E0, P_E1, P_E2, P_E3, P_E4, P_E5, P_E6, P_E7, P_ATK, P_DEC, P_SUS, P_REL, P_GLIDE, P_LEGATO, P_COUNT };
typedef struct {
    uint8_t note, vel, gate, active;
    uint8_t stage;
    uint8_t side;
    int32_t env, env_out;
    int32_t pitch16, pitch_cur;
    int32_t gstep;
    int32_t fine;
    uint32_t ph[3];
    int32_t s[8];
    uint32_t age;
    uint8_t mvel;
    int16_t mrnd;
} voice_t;
typedef struct {
    uint32_t inc;
    int32_t pitch16;
    int32_t amp0, amp1;
    int32_t cutoff;
    int32_t shape;
    int32_t envq15;
    int32_t fine;
} vmod_t;
typedef struct {
    const char *name;
    int8_t e[8];
    uint8_t env[4];
    int8_t fenv;
    uint8_t mono;
    uint8_t fx[4];
    uint8_t pat;
} preset_t;
#define FX(d, c, dl, r) .fx = {(d) + 1, (c) + 1, (dl) + 1, (r) + 1}
#define PAT(n) .pat = (n)
typedef struct track { int16_t p[P_COUNT]; } track_t;
typedef struct {
    const char *name;
    const char *page_title[2];
    param_desc_t edit[8];
    const preset_t *presets;
    uint8_t npresets;
    uint8_t knob[4];
    uint8_t poly;
    uint8_t sampled;
    uint8_t keep;
    uint8_t oneshot;
    void (*note_on)(struct track *t, voice_t *v);
    void (*render)(struct track *t, voice_t *v, int32_t *out, uint32_t n, const vmod_t *m);
} engine_t;

/* ---- tables.h, built at the context rate (gen_tables.py's formulas with FS = the rate) ---- */
static int16_t SINE[1025];
static uint32_t ENV_LIN[128];
static uint16_t ENV_EXP[128];
static uint16_t SVF_G[128];
static uint32_t RSVF_G[129];
static int16_t RES_K[128];
static int16_t TANH_Q15[257];
static uint32_t PITCH_INC[2048];
static inline uint32_t pitch_inc(uint32_t p) { return PITCH_INC[p & 2047u]; }

static void build_tables(double fs)
{
    int i;
    for (i = 0; i < 1025; i++)
        SINE[i] = (int16_t)lround(32767.0 * sin(2.0 * M_PI * i / 1024.0));
    for (i = 0; i < 2048; i++) {
        double f = 440.0 * pow(2.0, (i / 16.0 - 69.0) / 12.0), x = f / fs * 4294967296.0;
        PITCH_INC[i] = x > 2147483647.0 ? 0x7FFFFFFFu : (uint32_t)x;
    }
    for (i = 0; i < 128; i++) {
        double ms = pow(10000.0, i / 127.0), tau = ms / 1000.0 / 4.6, lin, ex;
        lin = (double)(1 << 24) * CTL / (ms * fs / 1000.0);
        ENV_LIN[i] = lin < 1.0 ? 1u : (uint32_t)lin;
        ex = 65536.0 * (1.0 - exp(-CTL / (tau * fs)));
        ENV_EXP[i] = (uint16_t)(ex < 1.0 ? 1 : ex > 65535.0 ? 65535 : (int)ex);
    }
    for (i = 0; i < 129; i++) {
        double fc = 30.0 * pow(16000.0 / 30.0, i / 127.0), g = tan(M_PI * fmin(fc, 0.45 * fs) / fs);
        if (i < 128)
            SVF_G[i] = (uint16_t)(int)(4096.0 * g);
        RSVF_G[i] = (uint32_t)(16777216.0 * g);
    }
    for (i = 0; i < 128; i++) {
        double k = i <= 112 ? 1.0 / (0.5 * pow(2.0, i * 6.0 / 112.0)) : 1.0 / 32.0 - (i - 112) * 0.0063;
        RES_K[i] = (int16_t)lround(k * 4096.0);
    }
    for (i = 0; i < 257; i++)
        TANH_Q15[i] = (int16_t)(int)(32767.0 * tanh(i / 256.0 * 2.0));
}

#include "dsp.c"
#include "eng_tb303.c"

/* ---- the part: one voice, voice.c's control tick ---- */
typedef struct {
    track_t t;
    voice_t v;
    int32_t blk[CTL];
    float out[CTL];
    uint32_t pos;                /* next unread sample of out[] */
    uint8_t held[128];           /* keys down: a release slides back to none, it releases */
    float bend;                  /* tracker pitch effects (minitone303_set_pitch): oscillator rate times this, 1 = as the note */
} part_t;

static void part_block(part_t *s)
{
    const engine_t *e = &ENG_TB303;
    const int16_t *p = s->t.p;
    voice_t *v = &s->v;
    vmod_t m;
    int32_t env, sus = (int32_t)p[P_SUS] << 17;
    uint32_t i;
    memset(s->blk, 0, sizeof s->blk);
    if (v->active) {
        switch (v->stage) {      /* env_tick */
        case 1:
            v->env += (int32_t)ENV_LIN[p[P_ATK] & 127];
            if (v->env >= (1 << 24)) {
                v->env = 1 << 24;
                v->stage = 2;
            }
            break;
        case 2:
            v->env += mulq16(sus - v->env, ENV_EXP[p[P_DEC] & 127]);
            break;
        case 3:
            v->env -= mulq16(v->env, ENV_EXP[p[P_REL] & 127]);
            if (v->env < (1 << 12)) {
                v->env = 0;
                v->stage = 0;
                v->active = 0;
            }
            break;
        default:
            v->env = 0;
            break;
        }
        env = v->env >> 9;
        m.envq15 = env;
        m.amp1 = mulq15(env, v->vel * 258);
        m.amp0 = v->env_out;
        v->env_out = m.amp1;
        if (v->pitch_cur != v->pitch16) {      /* glide: the slide, ~45 ms without GLIDE */
            int32_t d = v->pitch16 - v->pitch_cur;
            int32_t st = (int32_t)(ENV_LIN[(p[P_GLIDE] ? p[P_GLIDE] : 40) & 127] >> 14);
            if (st < 1)
                st = 1;
            v->pitch_cur += d > 0 ? (d < st ? d : st) : (-d < st ? d : -st);
        }
        if (env || m.amp0 || v->stage != 2) {
            m.pitch16 = clamp(v->pitch_cur, 0, 2047);
            m.inc = pitch_inc((uint32_t)m.pitch16);
            if (s->bend != 1.0f)         /* DEViLBOX: tracker 0xy/1xx/2xx/3xx/4xy bend, not in the firmware */
                m.inc = (uint32_t)fminf((float)m.inc * s->bend, 2147483647.0f);
            m.fine = 0;
            m.cutoff = 0;
            if (v->vel > 110)                  /* accent opens the filter with the env */
                m.cutoff += (m.envq15 * 24) >> 7;
            m.shape = 64 << 8;
            e->render(&s->t, v, s->blk, CTL, &m);
        }
    }
    for (i = 0; i < CTL; i++)
        s->out[i] = (float)s->blk[i] * (1.0f / 32768.0f);
    s->pos = 0;
}

static void voice_start(part_t *s, uint32_t note, uint32_t vel)
{
    voice_t *v = &s->v;
    int sounding = v->active && v->stage != 0;
    uint32_t ph0 = v->ph[0];
    int32_t s0 = v->s[0], s1 = v->s[1];
    v->note = (uint8_t)note;
    v->vel = (uint8_t)vel;
    v->gate = 1;
    v->active = 1;
    v->stage = 1;
    v->pitch16 = (int32_t)note * 16;
    v->pitch_cur = v->pitch16;           /* glide_set with no glide */
    v->gstep = 0;
    if (!sounding) {
        v->env = 0;
        v->env_out = 0;
    }
    ENG_TB303.note_on(&s->t, v);
    if (sounding) {                      /* retrigger: phases and the keep slots (0x03) stay */
        v->ph[0] = ph0;
        v->s[0] = s0;
        v->s[1] = s1;
    }
}

EMSCRIPTEN_KEEPALIVE part_t *minitone303_create(int sr)
{
    part_t *s = (part_t *)calloc(1, sizeof(part_t));
    uint32_t i;
    if (!s)
        return 0;
    build_tables(sr > 0 ? (double)sr : 44100.0);
    for (i = 0; i < 8; i++)
        s->t.p[P_E0 + i] = ENG_TB303.edit[i].def;
    s->t.p[P_ATK] = TB_PRESETS[0].env[0];
    s->t.p[P_DEC] = TB_PRESETS[0].env[1];
    s->t.p[P_SUS] = TB_PRESETS[0].env[2];
    s->t.p[P_REL] = TB_PRESETS[0].env[3];
    s->t.p[P_GLIDE] = 0;
    s->t.p[P_LEGATO] = TB_PRESETS[0].mono;
    s->pos = CTL;
    s->bend = 1.0f;
    return s;
}

EMSCRIPTEN_KEEPALIVE void minitone303_destroy(part_t *s) { free(s); }

EMSCRIPTEN_KEEPALIVE void minitone303_process(part_t *s, float *l, float *r, int n)
{
    int i;
    if (!s)
        return;
    for (i = 0; i < n; i++) {
        if (s->pos >= CTL)
            part_block(s);
        l[i] = r[i] = s->out[s->pos++];
    }
}

/* mode: -1 keyboard (Legato Slide param decides), 0 TD-3 retrigger, 1 TD-3 slide, 2 TD-3 hammer.
 * TD-3 modes ignore held[]: a tracker slide row sends no release, so held[] would turn every later note legato. */
EMSCRIPTEN_KEEPALIVE void minitone303_note_on(part_t *s, int note, int vel, int mode)
{
    voice_t *v;
    int i, any = 0;
    if (!s || note < 0 || note > 127)
        return;
    if (vel <= 0) {
        if (note >= 0)
            s->held[note] = 0;
        return;
    }
    v = &s->v;
    for (i = 0; i < 128; i++)
        any |= s->held[i];
    s->held[note] = 1;
    if (mode >= 0 ? (mode != 0 && v->active && v->gate)
                  : (s->t.p[P_LEGATO] && any && v->active && v->gate)) {   /* legato: new pitch, same envelope */
        v->note = (uint8_t)note;
        v->pitch16 = note * 16;
        if (mode == 2)
            v->pitch_cur = v->pitch16;   /* hammer: lands on pitch, no glide */
        if (vel > v->vel)
            v->vel = (uint8_t)vel;
        return;
    }
    voice_start(s, (uint32_t)note, (uint32_t)(vel > 127 ? 127 : vel));
}

EMSCRIPTEN_KEEPALIVE void minitone303_note_off(part_t *s, int note)
{
    if (!s || note < 0 || note > 127)
        return;
    s->held[note] = 0;
    if (s->v.gate && s->v.note == note) {
        s->v.gate = 0;
        s->v.stage = 3;
    }
}

EMSCRIPTEN_KEEPALIVE void minitone303_all_notes_off(part_t *s)
{
    if (!s)
        return;
    memset(s->held, 0, sizeof s->held);
    if (s->v.active) {
        s->v.gate = 0;
        s->v.stage = 3;
    }
}

/* Tracker pitch effects: the oscillator at `mul` times the note's rate (glide kept), until set back to 1. No retrigger. */
EMSCRIPTEN_KEEPALIVE void minitone303_set_pitch(part_t *s, float mul)
{
    if (s && mul > 0.f)
        s->bend = mul;
}

EMSCRIPTEN_KEEPALIVE void minitone303_set_param(part_t *s, int id, float val)
{
    int x;
    if (!s || id < 0 || id >= P_COUNT)
        return;
    x = (int)lroundf(val);
    s->t.p[id] = (int16_t)(x < 0 ? 0 : x > 127 ? 127 : x);
    if (id == P_E0)
        s->t.p[id] &= 1;
    if (id == P_LEGATO)
        s->t.p[id] = s->t.p[id] ? 1 : 0;
}

EMSCRIPTEN_KEEPALIVE float minitone303_get_param(part_t *s, int id)
{
    return s && id >= 0 && id < P_COUNT ? (float)s->t.p[id] : 0.f;
}

EMSCRIPTEN_KEEPALIVE int minitone303_get_num_params(void) { return P_COUNT; }

EMSCRIPTEN_KEEPALIVE int minitone303_get_active_voices(part_t *s) { return s && s->v.active ? 1 : 0; }

/* 0 the filter envelope, 1 the amplitude envelope, 2 the accent sweep (all 0..1), 3 the note */
EMSCRIPTEN_KEEPALIVE float minitone303_get_tele(part_t *s, int i)
{
    if (!s)
        return 0.f;
    switch (i) {
    case 0: return (float)s->v.s[4] / 16777216.0f;
    case 1: return (float)s->v.env / 16777216.0f;
    case 2: return (float)s->v.s[5] / 16777216.0f;
    case 3: return (float)s->v.note;
    default: return 0.f;
    }
}
