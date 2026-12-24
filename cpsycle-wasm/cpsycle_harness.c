/*
 * cpsycle WASM harness — Psycle tracker (.psy) playback
 *
 * Wraps the cpsycle audio engine for Emscripten/AudioWorklet.
 * Outputs interleaved stereo F32 at the rate given to cpsycle_set_sample_rate (48000 Hz until then).
 */

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#define EXPORT EMSCRIPTEN_KEEPALIVE
#else
#define EXPORT
#endif

#include "exclusivelock.h"
#include "machine.h"
#include "machinefactory.h"
#include "player.h"
#include "plugincatcher.h"
#include "rms.h"
#include "sequencer.h"
#include "silentdriver.h"
#include "song.h"
#include "songio.h"

#define RENDER_BLOCK_SIZE 2048

/* ---- State ---- */

static psy_audio_Player g_player;
static psy_audio_Song *g_song = NULL;
static psy_audio_MachineCallback g_machinecallback;
static psy_audio_MachineFactory g_machinefactory;
static psy_audio_PluginCatcher g_plugincatcher;
static int g_initialized = 0;
static int g_song_ended = 0;
static int g_sample_rate = 48000;

/* Psycle's machines, sampler and sequencer all ask the audio driver for the rate. The silent driver of this build always
 * answers 44100, so its table is copied with the host's own rate in it. */
static psy_AudioDriverVTable g_driver_vtable;
static psy_dsp_big_hz_t driver_samplerate(psy_AudioDriver *driver) { (void)driver; return (psy_dsp_big_hz_t)g_sample_rate; }

/* Temp file path for Emscripten MEMFS */
static const char *TEMP_PSY_PATH = "/tmp/current.psy";

/* ---- Public API ---- */

/* The host's rate; takes effect at the next cpsycle_init. */
void EXPORT cpsycle_set_sample_rate(int rate) {
    if (rate > 0) g_sample_rate = rate;
}

int EXPORT cpsycle_init(const uint8_t *data, uint32_t size) {
    /* Clean up previous */
    if (g_initialized) {
        psy_audio_player_stop(&g_player);
        psy_audio_player_dispose(&g_player);
        if (g_song) {
            psy_audio_song_deallocate(g_song);
            g_song = NULL;
        }
        psy_audio_machinefactory_dispose(&g_machinefactory);
        psy_audio_plugincatcher_dispose(&g_plugincatcher);
        psy_audio_dispose();
        g_initialized = 0;
    }
    g_song_ended = 0;

    /* Write data to MEMFS temp file */
    FILE *f = fopen(TEMP_PSY_PATH, "wb");
    if (!f) return -1;
    size_t written = fwrite(data, 1, size, f);
    fclose(f);
    if (written != size) return -2;

    /* Initialize audio subsystem */
    psy_audio_init();

    /* Set up machine callback */
    psy_audio_machinecallback_init(&g_machinecallback);

    /* Initialize plugin catcher (minimal) */
    psy_audio_plugincatcher_init(&g_plugincatcher);

    /* Initialize machine factory */
    psy_audio_machinefactory_init(&g_machinefactory, &g_machinecallback, &g_plugincatcher);

    /* Initialize player */
    psy_audio_player_init(&g_player, NULL, NULL);
    g_driver_vtable = *g_player.driver->vtable;
    g_driver_vtable.samplerate = driver_samplerate;
    g_player.driver->vtable = &g_driver_vtable;
    psy_dsp_rmsvol_setsamplerate((unsigned int)g_sample_rate);
    psy_audio_machinecallback_setplayer(&g_machinecallback, &g_player);

    /* Allocate and load song */
    g_song = psy_audio_song_allocinit(&g_machinefactory);
    if (!g_song) {
        psy_audio_player_dispose(&g_player);
        psy_audio_machinefactory_dispose(&g_machinefactory);
        psy_audio_plugincatcher_dispose(&g_plugincatcher);
        psy_audio_dispose();
        return -3;
    }

    psy_audio_machinecallback_set_song(&g_machinecallback, g_song);

    /* Load the song file */
    psy_audio_SongFile songfile;
    psy_audio_songfile_init(&songfile);
    songfile.song = g_song;
    int err = psy_audio_songfile_load(&songfile, TEMP_PSY_PATH);
    psy_audio_songfile_dispose(&songfile);

    if (err != PSY_OK) {
        psy_audio_song_deallocate(g_song);
        g_song = NULL;
        psy_audio_player_dispose(&g_player);
        psy_audio_machinefactory_dispose(&g_machinefactory);
        psy_audio_plugincatcher_dispose(&g_plugincatcher);
        psy_audio_dispose();
        return -4;
    }

    /* Connect song to player */
    psy_audio_exclusivelock_enter();
    psy_audio_player_setsong(&g_player, g_song);
    psy_audio_player_setbpm(&g_player, g_song->properties.bpm);
    psy_audio_player_set_lpb(&g_player, g_song->properties.lpb);
    psy_audio_exclusivelock_leave();

    /* Start playback */
    psy_audio_sequencer_stop_loop(&g_player.sequencer);
    psy_audio_player_setposition(&g_player, 0.0);
    psy_audio_player_start(&g_player);

    g_initialized = 1;

    /* Clean up temp file */
    remove(TEMP_PSY_PATH);

    return 0;
}

