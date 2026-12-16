/* ATEK303 voice + effects for DEViLBOX (GPL-3.0-or-later, as the vendored sources).
 *
 * upstream/atek_voice.c and upstream/fx.c (Javier / Animatek, fm1-dock modules/atek303) build verbatim beside this file. The
 * voice follows gate, accent and slide like the VCV module's inputs (at_gate); this file turns MIDI-style note on/off
 * into those gates, the way the FM-1 app's MIDI input does (accent at velocity >= 100, app.c ACCENT_VEL), and runs the
 * effect chain after it (app.c: voice -> fx_process, mono in, stereo out). The firmware's sequencer stays unused: the
 * tracker is the sequencer. fx.c keeps its state in file statics: one engine per WASM instance (each worklet node
 * instantiates its own module).
 *
 * Param table (index = id), the single source the TS table in src/engine/atek303/atek303Params.ts mirrors:
 *   0..6   the voice's seven controls, 0..1 (AT_TUNING..AT_ACCENT); 6 = WAVE as the oscillator list index 0..13
 *   7..17  the "Fine tuning" options (AT_OPT_*), each its choice index
 *   18..33 the effects (FX_*): knobs 0..1, types and delay TIME as their index */
#include <emscripten.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

#include "atek_voice.h"
#include "fastmath.h"
#include "fx.h"

#define P_OPT0 AT_NPARAMS
#define P_FX0 (P_OPT0 + AT_NOPTS)
#define P_COUNT (P_FX0 + FX_NPARAMS)
#define ACCENT_VEL 100
#define BLK 128

/* fx_init's values (fx.c keeps them in a file static with no getter) */
static const float FX_DEF[FX_NPARAMS] = {0, .5f, .6f, .6f, 0, .3f, .5f, 0, 3, .45f, .5f, 0, .6f, .4f, .2f, 0};

typedef struct {
    at_voice_t v;
    float p[P_COUNT];
    uint8_t held[128];
    int note;                    /* the note the gate plays, -1 none */
    float mono[BLK];
} part_t;

static void apply(part_t *s, int id)
{
    float x = s->p[id];
    if (id < AT_NPARAMS)
        at_set(&s->v, id, id == AT_WAVE ? x / (float)(AT_NOSC - 1) : x);
    else if (id < P_FX0)
        at_option(&s->v, id - P_OPT0, (int)x);
    else
        fx_set(id - P_FX0, x);
}

EMSCRIPTEN_KEEPALIVE part_t *atek303_create(int sr)
{
    part_t *s = (part_t *)calloc(1, sizeof(part_t));
    int i;
    float rate = sr > 0 ? (float)sr : 44100.0f;
    if (!s)
        return 0;
    at_init(&s->v, rate);
    fx_init(rate);
    for (i = 0; i < AT_NPARAMS; i++)
        s->p[i] = s->v.param[i];
    s->p[AT_WAVE] = (float)at_osc_index(s->v.param[AT_WAVE]);
    for (i = 0; i < AT_NOPTS; i++)
        s->p[P_OPT0 + i] = AT_OPT_DEFAULT[i];
    for (i = 0; i < FX_NPARAMS; i++)
        s->p[P_FX0 + i] = FX_DEF[i];
    for (i = 0; i < P_COUNT; i++)
        apply(s, i);
    s->note = -1;
    return s;
}

EMSCRIPTEN_KEEPALIVE void atek303_destroy(part_t *s) { free(s); }

EMSCRIPTEN_KEEPALIVE void atek303_process(part_t *s, float *l, float *r, int n)
{
    int done = 0;
    if (!s)
        return;
    while (done < n) {
        uint32_t len = (uint32_t)(n - done < BLK ? n - done : BLK);
        at_render(&s->v, s->mono, len);
        fx_process(s->mono, l + done, r + done, len);
        done += (int)len;
    }
}

/* mode: -1 keyboard (a key while another is held slides, like a 303 played legato), 0 TD-3 retrigger, 1 TD-3 slide,
 * 2 TD-3 hammer (legato, lands on pitch at once). TD-3 modes ignore held[]: a tracker slide row sends no release. */
EMSCRIPTEN_KEEPALIVE void atek303_note_on(part_t *s, int note, int vel, int mode)
{
    int i, any = 0, acc, legato;
    if (!s || note < 0 || note > 127)
        return;
    if (vel <= 0) {
        s->held[note] = 0;
        return;
    }
    for (i = 0; i < 128; i++)
        any |= s->held[i];
    s->held[note] = 1;
    acc = vel >= ACCENT_VEL;
    legato = s->v.note_list && (mode >= 0 ? mode != 0 : any);
    at_gate(&s->v, 0, note, 0, legato);          /* gate down: with slide held the note stays in Open303's list */
    at_gate(&s->v, 1, note, acc, legato);        /* gate up: a fresh note, or a slide to it */
    if (legato && mode == 2)
        s->v.slew_y = fm_logf(s->v.osc_freq);   /* hammer: no glide */
    s->note = note;
}

EMSCRIPTEN_KEEPALIVE void atek303_note_off(part_t *s, int note)
{
    if (!s || note < 0 || note > 127)
        return;
    s->held[note] = 0;
    if (s->note == note) {
        at_gate(&s->v, 0, note, 0, 0);
        s->note = -1;
    }
}

EMSCRIPTEN_KEEPALIVE void atek303_all_notes_off(part_t *s)
{
    if (!s)
        return;
    memset(s->held, 0, sizeof s->held);
    at_gate(&s->v, 0, s->note < 0 ? 0 : s->note, 0, 0);
    s->note = -1;
}

EMSCRIPTEN_KEEPALIVE void atek303_set_param(part_t *s, int id, float val)
{
    if (!s || id < 0 || id >= P_COUNT)
        return;
    s->p[id] = val;
    apply(s, id);
}

EMSCRIPTEN_KEEPALIVE float atek303_get_param(part_t *s, int id)
{
    return s && id >= 0 && id < P_COUNT ? s->p[id] : 0.f;
}

EMSCRIPTEN_KEEPALIVE int atek303_get_num_params(void) { return P_COUNT; }

/* 0 the filter envelope, 1 the amplitude envelope, 2 the playing note (-1 none), 3 1 while the voice runs */
EMSCRIPTEN_KEEPALIVE float atek303_get_tele(part_t *s, int i)
{
    if (!s)
        return 0.f;
    switch (i) {
    case 0: return s->v.main_y;
    case 1: return s->v.amp_y;
    case 2: return (float)s->note;
    case 3: return s->v.note_list || s->v.amp_on ? 1.f : 0.f;
    default: return 0.f;
    }
}
