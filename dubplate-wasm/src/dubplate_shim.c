/* SPDX-License-Identifier: GPL-3.0-only */
/* DEViLBOX wrapper around DUBPLATE (upstream/amb.c, KyleWerle/DUBPLATE). One translation unit: this file includes
 * amb.c unchanged, as fm1dub-wasm/src/fm1dub_shim.c does for DUB-1.
 *
 * An instrument (the worklet): the engine's sequencer never plays; a tracker note goes through the engine's own key
 * path, en_note (pad, bass, acid, pluck, arp or a drum lane), and sounds through its own render: the master bus, the
 * echo and the reverb are the instrument's effect section. A preset is one of the firmware's pieces (11 styles x 10).
 *
 * The engine runs at EN_SR (44.1 kHz); the output is resampled to the context rate with 4-point Hermite
 * interpolation (as fm1dub_shim.c). */
#include <stddef.h>
#include <string.h>
#include "amb.c"

#define FBLK 128
#define FULL_SCALE 8388608.0f                    /* en_render's int32 at gain_q12 4096 */

static int created;
static int16_t shadow[P_NPARAMS];
static float step, frac;
static float wl[4], wr[4];
static float bl[FBLK], br[FBLK];
static int bpos, blen;
static int32_t ibuf[2 * FBLK];
static int sets_since_drain;

/* MIDI out (USB on the device): the instrument has nowhere to send it */
void en_midi_out(uint32_t st, uint32_t d1, uint32_t d2) { (void)st; (void)d1; (void)d2; }

/* the command queue drains at the start of a render: drain with an empty render every few posts */
static void drain_now(void) { en_render(ibuf, 0, 4096); sets_since_drain = 0; }

int dubplate_num_params(void) { return P_NPARAMS; }
const char *dubplate_param_name(int i) { return (unsigned)i < P_NPARAMS ? en_param_info(i)->name : ""; }
int dubplate_param_min(int i) { return (unsigned)i < P_NPARAMS ? en_param_info(i)->lo : 0; }
int dubplate_param_max(int i) { return (unsigned)i < P_NPARAMS ? en_param_info(i)->hi : 0; }
int dubplate_param_default(int i) { return (unsigned)i < P_NPARAMS ? en_param_info(i)->def : 0; }
static char text_buf[16];
const char *dubplate_param_text(int i, int v)
{
    memset(text_buf, 0, sizeof(text_buf));
    if ((unsigned)i < P_NPARAMS) en_param_text(i, v, text_buf);
    text_buf[15] = 0;
    return text_buf;
}

int dubplate_num_styles(void) { return EN_NGENRE; }
int dubplate_num_pieces(void) { return EN_NPIECES; }
const char *dubplate_style_name(int g) { return en_genre_name(g); }
const char *dubplate_piece_name(int g, int i) { return en_piece_name_g(g, i); }
static int16_t piece_par[P_NPARAMS];
static uint16_t piece_pool;
int dubplate_piece_param(int g, int i, int p)
{
    en_piece_g(g, i, piece_par, &piece_pool);
    return (unsigned)p < P_NPARAMS ? piece_par[p] : 0;
}
int dubplate_piece_pool(int g, int i) { en_piece_g(g, i, piece_par, &piece_pool); return piece_pool; }

void dubplate_set_param(int index, int value)
{
    if ((unsigned)index >= P_NPARAMS) return;
    if (value < en_param_info(index)->lo) value = en_param_info(index)->lo;
    if (value > en_param_info(index)->hi) value = en_param_info(index)->hi;
    shadow[index] = (int16_t)value;
    if (++sets_since_drain >= 32) drain_now();
    en_set(index, value);
}
int dubplate_get_param(int index) { return (unsigned)index < P_NPARAMS ? shadow[index] : 0; }
void dubplate_set_pool(int p) { en_pool((uint32_t)p); drain_now(); }

int dubplate_create(float sample_rate)
{
    int i;
    if (created) return -1;
    en_init();
    for (i = 0; i < P_NPARAMS; i++) shadow[i] = en_param_info(i)->def;
    step = (float)EN_SR / (sample_rate > 8000.0f ? sample_rate : 48000.0f);
    frac = 0.0f;
    memset(wl, 0, sizeof(wl));
    memset(wr, 0, sizeof(wr));
    bpos = blen = 0;
    en_arp_cfg(0, 1);                            /* the arp's own voice (0, the firmware's default, plays the acid line's) */
    drain_now();
    created = 1;
    return 0;
}
void dubplate_destroy(void) { if (created) { en_panic(); drain_now(); } created = 0; }

/* voice: EN_V_PAD, EN_V_DRONE (the bass), EN_V_ACID, EN_V_PLUCK, EN_V_ARP, EN_V_DRUM. A drum note: the lane is
 * (note - 36) mod 6 (C-3 kick, C#3 snare, D-3 clap, D#3 closed hat, E-3 open hat, F-3 perc), untuned. The engine
 * takes no velocity from the keys: each part plays at its own level (its accent, its slot's level). */
static int drum_key(int note) { int l = (note - 36) % EN_NDRUM; return l < 0 ? l + EN_NDRUM : l; }
void dubplate_note_on(int voice, int note)
{
    if ((unsigned)voice > EN_V_DRUM) return;
    en_note(voice, voice == EN_V_DRUM ? drum_key(note) : note & 0x7F, 1);
    drain_now();
}
void dubplate_note_off(int voice, int note)
{
    if ((unsigned)voice >= EN_V_DRUM) return;    /* (the drums ring out) */
    en_note(voice, note & 0x7F, 0);
    drain_now();
}
void dubplate_all_notes_off(void) { en_panic(); drain_now(); }

static void refill(void)
{
    int i;
    en_render(ibuf, FBLK, 4096);
    for (i = 0; i < FBLK; i++) {
        bl[i] = (float)ibuf[2 * i] * (1.0f / FULL_SCALE);
        br[i] = (float)ibuf[2 * i + 1] * (1.0f / FULL_SCALE);
    }
    bpos = 0;
    blen = FBLK;
    sets_since_drain = 0;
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
void dubplate_process(float *outL, float *outR, int n)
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

#ifdef DUBPLATE_NATIVE_TEST
#include <stdio.h>
#include <math.h>
static double rms(int frames)
{
    static float l[4096], r[4096];
    double s = 0;
    int done = 0;
    while (done < frames) {
        int k = frames - done > 4096 ? 4096 : frames - done, i;
        dubplate_process(l, r, k);
        for (i = 0; i < k; i++) s += (double)l[i] * l[i] + (double)r[i] * r[i];
        done += k;
    }
    return sqrt(s / (2.0 * frames));
}
int main(void)
{
    int v, p;
    dubplate_create(48000.0f);
    printf("params %d styles %d pieces %d style0 %s piece0 %s\n", dubplate_num_params(), dubplate_num_styles(),
           dubplate_num_pieces(), dubplate_style_name(0), dubplate_piece_name(0, 0));
    for (p = 0; p < P_NPARAMS; p++) dubplate_set_param(p, dubplate_piece_param(0, 0, p));
    dubplate_set_pool(dubplate_piece_pool(0, 0));
    printf("idle rms %.5f\n", rms(48000));
    for (v = 0; v <= EN_V_DRUM; v++) {
        rms(96000);
        dubplate_note_on(v, v == EN_V_DRUM ? 36 : v == EN_V_DRONE ? 36 : 60);
        printf("voice %d rms %.5f\n", v, rms(24000));
        dubplate_note_off(v, v == EN_V_DRONE ? 36 : 60);
    }
    return 0;
}
#endif
