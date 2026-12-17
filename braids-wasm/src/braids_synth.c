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
void *bmod_create(void);
void bmod_destroy(void *h);
void bmod_trigger(void *h);
int bmod_tick(void *h, int note128, const int *q, int *pitch_out);
void bmod_output(void *h, float *buf, int n, int rate, int bits, int vca, int ad, int signature, float sample_rate);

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
    /* Upstream Braids settings (settings.h), each 0..1 mapped to the setting's value range by setting(). */
    BP_BITS,       /* BITS 0..6: 2,3,4,6,8,12,16 bit */
    BP_RATE,       /* RATE 0..6: 4K,8K,16K,24K,32K,48K,96K */
    BP_AD_ATTACK,  /* |\AT 0..15 */
    BP_AD_DECAY,   /* |\DE 0..15 */
    BP_AD_FM,      /* \FM 0..15 */
    BP_AD_TIMBRE,  /* \TIM 0..15 */
    BP_AD_COLOR,   /* \COL 0..15 */
    BP_AD_VCA,     /* \VCA 0..1 */
    BP_PITCH_RANGE,/* RANG 0..3: EXT, FREE, XTND, 440 (MIDI note drives EXT, FREE and XTND alike) */
    BP_OCTAVE,     /* OCTV 0..4: -2..+2 */
    BP_SCALE,      /* QNTZ 0..48: off, semitones, scales */
    BP_ROOT,       /* ROOT 0..11 */
    BP_FLATTEN,    /* FLAT 0..1 */
    BP_DRIFT,      /* DRFT 0..4 */
    BP_SIGNATURE,  /* SIGN 0..4 */
    BP_TRIG_DELAY, /* TDLY 0..6: none, 125 us .. 4 ms */
    /* Panel pots and CV jacks (Braids front panel). Coarse, Fine and both attenuverters are 0..1 with 0.5 = zero. */
    BP_COARSE,     /* COARSE pot: +/-24 semitones (range unverified, firmware ui.cc/cv_scaler absent) */
    BP_FINE,       /* FINE pot: +/-1 semitone */
    BP_FM_ATT,     /* FM attenuverter on the FM jack */
    BP_TIMBRE_ATT, /* MODULATION attenuverter on the TIMBRE jack */
    /* What is patched into each CV jack, raw index: 0 unpatched, 1 velocity, 2 low frequency oscillator, 3 random per note */
    BP_FM_SRC,
    BP_TIMBRE_SRC,
    BP_COLOR_SRC,
    BP_LFO_RATE,   /* 0..1: shared LFO, 0.05 Hz * 2^(rate * 10) */
    BP_MOD_DEPTH,  /* 0..1: shared depth of every jack source */
    BP_META,       /* META 0/1, raw: the FM jack selects the model instead of modulating pitch */
    BP_NUM
};
#define NLOOM (NCANE + NVOILE)
#define BRAIDS_NMODELS (NLOOM + bm_num_shapes())
#define NV CN_SLOTS

enum { EV_OFF, EV_ATTACK, EV_DECAY, EV_SUSTAIN, EV_RELEASE };

typedef struct {
    voice_t v;
    void *bm;          /* upstream MacroOscillator voice */
    void *mod;         /* upstream settings stage: AD envelope, quantizer, drift, output */
    int pitch;         /* oscillator pitch, MIDI note << 7 */
    int ad;            /* internal AD envelope value, 0..65535 */
    int delay;         /* trigger delay samples left before the strike */
    float tick;        /* 4 kHz control tick accumulator */
    int family;        /* -1 none yet, 0 cane, 1 voile, 2 upstream */
    int note, held, stage, pos;
    float level, vel;
    float rnd;         /* -1..+1, new on every note: the random-per-note jack source */
    uint32_t age;
} bvoice_t;

typedef struct {
    float p[BP_NUM];
    bvoice_t vc[NV];
    uint32_t clock, rng;
    float lfo;         /* shared LFO phase 0..1 */
} braids_t;

/* setting defaults from upstream settings.cc: 16 bit, 96K, AD decay 5, octave 0, trigger delay 125 us */
static const float DEFAULTS[BP_NUM] = {0.0f, 0.5f, 0.5f, 0.5f, 0.0f, 0.5f, 1.0f, 0.3f, 0.8f,
    1.0f, 1.0f, 0.0f, 5.0f / 15.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.5f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 1.0f / 6.0f,
    0.5f, 0.5f, 0.5f, 0.5f, 0.0f, 0.0f, 0.0f, 0.5f, 0.5f, 0.0f};
static const int SETTING_MAX[BP_NUM] = {0, 0, 0, 0, 0, 0, 0, 0, 0, 6, 6, 15, 15, 15, 15, 15, 1, 3, 4, 48, 11, 1, 4, 4, 6,
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0};

