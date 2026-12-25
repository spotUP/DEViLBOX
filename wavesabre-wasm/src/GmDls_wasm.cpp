// GmDls WASM stub — replaces Windows GmDls::Load() with a version
// that returns a copy of data previously set from JavaScript.
// Any DLS file's wave pool is rewritten in the layout and at the offset Adultery reads.

#include <WaveSabreCore/GmDls.h>
#include <cstring>

// Global pointer to the GM DLS data, set from JavaScript
static unsigned char* g_gmDlsData = nullptr;
static unsigned int g_gmDlsSize = 0;

#ifdef WASM_BUILD
#include <emscripten.h>
#define EXPORT extern "C" EMSCRIPTEN_KEEPALIVE
#else
#define EXPORT extern "C"
#endif

// Find the wave pool (wvpl LIST chunk) offset in a DLS file
static int findWavePoolOffset(const unsigned char* data, unsigned int size) {
    unsigned int i = 0;
    while (i + 12 < size) {
        if (data[i] == 'L' && data[i+1] == 'I' && data[i+2] == 'S' && data[i+3] == 'T') {
            // Check if this LIST has type 'wvpl'
            if (data[i+8] == 'w' && data[i+9] == 'v' && data[i+10] == 'p' && data[i+11] == 'l') {
                return (int)(i + 12); // Return offset to the wave entries (after LIST/size/type)
            }
            // Skip past this LIST chunk
            unsigned int listSize = *(const unsigned int*)(data + i + 4);
            i += 8 + listSize;
            if (listSize & 1) i++; // RIFF padding
        } else {
            i++;
        }
    }
    return -1;
}

static unsigned int readU32(const unsigned char* p) {
    unsigned int v;
    memcpy(&v, p, 4);
    return v;
}

// Copies one 'wave' list in the layout Adultery reads: fmt, wsmp, data, with 16-bit samples.
// The shipped gm.dls holds 8-bit samples and an INFO list before wsmp; read as is, that is a few bytes of noise.
// Returns the bytes written; with out == nullptr it only counts them.
static unsigned int packWave(const unsigned char* wave, unsigned int size, unsigned char* out) {
    const unsigned char *fmt = nullptr, *wsmp = nullptr, *data = nullptr;
    for (unsigned int i = 4; i + 8 <= size;) { // after the 'wave' tag
        const unsigned char* chunk = wave + i;
        const unsigned int chunkSize = readU32(chunk + 4);
        if (chunkSize > size - i - 8) break;
        if (!memcmp(chunk, "fmt ", 4) && chunkSize >= 16) fmt = chunk;
        else if (!memcmp(chunk, "wsmp", 4)) wsmp = chunk;
        else if (!memcmp(chunk, "data", 4)) data = chunk;
        i += 8 + chunkSize + (chunkSize & 1);
    }
    const unsigned int wsmpSize = wsmp ? readU32(wsmp + 4) : 20;
    const bool eightBit = fmt && fmt[22] == 8;
    const unsigned int dataSize = fmt && data ? readU32(data + 4) : 0;
    const unsigned int samples = eightBit ? dataSize : dataSize / 2;
    const unsigned int body = 4 + 24 + 8 + wsmpSize + 8 + samples * 2;
    if (!out) return 8 + body;

    memset(out, 0, 8 + body);
    unsigned char* w = out;
    memcpy(w, "LIST", 4); memcpy(w + 4, &body, 4); memcpy(w + 8, "wave", 4); w += 12;
    if (fmt) memcpy(w, fmt, 24);
    const unsigned int fmtSize = 16;
    memcpy(w + 4, &fmtSize, 4); w += 24;
    if (wsmp) memcpy(w, wsmp, 8 + wsmpSize);
    else memcpy(w + 4, &wsmpSize, 4);
    w += 8 + wsmpSize;
    const unsigned int outSize = samples * 2;
    memcpy(w, "data", 4); memcpy(w + 4, &outSize, 4); w += 8;
    if (eightBit) {
        for (unsigned int i = 0; i < samples; i++) {
            const short value = (short)(((int)data[8 + i] - 128) * 256); // 8-bit RIFF samples are unsigned
            memcpy(w + i * 2, &value, 2);
        }
    } else if (samples) memcpy(w, data + 8, outSize);
    return 8 + body;
}

// Called from JS to provide the GM DLS file data
EXPORT void wavesabre_set_gmdls_data(unsigned char* data, unsigned int size) {
    delete[] g_gmDlsData;
    g_gmDlsData = nullptr;
    g_gmDlsSize = 0;

    const int pool = findWavePoolOffset(data, size);
    if (pool < 0) return; // Not a valid DLS file

    // The pool list's size field counts its type tag
    unsigned int end = pool - 4 + readU32(data + pool - 8);
    if (end > size) end = size;

    // Adultery looks for the pool at the fixed offset of the Windows file.
    const unsigned int start = WaveSabreCore::GmDls::WaveListOffset;
    // First pass counts the bytes, second pass writes them.
    for (unsigned char* out = nullptr;;) {
        unsigned int at = start;
        for (unsigned int i = pool; i + 8 <= end;) {
            const unsigned int waveSize = readU32(data + i + 4);
            if (waveSize > end - i - 8) break;
            at += packWave(data + i + 8, waveSize, out ? out + at : nullptr);
            i += 8 + waveSize;
        }
        if (out) {
            g_gmDlsData = out;
            g_gmDlsSize = at;
            return;
        }
        out = new unsigned char[at];
        memset(out, 0, start);
    }
}

EXPORT int wavesabre_has_gmdls() {
    return g_gmDlsData != nullptr ? 1 : 0;
}

namespace WaveSabreCore
{
    unsigned char* GmDls::Load()
    {
        if (!g_gmDlsData || g_gmDlsSize == 0) {
            return nullptr;
        }
        // Return a copy — caller will delete[] it
        auto copy = new unsigned char[g_gmDlsSize];
        memcpy(copy, g_gmDlsData, g_gmDlsSize);
        return copy;
    }
}
