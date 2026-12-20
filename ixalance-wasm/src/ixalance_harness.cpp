/*
 * Ixalance WASM harness — IXS (Impulse Tracker eXtendable Sequencer)
 *
 * Wraps webixs PlayerIXS for Emscripten/AudioWorklet.
 * Outputs interleaved stereo F32 at the rate set by ixalance_set_sample_rate().
 */

#include "PlayerIXS.h"
#include "PlayerCore.h"
#include "WaveGen.h"
#include "FileSFXI.h"

#include <cstdlib>
#include <cstring>
#include <cstdint>

#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#define EXPORT extern "C" EMSCRIPTEN_KEEPALIVE
#else
#define EXPORT extern "C"
#endif

/* Stubs for JS callbacks expected by webixs EMSCRIPTEN code path */
extern "C" {
    void JS_printStatus(char *msg) {
        /* No-op: status messages are not needed in AudioWorklet */
        (void)msg;
    }

    /* JS_saveCacheFile: only reached when WaveGen builds its own cache (no destination);
     * JS_getCacheFileData always passes one, so there is nothing to save. */
    void JS_saveCacheFile(char *filename, unsigned char *dataBuf, unsigned int lenBuf) {
        (void)filename; (void)dataBuf; (void)lenBuf;
    }

    /* JS_getCacheFileData: the EMSCRIPTEN loader asks the host for the generated sample
     * cache. Build it in memory into the loader's transfer buffer (as the LINUX path does);
     * the loader then reads the cache back from `destination`. Returning 0 fails every load. */
    unsigned int JS_getCacheFileData(char *filename, unsigned char *dataBuf1,
                                     unsigned int lenBuf1, unsigned char *dataBuf2,
                                     unsigned int lenBuf2, unsigned char *destination) {
        (void)lenBuf1; (void)lenBuf2;
        IXS::BufSFXI *buf = (IXS::BufSFXI *)destination;
        buf->magic_0x0 = 0;  // reset: the transfer buffer is reused between songs
        IXS::FileSFXI *dest = IXS::IXS__FileSFXI__newFileSFXI_00413c20(buf);
        if (!dest) return 0;
        int ok = IXS::IXS__WAVEGEN__createSampleCacheFile(filename, dataBuf1, dataBuf2, dest);
        (*dest->vftptr_0x0->deleteObject)(dest);  // frees the wrapper only, not the buffer
        return ok ? 1 : 0;
    }
}

#define IXS_CHANNELS 2

/* ---- State ---- */

static IXS::PlayerIXS *g_player = nullptr;
static uint8_t *g_file_data = nullptr;
static bool g_playing = false;
static int g_sample_rate = 44100;

/* The tick the player rendered last, and how much of it is already output. */
static const int16_t *g_tick_audio = nullptr;
static uint32_t g_tick_frames = 0;
static uint32_t g_tick_pos = 0;

/* Per-channel gain array (up to 64 channels). 1.0 = full, 0.0 = muted. */
#define IXS_MAX_CHANNELS 64
static float g_channel_gain[IXS_MAX_CHANNELS];
static bool g_gain_initialized = false;

/* ---- Public API ---- */

EXPORT int ixalance_init(const uint8_t *data, uint32_t size) {
    /* Clean up previous */
    if (g_player) {
        (*g_player->vftable->delete0)(g_player);
        g_player = nullptr;
    }
    if (g_file_data) {
        free(g_file_data);
        g_file_data = nullptr;
    }
    g_playing = false;
    g_tick_frames = g_tick_pos = 0;

    g_player = IXS::IXS__PlayerIXS__createPlayer_00405d90(g_sample_rate);
    if (!g_player) return -1;

    /* Copy file data */
    g_file_data = (uint8_t *)malloc(size);
    if (!g_file_data) return -2;
    memcpy(g_file_data, data, size);

    /* Load IXS file */
    char result = (*g_player->vftable->loadIxsFileData)(
        g_player, g_file_data, size, nullptr, nullptr, nullptr);
    if (result != 0) {
        free(g_file_data);
        g_file_data = nullptr;
        (*g_player->vftable->delete0)(g_player);
        g_player = nullptr;
        return -3;
    }

    /* Initialize audio output */
    (*g_player->vftable->initAudioOut)(g_player);
    g_playing = true;

    return 0;
}

