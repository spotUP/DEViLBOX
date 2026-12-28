/**
 * V2 Synth WASM Bridge
 * 
 * Emscripten bindings for the V2 synthesizer for real-time playback in DEViLBOX.
 * This exposes note-on/off, CC, and patch control - NOT just V2M playback.
 */

#include <emscripten.h>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <cstdio>

// V2 synth core
extern "C" {
  extern unsigned int synthGetSize();
  extern void synthInit(void *pthis, const void *patchmap, int samplerate);
  extern void synthRender(void *pthis, void *buf, int smp, void *buf2, int add);
  extern void synthProcessMIDI(void *pthis, const void *ptr);
  extern void synthSetGlobals(void *pthis, const void *ptr);
  extern void synthGetChannelVU(void *pthis, int ch, float *l, float *r);
  extern void synthGetMainVU(void *pthis, float *l, float *r);
  extern void synthSetVUMode(void *pthis, int mode);
  extern void synthSetLyrics(void *pthis, const char **texts);
}

// Include sdInit from sounddef
extern void sdInit();

// External sounddef state we need access to
extern unsigned char *soundmem;  // Raw patch memory
extern char globals[];           // Global parameters (initialized by sdInit)
// v2soundsize calculated at compile time in sounddef.h, we can hardcode for WASM:
// v2soundsize = v2nparms + 1 + 255*3 = ~115 params + 1 + 765 = ~881 bytes per patch
// But more importantly, we need to know the offset: 128*sizeof(void*) bytes into soundmem

// Global synth state
static void* g_synth = nullptr;
static uint8_t* g_patchmap = nullptr;
static uint32_t g_sampleRate = 44100;
static bool g_initialized = false;

// Speech texts. Ronan keeps the pointers, and synthInit clears them, so the bridge owns the letters.
static char* g_lyrics = nullptr;
static const char* g_texts[64] = {};

// MIDI buffer for commands
static uint8_t g_midiBuffer[256];

