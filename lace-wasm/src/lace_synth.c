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
    LP_GLIDE,      /* 0..1: TP_PORTA / 127 (mono modes) */
    LP_NUM
};
#define NV CN_SLOTS

enum { EV_OFF, EV_ATTACK, EV_DECAY, EV_SUSTAIN, EV_RELEASE };

typedef struct {
    voice_t v;
    int note, held, stage, pos, fstage;
    float level, flevel, pitch;                  /* pitch: the gliding key (synth.c v->pitch) */
    uint32_t age;
} lvoice_t;

typedef struct {
    float p[LP_NUM];
    lvoice_t vc[NV];
    uint32_t clock;
    float flt[NV][8];                            /* the voices' filter states, L f[0..3], R f[4..7] (synth.c v->f) */
    float fc[NV][8];                             /* their coefficients a1 a2 a3 b1 b2 b3 kq, hpk (synth.c v->a1..b3) */
    float hp[NV][4];                             /* the low cut's states, L 0..1, R 2..3 (synth.c v->hp) */
    int stack[16], ns;                           /* mono modes: the held keys, newest last (synth.c 4119) */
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
                                       64.0f / 127.0f, 2.0f, 0.0f, 0.0f, 0.0f};

static int pint(lace_t *s, int k, int hi)
{
    int v = (int)(s->p[k] + 0.5f);
    return v < 0 ? 0 : v > hi ? hi : v;
}
static float key_of(lace_t *s, lvoice_t *b) { return b->pitch + 12.0f * (float)(pint(s, LP_OCTAVE, 4) - 2); }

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
    c->freq = 440.0f * exp2f((key_of(s, b) - 69.0f) * (1.0f / 12.0f));
}

void *lace_create(float sample_rate)
{
    lace_t *s = (lace_t *)calloc(1, sizeof(lace_t));
    int i;
    if (!s) return 0;
    braids_sr = sample_rate > 0.0f ? sample_rate : 48000.0f;
    memcpy(s->p, DEFAULTS, sizeof(DEFAULTS));
    fx_start();                                  /* (after braids_sr: the effects read it) */
    for (i = 0; i < NV; i++) {
        s->vc[i].v.tws = (uint8_t)i;
        s->vc[i].v.rng = 0x9E3779B9u * (uint32_t)(i + 1);
    }
    return s;
}

void lace_destroy(void *h) { free(h); }

void lace_note_off(void *h, int note);

static void strike(lace_t *s, lvoice_t *b, int note, int velocity)
{
    int i = (int)(b - s->vc);
    b->note = note;
    b->pitch = (float)note;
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
        if (mode == 2 && b->stage != EV_RELEASE) return;
        b->stage = EV_ATTACK;
        b->fstage = EV_ATTACK;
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
    float *c = s->fc[i], g, hz, hv = s->p[LP_LOWCUT] * 127.0f;
    float fenv_oct = (s->p[LP_FENV] * 127.0f - 64.0f) * (6.0f / 64.0f) * (0.5f + 0.5f * b->v.vel);
    float cut_oct = s->p[LP_CUTOFF] * 127.0f * (8.64385619f / 127.0f)
                    + s->p[LP_KEYTRACK] * (key_of(s, b) - 60.0f) * (1.0f / 12.0f) + b->flevel * fenv_oct;
    float res = fm_clampf(s->p[LP_RESONANCE], 0.0f, 1.0f), kq = 2.0f * fm_exp2f(-res * 4.3f);   /* Q 0.5 .. 10 */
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

static void process_block(lace_t *s, float *outL, float *outR, int n)
{
    float bl[SUB], br[SUB];
    const float g1 = s->p[LP_DELAY_SEND], g2 = s->p[LP_REVERB_SEND];
    /* synth.c's equal-power pan, scaled by sqrt2 so the centre stays at unity (the port's level before the pan) */
    const float pan = fm_clampf((s->p[LP_PAN] * 127.0f - 64.0f) * (1.0f / 64.0f), -1.0f, 1.0f);
    const float pl = cosf((pan + 1.0f) * FM_PI * 0.25f) * 1.41421356f, pr = sinf((pan + 1.0f) * FM_PI * 0.25f) * 1.41421356f;
    const int ft = pint(s, LP_FTYPE, 5), mono_mode = pint(s, LP_MODE, 3) != 0;
    float ms = s->p[LP_GLIDE] * 127.0f;
    float gk;
    int i, k;
    ms = ms * ms * 0.125f;                       /* synth.c porta_ms: 0 .. 2 s */
    gk = mono_mode && ms > 0.5f ? 1.0f - expf(-(float)SY_CHUNK * 1000.0f / (ms * braids_sr)) : 1.0f;
    memset(outL, 0, sizeof(float) * (size_t)n);
    memset(outR, 0, sizeof(float) * (size_t)n);
    memset(snd, 0, sizeof snd);
    for (i = 0; i < NV; i++) {
        lvoice_t *b = &s->vc[i];
        int done = 0;
        while (done < n && b->stage != EV_OFF) {
            int m = n - done;
            /* (1 - 0.6 res): synth.c's resonance make-up */
            float g = b->v.vel * s->p[LP_VOLUME] * (1.0f - 0.6f * s->p[LP_RESONANCE]);
            if (b->pos == 0) {                   /* control rate: glide, knobs into the engine, prep */
                b->pitch += gk * ((float)b->note - b->pitch);
                voice_config(s, b);
                lc_prep(&b->v);
                flt_coefs(s, i);
            }
            if (m > SUB) m = SUB;
            if (m > SY_CHUNK - b->pos) m = SY_CHUNK - b->pos;
            lc_run(&b->v, bl, br, m);
            if (s->fc[i][7] > 0.0f) {            /* synth.c: the low cut before the filter */
                low_cut(s->fc[i][7], s->hp[i], bl, m);
                low_cut(s->fc[i][7], s->hp[i] + 2, br, m);
            }
            flt_loop(ft, s->fc[i], s->flt[i], bl, m);
            flt_loop(ft, s->fc[i], s->flt[i] + 4, br, m);
            for (k = 0; k < m; k++) {
                float e = env_step(&b->stage, &b->level, &s->p[LP_ATTACK]) * g;
                float ol = bl[k] * e * pl, orr = br[k] * e * pr, mono = (ol + orr) * 0.5f;
                env_step(&b->fstage, &b->flevel, &s->p[LP_FATTACK]);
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
