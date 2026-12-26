/* SPDX-License-Identifier: GPL-3.0-only */
/* DEViLBOX wrapper around K-WASUB (guizmoh/k-wasub_firmware_for_fm1, see upstream/SOURCE.txt). One translation unit:
 * this file includes the firmware's ksub.c unchanged, built as upstream's own browser emulator (KAWA_WASM, whose host
 * is upstream/web/wasm_host.c), as dubplate-wasm/src/dubplate_shim.c does for DUBPLATE.
 *
 * An instrument (the worklet): a tracker note goes through the firmware's own key path (ev_push EV_ON / EV_OFF, as
 * its MIDI input), a parameter through its own knob path (item_set), a preset through its own load (load_preset), and
 * the sound is its own render (ksub_audio: app_audio, the master gain, 256 frames). The screen, the sequencer, the
 * storage and the menus never run: app_step is not called, only its audio part (the EQ's coefficients) is.
 *
 * The firmware runs at 44.1 kHz; the output is resampled to the context rate with 4-point Hermite interpolation
 * (as dubplate_shim.c). */
#include "ksub.c"
#include "kwasub_relay.h"

#define KW_SR 44100.0f
#define KW_BLK 256

static int created;
static float step, frac;
static float wl[4], wr[4];
static float bl[KW_BLK], br[KW_BLK];
static int bpos, blen;

int kwasub_num_params(void) { return NP; }
int kwasub_param_min(int i) { return (unsigned)i < NP ? PD[i].lo : 0; }
int kwasub_param_max(int i) { return (unsigned)i < NP ? PD[i].hi : 0; }
int kwasub_param_default(int i) { return (unsigned)i < NP ? PD[i].def : 0; }
int kwasub_param_format(int i) { return (unsigned)i < NP ? PD[i].fmt : 0; }

/* the page a parameter is on: the firmware's own names repeat across pages ("MIX", "TYPE", "01 ATTACK") */
static const char *section(int i)
{
    if ((i >= A_ENG && i <= A_FINE) || i == A_P4) return "Oscillator A";
    if ((i >= B_ENG && i <= B_FINE) || i == B_P4) return "Oscillator B";
    if (i >= X_MODE && i <= X_RESET) return "Combine";
    if (i >= F_TYPE && i <= F_VEL) return "Filter";
    if (i >= AE_A && i <= AE_R) return "Amp Envelope";
    if (i >= FE_A && i <= FE_R) return "Filter Envelope";
    if (i >= ME_A && i <= ME_DST) return "Mod Envelope";
    if (i >= L1_SHP && i <= L1_SMO) return "LFO 1";
    if (i >= L2_SHP && i <= L2_SMO) return "LFO 2";
    if (i >= M1_SRC && i <= M4_AMT) return "Matrix";
    if (i >= DR_ON && i <= DR_MIX) return "Saturation";
    if (i >= CR_ON && i <= CR_MIX) return "Crusher";
    if ((i >= DL_ON && i <= DL_MIX) || i == DL_TYPE) return "Delay";
    if ((i >= RV_ON && i <= RV_MIX) || i == RV_TYPE) return "Reverb";
    if ((i >= MS_GLUE && i <= MS_VOL) || i == MB_MONO || i == S_LOCK) return "Master";
    if (i >= V_MODE && i <= P_STYLE) return "Voice";
    if (i >= ST_ON && i <= ST_SMO) return "Step";
    if (i >= CP_ON && i <= CP_PRATE) return "Compressor";
    if ((i >= SM_SEL && i <= SM_SPEED) || (i >= SM_START && i <= SM_DIR)) return "Sample";
    return "";                                   /* (SUB, NOISE, CHORUS, PHASER, OTT: the name says it) */
}
static const char *const WORDS[][2] = {{"FDBK", "Feedback"}, {"ENV", "Envelope"}, {"COMP", "Compressor"},
                                       {"X-MOD", "Cross Mod"}, {"DEST", "Destination"}, {"OTT", "OTT"},
                                       {"LFO", "LFO"}, {"P1", "P1"}, {"P2", "P2"}, {"P3", "P3"}, {"P4", "P4"}};