extern "C" {

/**
 * Get required synth memory size
 */
EMSCRIPTEN_KEEPALIVE
uint32_t v2synth_get_size() {
    return synthGetSize();
}

/**
 * Initialize the V2 synthesizer
 * 
 * @param sampleRate Output sample rate (44100-192000)
 * @return 0 on success, -1 on error
 */
EMSCRIPTEN_KEEPALIVE
int v2synth_init(uint32_t sampleRate) {
    if (g_initialized) {
        return 1; // Already initialized
    }
    
    // Initialize sounddef tables - this allocates soundmem and fills with v2initsnd
    sdInit();
    
    g_sampleRate = sampleRate;
    
    // Allocate synth work memory
    uint32_t size = synthGetSize();
    g_synth = malloc(size);
    if (!g_synth) {
        return -1;
    }
    memset(g_synth, 0, size);
    
    // Use the full patchmap from sounddef (starts with offsets array)
    // sdInit() allocates soundmem with structure:
    //   [0..128*sizeof(long)-1]: patch offset table (patchoffsets)
    //   [128*sizeof(long)..]: raw patch data (129 patches × v2soundsize)
    // The synth's V2PatchMap expects: offsets[] + raw_data[] at same address
    g_patchmap = soundmem;
    
    // Initialize synth with patchmap
    synthInit(g_synth, g_patchmap, sampleRate);
    
    // Set default global parameters (v2initglobs was loaded into globals[] by sdInit)
    // Critical: Without this, hcfreq=0 causes high-cut filter to zero all output
    synthSetGlobals(g_synth, globals);
    
    g_initialized = true;
    return 0;
}

/**
 * Shutdown the V2 synthesizer
 */
EMSCRIPTEN_KEEPALIVE
void v2synth_shutdown() {
    if (g_synth) {
        free(g_synth);
        g_synth = nullptr;
    }
    // g_patchmap points into soundmem (managed by sounddef), don't free it
    g_patchmap = nullptr;
    g_initialized = false;
}

/**
 * Load a patch into a channel
 * 
 * @param channel MIDI channel (0-15)
 * @param patchData Pointer to patch data
 * @param size Size of patch data
 * @return 0 on success
 */
EMSCRIPTEN_KEEPALIVE
int v2synth_load_patch(int channel, const uint8_t* patchData, int size) {
    if (!g_initialized || !g_patchmap || channel < 0 || channel > 15) {
        return -1;
    }
    
    // The patchmap starts with 128 sU32 offsets (512 bytes on 32-bit WASM),
    // then raw patch data. Use the stored offset for the correct channel position.
    // v2soundsize = v2nparms+1+255*3 ≈ 855 bytes; cap at 1024 to be safe.
    const uint32_t *offsets = (const uint32_t *)g_patchmap;
    uint32_t patchOffset = offsets[channel];
    int copySize = size < 1024 ? size : 1024;
    memcpy(g_patchmap + patchOffset, patchData, copySize);
    
    // Re-init synth with updated patchmap.
    // synthInit zeros the entire V2Synth (memset), so we must restore globals
    // afterwards — otherwise hcfreq=0 zeroes all output (high-cut kills signal).
    synthInit(g_synth, g_patchmap, g_sampleRate);
    synthSetGlobals(g_synth, globals);
    synthSetLyrics(g_synth, g_texts);

    return 0;
}

/**
 * Set global parameters (reverb, delay, etc.)
 * 
 * @param globalsData Pointer to globals data
 * @param size Size of globals data
 */
EMSCRIPTEN_KEEPALIVE
void v2synth_set_globals(const uint8_t* globalsData, int size) {
    if (!g_initialized) return;
    synthSetGlobals(g_synth, globalsData);
}

/**
 * Send note-on event
 * 
 * @param channel MIDI channel (0-15)
 * @param note MIDI note (0-127)
 * @param velocity Velocity (0-127, 0 = note off)
 */
EMSCRIPTEN_KEEPALIVE
void v2synth_note_on(int channel, int note, int velocity) {
    if (!g_initialized) return;
    
    // Build MIDI message: 0x9n nn vv 0xfd
    g_midiBuffer[0] = 0x90 | (channel & 0x0F);
    g_midiBuffer[1] = note & 0x7F;
    g_midiBuffer[2] = velocity & 0x7F;
    g_midiBuffer[3] = 0xFD; // End marker
    
    
    synthProcessMIDI(g_synth, g_midiBuffer);
}

/**
 * Send note-off event
 * 
 * @param channel MIDI channel (0-15)
 * @param note MIDI note (0-127)
 */
EMSCRIPTEN_KEEPALIVE
void v2synth_note_off(int channel, int note) {
    if (!g_initialized) return;
    
    // Build MIDI message: 0x8n nn 00 0xfd
    g_midiBuffer[0] = 0x80 | (channel & 0x0F);
    g_midiBuffer[1] = note & 0x7F;
    g_midiBuffer[2] = 0;
    g_midiBuffer[3] = 0xFD; // End marker
    
    synthProcessMIDI(g_synth, g_midiBuffer);
}

/**
 * Send control change (CC) event
 * 
 * @param channel MIDI channel (0-15)
 * @param cc CC number (0-127)
 * @param value Value (0-127)
 */
EMSCRIPTEN_KEEPALIVE
void v2synth_control_change(int channel, int cc, int value) {
    if (!g_initialized) return;
    
    // Build MIDI message: 0xBn cc vv 0xfd
    g_midiBuffer[0] = 0xB0 | (channel & 0x0F);
    g_midiBuffer[1] = cc & 0x7F;
    g_midiBuffer[2] = value & 0x7F;
    g_midiBuffer[3] = 0xFD; // End marker
    
    
    synthProcessMIDI(g_synth, g_midiBuffer);
}

/**
 * Send pitch bend event
 * 
 * @param channel MIDI channel (0-15)
 * @param value Pitch bend value (0-16383, 8192 = center)
 */
EMSCRIPTEN_KEEPALIVE
void v2synth_pitch_bend(int channel, int value) {
    if (!g_initialized) return;
    
    // Build MIDI message: 0xEn ll hh 0xfd (LSB, MSB)
    g_midiBuffer[0] = 0xE0 | (channel & 0x0F);
    g_midiBuffer[1] = value & 0x7F;         // LSB
    g_midiBuffer[2] = (value >> 7) & 0x7F;  // MSB
    g_midiBuffer[3] = 0xFD; // End marker
    
    synthProcessMIDI(g_synth, g_midiBuffer);
}

/**
 * Send program change event
 * 
 * @param channel MIDI channel (0-15)
 * @param program Program number (0-127)
 */
EMSCRIPTEN_KEEPALIVE
void v2synth_program_change(int channel, int program) {
    if (!g_initialized) return;
    
    // Build MIDI message: 0xCn pp 0xfd
    g_midiBuffer[0] = 0xC0 | (channel & 0x0F);
    g_midiBuffer[1] = program & 0x7F;
    g_midiBuffer[2] = 0xFD; // End marker
    
    synthProcessMIDI(g_synth, g_midiBuffer);
}

/**
 * Set the speech texts of channel 16 (index 15), in Ronan phoneme text, one text a line.
 * Controller 4 with a value of 0 to 62 then selects a text and starts it.
 */
EMSCRIPTEN_KEEPALIVE
void v2synth_set_lyrics(const char* text) {
    if (!g_initialized) return;
    char* next = strdup(text);
    if (!next) return;
    memset(g_texts, 0, sizeof(g_texts));
    int n = 0;
    for (char* line = next; line && n < 63; n++) {
        char* end = strchr(line, '\n');
        if (end) *end++ = 0;
        g_texts[n] = line;
        line = end;
    }
    synthSetLyrics(g_synth, g_texts);
    free(g_lyrics);
    g_lyrics = next;
}

/**
 * Render audio samples
 * 
 * @param buffer Pointer to interleaved stereo float buffer
 * @param numSamples Number of samples to render
 */
EMSCRIPTEN_KEEPALIVE
void v2synth_render(float* buffer, uint32_t numSamples) {
    if (!g_initialized || !g_synth) {
        memset(buffer, 0, numSamples * 2 * sizeof(float));
        return;
    }
    
    synthRender(g_synth, buffer, numSamples, nullptr, 0);
}

/**
 * Get VU meter values for a channel
 * 
 * @param channel MIDI channel (0-15)
 * @param left Pointer to left VU value
 * @param right Pointer to right VU value
 */
EMSCRIPTEN_KEEPALIVE
void v2synth_get_channel_vu(int channel, float* left, float* right) {
    if (!g_initialized) {
        *left = *right = 0;
        return;
    }
    synthGetChannelVU(g_synth, channel, left, right);
}

/**
 * Get master VU meter values
 * 
 * @param left Pointer to left VU value
 * @param right Pointer to right VU value
 */
EMSCRIPTEN_KEEPALIVE
void v2synth_get_master_vu(float* left, float* right) {
    if (!g_initialized) {
        *left = *right = 0;
        return;
    }
    synthGetMainVU(g_synth, left, right);
}

/**
 * Set VU meter mode
 * 
 * @param mode 0 = peak, 1 = RMS
 */
EMSCRIPTEN_KEEPALIVE
void v2synth_set_vu_mode(int mode) {
    if (!g_initialized) return;
    synthSetVUMode(g_synth, mode);
}

/**
 * Memory allocation helper for JavaScript
 */
EMSCRIPTEN_KEEPALIVE
uint8_t* v2synth_alloc(uint32_t size) {
    return (uint8_t*)malloc(size);
}

/**
 * Memory free helper for JavaScript
 */
EMSCRIPTEN_KEEPALIVE
void v2synth_free(uint8_t* ptr) {
    free(ptr);
}

} // extern "C"
