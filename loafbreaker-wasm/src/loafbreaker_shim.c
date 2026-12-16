/* SPDX-License-Identifier: MPL-2.0 */
/* DEViLBOX wrapper around LOAF BREAKER's break engine (upstream/dsp, FLEXOR-R/loaf-breaker, based on CHOPPAH by
 * profikid). The upstream DSP sources build unchanged beside this file (their statics clash in one translation unit,
 * so each is its own, as in the firmware).
 *
 * An instrument (the worklet): the render chain is the firmware's app_render for the break alone: brk_sends,
 * brk_render, then brk_fx_process (the pads' FILTER and DUB, the echo and the reverb sends, the limiter). The kick,
 * the drums and the overlays are not played.
 *
 * Keys:  C-3 (48)          held: the break loops at the Tempo (released: stops)
 *        C-4..D#5 (60..75)  the 16 slices (brk_key: a held key loops its slice)
 *        C-2..A#2 (36..46)  the 11 pads, held (ROLL 8, ROLL 16, ROLL 32, REVERSE, FREEZE, HALF, VINYL BREAK, GATE,
 *                           RANDOM, FILTER, DUB)
 * A preset is one of the bank's breaks (data/bank.bin: the royalty-free Cyberworm Amens, tools/prep_breaks.py).
 *
 * The engine runs at BRK_SR (44.1 kHz); the output is resampled to the context rate with 4-point Hermite
 * interpolation (as dubplate_shim.c). */
#include <stddef.h>
#include <stdio.h>
#include <string.h>
#include "dsp/brk.h"
#include "dsp/brk_fx.h"
#include "dsp/brk_bank.h"
#include "loafbreaker_bank.h"            /* CH_BANK, CH_BANK_SIZE: generated from data/bank.bin by CMakeLists.txt */

#define FBLK 64
#define KEY_LOOP_NOTE 48
#define KEY_SLICE0 60
#define KEY_PAD0 36
#define MAX_BREAKS 16

enum { LP_BREAK, LP_TEMPO, LP_PITCH, LP_SWING, LP_GATE, LP_VOLUME, LP_N };
typedef struct { const char *name; int lo, hi, def; } lb_param_t;
static const lb_param_t PARAMS[LP_N] = {
    {"Break", 0, MAX_BREAKS - 1, 0},
    {"Tempo", 60, 240, 135},
    {"Pitch", -24, 24, 0},
    {"Swing", 50, 75, 50},
    {"Gate", 5, 100, 100},
    {"Volume", 0, 100, 80},
};

static int created, nbreaks, playing;
static int16_t shadow[LP_N];
static brk_break_t breaks[MAX_BREAKS];
static float step, frac;
static float wl[4], wr[4];
static float bl[FBLK], br[FBLK];
static int bpos, blen;
static float mono[FBLK], echo[FBLK], verb[FBLK];
static int16_t dub_line[176400];         /* the dub delay's line, the VST's size (CH_DUB_LEN: 2 s) */

static void load_bank(void)
{
    const bank_header_t *h = (const bank_header_t *)CH_BANK;
    int i;
    uint32_t k;
    nbreaks = 0;
    if (h->magic != BANK_MAGIC) return;
    for (i = 0; i < (int)h->nslots && i < MAX_BREAKS; i++) {
        const bank_slot_t *s = (const bank_slot_t *)(CH_BANK + 16u + 168u * (uint32_t)i);
        brk_break_t *d = &breaks[i];
        if (!(s->rsv & 1u) || s->data_off + 2u * s->len > CH_BANK_SIZE) break;   /* 16-bit PCM slots only */
        memset(d, 0, sizeof *d);
        d->pcm = (const int16_t *)(CH_BANK + s->data_off);
        d->len = s->len;
        d->rate = s->rate;
        d->bpm_x100 = s->bpm_x100;
        d->bars = s->bars;
        d->nslices = s->nslices;
        for (k = 0; k <= s->nslices; k++) d->slice[k] = s->slice[k];
        memcpy(d->name, s->name, 12);
        d->name[12] = 0;
        brk_auto_roles(d);
        nbreaks++;
    }
}

