/* SPDX-License-Identifier: GPL-3.0-only
 * DEViLBOX DUB-1 screen module: upstream's web emulator (web/emu/amb_web.c, which includes host/amb_host.c and the
 * firmware UI) compiled silent. The sound stays on the fm1dub engine (../fm1dub-wasm); this module runs only the
 * firmware's own pages, buttons, keys and encoders so the hardware UI can show the device's real screen.
 * The added exports let the page mirror the knob values (proj.par) both ways with the instrument store.
 */
#include "../upstream/web/emu/amb_web.c"

#define UI_EXPORT __attribute__((used, visibility("default")))

static int16_t ui_seen[P_NPARAMS];
static uint16_t ui_changed_idx[P_NPARAMS];

UI_EXPORT int fm1dub_ui_num_params(void) { return P_NPARAMS; }

/* boot silent: master 0, so the engine's render costs CPU but makes no sound to drain */
UI_EXPORT void fm1dub_ui_boot(void)
{
    web_master(0);
    boot();
    for (int k = 0; k < P_NPARAMS; k++) ui_seen[k] = proj.par[k];
}

UI_EXPORT void fm1dub_ui_tick(int ms) { if (ms > 0) run_ms((uint32_t)ms); }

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
