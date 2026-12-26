/* SPDX-License-Identifier: GPL-3.0-only */
/* DEViLBOX wrapper around DUB-1 (upstream/amb.c, sbegueria/fm1-dub). One translation unit: this file includes amb.c,
 * so the note-on exports below can call the engine's own static voice functions (stab_fire, bell_voice, drum_fire,
 * the bass's state) without a line of amb.c changed.
 *
 * Two uses, one module each (the engine's state is static: one engine per module instance):
 *  - an instrument (the worklet): the sequencer plays only for the panel's PLAY (fm1dub_command); tracker notes fire one voice (the chord stab, a ping
 *    loop, the bass, a drum piece or the whole kit) through the engine's own render, its echo, plate, cloud and duck
 *    included: those are the instrument's effect section.
 *  - the song generator (main thread): a piece plays in Song mode with MIDI out on; en_midi_out is the event tap
 *    that records every note the arrangement plays, stamped with its 44.1 kHz sample, for the tracker to quantize.
 *
 * The engine runs at EN_SR (44.1 kHz); the instrument output is resampled to the context rate with 4-point Hermite
 * interpolation (as chordism_shim.c). */
#include <stddef.h>
#include <string.h>
#include <stdio.h>
#include <math.h>
#include "amb.c"
#include "fm1dub_relay.h"

#define FBLK 128
#define FULL_SCALE 8388608.0f                    /* en_render's int32 at gain_q12 4096 */

static int created;
static int16_t shadow[P_NPARAMS];                /* what was last set, per parameter */
static float step, frac;
static float wl[4], wr[4];
static float bl[FBLK], br[FBLK];
static int bpos, blen;
static int32_t ibuf[2 * FBLK];
static int sets_since_drain;

/* ---------------------------------------------------------------- the event tap (generator) --- */
/* EV_FADER: a song fader move (note = part 0..5: chord, pings, bass, kick, hats+rim+clap, noise; vel = its gain
 * 0..127), sampled every 32 frames and pushed when the 7-bit level changes */
/* EV_CHORD's arg: 1 when the stab was thrown into the echo (stab_fire's throw_it: the random throw, a performance or
 * FX throw, the outro's song_thr), set after the render since stab_fire sends its MIDI before it decides */
/* EV_PARAM: a parameter the song moved (note = its index in fm1dub_param_*, arg = its new value, signed): the Song
 * state below (SP_*) and the glides' knobs (the piece's own value + the glide's offset, in the knob's steps).
 * (Kind 7, the old chord filter offset, is retired: its terms are the SP_CO, SP_ARC and SP_DEPTH params now.) */
enum { EV_CHORD, EV_PING, EV_BASS_ON, EV_BASS_OFF, EV_DRUM, EV_CHORD_OFF, EV_FADER, EV_UNUSED7, EV_PARAM };
#define GEN_MAX 32768
static int gen_on;
static uint32_t gen_t;                           /* engine samples rendered since the song started */
static int gen_n;
static uint32_t gen_time[GEN_MAX];
static uint8_t gen_kind[GEN_MAX], gen_note[GEN_MAX], gen_vel[GEN_MAX];
static int16_t gen_arg[GEN_MAX];
static uint32_t gen_last_chord = 0xFFFFFFFFu;
static int gen_fd_last[EN_NPART];

static void gen_push(int kind, int note, int vel, int arg)
{
    if (gen_n >= GEN_MAX) return;
    gen_time[gen_n] = gen_t;
    gen_kind[gen_n] = (uint8_t)kind;
    gen_note[gen_n] = (uint8_t)note;
    gen_vel[gen_n] = (uint8_t)(vel < 0 ? 0 : vel > 127 ? 127 : vel);
    gen_arg[gen_n] = (int16_t)arg;
    gen_n++;
}

