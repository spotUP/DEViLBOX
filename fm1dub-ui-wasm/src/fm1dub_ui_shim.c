/* SPDX-License-Identifier: GPL-3.0-only
 * DEViLBOX DUB-1 screen module: upstream's web emulator (web/emu/amb_web.c, which includes host/amb_host.c and the
 * firmware UI) compiled silent. The sound stays on the fm1dub engine (../fm1dub-wasm); this module runs only the
 * firmware's own pages, buttons, keys and encoders so the hardware UI can show the device's real screen.
 * The added exports let the page mirror the knob values (proj.par) both ways with the instrument store.
 */
#include "../upstream/web/emu/amb_web.c"

#define UI_EXPORT __attribute__((used, visibility("default")))

/* fm1dub_ui_engine.c */
void ui_engine_before_tick(void);
void ui_engine_skip(void);
int ui_engine_read(void);
uint32_t *ui_engine_words(void);

static int16_t ui_seen[P_NPARAMS];
static uint16_t ui_changed_idx[P_NPARAMS];

UI_EXPORT int fm1dub_ui_num_params(void) { return P_NPARAMS; }

/* the sequencer to rest, PLAY dark: the panel's sound was stopped elsewhere (the tracker's Stop) */
UI_EXPORT void fm1dub_ui_stop(void)
{
    en_play(0);
    sp_tp.playing = 0;
}

/* boot silent: master 0, so the engine's render costs CPU but makes no sound to drain. The device starts playing as
 * it is switched on; the panel starts at rest, so opening it is silent and the first PLAY plays */
UI_EXPORT void fm1dub_ui_boot(void)
{
    web_master(0);
    boot();
    fm1dub_ui_stop();
    run_ms(12);                                  /* (a render or two: the boot's words are through) */
    ui_engine_skip();
    for (int k = 0; k < P_NPARAMS; k++) ui_seen[k] = proj.par[k];
}

UI_EXPORT void fm1dub_ui_tick(int ms) { ui_engine_before_tick(); if (ms > 0) run_ms((uint32_t)ms); }

/* the panel's commands since the last call, as words for the sound module (fm1dub_command) */
UI_EXPORT int fm1dub_ui_commands(void) { return ui_engine_read(); }
UI_EXPORT uint32_t *fm1dub_ui_commands_buf(void) { return ui_engine_words(); }
UI_EXPORT int fm1dub_ui_playing(void) { return en_playing; }
/* the notes the silent engine struck so far, by layer, as fm1dub_hits: the tests hold the two side by side */
UI_EXPORT int fm1dub_ui_hits(int layer) { return (unsigned)layer < 5u ? (int)en_hits[layer] : 0; }

UI_EXPORT int fm1dub_ui_par_get(int k) { return (k >= 0 && k < P_NPARAMS) ? proj.par[k] : 0; }

/* a value from the store (knob panel, MIDI): written as the firmware would, not reported back as a change */
UI_EXPORT void fm1dub_ui_par_set(int k, int v)
{
    if (k < 0 || k >= P_NPARAMS) return;
    proj.par[k] = (int16_t)v;
    en_set(k, v);
    ui_seen[k] = (int16_t)v;
}

/* the params the firmware changed since the last call (its own knobs, pages, set loads): their indexes */
UI_EXPORT int fm1dub_ui_changed(void)
{
    int n = 0;
    for (int k = 0; k < P_NPARAMS; k++)
        if (proj.par[k] != ui_seen[k]) { ui_seen[k] = proj.par[k]; ui_changed_idx[n++] = (uint16_t)k; }
    return n;
}

/* the MIDI note of key k (key 0 is F3; OCT- / OCT+ are levels here, not octaves), or -1 while the firmware uses its
 * keys as controls: a question or an outcome on the screen, REC held, the Arrangement page, the Pattern page (ui.c,
 * the keys' part of the input) */
UI_EXPORT int fm1dub_ui_key_note(int k)
{
    if (k < 0 || k >= NKEYS || sxw_asking() || ui.ask_swallow || ui.out_until) return -1;
    if ((ui.btn >> B_REC & 1u) || ui.perf || ui.view == V_PAT || ui.view == V_STEP) return -1;
    return 53 + k;
}

UI_EXPORT uint16_t *fm1dub_ui_changed_buf(void) { return ui_changed_idx; }