/* One CV jack source, -1..+1 (velocity 0..1), scaled by the shared depth (same sources as the Elements bridge). */
static float source(const braids_t *s, const bvoice_t *b, int index)
{
    int src = (int)(s->p[index] + 0.5f);
    float v = 0.0f;
    if (src == 1) v = b->vel;
    else if (src == 2) v = s->lfo < 0.5f ? 4.0f * s->lfo - 1.0f : 3.0f - 4.0f * s->lfo;
    else if (src == 3) v = b->rnd;
    return v * s->p[BP_MOD_DEPTH];
}

/* attenuverter pot: bipolar, quadratic, zero at noon (Mutable cv_scaler convention) */
static float attenuverter(float pot)
{
    float x = pot * 2.0f - 1.0f;
    return x < 0.0f ? -x * x : x * x;
}

/* FM jack through its attenuverter, -1..+1 */
static float fm_cv(const braids_t *s, const bvoice_t *b) { return attenuverter(s->p[BP_FM_ATT]) * source(s, b, BP_FM_SRC); }

static float clamp01(float v) { return v < 0.0f ? 0.0f : v > 1.0f ? 1.0f : v; }

/* knob 0..1 to the upstream setting value */
static int setting(const braids_t *s, int i)
{
    int v = (int)(s->p[i] * (float)SETTING_MAX[i] + 0.5f);
    return v < 0 ? 0 : v > SETTING_MAX[i] ? SETTING_MAX[i] : v;
}

static float ad_mod(const braids_t *s, const bvoice_t *b, float param, int amount)
{
    float v = param + (float)(b->ad * setting(s, amount)) * (1.0f / (32.0f * 32767.0f));
    return v > 1.0f ? 1.0f : v;
}

/* one 4 kHz upstream control tick per elapsed 1/4000 s */
static void mod_advance(braids_t *s, bvoice_t *b, int samples)
{
    int q[8] = {setting(s, BP_AD_ATTACK), setting(s, BP_AD_DECAY), setting(s, BP_AD_FM), setting(s, BP_SCALE),
                setting(s, BP_ROOT), setting(s, BP_DRIFT), setting(s, BP_FLATTEN), setting(s, BP_OCTAVE)};
    int fixed = setting(s, BP_PITCH_RANGE) == 3;
    /* Coarse and Fine sum into the V/OCT input ahead of the quantizer; FM adds after it (META off).
     * shortcut: full FM source at full attenuverter is +/-12 semitones, not the hardware's volt range. */
    float pots = (s->p[BP_COARSE] - 0.5f) * 48.0f + (s->p[BP_FINE] - 0.5f) * 2.0f;
    int note128 = fixed ? 69 << 7 : (int)(((float)b->note + pots) * 128.0f);
    int fm = fixed || (int)(s->p[BP_META] + 0.5f) ? 0 : (int)(fm_cv(s, b) * 12.0f * 128.0f);
    if (note128 < 0) note128 = 0;
    if (note128 > 16383) note128 = 16383;
    b->tick += (float)samples * (4000.0f / braids_sr);
    while (b->tick >= 1.0f) {
        b->ad = bmod_tick(b->mod, note128, q, &b->pitch);
        b->pitch += fm;
        b->tick -= 1.0f;
    }
}

static void mod_output(braids_t *s, bvoice_t *b, float *buf, int n)
{
    int bits = setting(s, BP_BITS), rate = setting(s, BP_RATE), vca = setting(s, BP_AD_VCA);
    int sig = setting(s, BP_SIGNATURE);
    if (bits == 6 && rate == 6 && !vca && !sig) return;  /* all at upstream neutral: leave the signal alone */
    bmod_output(b->mod, buf, n, rate, bits, vca, b->ad, sig, braids_sr);
}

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

/* META: the FM jack (through its attenuverter) moves the model index over the whole model list */
static int model_index(const braids_t *s, const bvoice_t *b)
{
    float meta = (int)(s->p[BP_META] + 0.5f) ? fm_cv(s, b) * (float)(BRAIDS_NMODELS - 1) : 0.0f;
    int m = (int)(s->p[BP_MODEL] + meta + 0.5f);
    return m < 0 ? 0 : m >= BRAIDS_NMODELS ? BRAIDS_NMODELS - 1 : m;
}

static float model_trim(int m) { return m < NTRIM ? exp2f(MODEL_TRIM_DB[m] * (1.0f / 6.0206f)) : 1.0f; }

/* knob 0..1 to seconds, 1 ms .. 8 s, exponential */
static float knob_sec(float k) { return 0.001f * exp2f(k * 13.0f); }