void en_midi_out(uint32_t st, uint32_t d1, uint32_t d2)
{
    int i;
    if (!gen_on) return;
    switch (st) {
    case 0x90:                                   /* four note-ons a stab: one chord event, its voiced root */
        if (gen_last_chord != gen_t) { gen_push(EV_CHORD, root_note, (int)d2, 0); gen_last_chord = gen_t; }
        break;
    case 0x80:
        if (gen_n && gen_kind[gen_n - 1] != EV_CHORD_OFF) gen_push(EV_CHORD_OFF, 0, 0, 0);
        break;
    case 0x91:                                   /* the ping's loop: the voice bell_voice just took */
        for (i = 0; i < NBELL; i++)
            if (bell[i].on && bell[i].note == d1) { gen_push(EV_PING, (int)d1, (int)d2, bell[i].loop); break; }
        break;
    case 0x92: gen_push(EV_BASS_ON, (int)d1, (int)d2, 0); break;
    case 0x82: gen_push(EV_BASS_OFF, (int)d1, 0, 0); break;
    case 0x99:
        for (i = 0; i < EN_NDRUM; i++)
            if (DRUM_GM[i] == d1) { gen_push(EV_DRUM, (int)d1, (int)d2, i); break; }
        break;
    default: break;
    }
}

/* the command queue drains at the start of a render: drain with an empty render every few posts */
static void drain_now(void) { en_render(ibuf, 0, 4096); sets_since_drain = 0; }

static void post_set(int p, int v)
{
    if (++sets_since_drain >= 32) drain_now();
    en_set(p, v);
}

/* ---------------------------------------------------------------- the Song state --- */
/* What Song mode moves that no knob holds: amb.c's song_tick statics (the intro's darker chord filter, song_co; the
 * echo send's scale, song_wet; the noise into the echo, song_nthr), the arc (arc, the sweep, and sl_ds, its depth:
 * arcm = arc x sl_ds, the chord's cutoff, the echo's colour, the reverb send, the cloud's density, the noise's colour)
 * and the stab's throw (stab_fire's throw_it). They are params after the engine's own (index P_NPARAMS + SP_*, in
 * hundredths), so a song's automation lane sets them on an instrument the way it sets a knob. The tracker plays the
 * voices outside Song mode, where song_tick and the arc never run: refill puts the values back before each render.
 * Depth -1 (the default) leaves sl_ds to the engine (the Motion knob's depth). Song Throw Level (ours, not amb.c's)
 * scales a throw's st_throw (its echo send, feedback and second head): 100, the default, is the firmware's throw. */
enum { SP_CO, SP_WET, SP_NTHR, SP_ARC, SP_DEPTH, SP_THROW, SP_TLEVEL, SP_N };
static const struct { const char *name; int lo, hi, def; } SP[SP_N] = {
    {"Song Cutoff", -100, 100, 0}, {"Song Echo Send", 0, 200, 100}, {"Song Noise Echo", 0, 100, 0},
    {"Song Arc", -100, 100, 0}, {"Song Arc Depth", -1, 200, -1}, {"Song Throw", 0, 1, 0},
    {"Song Throw Level", 0, 100, 100}};
static int sp_val[SP_N] = {0, 100, 0, 0, -1, 0, 100};
static int sp_set;                               /* a Song param was set: refill applies them (a generator never) */
static void sp_apply(void)
{
    song_co = (float)sp_val[SP_CO] * 0.01f;
    song_wet = (float)sp_val[SP_WET] * 0.01f;
    song_nthr = (float)sp_val[SP_NTHR] * 0.01f;
    arc = (float)sp_val[SP_ARC] * 0.01f;
    /* shortcut: control() eases sl_ds toward its own goal inside the render, by n / (32 step_len) of the way (under
     * 0.2% a block); set again every block, it stays within that of the song's. Exact if amb.c ever reads it back */
    if (sp_val[SP_DEPTH] >= 0) sl_ds = (float)sp_val[SP_DEPTH] * 0.01f;
}