int loafbreaker_num_params(void) { return LP_N; }
const char *loafbreaker_param_name(int i) { return (unsigned)i < LP_N ? PARAMS[i].name : ""; }
int loafbreaker_param_min(int i) { return (unsigned)i < LP_N ? PARAMS[i].lo : 0; }
int loafbreaker_param_max(int i) { return i == LP_BREAK ? (nbreaks > 0 ? nbreaks - 1 : 0) : (unsigned)i < LP_N ? PARAMS[i].hi : 0; }
int loafbreaker_param_default(int i) { return (unsigned)i < LP_N ? PARAMS[i].def : 0; }
static char text_buf[16];
const char *loafbreaker_param_text(int i, int v)
{
    memset(text_buf, 0, sizeof text_buf);
    if (i == LP_BREAK && v >= 0 && v < nbreaks) memcpy(text_buf, breaks[v].name, 12);
    else snprintf(text_buf, sizeof text_buf, "%d", v);
    return text_buf;
}

/* the presets: one a break, at its own tempo */
int loafbreaker_num_presets(void) { return nbreaks; }
const char *loafbreaker_preset_name(int b) { return b >= 0 && b < nbreaks ? breaks[b].name : ""; }
int loafbreaker_preset_param(int b, int p)
{
    if (b < 0 || b >= nbreaks || (unsigned)p >= LP_N) return 0;
    if (p == LP_BREAK) return b;
    if (p == LP_TEMPO) return (int)((breaks[b].bpm_x100 + 50u) / 100u);
    return PARAMS[p].def;
}

static void apply(int index, int v)
{
    switch (index) {
    case LP_BREAK:
        if (v < nbreaks) { if (playing) brk_swap_at_loop(&breaks[v]); else brk_set_break(&breaks[v]); }
        break;
    case LP_TEMPO: brk_tempo((float)v); brk_fx_tempo((float)v); break;
    case LP_PITCH: brk_pitch((float)v); break;
    case LP_SWING: brk_swing((float)v * 0.01f); break;
    case LP_GATE: brk_gate((float)v * 0.01f); break;
    default: break;                      /* LP_VOLUME: at the output */
    }
}

void loafbreaker_set_param(int index, int value)
{
    if ((unsigned)index >= LP_N) return;
    if (value < loafbreaker_param_min(index)) value = loafbreaker_param_min(index);
    if (value > loafbreaker_param_max(index)) value = loafbreaker_param_max(index);
    if (shadow[index] == value && created) return;
    shadow[index] = (int16_t)value;
    apply(index, value);
}
int loafbreaker_get_param(int index) { return (unsigned)index < LP_N ? shadow[index] : 0; }

int loafbreaker_create(float sample_rate)
{
    int i;
    if (created) return -1;
    brk_init();
    brk_fx_init();
    brk_fx_delay_buffer(dub_line, (uint32_t)(sizeof dub_line / sizeof dub_line[0]));
    load_bank();
    if (!nbreaks) return -2;
    playing = 0;
    for (i = 0; i < LP_N; i++) { shadow[i] = (int16_t)PARAMS[i].def; apply(i, PARAMS[i].def); }
    step = (float)BRK_SR / (sample_rate > 8000.0f ? sample_rate : 48000.0f);
    frac = 0.0f;
    memset(wl, 0, sizeof wl);
    memset(wr, 0, sizeof wr);
    bpos = blen = 0;
    created = 1;
    return 0;
}

void loafbreaker_all_notes_off(void)
{
    int i;
    for (i = 0; i < BRK_NPADS; i++) brk_pad(i, 0);
    for (i = 0; i < 16; i++) brk_key(i, 0);
    brk_play(0);
    playing = 0;
}
void loafbreaker_destroy(void) { if (created) loafbreaker_all_notes_off(); created = 0; }