EXPORT void ixalance_stop(void) {
    if (g_player) {
        (*g_player->vftable->stopGenAudioThread)(g_player);
        (*g_player->vftable->delete0)(g_player);
        g_player = nullptr;
    }
    if (g_file_data) {
        free(g_file_data);
        g_file_data = nullptr;
    }
    /* Free the static sample-cache buffer in WaveGen (30 MB) */
    IXS::IXS__WAVEGEN__freeCacheFileBuf();
    g_playing = false;
    g_tick_frames = g_tick_pos = 0;
}

/* The player renders one tick per genAudio call, whatever the caller asks for. Every frame of a tick is
 * output once, in order: what does not fit in this call is kept for the next one. Returns the frames
 * written, less than `frames` only when the song has ended. */
EXPORT int ixalance_render(float *buf, int frames) {
    int done = 0;
    while (done < frames && g_player && g_playing) {
        if (g_tick_pos >= g_tick_frames) {
            if ((*g_player->vftable->isSongEnd)(g_player)) { g_playing = false; break; }
            (*g_player->vftable->genAudio)(g_player);
            g_tick_audio = (const int16_t *)(*g_player->vftable->getAudioBuffer)(g_player);
            g_tick_frames = (*g_player->vftable->getAudioBufferLen)(g_player);
            g_tick_pos = 0;
            if (!g_tick_audio || g_tick_frames == 0) { g_tick_frames = 0; break; }
        }
        uint32_t n = g_tick_frames - g_tick_pos;
        if (n > (uint32_t)(frames - done)) n = (uint32_t)(frames - done);
        const int16_t *src = g_tick_audio + g_tick_pos * IXS_CHANNELS;
        float *dst = buf + done * IXS_CHANNELS;
        for (uint32_t i = 0; i < n * IXS_CHANNELS; i++) dst[i] = (float)src[i] / 32768.0f;
        g_tick_pos += n;
        done += (int)n;
    }
    memset(buf + done * IXS_CHANNELS, 0, (size_t)(frames - done) * IXS_CHANNELS * sizeof(float));
    return done;
}

/* Output rate for the next ixalance_init: the AudioContext's rate, so the song keeps its pitch and tempo. */
EXPORT void ixalance_set_sample_rate(int rate) {
    if (rate > 0) g_sample_rate = rate;
}

EXPORT int ixalance_get_sample_rate(void) {
    return g_sample_rate;
}

/* The tick now being output, as (position << 16) | row, -1 before the first one. The position counts the
 * orders as the grid does (ixs_grid.cpp): 0xfe markers are not positions. The player has already stepped
 * its row past the one that sounds. */
EXPORT int ixalance_get_position(void) {
    if (!g_player || g_tick_frames == 0) return -1;
    const IXS::PlayerCore *core = g_player->ptrCore_0x4;
    const byte *orders = core->ptrModule_0x8->ordersBuffer_0xc8;
    int pos = 0;
    for (int k = 0; k < core->ordIdx_0x3215; k++) if (orders[k] != 0xfe) pos++;
    int row = core->currentRow_0x3216 > 0 ? core->currentRow_0x3216 - 1 : 0;
    return (pos << 16) | row;
}

EXPORT void ixalance_set_channel_gain(int channel, float gain) {
    if (!g_gain_initialized) {
        for (int i = 0; i < IXS_MAX_CHANNELS; i++) g_channel_gain[i] = 1.0f;
        g_gain_initialized = true;
    }
    if (channel >= 0 && channel < IXS_MAX_CHANNELS) {
        g_channel_gain[channel] = gain;
    }
}

EXPORT float ixalance_get_channel_gain(int channel) {
    if (!g_gain_initialized) return 1.0f;
    if (channel >= 0 && channel < IXS_MAX_CHANNELS) {
        return g_channel_gain[channel];
    }
    return 1.0f;
}