/* ---------------------------------------------------------------- parameters and pieces --- */
#define NPARAMS_ALL (P_NPARAMS + SP_N)
int fm1dub_num_params(void) { return NPARAMS_ALL; }
const char *fm1dub_param_name(int i)
{
    return (unsigned)i < P_NPARAMS ? en_param_info(i)->name : (unsigned)i < NPARAMS_ALL ? SP[i - P_NPARAMS].name : "";
}
int fm1dub_param_min(int i)
{
    return (unsigned)i < P_NPARAMS ? en_param_info(i)->lo : (unsigned)i < NPARAMS_ALL ? SP[i - P_NPARAMS].lo : 0;
}
int fm1dub_param_max(int i)
{
    return (unsigned)i < P_NPARAMS ? en_param_info(i)->hi : (unsigned)i < NPARAMS_ALL ? SP[i - P_NPARAMS].hi : 0;
}
int fm1dub_param_default(int i)
{
    return (unsigned)i < P_NPARAMS ? en_param_info(i)->def : (unsigned)i < NPARAMS_ALL ? SP[i - P_NPARAMS].def : 0;
}
static char text_buf[16];
const char *fm1dub_param_text(int i, int v)
{
    memset(text_buf, 0, sizeof(text_buf));
    if ((unsigned)i < P_NPARAMS) en_param_text(i, v, text_buf);
    else if (i == P_NPARAMS + SP_THROW) strcpy(text_buf, v ? "On" : "Off");
    else if (i == P_NPARAMS + SP_DEPTH && v < 0) strcpy(text_buf, "Own");
    else if ((unsigned)i < NPARAMS_ALL) snprintf(text_buf, sizeof(text_buf), "%d", v);
    return text_buf;
}
int fm1dub_num_pieces(void) { return EN_NPIECES; }
const char *fm1dub_piece_name(int i) { return en_piece_name(i); }
static int16_t piece_par[P_NPARAMS];
static uint16_t piece_pool;
int fm1dub_piece_param(int i, int p)
{
    en_piece(i, piece_par, &piece_pool);
    return (unsigned)p < P_NPARAMS ? piece_par[p] : (unsigned)p < NPARAMS_ALL ? SP[p - P_NPARAMS].def : 0;
}
int fm1dub_piece_pool(int i) { en_piece(i, piece_par, &piece_pool); return piece_pool; }
int fm1dub_param_index(int which)                /* the params the host needs by meaning: 0 tempo, 1 root, 2 mode, 3 song
                                                  * mode, 4 intro, 5 main, 6 outro, 7 chord cutoff knob, 8 the
                                                  * first Song param (SP_CO; the rest follow in SP_* order) */
{
    static const int IDX[] = {P_TEMPO, P_ROOT, P_MODE, P_SMODE, P_SMODE + 1, P_SMODE + 2, P_SMODE + 3, P_CCUT,
                              P_NPARAMS};
    return (unsigned)which < 9u ? IDX[which] : -1;
}

/* the panel's PLAY plays the screen's piece, which the instrument may not store whole: the instrument's own values
 * (shadow, own_pool) come back before the next tracker note */
static int16_t panel_sent[P_NPARAMS];            /* the last value the panel sent, per parameter */
static uint32_t own_pool;
static int panel_played;

void fm1dub_set_param(int index, int value)
{
    if ((unsigned)index >= NPARAMS_ALL) return;
    if (index >= P_NPARAMS) {
        const int k = index - P_NPARAMS;
        sp_val[k] = value < SP[k].lo ? SP[k].lo : value > SP[k].hi ? SP[k].hi : value;
        sp_set = 1;
        return;
    }
    if (value < en_param_info(index)->lo) value = en_param_info(index)->lo;
    if (value > en_param_info(index)->hi) value = en_param_info(index)->hi;
    shadow[index] = (int16_t)value;
    if (panel_played && en_playing && panel_sent[index] == value) return;   /* the panel's own word brought it: not a second time */
    post_set(index, value);
}
int fm1dub_get_param(int index)
{
    return (unsigned)index < P_NPARAMS ? shadow[index] : (unsigned)index < NPARAMS_ALL ? sp_val[index - P_NPARAMS] : 0;
}
void fm1dub_set_pool(int p) { own_pool = (uint32_t)p; en_pool((uint32_t)p); drain_now(); }

/* ---------------------------------------------------------------- the instrument --- */
int fm1dub_create(float sample_rate)
{
    int i;
    if (created) return -1;
    en_init();
    for (i = 0; i < P_NPARAMS; i++) shadow[i] = en_param_info(i)->def;
    own_pool = pool;
    step = (float)EN_SR / (sample_rate > 8000.0f ? sample_rate : 48000.0f);
    frac = 0.0f;
    memset(wl, 0, sizeof(wl));
    memset(wr, 0, sizeof(wr));
    bpos = blen = 0;
    created = 1;
    return 0;
}

void fm1dub_destroy(void) { if (created) { en_panic(); drain_now(); } created = 0; }

enum { VO_CHORD, VO_PING1, VO_PING2, VO_PING3, VO_PING4, VO_BASS, VO_KICK, VO_SHAKER, VO_OPEN_HAT, VO_RIM, VO_CLAP,
       VO_KIT, VO_NOISE, VO_N };

