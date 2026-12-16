/* SPDX-License-Identifier: MPL-2.0 */
/* DEViLBOX wrapper around AMB-1 Ambient Machine (upstream/amb.c, charlesvestal/fm1-amb). One translation unit: this
 * file includes amb.c and adds the instrument exports; amb.c is not edited.
 *
 * AMB-1 is a generator: the instrument is the whole piece. A tracker note-on sets Root to the note's pitch class and
 * starts the garden (en_play(1)); a note-off rests it (en_play(0), the tails ring on). Velocity scales the output
 * gain (en_render's gain_q12). One engine per module instance (the engine's state is static). The output is
 * resampled from EN_SR to the context rate (../../fm1-common/fm1_resample.h). */
#include <stddef.h>
#include <string.h>
#include "amb.c"
#include "fm1_resample.h"

void en_midi_out(uint32_t st, uint32_t d1, uint32_t d2) { (void)st; (void)d1; (void)d2; }

static int created;
static int16_t shadow[P_NPARAMS];                /* what was last set, per parameter */
static fm1_rs_t rs;
static int32_t ibuf[2 * FM1_RS_BLK];
static uint32_t gain_q12 = 4096;
static int queued;                               /* commands posted since the last drain (the queue holds 64) */

static void drain_now(void) { en_render(ibuf, 0, gain_q12); queued = 0; }
static void posted(void) { if (++queued >= 32) drain_now(); }

/* ---------------------------------------------------------------- parameters and pieces --- */
int fm1amb_num_params(void) { return P_NPARAMS; }
const char *fm1amb_param_name(int i) { return (unsigned)i < P_NPARAMS ? en_param_info(i)->name : ""; }
int fm1amb_param_min(int i) { return (unsigned)i < P_NPARAMS ? en_param_info(i)->lo : 0; }
int fm1amb_param_max(int i) { return (unsigned)i < P_NPARAMS ? en_param_info(i)->hi : 0; }
int fm1amb_param_default(int i) { return (unsigned)i < P_NPARAMS ? en_param_info(i)->def : 0; }
static char text_buf[16];
const char *fm1amb_param_text(int i, int v)
{
    memset(text_buf, 0, sizeof(text_buf));
    if ((unsigned)i < P_NPARAMS) en_param_text(i, v, text_buf);
    return text_buf;
}
int fm1amb_num_pieces(void) { return EN_NPIECES; }
const char *fm1amb_piece_name(int i) { return en_piece_name(i); }
static int16_t piece_par[P_NPARAMS];
static uint16_t piece_pool;
int fm1amb_piece_param(int i, int p)
{
    en_piece(i, piece_par, &piece_pool);
    return (unsigned)p < P_NPARAMS ? piece_par[p] : 0;
}
int fm1amb_param_index(int which)                /* by meaning: 0 tempo, 1 root, 2 mode */
{
    static const int IDX[] = {P_TEMPO, P_ROOT, P_MODE};
    return (unsigned)which < 3u ? IDX[which] : -1;
}

void fm1amb_set_param(int index, int value)
{
    if ((unsigned)index >= P_NPARAMS) return;
    if (value < en_param_info(index)->lo) value = en_param_info(index)->lo;
    if (value > en_param_info(index)->hi) value = en_param_info(index)->hi;
    shadow[index] = (int16_t)value;
    en_set(index, value);
    posted();
    /* the engine keeps the scale apart from Mode (upstream's app sets both, as en_piece does) */
    if (index == P_MODE) { en_pool(EN_MODE_POOL[value]); posted(); }
}
int fm1amb_get_param(int index) { return (unsigned)index < P_NPARAMS ? shadow[index] : 0; }

/* ---------------------------------------------------------------- transport --- */
void fm1amb_play(int on) { en_play(on); posted(); }
void fm1amb_next(void) { en_next(); posted(); }
void fm1amb_freeze(int on) { en_freeze(on); posted(); }
void fm1amb_seed(int s) { en_seed((uint32_t)s); posted(); }
void fm1amb_regrow(void) { en_regrow(); posted(); }
void fm1amb_panic(void) { en_panic(); drain_now(); }

void fm1amb_note_on(int note, int vel)
{
    if (vel < 1) vel = 1;
    if (vel > 127) vel = 127;
    gain_q12 = (uint32_t)(4096 * vel / 127);
    fm1amb_set_param(P_ROOT, ((note % 12) + 12) % 12);
    fm1amb_play(1);
}
void fm1amb_note_off(void) { fm1amb_play(0); }

/* ---------------------------------------------------------------- the instrument --- */
int fm1amb_create(float sample_rate)
{
    int i;
    if (created) return -1;
    en_init();
    for (i = 0; i < P_NPARAMS; i++) shadow[i] = en_param_info(i)->def;
    fm1_rs_init(&rs, (float)EN_SR, sample_rate);
    gain_q12 = 4096;
    queued = 0;
    created = 1;
    return 0;
}

void fm1amb_destroy(void) { if (created) { en_play(0); en_panic(); drain_now(); } created = 0; }

static void refill(fm1_rs_t *r)
{
    en_render(ibuf, FM1_RS_BLK, gain_q12);
    queued = 0;
    fm1_rs_load(r, ibuf, FM1_RS_BLK);
}

void fm1amb_process(float *outL, float *outR, int n)
{
    if (!created) { memset(outL, 0, sizeof(float) * (size_t)n); memset(outR, 0, sizeof(float) * (size_t)n); return; }
    fm1_rs_process(&rs, refill, outL, outR, n);
}

/* ---------------------------------------------------------------- state for the panel --- */
/* upstream's app_state layout (web/app/amb_api.c): playing, frozen, chord root, chord size, chord[4], pad amp[4],
 * drift, pad level, bass level, arc, sixteenths, loop pos[4], loop glow[4], drum pos[3], drum glow[3], pulse rest,
 * then the loops' notes (EN_NLOOP x EN_LOOP_MAX, -1 rest) */
#define ST_N (32 + EN_NLOOP * EN_LOOP_MAX)
static float st[ST_N];
float *fm1amb_state(void)
{
    int i, l;
    st[0] = en_playing;
    st[1] = en_frozen;
    st[2] = en_chord_root;
    st[3] = en_chord_n;
    for (i = 0; i < EN_NPAD; i++) { st[4 + i] = en_chord[i]; st[8 + i] = en_pad_amp[i]; }
    st[12] = en_drift;
    st[13] = en_pad_level;
    st[14] = en_bass_level;
    st[15] = en_arc;
    st[16] = (float)en_bars;
    for (l = 0; l < EN_NLOOP; l++) { st[17 + l] = en_loop_pos[l]; st[21 + l] = en_loop_glow[l]; }
    for (i = 0; i < EN_NDRUM; i++) { st[25 + i] = en_drum_pos[i]; st[28 + i] = en_drum_glow[i]; }
    st[31] = en_pulse_rest;
    for (l = 0; l < EN_NLOOP; l++)
        for (i = 0; i < EN_LOOP_MAX; i++) st[32 + l * EN_LOOP_MAX + i] = en_loop_note[l][i];
    return st;
}
int fm1amb_state_len(void) { return ST_N; }
int fm1amb_drum_pat(int d) { return (int)en_drum_pat[d % EN_NDRUM]; }
int fm1amb_loop_len(int l) { return EN_LOOP_LEN[l % EN_NLOOP]; }
int fm1amb_drum_steps(int d) { return EN_DRUM_N[d % EN_NDRUM]; }
