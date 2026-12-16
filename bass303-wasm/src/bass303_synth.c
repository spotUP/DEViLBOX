/* SPDX-License-Identifier: GPL-3.0-only */
/* DEViLBOX wrapper around bass303.c (LOOM-8's acid engine by Charles Vestal: X0X's C port of Robin Schmidt's Open303,
 * GPL-3.0-only). One monophonic 303 voice at the AudioContext's rate, voiced as LOOM-8's acid_run (app/dsp/synth.c):
 * velocity >= ACID_ACCENT (112) is an accent, a note played while another key is held slides to it (legato), and
 * letting go of the sounding key while others are held slides back to the last one still down (last-note priority).
 * Parameters are 0..1 floats in BASS303_* order, scaled to each pot's 0..bass303_max(i). The engine renders mono;
 * the wrapper copies it to both channels. Always oversampled (bass303_set_lite 0): a browser has the headroom. */
#include <stdlib.h>
#include <string.h>
#include "bass303.h"

float bass303_sr = 48000.0f;

#define ACID_ACCENT 112   /* synth.h: velocity from which a note is accented */
#define ACID_VOL 118      /* synth.h: the engine's VOLUME pot, set once at init */
#define MAX_HELD 16

typedef struct {
    bass303_t b;
    float p[BASS303_NPARAMS];
    int held[MAX_HELD], nheld, sounding;
    float tmp[BASS303_MAX_BLOCK];
} acid_t;

/* upstream acid.py "acid line": wave SAW, accent 80, slide 21, tune 64, amp (32, 50, 7, 51),
 * filter cutoff 55, reso 96, env mod 70, low cut 86, x (30, SOFT, 27), engine VOLUME ACID_VOL */
static const int DEFAULTS[BASS303_NPARAMS] = {
    /* CUTOFF RESO ENVMOD DECAY ACCENT WAVE TUNE VOLUME DRIVE DRVTYPE SLIDE ACCDEC SOFTATK AMPDEC FBHPF SHAPER */
    55, 96, 70, 50, 80, 0, 64, ACID_VOL, 30, 1, 21, 7, 32, 51, 86, 27};

static void push_param(acid_t *s, int i)
{
    int max = bass303_max(i);
    int v = (int)(s->p[i] * (float)max + 0.5f);
    bass303_set(&s->b, i, v < 0 ? 0 : v > max ? max : v);
}

void *bass303_create(float sample_rate)
{
    acid_t *s = (acid_t *)calloc(1, sizeof(acid_t));
    if (!s) return 0;
    bass303_sr = sample_rate;   /* before the first bass303_init: it fills the shared coefficient table */
    bass303_init(&s->b);
    bass303_set_lite(&s->b, 0);
    for (int i = 0; i < BASS303_NPARAMS; i++) {
        s->p[i] = (float)DEFAULTS[i] / (float)bass303_max(i);
        push_param(s, i);
    }
    s->sounding = -1;
    return s;
}

void bass303_destroy(void *h) { free(h); }

static void play(acid_t *s, int note, int accent, int slide)
{
    if (slide && !s->b.idle) s->b.gate = 1;   /* as acid_run: a slide after the last key let go is still a slide */
    bass303_note_on(&s->b, note, accent, slide);
    s->sounding = note;
}

void bass303_synth_note_on(void *h, int note, int velocity)
{
    acid_t *s = (acid_t *)h;
    if (velocity <= 0) return;
    int legato = s->nheld > 0;
    for (int i = 0; i < s->nheld; i++)   /* a retriggered key moves to the top of the stack */
        if (s->held[i] == note) { memmove(&s->held[i], &s->held[i + 1], (size_t)(s->nheld - i - 1) * sizeof(int)); s->nheld--; break; }
    if (s->nheld == MAX_HELD) { memmove(&s->held[0], &s->held[1], (MAX_HELD - 1) * sizeof(int)); s->nheld--; }
    s->held[s->nheld++] = note;
    play(s, note, velocity >= ACID_ACCENT, legato);
}

void bass303_synth_note_off(void *h, int note)
{
    acid_t *s = (acid_t *)h;
    for (int i = 0; i < s->nheld; i++)
        if (s->held[i] == note) { memmove(&s->held[i], &s->held[i + 1], (size_t)(s->nheld - i - 1) * sizeof(int)); s->nheld--; break; }
    if (note != s->sounding) return;
    if (s->nheld > 0) play(s, s->held[s->nheld - 1], 0, 1);
    else { bass303_note_off(&s->b); s->sounding = -1; }
}

void bass303_synth_all_notes_off(void *h)
{
    acid_t *s = (acid_t *)h;
    s->nheld = 0;
    s->sounding = -1;
    bass303_all_off(&s->b);
}

void bass303_synth_set_param(void *h, int index, float value)
{
    acid_t *s = (acid_t *)h;
    if (index < 0 || index >= BASS303_NPARAMS) return;
    s->p[index] = value < 0.0f ? 0.0f : value > 1.0f ? 1.0f : value;
    push_param(s, index);
}

float bass303_synth_get_param(void *h, int index)
{
    acid_t *s = (acid_t *)h;
    return (index >= 0 && index < BASS303_NPARAMS) ? s->p[index] : 0.0f;
}

int bass303_synth_get_num_params(void) { return BASS303_NPARAMS; }

int bass303_synth_get_active_voices(void *h) { return ((acid_t *)h)->b.idle ? 0 : 1; }

void bass303_synth_process(void *h, float *outL, float *outR, int n)
{
    acid_t *s = (acid_t *)h;
    while (n > 0) {
        int m = n < BASS303_MAX_BLOCK ? n : BASS303_MAX_BLOCK;
        bass303_render(&s->b, s->tmp, m);
        memcpy(outL, s->tmp, (size_t)m * sizeof(float));
        memcpy(outR, s->tmp, (size_t)m * sizeof(float));
        outL += m; outR += m; n -= m;
    }
}
