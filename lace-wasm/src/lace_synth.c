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
#include "fx.h"
#include "efx.h"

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
    LP_CUTOFF,     /* 0..1: upstream TP_CUT / 127, the voice's 24 dB low-pass (lib.py default filter ("lp24", 127, 0, 64, 64)) */
    LP_RESONANCE,  /* 0..1: TP_RES / 127 */
    LP_DELAY_SEND, /* 0..1: TP_SEND1 / 127, into FX I (the default project's delay) */
    LP_REVERB_SEND,/* 0..1: TP_SEND2 / 127, into FX II (the default project's lush S reverb) */
    LP_FTYPE,      /* 0..5: TP_FTYPE lp24 ladder lp12 hp12 bp12 off */
    LP_FENV,       /* 0..1: TP_FENV / 127, 64/127 none (bipolar, +-6 octaves) */
    LP_FATTACK,    /* 0..1: the filter envelope, same knob law as the amp envelope */
    LP_FDECAY,
    LP_FSUSTAIN,
    LP_FRELEASE,
    LP_KEYTRACK,   /* 0..1: TP_KTRK / 127 */
    LP_PAN,        /* 0..1: TP_PAN / 127, 64/127 centre */
    LP_OCTAVE,     /* 0..4: TP_OCT, 2 = no shift */
    LP_LOWCUT,     /* 0..1: TP_HPF / 127, 0 off */
    LP_MODE,       /* 0..3: TP_MODE poly mono legato retrig */
    LP_GLIDE,      /* 0..1: TP_PORTA / 127, every mode (synth.c note_on: a new voice glides from the last key) */
    /* the track LFO (synth.c 4496-4600, NOLFO): upstream overloads its knobs per type; here each meaning has its own
     * param: LP_LFADE is wobble's control knob and drift's shape knob (fade_secs), LP_LVOL wobble's dest byte */
    LP_LTYPE,      /* 0..3: off wave wobble drift (pump not ported: it ducks on other tracks' hits) */
    LP_LRATE,      /* 0..1: rate byte / 127, efx_lfo_hz */
    LP_LAMT,       /* 0..1: amount byte / 127, 64 none (wave, wobble: bipolar) */
    LP_LDEST,      /* 0..7: synth env filter voice, then the same four free running (no retrigger) */
    LP_LCTRL,      /* 0..6: the control within the module */
    LP_LSHAPE,     /* 0..4: wave square sine up down random; wobble sine saw exp square blip */
    LP_LFADE,      /* 0..1: fade byte / 127, 64 none, below fades in, above fades out */
    LP_LVOL,       /* 0..1: wobble's volume byte / 127, 64 none */
    LP_ME1TARGET,  /* 0..13: off pitch bright damp position stretch spread hardness cutoff res fenv ktrk pan lowcut */
    LP_ME1A, LP_ME1D, LP_ME1S, LP_ME1R, LP_ME1AMT, LP_ME1LOOP,
    LP_ME2TARGET,
    LP_ME2A, LP_ME2D, LP_ME2S, LP_ME2R, LP_ME2AMT, LP_ME2LOOP,
    LP_CTYPE,      /* 0..7: character off drive fold crush ring tilt tape sampler (char_prep, synth.c 4885) */
    LP_CAMT, LP_CTONE, LP_CMIX,
    LP_BEND,       /* 0..8: pitch-bend range in semitones, 8 = 12 */
    LP_NUM
};
#define NV CN_SLOTS

enum { EV_OFF, EV_ATTACK, EV_DECAY, EV_SUSTAIN, EV_RELEASE };

typedef struct {
    voice_t v;
    int note, held, stage, pos, fstage;
    float level, flevel, pitch;                  /* pitch: the gliding key (synth.c v->pitch) */
    uint32_t age;
    float q[LP_NUM];                             /* the params after LFO, mod envelopes and bend, once per chunk */
    float cents, lg, tsec;                       /* pitch offset, LFO gain (wobble), seconds since the strike */
    int mst[2];                                  /* the mod envelopes' stages and levels */
    float mlv[2];
    float cx[8], cz[8], cin[3];                  /* the character stage: coefficients, states, cached inputs */
    int ctype, cin_type;
} lvoice_t;

