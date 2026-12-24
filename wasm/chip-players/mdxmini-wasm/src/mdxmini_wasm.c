/**
 * mdxmini_wasm.c - Emscripten WASM bridge for mdxmini MDX player
 *
 * Provides a simple C API for loading MDX files from memory and rendering
 * S16 stereo audio, suitable for use from an AudioWorklet.
 */

#include <stdlib.h>
#include <string.h>
#include <emscripten/emscripten.h>

#include "mdxmini.h"
#include "mdx.h"
#include "class.h"
#include "mdx2151.h"
#include "pcm8.h"

static t_mdxmini g_mdx;
static int g_initialized = 0;
static int g_loaded = 0;
static unsigned int g_mute_mask = 0xffffu; /* bit = track audible */
static int g_sample_rate = 44100;

/* Temporary buffer for S16 rendering */
#define MAX_RENDER_FRAMES 4096
static short g_render_buf[MAX_RENDER_FRAMES * 2]; /* stereo */

EMSCRIPTEN_KEEPALIVE
void mdxmini_wasm_init(int sample_rate) {
    if (g_loaded) {
        mdx_close(&g_mdx);
        g_loaded = 0;
    }
    g_sample_rate = sample_rate > 0 ? sample_rate : 44100;
    mdx_set_rate(g_sample_rate);
    g_initialized = 1;
}

EMSCRIPTEN_KEEPALIVE
int mdxmini_wasm_load(unsigned char *data, int len) {
    if (!g_initialized) return -1;

    /* Close any previously loaded song */
    if (g_loaded) {
        mdx_close(&g_mdx);
        g_loaded = 0;
    }

    memset(&g_mdx, 0, sizeof(t_mdxmini));

    /* Set rate before opening */
    mdx_set_rate(g_sample_rate);

    /* Allocate songdata */
    g_mdx.songdata = (songdata *)malloc(sizeof(songdata));
    if (!g_mdx.songdata) return -2;
    memset(g_mdx.songdata, 0, sizeof(songdata));

    /* Construct internal instances */
    g_mdx.songdata->mdx2151 = _mdx2151_initialize();
    if (!g_mdx.songdata->mdx2151) { free(g_mdx.songdata); return -3; }
    g_mdx.songdata->mdxmml_ym2151 = _mdxmml_ym2151_initialize();
    if (!g_mdx.songdata->mdxmml_ym2151) { free(g_mdx.songdata); return -3; }
    g_mdx.songdata->pcm8 = _pcm8_initialize();
    if (!g_mdx.songdata->pcm8) { free(g_mdx.songdata); return -3; }

    /* Open MDX from memory */
    g_mdx.mdx = mdx_open_mdx_mem(data, len);
    if (!g_mdx.mdx) {
        free(g_mdx.songdata);
        return -4;
    }

    MDX_DATA *mdx = g_mdx.mdx;
    mdx->is_use_pcm8     = FLAG_TRUE;
    mdx->is_use_fm        = FLAG_TRUE;
    mdx->is_use_opl3      = FLAG_TRUE;
    mdx->is_use_ym2151    = FLAG_TRUE;
    /* pcm8() runs the YM2151 emulator only while is_use_fm_voice is set;
     * FLAG_FALSE here rendered every MDX silent since the port (2026-04-13):
     * the sequencer ran, no FM voice was ever mixed (ledger F32). */
    mdx->is_use_fm_voice  = FLAG_TRUE;
    mdx->fm_wave_form     = 0;
    mdx->master_volume    = 127;
    mdx->fm_volume        = 127;
    mdx->pcm_volume       = 127;
    mdx->max_infinite_loops = 3;
    mdx->fade_out_speed   = 5;
    mdx->dsp_speed        = g_sample_rate;

    /* Parse voice data */
    if (mdx_get_voice_parameter(mdx) != 0) {
        mdx_close_mdx(mdx);
        free(g_mdx.songdata);
        g_mdx.mdx = NULL;
        return -5;
    }

    /* No PDX loaded yet */
    g_mdx.pdx = NULL;
    mdx->haspdx = FLAG_FALSE;
    mdx->pdx_enable = FLAG_TRUE;

    /* Initialize MML parser */
    extern void ym2151_set_logging(int flag, songdata *);
    ym2151_set_logging(1, g_mdx.songdata);

    g_mdx.self = mdx_parse_mml_ym2151_async_initialize(mdx, g_mdx.pdx, g_mdx.songdata);
    if (!g_mdx.self) {
        mdx_close_mdx(mdx);
        free(g_mdx.songdata);
        g_mdx.mdx = NULL;
        return -6;
    }

    g_mdx.samples = 0;
    g_mdx.channels = pcm8_get_output_channels(g_mdx.songdata);
    g_mdx.nlg_tempo = -1;

    g_loaded = 1;
    /* The mixer's mask outlives a load: a channel muted before the song
     * changed stays muted (DEViLBOX solo/mute, ledger F25). */
    mdx2151_set_track_mask(g_mute_mask & 0xffu, g_mdx.songdata);
    pcm8_set_track_mask((g_mute_mask >> 8) & 0xffu, g_mdx.songdata);
    return 0;
}

/* Bit N set = MDX track N audible: tracks 0-7 are the YM2151 FM tracks,
 * 8-15 the PCM8 tracks, in the order the grid shows them. */
EMSCRIPTEN_KEEPALIVE
void mdxmini_wasm_set_mute_mask(unsigned int mask) {
    g_mute_mask = mask;
    if (!g_loaded || !g_mdx.self) return;
    mdx2151_set_track_mask(mask & 0xffu, g_mdx.songdata);
    pcm8_set_track_mask((mask >> 8) & 0xffu, g_mdx.songdata);
}