void loafbreaker_note_on(int note)
{
    if (note == KEY_LOOP_NOTE) { brk_reset(); brk_play(1); playing = 1; }
    else if (note >= KEY_SLICE0 && note < KEY_SLICE0 + 16) brk_key(note - KEY_SLICE0, 1);
    else if (note >= KEY_PAD0 && note < KEY_PAD0 + BRK_NPADS) brk_pad(note - KEY_PAD0, 1);
}
void loafbreaker_note_off(int note)
{
    if (note == KEY_LOOP_NOTE) { brk_play(0); playing = 0; }
    else if (note >= KEY_SLICE0 && note < KEY_SLICE0 + 16) brk_key(note - KEY_SLICE0, 0);
    else if (note >= KEY_PAD0 && note < KEY_PAD0 + BRK_NPADS) brk_pad(note - KEY_PAD0, 0);
}

static void refill(void)
{
    brk_status_t st;
    float g = (float)shadow[LP_VOLUME] * 0.01f;
    int i;
    brk_sends(echo, verb);
    brk_render(mono, FBLK);
    brk_status(&st);
    brk_fx_process(mono, 0, echo, verb, 0, bl, br, FBLK, st.pads);
    for (i = 0; i < FBLK; i++) { bl[i] *= g; br[i] *= g; }
    bpos = 0;
    blen = FBLK;
}
static float hermite(const float *y, float t)
{
    float c1 = 0.5f * (y[2] - y[0]);
    float c2 = y[0] - 2.5f * y[1] + 2.0f * y[2] - 0.5f * y[3];
    float c3 = 0.5f * (y[3] - y[0]) + 1.5f * (y[1] - y[2]);
    return ((c3 * t + c2) * t + c1) * t + y[1];
}
/* shortcut: Hermite without a lowpass, so a context rate under 44.1 kHz aliases; add a decimating filter if one is
 * ever used (browsers run 44.1 / 48 kHz) */
void loafbreaker_process(float *outL, float *outR, int n)
{
    int i;
    if (!created) { memset(outL, 0, sizeof(float) * (size_t)n); memset(outR, 0, sizeof(float) * (size_t)n); return; }
    for (i = 0; i < n; i++) {
        while (frac >= 1.0f) {
            if (bpos >= blen) refill();
            wl[0] = wl[1]; wl[1] = wl[2]; wl[2] = wl[3]; wl[3] = bl[bpos];
            wr[0] = wr[1]; wr[1] = wr[2]; wr[2] = wr[3]; wr[3] = br[bpos];
            bpos++;
            frac -= 1.0f;
        }
        outL[i] = hermite(wl, frac);
        outR[i] = hermite(wr, frac);
        frac += step;
    }
}

#ifdef LOAFBREAKER_NATIVE_TEST
#include <stdio.h>
#include <math.h>
static double rms(int frames)
{
    static float l[4096], r[4096];
    double acc = 0.0;
    int done = 0;
    while (done < frames) {
        int k = frames - done < 4096 ? frames - done : 4096, i;
        loafbreaker_process(l, r, k);
        for (i = 0; i < k; i++) acc += (double)l[i] * l[i] + (double)r[i] * r[i];
        done += k;
    }
    return sqrt(acc / (2.0 * frames));
}
int main(void)
{
    int b;
    printf("create %d breaks %d\n", loafbreaker_create(48000.0f), nbreaks);
    printf("rest %.5f\n", rms(24000));
    for (b = 0; b < nbreaks; b++) {
        loafbreaker_set_param(LP_BREAK, b);
        loafbreaker_set_param(LP_TEMPO, loafbreaker_preset_param(b, LP_TEMPO));
        loafbreaker_note_on(KEY_LOOP_NOTE);
        printf("%s loop %.5f", loafbreaker_preset_name(b), rms(48000));
        loafbreaker_note_off(KEY_LOOP_NOTE);
        rms(24000);
        loafbreaker_note_on(KEY_SLICE0 + 4);
        printf(" slice %.5f", rms(12000));
        loafbreaker_note_off(KEY_SLICE0 + 4);
        loafbreaker_note_on(KEY_LOOP_NOTE);
        loafbreaker_note_on(KEY_PAD0 + PAD_ROLL16);
        printf(" roll %.5f\n", rms(24000));
        loafbreaker_all_notes_off();
        rms(24000);
    }
    return 0;
}
#endif