typedef struct {
    float p[LP_NUM];
    lvoice_t vc[NV];
    uint32_t clock;
    float flt[NV][8];                            /* the voices' filter states, L f[0..3], R f[4..7] (synth.c v->f) */
    float fc[NV][8];                             /* their coefficients a1 a2 a3 b1 b2 b3 kq, hpk (synth.c v->a1..b3) */
    float hp[NV][4];                             /* the low cut's states, L 0..1, R 2..3 (synth.c v->hp) */
    int stack[16], ns;                           /* mono modes: the held keys, newest last (synth.c 4119) */
    float lfo_ph, lfo_sh, lfo_sm, bend, last_pitch;
    uint32_t rng;
} lace_t;

/* the two sends, as the LOOM-8 default project sets them (app/project.c), same as tulle_synth.c: FX I the delay at
 * its defaults, high-pass 40; FX II lush S (size 64, decay 64, tone 56, damp 48), high-pass 52; returns at unity,
 * wet only (app/engine.c fx_process into the return) */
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

/* upstream lace.py's "lace" preset (EG_DEF {0, 64, 50, 30}, x (mallet, 64, 64, 80), amp (0, 64, 127, 90), volume 110,
 * filter lp24 127 / 0 (lib.py's default), sends (0, 30)) */
static const float DEFAULTS[LP_NUM] = {0.0f, 64.0f / 127.0f, 50.0f / 127.0f, 30.0f / 127.0f, 0.0f, 64.0f / 127.0f,
                                       64.0f / 127.0f, 80.0f / 127.0f, 0.0f, 64.0f / 127.0f, 1.0f, 90.0f / 127.0f,
                                       110.0f / 127.0f, 1.0f, 0.0f, 0.0f, 30.0f / 127.0f,
                                       /* synth.c tp_info defaults: lp24, fenv 64, fenv A0 D60 S0 R40, ktrk 64, pan 64,
                                        * octave 2, hpf 0, poly, porta 0 */
                                       0.0f, 64.0f / 127.0f, 0.0f, 60.0f / 127.0f, 0.0f, 40.0f / 127.0f, 64.0f / 127.0f,
                                       64.0f / 127.0f, 2.0f, 0.0f, 0.0f, 0.0f,
                                       /* NOLFO: off, rate 3, amount 64, filter cutoff, shape sine; fade, volume none */
                                       0.0f, 3.0f / 127.0f, 64.0f / 127.0f, 2.0f, 0.0f, 1.0f, 64.0f / 127.0f, 64.0f / 127.0f,
                                       /* NOMENV: off, A0 D64 S0 R64, amount 64, no loop */
                                       0.0f, 0.0f, 64.0f / 127.0f, 0.0f, 64.0f / 127.0f, 64.0f / 127.0f, 0.0f,
                                       0.0f, 0.0f, 64.0f / 127.0f, 0.0f, 64.0f / 127.0f, 64.0f / 127.0f, 0.0f,
                                       /* character off, amount 64, tone 64, mix 127; bend 2 */
                                       0.0f, 64.0f / 127.0f, 64.0f / 127.0f, 1.0f, 2.0f};

static int pint(lace_t *s, int k, int hi)
{
    int v = (int)(s->p[k] + 0.5f);
    return v < 0 ? 0 : v > hi ? hi : v;
}
static float key_of(lace_t *s, lvoice_t *b)
{
    return b->pitch + 12.0f * (float)(pint(s, LP_OCTAVE, 4) - 2) + b->cents * 0.01f;
}

static float knob_sec(float k) { return 0.001f * exp2f(13.0f * k); }   /* 1 ms .. 8 s, as braids_synth.c */

static void voice_config(lace_t *s, lvoice_t *b)
{
    cfg_t *c = &b->v.c;
    c->ek[0] = (float)(int)(b->q[LP_MATERIAL] + 0.5f);
    c->e[1] = b->q[LP_BRIGHT];
    c->e[2] = b->q[LP_DAMP];
    c->e[3] = b->q[LP_POSITION];
    c->ex[10] = (float)(int)(b->q[LP_EXCITER] + 0.5f);
    c->ex[11] = b->q[LP_STRETCH] * 127.0f;
    c->ex[12] = b->q[LP_SPREAD] * 127.0f;
    c->ex[13] = b->q[LP_HARDNESS] * 127.0f;
    c->freq = 440.0f * exp2f((key_of(s, b) - 69.0f) * (1.0f / 12.0f));
}

