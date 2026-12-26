/* SPDX-License-Identifier: GPL-3.0-only
 * DEViLBOX K-WASUB screen module: the firmware's ksub.c built as upstream's own browser emulator (KAWA_WASM, host
 * upstream/web/wasm_host.c), silent. The sound stays on the KWasub engine (kwasub_shim.c, the worklet); this module
 * runs the firmware's main loop (app_step: pages, menus, buttons, keys, encoders, LEDs, the 240x240 screen) so the
 * hardware UI shows the device's real screen. The added exports let the page mirror the parameters (patch[]) both
 * ways with the instrument store, as fm1dub-ui-wasm does for DUB-1.
 */
#include "ksub.c"
#include "kwasub_relay.h"

#define UI_EXPORT __attribute__((used, visibility("default")))
#define UI_MAX_CATCHUP_MS 250u   /* a background tab: run at most this much firmware time in one tick */

static int8_t ui_seen[NP];
static uint16_t ui_changed_idx[NP];
static uint32_t ui_rem;          /* firmware time owed, in 1/1000 frames */

static void ui_mark_seen(void) { for (int k = 0; k < (int)NP; k++) ui_seen[k] = patch[k]; }

UI_EXPORT int kwasub_ui_num_params(void) { return NP; }

/* what the panel did, for the sound module (kwasub_relay.h) */
static uint8_t rl_seen[RL_MAX], rl_now[RL_MAX];
static uint32_t rl_words[RL_MAX / 2u + 64u], rl_ev;
static void rl_mark_seen(void) { rl_bpm10 = ks_bpm10; rl_copy(rl_seen, 1); }

/* the changed state first, then the events that act on it. PLAY brings the whole state: the sound may be a new one */
UI_EXPORT int kwasub_ui_commands(void)
{
    uint32_t n = 0, i, len, all = 0;
    if (ev_w - rl_ev > 64u) rl_ev = ev_w - 64u;
    for (i = rl_ev; i != ev_w; i++) all |= (evq[i % 64u] & 0xFFFFu) == (EV_SEQ | 1u << 8);
    rl_bpm10 = ks_bpm10;
    len = rl_copy(rl_now, 1);
    for (i = 0; i < len; i += 2u)
        if (all || rl_now[i] != rl_seen[i] || rl_now[i + 1u] != rl_seen[i + 1u])
            rl_words[n++] = RL_DATA | (i / 2u) << 16 | rl_now[i] | (uint32_t)rl_now[i + 1u] << 8;
    memcpy(rl_seen, rl_now, len);
    for (; rl_ev != ev_w; rl_ev++) {
        uint32_t w = evq[rl_ev % 64u], t = w & 255u;
        /* shortcut: notes stay out, the panel's keys play the engine themselves; a SEQ step's preview note and a
         * latched HOLD are therefore not heard, until the keys come from here too */
        if (t != EV_ON && t != EV_OFF) rl_words[n++] = w;
    }
    return (int)n;
}
UI_EXPORT uint32_t *kwasub_ui_commands_buf(void) { return rl_words; }
UI_EXPORT int kwasub_ui_playing(void) { return sq_play; }
/* the sound was stopped elsewhere: the screen's sequencer rests too, and says nothing of it */
UI_EXPORT void kwasub_ui_stop(void) { ev_push(EV_SEQ, 0, 0); sq_rec = 0; rl_ev = ev_w; }

/* boot silent: master 0, the render costs CPU (the firmware's sequencer and events live there) but makes no sound */
UI_EXPORT void kwasub_ui_boot(void)
{
    ksub_init();
    ksub_master(0);
    ui_mark_seen();
    rl_mark_seen();
    rl_ev = ev_w;
}

/* ms of wall time: one audio block (256 frames, advances fm1_ms) then one main-loop pass per block, as the emulator */
UI_EXPORT void kwasub_ui_tick(int ms)
{
    if (ms <= 0) return;
    if ((uint32_t)ms > UI_MAX_CATCHUP_MS) ms = (int)UI_MAX_CATCHUP_MS;
    ui_rem += (uint32_t)ms * FS;
    while (ui_rem >= HALF_FRAMES * 1000u) {
        ui_rem -= HALF_FRAMES * 1000u;
        ksub_audio();
        ksub_step();
    }
}

UI_EXPORT int kwasub_ui_par_get(int k) { return (k >= 0 && k < (int)NP) ? patch[k] : 0; }

/* a value from the store (knob panel, MIDI): through the firmware's knob path, not reported back as a change */
UI_EXPORT void kwasub_ui_par_set(int k, int v)
{
    if (k < 0 || k >= (int)NP) return;
    item_set((uint32_t)k, v);
    ui_seen[k] = patch[k];
    g_force = 1;
}

/* a factory preset from the store: the firmware's own load, its values not reported back */
UI_EXPORT void kwasub_ui_load_preset(int k)
{
    if (k < 0 || k >= (int)NFACTORY) return;
    load_preset(0, (uint32_t)k);
    ui_mark_seen();
    rl_mark_seen();                              /* (the sound module loads it itself) */
    g_force = 1;
}

/* the params the firmware changed since the last call (its own knobs, pages, preset loads): their indexes */
UI_EXPORT int kwasub_ui_changed(void)
{
    int n = 0;
    for (int k = 0; k < (int)NP; k++)
        if (patch[k] != ui_seen[k]) { ui_seen[k] = patch[k]; ui_changed_idx[n++] = (uint16_t)k; }
    return n;
}
UI_EXPORT uint16_t *kwasub_ui_changed_buf(void) { return ui_changed_idx; }

/* input, as the emulator page sends it: buttons by platform.c's BTN_ order, keys bit 0 = the lowest of 27 */
UI_EXPORT void kwasub_ui_button(int id, int down) { ksub_button((uint32_t)id, (uint32_t)(down != 0)); }
UI_EXPORT void kwasub_ui_keys(uint32_t mask) { ksub_keys(mask); }
UI_EXPORT void kwasub_ui_turn(int enc, int steps) { ksub_turn((uint32_t)enc, steps); }

/* the screen: 240x240 RGB565, native order (gfx.c draws byte-swapped for the panel, lcd_blit swaps it back) */
UI_EXPORT uint16_t *kwasub_ui_screen(void) { return ksub_screen(); }
UI_EXPORT uint32_t kwasub_ui_screen_gen(void) { return ksub_screen_gen(); }

/* the LEDs (ui_leds: 0 off, 1 dim, 2 lit) as masks: buttons by BTN_ bit, keys bit k */
UI_EXPORT uint32_t kwasub_ui_lit_buttons(void)
{
    uint32_t m = 0;
    for (uint32_t i = 0; i < 14u; i++) if (w_leds[i] >= 2u) m |= 1u << i;
    return m;
}
UI_EXPORT uint32_t kwasub_ui_lit_keys(void)
{
    uint32_t m = 0;
    for (uint32_t k = 0; k < 27u; k++) if (w_leds[KEY_LED(k)] >= 2u) m |= 1u << k;
    return m;
}

/* the note key k plays (ksub_ui.c: 53 + k + 12 * OCT, the keybed from F3 at the firmware's octave), so the panel
 * keys can play the engine at the octave OCT- / OCT+ set on the firmware */
UI_EXPORT int32_t kwasub_ui_key_note(uint32_t k) { return clampi(53 + (int32_t)k + 12 * OCT, 0, 127); }