/* The noise part (render_crackle) sounds only while the sequencer plays: its gate, cr_gate, eases to en_playing over
 * half a second, and its struck hits come from noise_step on each sixteenth. The tracker never starts the sequencer,
 * so the noise voice stands in for it: while a note holds, refill eases cr_gate toward 1 at the engine's own rate
 * and runs the sequencer's sixteenth clock (swing as noise_step reads it, a new groove each eight-bar phrase as the
 * phrase start draws one); the note-off lets cr_gate ease back to 0 as the machine's STOP does. The level is the
 * piece's Crackle; the song's noise fader rides on the lane's volume column. */
static int nz_held;
static uint32_t nz_six;                          /* sixteenths since the note-on */
static float nz_left;                            /* samples till the next sixteenth */

/* The machine's chord stab and pings are struck and ring out (the firmware's note-off is MIDI out only), so the
 * engine has no note-off for them. A tracker OFF must stop the note: the chord's note-off fades the stab's envelope
 * and its smoothed level over REL_S (refill steps them every REL_BLK frames), a ping's sets the
 * matching bell's decay to REL_S. The echo and plate keep their tails, as a held note's would. */
#define REL_S 0.04f
#define REL_BLK 16
static int chord_note = -1;                      /* the MIDI note of the stab now sounding */
static int chord_rel;                            /* the stab released: refill fades st_env */

/* A drum struck again while it still sounds: drum_fire starts the hit's attack from 0 (att = 0), a step from the old
 * hit's level to silence, heard as a click when a tracker or the keyboard strikes the kick faster than it dies (the
 * firmware's own sequencer never strikes a lane that soon). The new hit's attack starts at the old hit's level
 * instead, and rises from there as before. The kick, the hats and the rim (amp x att); not the clap, whose bursts
 * restart by design. */
static void drum_restrike(int d, float vel)
{
    drum_t *v = &drum[d];
    const float was = v->on && d <= 3 ? v->amp * v->att : 0.0f;
    float a;
    drum_fire(d, vel);
    if (was <= 0.0f) return;
    a = fm_minf(was / v->amp, 1.0f);
    v->att = a;
    if (d == 0 && v->mph[3] > 0.0f)              /* (the kick's Soft zone: att = smoothstep(mph[2]); its inverse) */
        v->mph[2] = 0.5f - sinf(asinf(1.0f - 2.0f * a) / 3.0f);
}

/* one word of the panel's command stream (fm1dub_relay.h), in the order the screen posted them */
void fm1dub_command(uint32_t w)
{
    static uint32_t state[RL_NSTATE];
    const uint32_t c = w >> 24;
    const int a = (int)(w >> 16 & 0xFFu), b = (int)(w & 0xFFFFu);
    int i;
    switch (c) {
    case RL_PING: if (a < EN_PINGS_N) pings_pend[a] = (uint8_t)b; return;
    case RL_RNG:
        if (a < 2 * RL_NSTATE)
            state[a / 2] = a & 1 ? (state[a / 2] & 0xFFFFu) | (uint32_t)b << 16 : (state[a / 2] & 0xFFFF0000u) | (uint32_t)b;
        return;
    case RL_BASE:
        drain_now();
        for (i = 0; i < RL_NSTATE; i++) rl_put(i, state[i]);
        return;
    default: break;
    }
    if (q_w - q_r >= QN - 1) drain_now();
    if (c == C_SET && a < P_NPARAMS) panel_sent[a] = (int16_t)b;
    post(c, a, b);
    if (c == C_PINGS && !en_playing) drain_now();   /* (the loops before PLAY: taken, then let go) */
    if (c == C_PLAY && a) {
        nz_held = chord_rel = 0;                 /* the sequencer's own noise and stabs from here */
        nz_left = 0.0f;
        panel_played = 1;
    }
}
int fm1dub_playing(void) { return en_playing; }
/* the notes struck so far, by layer (0 the kick: the peers' duck) */
int fm1dub_hits(int layer) { return (unsigned)layer < 5u ? (int)en_hits[layer] : 0; }

static void panel_restore(void)
{
    int p;
    if (!panel_played || en_playing) return;
    panel_played = 0;
    mutes = perf = fxm = 0;
    en_frozen = 0;
    lock = 0;
    for (p = 0; p < EN_NMAC; p++) en_macro(p, 0);
    for (p = 0; p < P_NPARAMS; p++) if (par[p] != shadow[p]) post_set(p, shadow[p]);
    en_pool(own_pool);
    drain_now();
    song_back();
    faders_full();
    arc = arc_tgt = 0.0f;
    lanes();
}