void *lace_create(float sample_rate)
{
    lace_t *s = (lace_t *)calloc(1, sizeof(lace_t));
    int i;
    if (!s) return 0;
    braids_sr = sample_rate > 0.0f ? sample_rate : 48000.0f;
    memcpy(s->p, DEFAULTS, sizeof(DEFAULTS));
    s->rng = 0x2545F491u;
    fx_start();                                  /* (after braids_sr: the effects read it) */
    for (i = 0; i < NV; i++) {
        s->vc[i].v.tws = (uint8_t)i;
        s->vc[i].v.rng = 0x9E3779B9u * (uint32_t)(i + 1);
    }
    return s;
}

void lace_destroy(void *h) { free(h); }

void lace_note_off(void *h, int note);

static int lfo_type(lace_t *s) { return pint(s, LP_LTYPE, 3); }
enum { LF_OFF, LF_WAVE, LF_WOBBLE, LF_DRIFT };

/* synth.c note_on: the LFO restarts its phase when its raw dest byte is under 4 (a retriggering module; wobble's
 * dest byte is its volume) */
static void lfo_note(lace_t *s)
{
    int t = lfo_type(s);
    float raw = t == LF_WOBBLE ? s->p[LP_LVOL] * 127.0f : s->p[LP_LDEST];
    if (t != LF_OFF && raw < 3.5f) { s->lfo_ph = 0.0f; s->lfo_sm = s->lfo_sh; }
}

static void strike(lace_t *s, lvoice_t *b, int note, int velocity)
{
    int i = (int)(b - s->vc);
    float ms = s->p[LP_GLIDE] * 127.0f;
    b->note = note;
    /* synth.c note_on: with porta on, every new voice glides from the last key played, in every mode */
    b->pitch = ms * ms * 0.125f > 0.5f && s->last_pitch > 0.0f ? s->last_pitch : (float)note;
    s->last_pitch = (float)note;
    memcpy(b->q, s->p, sizeof b->q);
    b->cents = 0.0f;
    b->lg = 1.0f;
    b->tsec = 0.0f;
    b->mst[0] = b->mst[1] = EV_ATTACK;
    b->mlv[0] = b->mlv[1] = 0.0f;
    memset(b->cz, 0, sizeof b->cz);
    memset(b->cin, 0, sizeof b->cin);
    b->ctype = -1;
    b->cin_type = -1;
    lfo_note(s);
    voice_config(s, b);
    b->v.vel = (float)velocity * (1.0f / 127.0f);
    b->v.amp.stage = 1;
    b->v.amp.level = 1.0f;
    lc_init(&b->v);
    b->held = 1;
    b->stage = EV_ATTACK;
    b->fstage = EV_ATTACK;
    b->level = 0.0f;
    b->flevel = 0.0f;
    b->pos = 0;
    memset(s->flt[i], 0, sizeof s->flt[0]);
    memset(s->hp[i], 0, sizeof s->hp[0]);
    b->age = ++s->clock;
}

static void stack_drop(lace_t *s, int note)
{
    int i, j = 0;
    for (i = 0; i < s->ns; i++)
        if (s->stack[i] != note) s->stack[j++] = s->stack[i];
    s->ns = j;
}

void lace_note_on(void *h, int note, int velocity)
{
    lace_t *s = (lace_t *)h;
    lvoice_t *b = 0;
    int i, mode;
    if (!s) return;
    if (velocity <= 0) { lace_note_off(h, note); return; }
    mode = pint(s, LP_MODE, 3);
    if (mode != 0) {
        /* synth.c 4119-4160: one voice, the new key glides in; mono and retrig restart the envelopes (retrig from
         * zero), legato only from silence or release. lace is struck from silence only: on a sounding voice upstream
         * keeps the resonator ringing (lc_init would clear its slot) */
        b = &s->vc[0];
        stack_drop(s, note);
        if (s->ns < 16) s->stack[s->ns++] = note;
        if (b->stage == EV_OFF) { strike(s, b, note, velocity); return; }
        b->note = note;
        b->held = 1;
        b->v.vel = (float)velocity * (1.0f / 127.0f);
        b->age = ++s->clock;
        s->last_pitch = (float)note;
        if (mode == 2 && b->stage != EV_RELEASE) return;
        lfo_note(s);
        b->tsec = 0.0f;
        b->stage = EV_ATTACK;
        b->fstage = EV_ATTACK;
        b->mst[0] = b->mst[1] = EV_ATTACK;
        if (mode == 3) { b->level = 0.0f; b->flevel = 0.0f; }
        return;
    }
    for (i = 0; i < NV && !b; i++)               /* same key again: restrike its voice */
        if (s->vc[i].stage != EV_OFF && s->vc[i].note == note) b = &s->vc[i];
    for (i = 0; i < NV && !b; i++)
        if (s->vc[i].stage == EV_OFF) b = &s->vc[i];
    if (!b) {                                    /* steal the oldest */
        b = &s->vc[0];
        for (i = 1; i < NV; i++)
            if (s->vc[i].age < b->age) b = &s->vc[i];
    }
    strike(s, b, note, velocity);
}