void EXPORT cpsycle_stop(void) {
    if (g_initialized) {
        psy_audio_player_stop(&g_player);
        psy_audio_player_dispose(&g_player);
        if (g_song) {
            psy_audio_song_deallocate(g_song);
            g_song = NULL;
        }
        psy_audio_machinefactory_dispose(&g_machinefactory);
        psy_audio_plugincatcher_dispose(&g_plugincatcher);
        psy_audio_dispose();
        g_initialized = 0;
    }
    g_song_ended = 0;
}

int EXPORT cpsycle_render(float *buf, int frames) {
    if (!g_initialized || !g_song || g_song_ended) {
        memset(buf, 0, (size_t)frames * 2 * sizeof(float));
        return 0;
    }

    int numsamples = frames;
    if (numsamples > RENDER_BLOCK_SIZE) numsamples = RENDER_BLOCK_SIZE;

    int hostisplaying = 1;
    psy_dsp_amp_t *rendered = psy_audio_player_work(&g_player, &numsamples, &hostisplaying);

    if (!rendered || numsamples <= 0) {
        g_song_ended = 1;
        memset(buf, 0, (size_t)frames * 2 * sizeof(float));
        return 0;
    }

    /* Scale from native range [-32768, 32768] to [-1, 1] */
    int total = numsamples * 2;
    const float scale = 1.0f / 32768.0f;
    for (int i = 0; i < total; i++) {
        buf[i] = rendered[i] * scale;
    }

    /* Zero-fill remainder */
    if (numsamples < frames) {
        memset(buf + numsamples * 2, 0, (size_t)(frames - numsamples) * 2 * sizeof(float));
    }

    if (!hostisplaying) {
        g_song_ended = 1;
    }

    return numsamples;
}

/* The order (of the first sequence track, the one the grid shows) and row the sequencer has reached; -1 when none. */
static int sequencer_place(int want_row) {
    if (!g_initialized || !g_song || g_song_ended) return -1;
    const psy_dsp_big_beat_t beat = psy_audio_sequencer_position(&g_player.sequencer);
    const uintptr_t orders = psy_audio_sequence_track_size(&g_song->sequence, 0);
    for (uintptr_t k = 0; k < orders; k++) {
        const psy_audio_OrderIndex at = psy_audio_orderindex_make(0, k);
        const psy_audio_SequenceEntry *entry = psy_audio_sequence_entry(&g_song->sequence, at);
        const psy_dsp_big_beat_t in = beat - psy_audio_sequence_offset(&g_song->sequence, at);
        /* half a sample of rounding slack */
        if (entry && in > -1e-6 && in < psy_audio_sequenceentry_length(entry) - 1e-6)
            return want_row ? (int)(in * g_song->properties.lpb + 1e-5) : (int)k;
    }
    return -1;
}

int EXPORT cpsycle_get_order(void) { return sequencer_place(0); }
int EXPORT cpsycle_get_row(void) { return sequencer_place(1); }

int EXPORT cpsycle_get_sample_rate(void) {
    return g_sample_rate;
}

/* The tempo the sequencer runs at now, its line and tick commands included; a line lasts 60 / (bpm * lines per beat) s. */
double EXPORT cpsycle_get_bpm(void) {
    return g_initialized ? g_player.sequencer.seqtime.bpm * psy_audio_sequencer_speed(&g_player.sequencer) : 0.0;
}
int EXPORT cpsycle_get_lines_per_beat(void) { return g_initialized ? (int)g_player.sequencer.lpb : 0; }

/* ---- Per-channel muting ---- */

/*
 * Psycle uses a machine-based architecture. Tracks map to pattern tracks.
 * We use psy_audio_patterns_mutetrack/unmutetrack for built-in track muting.
 *
 * gain == 0 → muted
 * gain >  0 → unmuted
 */

void EXPORT cpsycle_set_channel_gain(int ch, float gain) {
    if (!g_initialized || !g_song) return;
    if (ch < 0) return;

    if (gain <= 0.0f) {
        psy_audio_patterns_mutetrack(&g_song->patterns, (uintptr_t)ch);
    } else {
        psy_audio_patterns_unmutetrack(&g_song->patterns, (uintptr_t)ch);
    }
}

/* The loaded song, for the grid reader in cpsycle_grid.c (CpsycleEdit target). */
psy_audio_Song *cpsycle_current_song(void) { return g_song; }