/* "Section: Name", title case; the oscillator's "A " / "B " and the envelopes' "01 " left out */
static char name_buf[64];
static char *put_word(char *b, const char *w, int n)
{
    unsigned k;
    int j;
    for (k = 0; k < sizeof WORDS / sizeof WORDS[0]; k++)
        if ((int)str_len(WORDS[k][0]) == n && !memcmp(WORDS[k][0], w, (unsigned)n)) return str_cat(b, WORDS[k][1]);
    for (j = 0; j < n; j++) *b++ = (char)(j && w[j] >= 'A' && w[j] <= 'Z' ? w[j] + 32 : w[j]);
    *b = 0;
    return b;
}
const char *kwasub_param_name(int i)
{
    const char *s, *n;
    char *b = name_buf;
    if ((unsigned)i >= NP) return "";
    s = section(i);
    n = PD[i].name;
    if ((s[0] == 'O' && s[1] == 's') && (n[0] == 'A' || n[0] == 'B') && n[1] == ' ') n += 2;
    if (n[0] == '0' && n[1] >= '1' && n[1] <= '9' && n[2] == ' ') n += 3;
    if (*s) { b = str_cat(b, s); b = str_cat(b, ": "); }
    while (*n) {
        int k = 0;
        while (n[k] && n[k] != ' ') k++;
        b = put_word(b, n, k);
        n += k;
        if (*n) { *b++ = *n++; *b = 0; }
    }
    return name_buf;
}
/* the oscillator settings' names follow the engine (WAVE / DETUNE / MOTION ...): the firmware's own, live */
const char *kwasub_param_label(int i) { return (unsigned)i < NP ? item_name((uint32_t)i) : ""; }
/* a value as the firmware's screen shows it (item_text reads the patch: the value put in for the call) */
static char text_buf[40];
const char *kwasub_param_text(int i, int v)
{
    int8_t keep;
    if ((unsigned)i >= NP) return "";
    keep = patch[i];
    patch[i] = (int8_t)clampi(v, PD[i].lo, PD[i].hi);
    item_text((uint32_t)i, text_buf);
    patch[i] = keep;
    return text_buf;
}

int kwasub_num_presets(void) { return (int)NFACTORY; }
const char *kwasub_preset_name(int k) { return (unsigned)k < NFACTORY ? FACTORY[k].name : ""; }
static int8_t preset_buf[NP_MAX];
static char preset_nm[16];
int kwasub_preset_param(int k, int p)
{
    if ((unsigned)k >= NFACTORY || (unsigned)p >= NP) return 0;
    preset_factory((uint32_t)k, preset_buf, preset_nm);
    return preset_buf[p];
}
int kwasub_preset_style(int k) { return kwasub_preset_param(k, P_STYLE); }
const char *kwasub_style_name(int s) { return (unsigned)s < NSTYLE ? L_STYLE[s] : ""; }
/* the firmware's own load: its echoes and reverb flushed, its macros set */
void kwasub_load_preset(int k) { if ((unsigned)k < NFACTORY) load_preset(0, (uint32_t)k); }

void kwasub_set_param(int i, int v) { if ((unsigned)i < NP) item_set((uint32_t)i, v); }
int kwasub_get_param(int i) { return (unsigned)i < NP ? patch[i] : 0; }

/* the panel's sequencer (kwasub_relay.h). While it plays, the panel's tempo rules, as its screen shows it; the song's
 * comes back with the next note after the stop, so that an echo still ringing keeps its length */