static void release(lvoice_t *b)
{
    b->held = 0;
    if (b->stage != EV_OFF) b->stage = EV_RELEASE;
    if (b->fstage != EV_OFF) b->fstage = EV_RELEASE;
    if (b->mst[0] != EV_OFF) b->mst[0] = EV_RELEASE;
    if (b->mst[1] != EV_OFF) b->mst[1] = EV_RELEASE;
}

void lace_note_off(void *h, int note)
{
    lace_t *s = (lace_t *)h;
    int i;
    if (!s) return;
    stack_drop(s, note);
    if (pint(s, LP_MODE, 3) != 0 && s->vc[0].held && s->vc[0].note == note && s->ns > 0) {
        s->vc[0].note = s->stack[s->ns - 1];     /* back to the last held key (synth.c 4230) */
        return;
    }
    for (i = 0; i < NV; i++)
        if (s->vc[i].held && s->vc[i].note == note) release(&s->vc[i]);
}

void lace_all_notes_off(void *h)
{
    lace_t *s = (lace_t *)h;
    int i;
    if (!s) return;
    s->ns = 0;
    for (i = 0; i < NV; i++) {
        s->vc[i].held = 0;
        s->vc[i].stage = EV_OFF;
        s->vc[i].fstage = EV_OFF;
        s->vc[i].level = 0.0f;
        s->vc[i].flevel = 0.0f;
        s->vc[i].mst[0] = s->vc[i].mst[1] = EV_OFF;
    }
}