/* a tracker note to one voice; vel 0..127 */
void fm1dub_note_on(int voice, int note, int velocity)
{
    const float vel = (float)(velocity < 1 ? 1 : velocity > 127 ? 127 : velocity) * (1.0f / 127.0f);
    int i;
    drain_now();                                 /* the params set before this note: in force */
    panel_restore();
    switch (voice) {
    case VO_CHORD: {                             /* the degree the note is in the key, voiced by the engine, moved to
                                                  * the note's octave */
        int shift;
        deg = en_deg_of(pool, note - par[P_ROOT]);
        chord_slot = -1;
        chord_note = note;
        chord_rel = 0;
        root_note = note;
        voice_chord();
        shift = note - root_note;
        shift = shift >= 0 ? (shift + 6) / 12 * 12 : -((-shift + 5) / 12 * 12);
        for (i = 0; i < EN_NPAD; i++) {
            int n = stab[i].note + shift;
            stab[i].note = (uint8_t)(n < 0 ? 0 : n > 127 ? 127 : n);
        }
        stab_fire(vel, sp_val[SP_THROW]);   /* (the song's throw: Song Throw on) */
        if (sp_val[SP_THROW] && st_throw == 1.0f) st_throw = (float)sp_val[SP_TLEVEL] * 0.01f;
        break;
    }
    case VO_PING1: case VO_PING2: case VO_PING3: case VO_PING4:
        bell_voice(voice - VO_PING1, note, vel, 0);
        break;
    case VO_BASS: {
        int bv = (unsigned)par[P_BVOICE] < EN_NBV ? par[P_BVOICE] : 0;
        if (bass.env < 0.05f) bass.note = (float)note;
        bass.target = (float)note;
        bass.gate = (int32_t)(EN_SR * 60);       /* held till the note-off */
        bass.vel = vel;
        bass_bite = 1.0f;
        if (BV_PATCH[bv]) fm_note(&bfm, BV_PATCH[bv], mtof(bass.note), 1.0f, fm_q(P_BFRAT), 1.0f);
        bass.midi_note = (uint8_t)note;
        hit(2, vel);
        break;
    }
    case VO_NOISE:
        nz_held = 1;
        nz_six = 0;
        nz_left = 0.0f;
        nz_drawn = 0;                            /* (a new start: a new groove, as PLAY's) */
        noise_pattern();
        break;
    case VO_KIT:                                 /* General MIDI: 36 kick, 42 shaker, 46 open hat, 37 rim, 39 clap */
        for (i = 0; i < EN_NDRUM; i++)
            if (DRUM_GM[i] == note) { drum_restrike(i, vel); break; }
        break;
    default:
        if (voice >= VO_KICK && voice <= VO_CLAP) drum_restrike(voice - VO_KICK, vel);
        break;
    }
}

void fm1dub_note_off(int voice, int note)
{
    if (voice == VO_BASS && bass.midi_note == note && bass.gate > 1) bass.gate = 1;
    if (voice == VO_NOISE) nz_held = 0;
    if (voice == VO_CHORD && note == chord_note) { chord_rel = 1; chord_note = -1; }
    if (voice >= VO_PING1 && voice <= VO_PING4) {
        const float rel = fm_expf(-6.9f / (REL_S * EN_SR));
        int i;
        for (i = 0; i < NBELL; i++)
            if (bell[i].on && bell[i].note == note && bell[i].loop == voice - VO_PING1 && bell[i].adec > rel)
                bell[i].adec = rel;
    }
}

void fm1dub_all_notes_off(void) { nz_held = 0; chord_rel = 0; chord_note = -1; if (en_playing) en_play(0); en_panic(); drain_now(); }