EMSCRIPTEN_KEEPALIVE
int mdxmini_wasm_load_pdx(unsigned char *data, int len) {
    if (!g_loaded || !g_mdx.mdx) return -1;

    /* Close previously loaded PDX if any */
    if (g_mdx.pdx) {
        mdx_close_pdx(g_mdx.pdx);
        g_mdx.pdx = NULL;
    }

    /* Copy data since mdx_open_pdx may reference it */
    unsigned char *buf = (unsigned char *)malloc(len);
    if (!buf) return -2;
    memcpy(buf, data, len);

    g_mdx.pdx = mdx_open_pdx(buf, (long)len);
    free(buf);

    if (!g_mdx.pdx) return -3;

    g_mdx.mdx->haspdx = FLAG_TRUE;
    g_mdx.mdx->pdx_enable = FLAG_TRUE;

    /* Re-initialize MML parser with PDX */
    if (g_mdx.self) {
        mdx_parse_mml_ym2151_async_finalize(g_mdx.songdata);
    }

    extern void ym2151_set_logging(int flag, songdata *);
    ym2151_set_logging(1, g_mdx.songdata);

    g_mdx.self = mdx_parse_mml_ym2151_async_initialize(g_mdx.mdx, g_mdx.pdx, g_mdx.songdata);
    if (!g_mdx.self) return -4;

    g_mdx.samples = 0;
    g_mdx.channels = pcm8_get_output_channels(g_mdx.songdata);

    return 0;
}

EMSCRIPTEN_KEEPALIVE
int mdxmini_wasm_render(float *output, int frames) {
    if (!g_loaded || !g_mdx.self) return 0;
    if (frames <= 0) return 0;
    if (frames > MAX_RENDER_FRAMES) frames = MAX_RENDER_FRAMES;

    int result = mdx_calc_sample(&g_mdx, g_render_buf, frames);

    /* Convert S16 stereo to float stereo (interleaved LRLRLR) */
    int ch = g_mdx.channels;
    if (ch >= 2) {
        for (int i = 0; i < frames; i++) {
            output[i * 2]     = (float)g_render_buf[i * 2]     / 32768.0f;
            output[i * 2 + 1] = (float)g_render_buf[i * 2 + 1] / 32768.0f;
        }
    } else {
        /* Mono: duplicate to both channels */
        for (int i = 0; i < frames; i++) {
            float s = (float)g_render_buf[i] / 32768.0f;
            output[i * 2]     = s;
            output[i * 2 + 1] = s;
        }
    }

    /* result == 0 means song ended */
    return result == 0 ? 0 : frames;
}

EMSCRIPTEN_KEEPALIVE
int mdxmini_wasm_get_length(void) {
    if (!g_loaded) return 0;
    return mdx_get_length(&g_mdx);
}

EMSCRIPTEN_KEEPALIVE
int mdxmini_wasm_get_tracks(void) {
    if (!g_loaded) return 0;
    return mdx_get_tracks(&g_mdx);
}

EMSCRIPTEN_KEEPALIVE
void mdxmini_wasm_get_title(char *buf, int maxlen) {
    if (!g_loaded || !buf || maxlen <= 0) return;
    mdx_get_title(&g_mdx, buf);
    buf[maxlen - 1] = '\0';
}

EMSCRIPTEN_KEEPALIVE
void mdxmini_wasm_stop(void) {
    if (g_loaded) {
        mdx_close(&g_mdx);
        g_loaded = 0;
    }
    memset(&g_mdx, 0, sizeof(t_mdxmini));
}

EMSCRIPTEN_KEEPALIVE
void mdxmini_wasm_set_max_loop(int loops) {
    if (g_loaded && g_mdx.mdx) {
        mdx_set_max_loop(&g_mdx, loops);
    }
}

/* PDX tones for the importer (instrument preview): decoded by MDXmini's own pdxfile.c, separate from the
   player's PDX so a decode never touches playback. Tone n = bank*96 + note, as note_on in mdxmml_ym2151.c. */
static PDX_DATA *g_pdx_view = NULL;

EMSCRIPTEN_KEEPALIVE
void mdxmini_wasm_pdx_close(void) {
    if (g_pdx_view) { mdx_close_pdx(g_pdx_view); g_pdx_view = NULL; }
}

/* The MDX clock tick now sounding, counted from the song's start (loops keep counting); -1 when nothing plays. */
EMSCRIPTEN_KEEPALIVE
int mdxmini_wasm_get_tick(void) {
    return g_loaded && g_mdx.mdx ? (int)g_mdx.mdx->total_count - 1 : -1;
}

EMSCRIPTEN_KEEPALIVE
int mdxmini_wasm_pdx_open(unsigned char *data, int len) {
    mdxmini_wasm_pdx_close();
    g_pdx_view = mdx_open_pdx(data, (long)len);
    return g_pdx_view ? 0 : -1;
}

/* Copies tone n as 16-bit PCM into out (at most max samples); returns the tone's sample count, 0 if empty. */
EMSCRIPTEN_KEEPALIVE
int mdxmini_wasm_pdx_tone(int n, short *out, int max) {
    if (!g_pdx_view || n < 0 || n >= MDX_MAX_PDX_TONE_NUMBER * MDX_MAX_PDX_BANK_NUMBER) return 0;
    PDX_TONE *t = &g_pdx_view->tone[n];
    if (!t->data || t->size <= 0) return 0;
    int count = (int)t->size;
    for (int i = 0; out && i < count && i < max; i++) {
        int v = t->data[i];
        out[i] = (short)(v > 32767 ? 32767 : v < -32768 ? -32768 : v);
    }
    return count;
}