void lace_set_bend(void *h, float amount)
{
    lace_t *s = (lace_t *)h;
    if (s) s->bend = amount < -1.0f ? -1.0f : amount > 1.0f ? 1.0f : amount;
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

/* one sample of an envelope (amp or filter): linear attack, exponential decay and release (braids_synth.c's) */
static float env_step(int *stage, float *level, const float *adsr)
{
    float sr = braids_sr;
    switch (*stage) {
    case EV_ATTACK:
        *level += 1.0f / (knob_sec(adsr[0]) * sr);
        if (*level >= 1.0f) { *level = 1.0f; *stage = EV_DECAY; }
        break;
    case EV_DECAY: {
        float sl = adsr[2];
        *level = sl + (*level - sl) * expf(-5.0f / (knob_sec(adsr[1]) * sr));
        if (*level - sl < 1e-4f) *stage = EV_SUSTAIN;
        break;
    }
    case EV_SUSTAIN:
        *level = adsr[2];
        break;
    case EV_RELEASE:
        *level *= expf(-5.0f / (knob_sec(adsr[3]) * sr));
        if (*level < 1e-4f) { *level = 0.0f; *stage = EV_OFF; }
        break;
    default: break;
    }
    return *level;
}

enum { FT_LP24, FT_LADDER, FT_LP12, FT_HP12, FT_BP12, FT_OFF };

/* the voice filter, app/dsp/synth.c: cutoff in octaves over 50 Hz (cut * 8.64/127 + ktrk/127 * (pitch - 60) / 12
 * + the filter envelope * (fenv - 64) * 6/64 * (0.5 + 0.5 vel)), the SVF coefficients (a1 a2 a3, lp24's second
 * stage b1 b2 b3 at Q sqrt2, kq) and the ladder's (b1 = 1 - exp(-2 pi hz / SR) at most 0.9, kres = 4 res,
 * compensation 1 + kres / 4) as synth.c and tulle_synth.c; the low cut's hpk (TP_HPF, 20 Hz * 2^(hv * 6.64/127)) */
static void flt_coefs(lace_t *s, int i)
{
    const float hk = 1.41421356f;
    lvoice_t *b = &s->vc[i];
    float *c = s->fc[i], g, hz, hv = b->q[LP_LOWCUT] * 127.0f;
    float fenv_oct = (b->q[LP_FENV] * 127.0f - 64.0f) * (6.0f / 64.0f) * (0.5f + 0.5f * b->v.vel);
    float cut_oct = b->q[LP_CUTOFF] * 127.0f * (8.64385619f / 127.0f)
                    + b->q[LP_KEYTRACK] * (key_of(s, b) - 60.0f) * (1.0f / 12.0f) + b->flevel * fenv_oct;
    float res = fm_clampf(b->q[LP_RESONANCE], 0.0f, 1.0f), kq = 2.0f * fm_exp2f(-res * 4.3f);   /* Q 0.5 .. 10 */
    c[7] = hv > 0.5f ? 1.0f - expf(-2.0f * FM_PI * 20.0f * exp2f(hv * (6.64f / 127.0f)) * INV_SR) : 0.0f;
    hz = 50.0f * fm_exp2f(cut_oct);
    hz = hz > 20000.0f ? 20000.0f : hz < 50.0f ? 50.0f : hz;
    if (pint(s, LP_FTYPE, 5) == FT_LADDER) {
        c[0] = fm_minf(1.0f - expf(-2.0f * FM_PI * hz * INV_SR), 0.9f);
        c[1] = res * 4.0f;
        c[2] = 1.0f + c[1] * 0.25f;
        return;
    }
    g = tanf(FM_PI * fm_minf(hz, 0.45f * SY_SR) * INV_SR);
    c[0] = 1.0f / (1.0f + g * (g + kq));
    c[1] = g * c[0];
    c[2] = g * c[1];
    c[3] = 1.0f / (1.0f + g * (g + hk));
    c[4] = g * c[3];
    c[5] = g * c[4];
    c[6] = kq;
}

static float soft3(float x)
{
    x = x > 1.5f ? 1.5f : x < -1.5f ? -1.5f : x;
    return x - x * x * x * (4.0f / 27.0f);
}

/* synth.c low_cut: a 12 dB high-pass, x less its one-pole low, twice */
static void low_cut(float k, float *h, float *x, int n)
{
    float a = h[0], b = h[1];
    int j;
    for (j = 0; j < n; j++) {
        float u;
        a += k * (x[j] - a);
        u = x[j] - a;
        b += k * (u - b);
        x[j] = u - b;
    }
    h[0] = fm_flush(a);
    h[1] = fm_flush(b);
}

static void flt_loop(int t, const float *c, float *f, float *x, int k)
{
    float f0 = f[0], f1 = f[1], f2 = f[2], f3 = f[3];
    int j;
    if (t == FT_OFF) return;
    if (t == FT_LADDER) {
        const float b1 = c[0], kres = c[1], comp = c[2];
        for (j = 0; j < k; j++) {
            float in = x[j] - kres * soft3(f3);
            f0 += b1 * (in - f0);
            f1 += b1 * (f0 - f1);
            f2 += b1 * (f1 - f2);
            f3 += b1 * (f2 - f3);
            x[j] = f3 * comp;
        }
    } else {
        const float a1 = c[0], a2 = c[1], a3 = c[2], b1 = c[3], b2 = c[4], b3 = c[5], kq = c[6];
        for (j = 0; j < k; j++) {
            float y;
            float t3 = x[j] - f1, t1 = a1 * f0 + a2 * t3, t2 = f1 + a2 * f0 + a3 * t3;
            f0 = 2.0f * t1 - f0;
            f1 = 2.0f * t2 - f1;
            y = t == FT_HP12 ? x[j] - kq * t1 - t2 : t == FT_BP12 ? kq * t1 : t2;
            if (t == FT_LP24) {
                float w3 = y - f3, w1 = b1 * f2 + b2 * w3, w2 = f3 + b2 * f2 + b3 * w3;
                f2 = 2.0f * w1 - f2;
                f3 = 2.0f * w2 - f3;
                y = w2;
            }
            x[j] = y;
        }
    }
    f[0] = fm_flush(f0);
    f[1] = fm_flush(f1);
    f[2] = fm_flush(f2);
    f[3] = fm_flush(f3);
}

/* ---- modulation, once per SY_CHUNK per voice (synth.c's control rate) ---- */
#define LACE_BPM 120.0f   /* shortcut: no host tempo reaches the wrapper; synced LFO rates assume 120 BPM until one does */

/* synth.c fade_secs: under 64 fade in over (64-v)*3/64 s, over 64 fade out over (127-v)*3/63 s (at least 0.05) */
static float lfo_env(float byte, float tsec)
{
    float in = byte < 64.0f ? (64.0f - byte) * 3.0f / 64.0f : 0.0f;
    float out = byte > 64.0f ? fm_maxf((127.0f - byte) * 3.0f / 63.0f, 0.05f) : 0.0f;
    return in > 0.0f ? fm_minf(tsec / in, 1.0f) : out > 0.0f ? fm_maxf(1.0f - tsec / out, 0.0f) : 1.0f;
}

static void lfo_advance(lace_t *s, int n)
{
    float dph;
    if (lfo_type(s) == LF_OFF) return;
    dph = efx_lfo_hz((int)(s->p[LP_LRATE] * 127.0f + 0.5f), LACE_BPM) * (float)n / braids_sr;
    s->lfo_ph += dph;
    if (s->lfo_ph >= 1.0f) { s->lfo_ph -= (float)(int)s->lfo_ph; s->lfo_sh = frand(&s->rng); }
    if (lfo_type(s) == LF_DRIFT) s->lfo_sm += (s->lfo_sh - s->lfo_sm) * fm_minf(4.0f * dph, 1.0f);
}

/* synth.c lfo_wave_value (wave) and lfo_wave_trem (wobble) */
static float lfo_wave(lace_t *s, int shape)
{
    float ph = s->lfo_ph;
    if (shape == 4) return s->lfo_sh;
    switch (shape & 3) {
    case 0: return ph < 0.5f ? 1.0f : -1.0f;
    case 2: return 2.0f * ph - 1.0f;
    case 3: return 1.0f - 2.0f * ph;
    default: return sinf(2.0f * FM_PI * ph);
    }
}
static float lfo_trem(lace_t *s, int shape)
{
    float ph = s->lfo_ph;
    switch (shape) {
    case 1: return 1.0f - 2.0f * ph;
    case 2: return 2.0f * exp2f(-8.0f * ph) - 1.0f;
    case 3: return ph < 0.5f ? 1.0f : -1.0f;
    case 4: return ph < 0.08f ? 1.0f : -1.0f;
    default: return sinf(2.0f * FM_PI * ph);
    }
}

/* add a byte offset to a param (material in its raw steps 0..NLACE-1, the rest as byte/127) */
static void q_add(lvoice_t *b, int k, float byte)
{
    if (k == LP_MATERIAL) b->q[k] = fm_clampf(b->q[k] + byte * (float)(NLACE - 1) / 127.0f, 0.0f, (float)(NLACE - 1));
    else b->q[k] = fm_clampf(b->q[k] + byte * (1.0f / 127.0f), 0.0f, 1.0f);
}

/* the LFO's targets [module][control] (synth.c lfo targets); -1 pitch, -2 none */
static const int LFO_TGT[4][7] = {
    {LP_MATERIAL, LP_BRIGHT, LP_DAMP, LP_POSITION, LP_STRETCH, LP_SPREAD, LP_HARDNESS},
    {LP_ATTACK, LP_DECAY, LP_SUSTAIN, LP_RELEASE, -2, -2, -2},
    {LP_CUTOFF, LP_RESONANCE, LP_FENV, LP_KEYTRACK, LP_LOWCUT, -2, -2},
    {LP_VOLUME, -1, LP_PAN, LP_CAMT, -2, -2, -2},
};
/* the mod envelopes' targets 1..13 (lace's valid list); -1 pitch */
static const int ME_TGT[14] = {-2, -1, LP_BRIGHT, LP_DAMP, LP_POSITION, LP_STRETCH, LP_SPREAD, LP_HARDNESS,
                               LP_CUTOFF, LP_RESONANCE, LP_FENV, LP_KEYTRACK, LP_PAN, LP_LOWCUT};

static void mod_to(lvoice_t *b, int k, float byte)
{
    if (k == -1) b->cents += byte * (1200.0f / 127.0f);
    else if (k >= 0) q_add(b, k, byte);
}

/* synth.c me_coef: v 0..1 a time knob, 1 ms * 2^(v*13.29) */
static float me_coef(float v, float k)
{
    return exp2f(-k * 1.4427f * (float)SY_CHUNK / (0.001f * exp2f(v * 13.2877f) * braids_sr));
}

static void menv_step(lace_t *s, lvoice_t *b, int e)
{
    const float *m = &s->p[e ? LP_ME2TARGET : LP_ME1TARGET];
    int tgt = (int)(m[0] + 0.5f), *st = &b->mst[e];
    float *lv = &b->mlv[e];
    switch (*st) {
    case EV_ATTACK:
        *lv += 1.0f - me_coef(m[1], 1.0f);
        if (*lv >= 1.0f) { *lv = 1.0f; *st = EV_DECAY; }
        break;
    case EV_DECAY:
        *lv = m[3] + (*lv - m[3]) * me_coef(m[2], 6.9f);
        if (*lv <= m[3] + 1e-4f) *st = EV_SUSTAIN;
        break;
    case EV_SUSTAIN:
        *lv = m[3];
        if (m[6] > 0.5f && b->held) *st = EV_ATTACK;   /* loop: back to the attack while held */
        break;
    case EV_RELEASE:
        *lv *= me_coef(m[4], 6.9f);
        if (*lv < 1e-4f) { *lv = 0.0f; *st = EV_OFF; }
        break;
    default: break;
    }
    if (tgt > 0 && tgt < 14) mod_to(b, ME_TGT[tgt], *lv * (m[5] * 127.0f - 64.0f) / 63.0f * 127.0f);
}

static void voice_mod(lace_t *s, lvoice_t *b)
{
    int t = lfo_type(s), semi = pint(s, LP_BEND, 8);
    memcpy(b->q, s->p, sizeof b->q);
    b->cents = s->bend * (float)(semi >= 8 ? 12 : semi) * 100.0f;
    b->lg = 1.0f;
    if (t == LF_WAVE || t == LF_DRIFT) {
        int dm = pint(s, LP_LDEST, 7) & 3, k = LFO_TGT[dm][pint(s, LP_LCTRL, 6)];
        float amt = s->p[LP_LAMT] * 127.0f, val;
        if (t == LF_WAVE) val = lfo_wave(s, pint(s, LP_LSHAPE, 4)) * (amt - 64.0f) * (127.0f / 63.0f);
        else val = (0.5f + 0.5f * s->lfo_sm) * amt * lfo_env(s->p[LP_LFADE] * 127.0f, b->tsec);
        mod_to(b, k, val);
    } else if (t == LF_WOBBLE) {
        float lenv = lfo_env(s->p[LP_LFADE] * 127.0f, b->tsec), w = lfo_trem(s, pint(s, LP_LSHAPE, 4));
        float vib = (s->p[LP_LAMT] * 127.0f - 64.0f) * 100.0f / 63.0f, vol = (s->p[LP_LVOL] * 127.0f - 64.0f) / 63.0f;
        float gain = vol >= 0.0f ? 1.0f - vol * (0.5f - 0.5f * w) : 1.0f + vol * (0.5f + 0.5f * w);
        b->cents += w * vib * lenv;
        b->lg = 1.0f - (1.0f - gain) * lenv;
    }
    menv_step(s, b, 0);
    menv_step(s, b, 1);
}

/* synth.c char_prep: the character stage's coefficients, after the filter */
static const int CHAR_EF[8] = {EF_OFF, EF_DRIVE, EF_FOLD, EF_CRUSH, EF_RING, EF_TILT, EF_TAPE, EF_SAMPLER};

static int char_prep(lace_t *s, lvoice_t *b)
{
    int type = CHAR_EF[pint(s, LP_CTYPE, 7)];
    float a = b->q[LP_CAMT], t = b->q[LP_CTONE], f = b->v.c.freq;
    if (type != b->ctype) { memset(b->cz, 0, sizeof b->cz); b->ctype = type; b->cin_type = -1; }
    if (type == EF_OFF) return type;
    if (type == EF_TAPE) {                       /* the tape's wow, two slow sines on the pitch */
        b->cz[4] += 0.55f * (float)SY_CHUNK / braids_sr;
        b->cz[5] += 6.1f * (float)SY_CHUNK / braids_sr;
        b->cz[4] -= (float)(int)b->cz[4];
        b->cz[5] -= (float)(int)b->cz[5];
    }
    {
        int ran = b->cz[6] != 0.0f;
        if (type == EF_RING) a = efx_ring_glide(a, b->cin[0], &b->cz[6]);
        if (type != b->cin_type || a != b->cin[0] || t != b->cin[1] || f != b->cin[2]) {
            float was[3] = {b->cx[0], b->cx[1], b->cx[7]};
            efx_char_coefs(type, a, t, f, b->cx);
            b->cx[7] = b->q[LP_CMIX];
            if (type == EF_RING) { efx_ring_from(b->cx, b->cz, ran ? was : 0, SY_CHUNK); efx_ring_norm(b->cz); }
            b->cin_type = type;
            b->cin[0] = a;
            b->cin[1] = t;
            b->cin[2] = f;
        }
    }
    b->cx[7] = b->q[LP_CMIX];
    return type;
}

static void process_block(lace_t *s, float *outL, float *outR, int n)
{
    float bl[SUB], br[SUB];
    const float g1 = s->p[LP_DELAY_SEND], g2 = s->p[LP_REVERB_SEND];
    const int ft = pint(s, LP_FTYPE, 5);
    float ms = s->p[LP_GLIDE] * 127.0f;
    float gk;
    int i, k;
    ms = ms * ms * 0.125f;                       /* synth.c porta_ms: 0 .. 2 s */
    gk = ms > 0.5f ? 1.0f - expf(-(float)SY_CHUNK * 1000.0f / (ms * braids_sr)) : 1.0f;
    memset(outL, 0, sizeof(float) * (size_t)n);
    memset(outR, 0, sizeof(float) * (size_t)n);
    memset(snd, 0, sizeof snd);
    lfo_advance(s, n);
    for (i = 0; i < NV; i++) {
        lvoice_t *b = &s->vc[i];
        int done = 0;
        while (done < n && b->stage != EV_OFF) {
            int m = n - done, ct;
            float g, pan, pl, pr;
            if (b->pos == 0) {                   /* control rate: modulation, glide, knobs into the engine, prep */
                voice_mod(s, b);
                if (b->ctype == EF_TAPE)         /* synth.c: tape wow cents += x[3] * mix * (sin + 0.25 sin) */
                    b->cents += b->cx[3] * b->cx[7] * (sinf(2.0f * FM_PI * b->cz[4]) + 0.25f * sinf(2.0f * FM_PI * b->cz[5]));
                b->pitch += gk * ((float)b->note - b->pitch);
                voice_config(s, b);
                lc_prep(&b->v);
                flt_coefs(s, i);
                char_prep(s, b);
            }
            ct = b->ctype;
            /* (1 - 0.6 res): synth.c's resonance make-up; lg the wobble's tremolo */
            g = b->v.vel * b->q[LP_VOLUME] * (1.0f - 0.6f * b->q[LP_RESONANCE]) * b->lg;
            /* synth.c's equal-power pan, scaled by sqrt2 so the centre stays at unity (the port's level before the pan) */
            pan = fm_clampf((b->q[LP_PAN] * 127.0f - 64.0f) * (1.0f / 64.0f), -1.0f, 1.0f);
            pl = cosf((pan + 1.0f) * FM_PI * 0.25f) * 1.41421356f;
            pr = sinf((pan + 1.0f) * FM_PI * 0.25f) * 1.41421356f;
            if (m > SUB) m = SUB;
            if (m > SY_CHUNK - b->pos) m = SY_CHUNK - b->pos;
            lc_run(&b->v, bl, br, m);
            if (s->fc[i][7] > 0.0f) {            /* synth.c: the low cut before the filter */
                low_cut(s->fc[i][7], s->hp[i], bl, m);
                low_cut(s->fc[i][7], s->hp[i] + 2, br, m);
            }
            flt_loop(ft, s->fc[i], s->flt[i], bl, m);
            flt_loop(ft, s->fc[i], s->flt[i] + 4, br, m);
            if (ct > EF_OFF) efx_char_stage(b->cx, b->cz, ct, 1, bl, br, m);
            b->tsec += (float)m / braids_sr;
            for (k = 0; k < m; k++) {
                float e = env_step(&b->stage, &b->level, &b->q[LP_ATTACK]) * g;
                float ol = bl[k] * e * pl, orr = br[k] * e * pr, mono = (ol + orr) * 0.5f;
                env_step(&b->fstage, &b->flevel, &b->q[LP_FATTACK]);
                outL[done + k] += ol;
                outR[done + k] += orr;
                snd[0][done + k] += mono * g1;   /* synth.c: the sends post amp and pan, mono */
                snd[1][done + k] += mono * g2;
            }
            done += m;
            b->pos = (b->pos + m) % SY_CHUNK;
            if (b->v.amp.stage == ENV_OFF) { b->stage = EV_OFF; b->level = 0.0f; }   /* every mode rung out */
        }
    }
    fx_memory(FXS(0), efx_pool[0], fx_nb[0]);
    fx_memory(FXS(1), efx_pool[fx_nb[0]], fx_nb[1]);
    fx_process(FXS(0), snd[0], outL, outR, (uint32_t)n);
    fx_process(FXS(1), snd[1], outL, outR, (uint32_t)n);
}

void lace_process(void *h, float *outL, float *outR, int n)
{
    lace_t *s = (lace_t *)h;
    int o;
    if (!s) return;
    for (o = 0; o < n; o += FXN)
        process_block(s, outL + o, outR + o, n - o < FXN ? n - o : FXN);
}