static void refill(void)
{
    int i, n = FBLK;
    if (nz_held && !en_playing) {                /* the noise voice: the sequencer's sixteenth clock, and its gate */
        float k;
        if (nz_left <= 0.0f) {
            if (nz_six && !(nz_six & 127u)) noise_pattern();   /* (a phrase's start: bar & 7 == 0) */
            noise_step((int)(nz_six & 31u));
            nz_left += step_len * (1.0f + (nz_six & 1u ? -swing : swing));
            nz_six++;
        }
        if ((float)n > nz_left) { n = (int)nz_left; if ((float)n < nz_left) n++; }   /* (up to the tick, rounded up) */
        if (n < 1) n = 1;
        nz_left -= (float)n;
        /* render_crackle eases cr_gate toward en_playing (0) by k first: start it where that lands on the ease to 1 */
        k = fm_minf((float)n / (0.5f * EN_SR), 1.0f);
        if (k < 1.0f) cr_gate = (cr_gate + (1.0f - cr_gate) * k) / (1.0f - k);
    }
    if (chord_rel && !en_playing) {              /* the released stab: its envelope down by REL_S, a short step at a time */
        if (n > REL_BLK) n = REL_BLK;
        const float k = fm_expf(-6.9f * (float)n / (REL_S * EN_SR));
        st_env *= k;
        st_amp *= k;                             /* (the smoothed level too: a Pad's slow swell would hold it up) */
        if (st_env < 1e-5f && st_amp < 1e-5f) { st_env = st_amp = 0.0f; chord_rel = 0; }
    }
    if (sp_set && !en_playing) sp_apply();       /* (while the panel plays, the song's own) */
    en_render(ibuf, n, 4096);
    for (i = 0; i < n; i++) {
        bl[i] = (float)ibuf[2 * i] * (1.0f / FULL_SCALE);
        br[i] = (float)ibuf[2 * i + 1] * (1.0f / FULL_SCALE);
    }
    bpos = 0;
    blen = n;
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
void fm1dub_process(float *outL, float *outR, int n)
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

/* ---------------------------------------------------------------- the song generator --- */
/* a piece in Song mode (intro, main, outro), seeded, MIDI out on: fm1dub_gen_step renders it in pieces (the host
 * yields between them) and returns 1 once the song has ended or max_bars have passed. intro: the Intro knob (P_SINTRO,
 * 8 bars a step; 0 = no intro, every fader up from the downbeat), or -1 for the piece's own */
static uint32_t gen_end;
static int gen_par_last[NPARAMS_ALL];
static void gen_param(int p, int v)
{
    if (v != gen_par_last[p]) { gen_push(EV_PARAM, p, 0, v); gen_par_last[p] = v; }
}
static int hundredths(float x) { return (int)(x < 0.0f ? x * 100.0f - 0.5f : x * 100.0f + 0.5f); }
int fm1dub_gen_start(int piece, int seed, int max_bars, int intro)
{
    int p;
    if (!created) fm1dub_create(44100.0f);
    en_panic();
    drain_now();
    en_piece(piece, piece_par, &piece_pool);
    for (p = 0; p < P_NPARAMS; p++) fm1dub_set_param(p, piece_par[p]);
    if (intro >= 0) fm1dub_set_param(P_SINTRO, intro);
    fm1dub_set_param(P_SMODE, 1);
    fm1dub_set_param(P_MIDI, 1);
    en_pool(piece_pool);
    drain_now();
    en_seed((uint32_t)seed);
    en_regrow();
    drain_now();
    gen_n = 0;
    gen_t = 0;
    gen_last_chord = 0xFFFFFFFFu;
    for (p = 0; p < EN_NPART; p++) gen_fd_last[p] = -1;
    sp_set = 0;                                  /* (Song mode runs its own: no Song params forced) */
    for (p = 0; p < NPARAMS_ALL; p++) gen_par_last[p] = p < P_NPARAMS ? piece_par[p] : SP[p - P_NPARAMS].def;
    gen_end = (uint32_t)((float)max_bars * 4.0f * 60.0f / (float)(piece_par[P_TEMPO] > 0 ? piece_par[P_TEMPO] : 120)
                         * EN_SR);
    gen_on = 1;
    en_play(1);
    drain_now();
    return 0;
}

int fm1dub_gen_step(int frames)
{
    int i;
    while (frames > 0 && gen_on) {
        en_render(ibuf, 32, 4096);
        if (gen_last_chord == gen_t)             /* a stab this block: thrown or not (stab_fire decides after its MIDI) */
            for (i = gen_n - 1; i >= 0 && gen_time[i] == gen_t; i--)
                if (gen_kind[i] == EV_CHORD) gen_arg[i] = (int16_t)en_stab_thrown;
        gen_t += 32;
        frames -= 32;
        for (i = 0; i < EN_NPART; i++) {
            const int q = (int)(fd_g[i] * 127.0f + 0.5f);
            if (q != gen_fd_last[i]) { gen_push(EV_FADER, i, q, 0); gen_fd_last[i] = q; }
        }
        gen_param(P_NPARAMS + SP_CO, hundredths(song_co));
        gen_param(P_NPARAMS + SP_WET, hundredths(song_wet));
        gen_param(P_NPARAMS + SP_NTHR, hundredths(song_nthr));
        gen_param(P_NPARAMS + SP_ARC, hundredths(arc));
        gen_param(P_NPARAMS + SP_DEPTH, hundredths(sl_ds));
        for (i = 0; i < 2; i++) {                /* the glides: the knob each is on, the piece's own + its offset */
            const int p = GL_PAR[i][gl_t[i]], lo = en_param_info(p)->lo, hi = en_param_info(p)->hi;
            int v = par[p] + (int)(gl_o[i] < 0.0f ? gl_o[i] - 0.5f : gl_o[i] + 0.5f);
            gen_param(p, v < lo ? lo : v > hi ? hi : v);
        }
        if (gen_t > 4410u && (!en_playing || song_ph == EN_SG_END || gen_t >= gen_end)) gen_on = 0;
    }
    return gen_on ? 0 : 1;
}

/* a kick heard by another DUB-1 instance: what the kick's drum_fire does to this engine's duck (amb.c sets
 * duck_x = duck_xb = 1 on a kick), so a song's chord, pings and bass duck under its kick lane */
void fm1dub_duck(float x)
{
    if (x > duck_x) duck_x = x;
    if (x > duck_xb) duck_xb = x;
}

int fm1dub_gen_count(void) { return gen_n; }
int fm1dub_gen_time(int i) { return (unsigned)i < (unsigned)gen_n ? (int)gen_time[i] : 0; }
int fm1dub_gen_kind(int i) { return (unsigned)i < (unsigned)gen_n ? gen_kind[i] : 0; }
int fm1dub_gen_note(int i) { return (unsigned)i < (unsigned)gen_n ? gen_note[i] : 0; }
int fm1dub_gen_vel(int i) { return (unsigned)i < (unsigned)gen_n ? gen_vel[i] : 0; }
int fm1dub_gen_arg(int i) { return (unsigned)i < (unsigned)gen_n ? gen_arg[i] : 0; }
int fm1dub_gen_samples(void) { return (int)gen_t; }

#ifdef FM1DUB_NATIVE_TEST
#include <stdio.h>
#include <math.h>
static double rms(int frames)
{
    static float l[4096], r[4096];
    double s = 0;
    int done = 0;
    while (done < frames) {
        int k = frames - done > 4096 ? 4096 : frames - done, i;
        fm1dub_process(l, r, k);
        for (i = 0; i < k; i++) s += (double)l[i] * l[i] + (double)r[i] * r[i];
        done += k;
    }
    return sqrt(s / (2.0 * frames));
}
int main(void)
{
    int v, c[9] = {0}, i;
    fm1dub_create(48000.0f);
    printf("params %d pieces %d p0 %s tempo idx %d\n", fm1dub_num_params(), fm1dub_num_pieces(), fm1dub_param_name(0),
           P_TEMPO);
    printf("idle rms %.5f\n", rms(48000));
    for (v = 0; v < VO_N; v++) {
        rms(96000);
        fm1dub_note_on(v, v == VO_BASS ? 36 : v == VO_KIT ? 36 : 60, 110);
        printf("voice %d rms %.5f\n", v, rms(24000));
        fm1dub_note_off(v, v == VO_BASS ? 36 : 60);
    }
    rms(96000);
    fm1dub_note_on(VO_CHORD, 60, 110);
    rms(4800);
    printf("chord rms %.5f", rms(2400));
    fm1dub_duck(1.0f);
    printf(", ducked by another instance's kick %.5f\n", rms(2400));
    fm1dub_destroy();
    fm1dub_gen_start(0, 1234, 48, -1);
    while (!fm1dub_gen_step(44100)) {}
    for (i = 0; i < gen_n; i++) c[gen_kind[i]]++;
    printf("gen %d events, %.1f s; chord %d ping %d bass %d/%d drum %d fader %d\n", gen_n, gen_t / 44100.0, c[0], c[1],
           c[2], c[3], c[4], c[6]);
    for (i = 0; i < 12 && i < gen_n; i++)
        printf("  t %u kind %d note %d vel %d arg %d\n", gen_time[i], gen_kind[i], gen_note[i], gen_vel[i], gen_arg[i]);
    return 0;
}
#endif