static void voice_config(braids_t *s, bvoice_t *b)
{
    int m = model_index(s, b);
    int fam;
    float timbre = clamp01(s->p[BP_TIMBRE] + attenuverter(s->p[BP_TIMBRE_ATT]) * source(s, b, BP_TIMBRE_SRC));
    float color = clamp01(s->p[BP_COLOR] + source(s, b, BP_COLOR_SRC));  /* COLOR jack has no attenuverter */
    if (m >= NLOOM) {
        b->family = 2;
        bm_config(b->bm, m - NLOOM, (float)b->pitch * (1.0f / 128.0f), ad_mod(s, b, timbre, BP_AD_TIMBRE),
                  ad_mod(s, b, color, BP_AD_COLOR));
        return;
    }
    fam = m >= NCANE;
    if (fam != b->family) {
        if (fam) vo_init(&b->v); else cn_init(&b->v);
        b->family = fam;
    }
    b->v.c.ek[0] = (float)(fam ? m - NCANE : m);
    b->v.c.freq = 440.0f * exp2f(((float)b->pitch * (1.0f / 128.0f) - 69.0f) * (1.0f / 12.0f));
    b->v.c.e[1] = ad_mod(s, b, timbre, BP_AD_TIMBRE);
    b->v.c.e[2] = ad_mod(s, b, color, BP_AD_COLOR);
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
        s->vc[i].mod = bmod_create();
        if (!s->vc[i].bm || !s->vc[i].mod) {
            for (i++; i--;) { bm_destroy(s->vc[i].bm); bmod_destroy(s->vc[i].mod); }
            free(s);
            return 0;
        }
    }
    return s;
}

void braids_destroy(void *h)
{
    braids_t *s = (braids_t *)h;
    int i;
    if (!s) return;
    for (i = 0; i < NV; i++) { bm_destroy(s->vc[i].bm); bmod_destroy(s->vc[i].mod); }
    free(s);
}

/* upstream: osc.Strike() and envelope.Trigger(ENV_SEGMENT_ATTACK) once the trigger delay has run out */
static void voice_strike(braids_t *s, bvoice_t *b)
{
    bmod_trigger(b->mod);
    mod_advance(s, b, 0);
    voice_config(s, b);
    if (b->family == 2) bm_strike(b->bm);
    else if (b->family) vo_strike(&b->v); else cn_strike(&b->v, 1);
    b->pos = 0;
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
    b->vel = (float)velocity * (1.0f / 127.0f);  /* before the strike: velocity can be a jack source */
    s->rng = s->rng * 1664525u + 1013904223u;
    b->rnd = (float)(s->rng >> 8) * (2.0f / 16777216.0f) - 1.0f;
    b->tick = 1.0f;                              /* first control tick on the strike */
    b->delay = setting(s, BP_TRIG_DELAY) ? (int)(125e-6f * (float)(1 << (setting(s, BP_TRIG_DELAY) - 1)) * braids_sr) : 0;
    if (!b->delay) voice_strike(s, b);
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
    s->lfo += 0.05f * exp2f(s->p[BP_LFO_RATE] * 10.0f) * (float)n / braids_sr;
    s->lfo -= (float)(int)s->lfo;
    for (i = 0; i < NV; i++) {
        bvoice_t *b = &s->vc[i];
        int done = 0;
        if (b->stage == EV_OFF) continue;
        if (b->delay > 0) {                      /* trigger delay: silent until the strike */
            done = b->delay < n ? b->delay : n;
            b->delay -= done;
            if (b->delay) continue;
            voice_strike(s, b);
        }
        while (done < n && b->stage != EV_OFF) {
            int m = n - done;
            int mi = model_index(s, b);
            float g = b->vel * s->p[BP_VOLUME] * model_trim(mi);
            if (b->family == 2 || mi >= NLOOM) {
                if (m > SUB) m = SUB;
                mod_advance(s, b, m);
                voice_config(s, b);
                if (b->family == 2) {
                    bm_render(b->bm, buf, m, braids_sr);
                    mod_output(s, b, buf, m);
                    for (k = 0; k < m; k++)
                        outL[done + k] += buf[k] * env_step(s, b) * g;
                    done += m;
                    continue;
                }
                b->pos = 0;  /* switched back to a braids.h model mid-note */
            }
            if (b->pos == 0) {                   /* control rate: knobs into the engine, prep, chunk */
                mod_advance(s, b, SY_CHUNK);
                voice_config(s, b);
                if (b->family) { vo_prep(&b->v); vo_chunk(&b->v); }
                else { cn_prep(&b->v); cn_chunk(&b->v); }
            }
            if (m > SUB) m = SUB;
            if (m > SY_CHUNK - b->pos) m = SY_CHUNK - b->pos;
            if (b->family) vo_run(&b->v, buf, buf, m); else cn_run(&b->v, buf, buf, m);
            mod_output(s, b, buf, m);
            for (k = 0; k < m; k++)
                outL[done + k] += buf[k] * env_step(s, b) * g;
            done += m;
            b->pos = (b->pos + m) % SY_CHUNK;
        }
    }
    memcpy(outR, outL, sizeof(float) * (size_t)n);
}
