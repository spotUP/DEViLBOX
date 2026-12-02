/**
 * V2M WASM Bridge
 *
 * Emscripten bindings for .v2m playback in DEViLBOX. Plays through the
 * vendored v2redux player (third-party/v2redux, see VENDORED.md there):
 * version-native loader + era-aware V2 core + Ronan speech.
 * The exported C API is unchanged from the old jgilje-based bridge.
 */

#include <emscripten.h>
#include <cstdint>
#include <cstdlib>
#include <cstring>

#include "v2redux.h"

static v2redux::Player* g_player = nullptr;
static bool g_loaded = false;

extern "C" {

EMSCRIPTEN_KEEPALIVE
int v2m_init(uint32_t sampleRate) {
    if (g_player) return 1; // already initialized
    g_player = new v2redux::Player();
    g_player->setSampleRate(sampleRate);
    return 0;
}

EMSCRIPTEN_KEEPALIVE
void v2m_shutdown() {
    delete g_player;
    g_player = nullptr;
    g_loaded = false;
}

/** Load a V2M file (any format version 0..6; the data is copied). 0 = ok, -1 = error. */
EMSCRIPTEN_KEEPALIVE
int v2m_load(const uint8_t* data, int length) {
    if (!g_player || !data || length <= 0) return -1;
    g_loaded = g_player->open(data, (size_t)length) == v2redux::Result::OK;
    return g_loaded ? 0 : -1;
}

EMSCRIPTEN_KEEPALIVE
void v2m_play(uint32_t timeMs) {
    if (g_player) g_player->play(timeMs);
}

EMSCRIPTEN_KEEPALIVE
void v2m_stop(uint32_t fadeMs) {
    if (g_player) g_player->stop(fadeMs);
}

/** Render numSamples interleaved stereo frames. Returns 1 while playing, 0 when finished. */
EMSCRIPTEN_KEEPALIVE
int v2m_render(float* buffer, uint32_t numSamples) {
    if (!g_player) {
        memset(buffer, 0, numSamples * 2 * sizeof(float));
        return 0;
    }
    g_player->render(buffer, numSamples);
    return g_player->isPlaying() ? 1 : 0;
}

EMSCRIPTEN_KEEPALIVE
int v2m_is_playing() {
    return (g_player && g_player->isPlaying()) ? 1 : 0;
}

/** Song length in whole seconds (rounded up), 0 if nothing loaded. Implies a synth reset; call before play. */
EMSCRIPTEN_KEEPALIVE
uint32_t v2m_get_length() {
    if (!g_player || !g_loaded) return 0;
    return (uint32_t)((g_player->lengthMs() + 999) / 1000);
}

EMSCRIPTEN_KEEPALIVE
uint8_t* v2m_alloc(uint32_t size) {
    return (uint8_t*)malloc(size);
}

EMSCRIPTEN_KEEPALIVE
void v2m_free(uint8_t* ptr) {
    free(ptr);
}

/** Mixer fader for one V2 channel (0..15): 1.0 = passthrough, 0.0 = mute. */
EMSCRIPTEN_KEEPALIVE
void v2m_set_channel_gain(int channel, float gain) {
    if (g_player) g_player->setChannelGain(channel, gain);
}

} // extern "C"