static uint8_t rl_home[RL_MAX];
static uint8_t panel_on, panel_tempo;
static uint32_t song_bpm10 = 1400;
static void tempo(void) { ks_bpm10 = panel_tempo ? rl_bpm10 : song_bpm10; }
void kwasub_set_bpm(float bpm)
{
    if (bpm < 20.0f || bpm > 400.0f) return;
    song_bpm10 = (uint32_t)(bpm * 10.0f + 0.5f);
    if (!panel_on) panel_tempo = 0;
    tempo();
}
int kwasub_playing(void) { return panel_on; }
static void panel_stop(void)
{
    if (panel_on) ev_push(EV_SEQ, 0, 0);
    panel_on = sq_rec = ks_click = 0;
}
static void panel_state(uint32_t half, uint32_t bits)
{
    uint32_t i, at = 2u * half;
    for (i = 0; i < RL_NBLK; i++) {
        uint32_t n = RL_BLK[i].n, room = (n + 1u) & ~1u;
        if (at < room) { memcpy((uint8_t *)RL_BLK[i].p + at, &bits, n - at < 2u ? 1u : 2u); return; }   /* (little endian) */
        at -= room;
    }
}
/* the state as it was before the panel: a new panel starts from there. The preset's own macros stay */
static void panel_close(void)
{
    uint8_t dst[8];
    int8_t amt[8];
    panel_stop();
    memcpy(dst, perf.mc_dst, 8);
    memcpy(amt, perf.mc_amt, 8);
    rl_copy(rl_home, 0);
    memcpy(perf.mc_dst, dst, 8);
    memcpy(perf.mc_amt, amt, 8);
    eq_dirty = 1;
}
void kwasub_command(uint32_t w)
{
    uint32_t t = w & 255u, a = w >> 8 & 255u;
    if (w & RL_DATA) { panel_state(w >> 16 & 0x7FFFu, w & 0xFFFFu); eq_dirty = 1; tempo(); return; }
    if (t == RL_CLOSE) { panel_close(); return; }
    if (t != EV_SEQ && t != EV_DRUM && t != EV_SYNC && t != EV_PANIC) return;
    if (t == EV_SEQ) { panel_on = a != 0; if (a) panel_tempo = 1; tempo(); }
    if (t == EV_PANIC) fx_flush = 2;             /* (panic_all: the echoes too) */
    ev_push(t, a, w >> 16);
}

/* the key path the firmware's MIDI input takes (midi_in: EV_ON / EV_OFF, no channel filter here) */
void kwasub_note_on(int note, int vel)
{
    if (panel_tempo && !panel_on) { panel_tempo = 0; tempo(); }
    ev_push(EV_ON, (uint32_t)note & 0x7Fu, (uint32_t)(vel < 1 ? 1 : vel > 127 ? 127 : vel));
}
void kwasub_note_off(int note) { ev_push(EV_OFF, (uint32_t)note & 0x7Fu, 0); }
void kwasub_all_notes_off(void) { panel_stop(); ev_push(EV_PANIC, 0, 0); }
void kwasub_pitch_bend(int v14) { ks_bend = (v14 - 8192) * 4; }   /* (midi_in's own scale) */

int kwasub_create(float sample_rate)
{
    if (created) return -1;
    ksub_init();                                 /* app_init: the settings' defaults, the first factory sound */
    ksub_master(4096);                           /* unity: the level is set by DEViLBOX's normalization */
    rl_copy(rl_home, 1);
    step = KW_SR / (sample_rate > 8000.0f ? sample_rate : 48000.0f);
    frac = 0.0f;
    memset(wl, 0, sizeof(wl));
    memset(wr, 0, sizeof(wr));
    bpos = blen = 0;
    created = 1;
    return 0;
}
void kwasub_destroy(void) { if (created) ev_push(EV_PANIC, 0, 0); created = 0; }

/* app_step's audio part, as the firmware runs it each loop: the EQ's coefficients (and again while an LFO moves them) */
static void eq_tick(void)
{
    static uint8_t eq_moved;
    static uint32_t eq_ms;
    uint32_t k, any = 0;
    if (eq_dirty) { eq_update(); return; }
    for (k = 0; k < 8u; k++) any |= gmod[D_EQ1F + k] != 0;
    if ((any || eq_moved) && fm1_ms - eq_ms >= 2u && eq_coefs()) { eq_ms = fm1_ms; eq_moved = (uint8_t)any; }
}
static void refill(void)
{
    const float *o;
    int i;
    eq_tick();
    o = ksub_audio();
    for (i = 0; i < KW_BLK; i++) { bl[i] = o[2 * i]; br[i] = o[2 * i + 1]; }
    bpos = 0;
    blen = KW_BLK;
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
void kwasub_process(float *outL, float *outR, int n)
{
    int i;
    if (!created) { memset(outL, 0, sizeof(float) * (unsigned)n); memset(outR, 0, sizeof(float) * (unsigned)n); return; }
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
