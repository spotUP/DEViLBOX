/* SPDX-License-Identifier: MIT */
/* DEViLBOX wrapper around Chordism's engine (upstream/dsp/chd.c, fm1-chordism). One key in, a four-voice chord out;
 * the engine allocates its own 16 voices (4 chord banks), so the wrapper only forwards notes.
 * The engine's state is static (one per WASM module): each worklet loads its own module, and a second create in the
 * same module is refused.
 * The engine runs at CHD_SR (44.1 kHz); the wrapper resamples to the context rate with 4-point Hermite
 * interpolation. Built with PLAT_HOST: no plat_* calls, no .pool / .app_ram sections, no second core. */
#include <stdint.h>
#include <string.h>
#include "chd.h"

#define BLK 128
#define FULL_SCALE (32767.0f * 256.0f)   /* chd_render's int32 at gain_q12 4096: soft() x 32767 x 256 */

static int created;
static int16_t shadow[CP_N];             /* the engine has no getter: what was last set, per parameter */
static float step;                       /* source frames per output frame (CHD_SR / context rate) */
static float frac;
static float wl[4], wr[4];               /* x[-1], x[0], x[1], x[2]: output lies between x[0] and x[1] */
static float bl[BLK], br[BLK];
static int bpos, blen;
static int32_t ibuf[2 * BLK];

/* the queue holds 128 events and is drained at the start of a render: on full, drain with an empty render, retry */
static void flush(void) { chd_render(ibuf, 0, 4096); }

void chordism_set_param(int index, int value);

int chordism_create(float sample_rate)
{
    int i;
    if (created) return -1;
    chd_init();
    for (i = 0; i < CP_N; i++) shadow[i] = CHD_PARAM[i].def;
    step = CHD_SR / (sample_rate > 8000.0f ? sample_rate : 48000.0f);
    frac = 0.0f;
    memset(wl, 0, sizeof(wl));
    memset(wr, 0, sizeof(wr));
    bpos = blen = 0;
    created = 1;
    return 0;
}

void chordism_destroy(void)
{
    if (created) { chd_panic(); flush(); }
    created = 0;
}

void chordism_note_on(int note, int velocity)
{
    if (velocity <= 0) { if (chd_note_off(note)) { flush(); chd_note_off(note); } return; }
    if (chd_note_on(note, velocity)) { flush(); chd_note_on(note, velocity); }
}

void chordism_note_off(int note)
{
    if (chd_note_off(note)) { flush(); chd_note_off(note); }
}

void chordism_pressure(int note, int value)
{
    if (chd_pressure(note, value)) { flush(); chd_pressure(note, value); }
}

void chordism_all_notes_off(void)
{
    if (chd_panic()) { flush(); chd_panic(); }
}

void chordism_set_param(int index, int value)
{
    if (index < 0 || index >= CP_N) return;
    if (value < CHD_PARAM[index].lo) value = CHD_PARAM[index].lo;
    if (value > CHD_PARAM[index].hi) value = CHD_PARAM[index].hi;
    shadow[index] = (int16_t)value;
    if (chd_set(index, value)) { flush(); chd_set(index, value); }
}

int chordism_get_param(int index) { return index >= 0 && index < CP_N ? shadow[index] : 0; }
int chordism_get_num_params(void) { return CP_N; }
const char *chordism_param_name(int i) { return i >= 0 && i < CP_N ? CHD_PARAM[i].key : ""; }
int chordism_param_min(int i) { return i >= 0 && i < CP_N ? CHD_PARAM[i].lo : 0; }
int chordism_param_max(int i) { return i >= 0 && i < CP_N ? CHD_PARAM[i].hi : 0; }
int chordism_param_default(int i) { return i >= 0 && i < CP_N ? CHD_PARAM[i].def : 0; }

int chordism_get_num_presets(void) { return CHD_NPRESET; }
const char *chordism_preset_name(int i) { return i >= 0 && i < CHD_NPRESET ? CHD_PRESET[i].name : ""; }

void chordism_load_preset(int i)
{
    if (i < 0 || i >= CHD_NPRESET) return;
    memcpy(shadow, CHD_PRESET[i].p, sizeof(shadow));
    if (chd_patch(&CHD_PRESET[i])) { flush(); chd_patch(&CHD_PRESET[i]); }
}

/* the chord the engine is sounding now (MIDI note, -1 none), voice 0..3 */
int chordism_sounding(int voice) { return voice >= 0 && voice < 4 ? chd_sounding[voice] : -1; }

static void refill(void)
{
    int i;
    chd_render(ibuf, BLK, 4096);
    for (i = 0; i < BLK; i++) {
        bl[i] = (float)ibuf[2 * i] * (1.0f / FULL_SCALE);
        br[i] = (float)ibuf[2 * i + 1] * (1.0f / FULL_SCALE);
    }
    bpos = 0;
    blen = BLK;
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
void chordism_process(float *outL, float *outR, int n)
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
