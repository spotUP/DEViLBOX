/**
 * openmpt_soundlib_bridge.cpp — WASM bridge wrapping OpenMPT's CSoundFile
 *
 * Provides full read/write access to tracker modules:
 * - Load 56+ formats (MOD, XM, IT, S3M, MPTM, and many more)
 * - Read/write pattern cells (note, instrument, volume, effects)
 * - Read/write sample PCM data
 * - Read/write instrument metadata
 * - Save to MOD, XM, IT, S3M formats
 */

#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#else
#define EMSCRIPTEN_KEEPALIVE
#endif

// Must define build mode before any openmpt includes
#ifndef LIBOPENMPT_BUILD
#define LIBOPENMPT_BUILD
#endif

// stdafx.h pulls in Types.hpp which defines uint32/int32 etc.
// Must come before any soundlib headers.
#include "common/stdafx.h"
#include "soundlib/Sndfile.h"
#include "soundlib/mod_specifications.h"
#include "common/FileReader.h"
#include "common/mptFileType.h"

#include <algorithm>
#include <vector>
#include <cstdlib>
#include <cstring>
#include <cstdio>
#include <sstream>
#include <string>
#include <vector>

OPENMPT_NAMESPACE_BEGIN

// ============================================================================
// Global state — one module at a time
// ============================================================================

static CSoundFile *g_sf = nullptr;
static char g_json_buf[131072];  // 128KB JSON scratch buffer
static uint8_t *g_cell_buf = nullptr;
static int32_t g_cell_buf_size = 0;

// Save buffer for export
static std::vector<char> g_save_buf;

// ============================================================================
// Lifecycle
// ============================================================================

extern "C" {

EMSCRIPTEN_KEEPALIVE
int osl_load(const void *data, int size) {
    if (g_sf) {
        g_sf->Destroy();
        delete g_sf;
        g_sf = nullptr;
    }

    g_sf = new CSoundFile();
    FileReader file(mpt::as_span(static_cast<const std::byte*>(data),
                                  static_cast<size_t>(size)));

    if (!g_sf->Create(file, CSoundFile::loadCompleteModule)) {
        delete g_sf;
        g_sf = nullptr;
        return 0;
    }
    // DigiBooster 1.x loads as MOD_TYPE_DIGI, a read-only type with no editor
    // specs or saver. The edit bridge edits and saves it as MOD, so make the
    // soundlib agree. With the type left on DIGI, adopting it for edits was
    // followed by a trap on the next osl_load ("table index is out of bounds").
    if (g_sf->GetType() == MOD_TYPE_DIGI)
        g_sf->ChangeModTypeTo(MOD_TYPE_MOD);
    return 1;
}

EMSCRIPTEN_KEEPALIVE
int osl_create_new(int modtype, int numChannels, int numPatterns) {
    if (g_sf) {
        g_sf->Destroy();
        delete g_sf;
        g_sf = nullptr;
    }

    g_sf = new CSoundFile();
    MODTYPE mt = MOD_TYPE_IT;
    switch (modtype) {
        case 0: mt = MOD_TYPE_MOD; break;
        case 1: mt = MOD_TYPE_XM;  break;
        case 2: mt = MOD_TYPE_IT;  break;
        case 3: mt = MOD_TYPE_S3M; break;
    }
    g_sf->Create(mt, static_cast<CHANNELINDEX>(numChannels));

    // Create initial patterns and set up order list.
    // Both are required — without the order list, libopenmpt sees 0 orders
    // and read_float_stereo returns 0 frames immediately.
    for (int i = 0; i < numPatterns; i++) {
        g_sf->Patterns.Insert(i, 64);
        g_sf->Order().push_back(static_cast<PATTERNINDEX>(i));
    }
    return 1;
}

EMSCRIPTEN_KEEPALIVE
void osl_destroy(void) {
    if (g_sf) {
        g_sf->Destroy();
        delete g_sf;
        g_sf = nullptr;
    }
    if (g_cell_buf) {
        free(g_cell_buf);
        g_cell_buf = nullptr;
        g_cell_buf_size = 0;
    }
}

// ============================================================================
// Module metadata
// ============================================================================

static void json_escape(char *dst, int maxlen, const char *src) {
    int i = 0;
    if (!src) { dst[0] = '\0'; return; }
    while (*src && i < maxlen - 2) {
        unsigned char ch = static_cast<unsigned char>(*src);
        if (ch == '"' || ch == '\\') { dst[i++] = '\\'; dst[i++] = *src++; continue; }
        if (ch == '\n') { dst[i++] = '\\'; dst[i++] = 'n'; src++; continue; }
        if (ch == '\r') { src++; continue; }
        if (ch == '\t') { dst[i++] = '\\'; dst[i++] = 't'; src++; continue; }
        if (ch < 0x20) { src++; continue; }
        // Module text is one byte per character; the reader decodes UTF-8 (a raw high byte came out as U+FFFD).
        if (ch >= 0x80) { dst[i++] = static_cast<char>(0xC0 | (ch >> 6)); dst[i++] = static_cast<char>(0x80 | (ch & 0x3F)); src++; continue; }
        dst[i++] = *src++;
    }
    dst[i] = '\0';
}

static void json_escape_str(char *dst, int maxlen, const std::string &src) {
    json_escape(dst, maxlen, src.c_str());
}

EMSCRIPTEN_KEEPALIVE
const char *osl_get_info_json(void) {
    if (!g_sf) return "{}";

    std::string title = g_sf->GetTitle();
    const char *typeStr = "unknown";
    MODTYPE mt = g_sf->GetType();
    if (mt == MOD_TYPE_MOD)       typeStr = "MOD";
    else if (mt == MOD_TYPE_XM)   typeStr = "XM";
    else if (mt == MOD_TYPE_IT)   typeStr = "IT";
    else if (mt == MOD_TYPE_S3M)  typeStr = "S3M";
    else if (mt == MOD_TYPE_MPT)  typeStr = "MPTM";
    else if (mt == MOD_TYPE_MTM)  typeStr = "MTM";
    else if (mt == MOD_TYPE_669)  typeStr = "669";
    else if (mt == MOD_TYPE_ULT)  typeStr = "ULT";
    else if (mt == MOD_TYPE_STM)  typeStr = "STM";
    else if (mt == MOD_TYPE_FAR)  typeStr = "FAR";
    else if (mt == MOD_TYPE_DTM)  typeStr = "DTM";
    else if (mt == MOD_TYPE_AMF)  typeStr = "AMF";
    else if (mt == MOD_TYPE_AMS)  typeStr = "AMS";
    else if (mt == MOD_TYPE_DSM)  typeStr = "DSM";
    else if (mt == MOD_TYPE_MDL)  typeStr = "MDL";
    else if (mt == MOD_TYPE_OKT)  typeStr = "OKT";
    else if (mt == MOD_TYPE_MID)  typeStr = "MID";
    else if (mt == MOD_TYPE_DMF)  typeStr = "DMF";
    else if (mt == MOD_TYPE_PTM)  typeStr = "PTM";
    else if (mt == MOD_TYPE_DBM)  typeStr = "DBM";
    else if (mt == MOD_TYPE_MT2)  typeStr = "MT2";
    else if (mt == MOD_TYPE_AMF0) typeStr = "AMF0";
    else if (mt == MOD_TYPE_PSM)  typeStr = "PSM";
    else if (mt == MOD_TYPE_J2B)  typeStr = "J2B";
    else if (mt == MOD_TYPE_IMF)  typeStr = "IMF";
    else if (mt == MOD_TYPE_DIGI) typeStr = "DIGI";
    else if (mt == MOD_TYPE_STP)  typeStr = "STP";
    else if (mt == MOD_TYPE_PLM)  typeStr = "PLM";
    else if (mt == MOD_TYPE_SFX)  typeStr = "SFX";
    else if (mt == MOD_TYPE_MED)  typeStr = "MED";

    char esc_title[1024];
    json_escape_str(esc_title, sizeof(esc_title), title);

    int speed = g_sf->Order().GetDefaultSpeed();
    int tempo = g_sf->Order().GetDefaultTempo().GetInt();
    int channels = g_sf->GetNumChannels();
    int orders = g_sf->Order().GetLengthTailTrimmed();
    int patterns = g_sf->Patterns.GetNumPatterns();
    int instruments = g_sf->GetNumInstruments();
    int samples = g_sf->GetNumSamples();
    bool linearSlides = g_sf->m_SongFlags[SONG_LINEARSLIDES];

    snprintf(g_json_buf, sizeof(g_json_buf),
        "{"
        "\"title\":\"%s\","
        "\"type\":\"%s\","
        "\"numChannels\":%d,"
        "\"numOrders\":%d,"
        "\"numPatterns\":%d,"
        "\"numInstruments\":%d,"
        "\"numSamples\":%d,"
        "\"initialSpeed\":%d,"
        "\"initialBPM\":%d,"
        "\"linearSlides\":%s"
        "}",
        esc_title, typeStr,
        channels, orders, patterns, instruments, samples,
        speed, tempo,
        linearSlides ? "true" : "false"
    );
    return g_json_buf;
}

// ============================================================================
// Pattern read/write
// ============================================================================

EMSCRIPTEN_KEEPALIVE
int32_t osl_get_num_channels(void) {
    return g_sf ? g_sf->GetNumChannels() : 0;
}

EMSCRIPTEN_KEEPALIVE
int32_t osl_get_num_patterns(void) {
    return g_sf ? g_sf->Patterns.GetNumPatterns() : 0;
}

EMSCRIPTEN_KEEPALIVE
int32_t osl_get_num_orders(void) {
    return g_sf ? g_sf->Order().GetLengthTailTrimmed() : 0;
}

EMSCRIPTEN_KEEPALIVE
int32_t osl_get_order_pattern(int32_t order) {
    if (!g_sf || order < 0 || static_cast<ORDERINDEX>(order) >= g_sf->Order().GetLength()) return -1;
    return g_sf->Order()[static_cast<ORDERINDEX>(order)];
}

EMSCRIPTEN_KEEPALIVE
void osl_set_order(int32_t order, int32_t pattern) {
    if (!g_sf || order < 0) return;
    auto idx = static_cast<ORDERINDEX>(order);
    // Grow the order list if needed — operator[] on std::vector is UB past size()
    if (idx >= g_sf->Order().GetLength()) {
        g_sf->Order().resize(idx + 1);
    }
    g_sf->Order()[idx] = static_cast<PATTERNINDEX>(pattern);
}

EMSCRIPTEN_KEEPALIVE
int32_t osl_get_pattern_num_rows(int32_t pattern) {
    if (!g_sf || !g_sf->Patterns.IsValidPat(static_cast<PATTERNINDEX>(pattern))) return 0;
    return g_sf->Patterns[static_cast<PATTERNINDEX>(pattern)].GetNumRows();
}

/**
 * Bulk-read an entire pattern into a flat buffer.
 * Layout: rows × channels × 6 bytes [note, instr, volcmd, vol, command, param]
 * Returns pointer to buffer in WASM heap.
 */
EMSCRIPTEN_KEEPALIVE
uint8_t *osl_get_pattern_data(int32_t pattern) {
    if (!g_sf) return nullptr;
    PATTERNINDEX pat = static_cast<PATTERNINDEX>(pattern);
    if (!g_sf->Patterns.IsValidPat(pat)) return nullptr;

    const CPattern &p = g_sf->Patterns[pat];
    int32_t rows = p.GetNumRows();
    int32_t channels = g_sf->GetNumChannels();
    int32_t needed = rows * channels * 6;

    if (needed > g_cell_buf_size) {
        g_cell_buf = static_cast<uint8_t*>(realloc(g_cell_buf, needed));
        g_cell_buf_size = needed;
    }

    uint8_t *ptr = g_cell_buf;
    for (int32_t r = 0; r < rows; r++) {
        auto row = p.GetRow(static_cast<ROWINDEX>(r));
        for (int32_t c = 0; c < channels; c++) {
            const ModCommand &m = row[c];
            *ptr++ = m.note;
            *ptr++ = m.instr;
            *ptr++ = static_cast<uint8_t>(m.volcmd);
            *ptr++ = m.vol;
            *ptr++ = static_cast<uint8_t>(m.command);
            *ptr++ = m.param;
        }
    }
    return g_cell_buf;
}

/**
 * Write a single cell in a pattern.
 */
EMSCRIPTEN_KEEPALIVE
void osl_set_pattern_cell(int32_t pattern, int32_t row, int32_t channel,
                           uint8_t note, uint8_t instr,
                           uint8_t volcmd, uint8_t vol,
                           uint8_t command, uint8_t param) {
    if (!g_sf) return;
    PATTERNINDEX pat = static_cast<PATTERNINDEX>(pattern);
    if (!g_sf->Patterns.IsValidPat(pat)) return;
    // GetpModCommand does not check; a write past the pattern corrupts the heap for every later load.
    if (row < 0 || static_cast<ROWINDEX>(row) >= g_sf->Patterns[pat].GetNumRows()
        || channel < 0 || channel >= g_sf->GetNumChannels()) return;

    ModCommand *m = g_sf->Patterns[pat].GetpModCommand(
        static_cast<ROWINDEX>(row),
        static_cast<CHANNELINDEX>(channel)
    );
    if (!m) return;

    m->note = note;
    m->instr = instr;
    m->volcmd = static_cast<VolumeCommand>(volcmd);
    m->vol = vol;
    m->command = static_cast<EffectCommand>(command);
    m->param = param;
}

EMSCRIPTEN_KEEPALIVE
int osl_resize_pattern(int32_t pattern, int32_t newRows) {
    if (!g_sf || newRows < 1 || newRows > 1024) return 0;
    PATTERNINDEX pat = static_cast<PATTERNINDEX>(pattern);
    if (!g_sf->Patterns.IsValidPat(pat)) return 0;
    if (g_sf->Patterns[pat].GetNumRows() == static_cast<ROWINDEX>(newRows)) return 1;
    // Not held to the module type's own limits (MOD: exactly 64): an edited MOD plays as XM, and the
    // MOD/S3M writers emit 64 rows with a pattern break for a shorter pattern.
    return g_sf->Patterns[pat].Resize(static_cast<ROWINDEX>(newRows), false) ? 1 : 0;
}

EMSCRIPTEN_KEEPALIVE
int osl_add_pattern(int32_t numRows) {
    if (!g_sf || numRows < 1) return -1;
    PATTERNINDEX pat = g_sf->Patterns.InsertAny(static_cast<ROWINDEX>(numRows));
    return (pat == PATTERNINDEX_INVALID) ? -1 : static_cast<int>(pat);
}

/**
 * Set the module's channel count. Every pattern keeps its rows and the cells
 * of the channels that survive; added channels start empty with default
 * settings. Pattern storage is rows x GetNumChannels(), so each pattern's data
 * is re-laid out before ChnSettings changes the stride.
 */
EMSCRIPTEN_KEEPALIVE
int osl_set_num_channels(int32_t numChannels) {
    if (!g_sf || numChannels < 1 || numChannels > MAX_BASECHANNELS) return 0;
    const CHANNELINDEX oldCh = g_sf->GetNumChannels();
    const CHANNELINDEX newCh = static_cast<CHANNELINDEX>(numChannels);
    if (newCh == oldCh) return 1;
    const CHANNELINDEX keep = std::min(oldCh, newCh);
    std::vector<std::vector<ModCommand>> relaid(g_sf->Patterns.Size());
    for (PATTERNINDEX pat = 0; pat < g_sf->Patterns.Size(); pat++) {
        if (!g_sf->Patterns.IsValidPat(pat)) continue;
        const CPattern &p = g_sf->Patterns[pat];
        const ROWINDEX rows = p.GetNumRows();
        const std::vector<ModCommand> &old = p.GetData();
        std::vector<ModCommand> data(static_cast<size_t>(rows) * newCh);
        for (ROWINDEX r = 0; r < rows; r++)
            for (CHANNELINDEX c = 0; c < keep; c++)
                data[static_cast<size_t>(r) * newCh + c] = old[static_cast<size_t>(r) * oldCh + c];
        relaid[pat] = std::move(data);
    }
    g_sf->ChnSettings.resize(newCh);
    for (PATTERNINDEX pat = 0; pat < g_sf->Patterns.Size(); pat++) {
        if (g_sf->Patterns.IsValidPat(pat)) g_sf->Patterns[pat].SetData(std::move(relaid[pat]));
    }
    return 1;
}

/** Set the number of pattern slots: drops trailing patterns, or adds empty slots. */
EMSCRIPTEN_KEEPALIVE
void osl_set_num_patterns(int32_t numPatterns) {
    if (!g_sf || numPatterns < 0) return;
    g_sf->Patterns.ResizeArray(static_cast<PATTERNINDEX>(numPatterns));
}

/** Set the order list length; entries past the end are dropped. */
EMSCRIPTEN_KEEPALIVE
void osl_set_num_orders(int32_t numOrders) {
    if (!g_sf || numOrders < 0) return;
    g_sf->Order().resize(static_cast<ORDERINDEX>(numOrders));
}

// ============================================================================
// Instrument / Sample metadata
// ============================================================================

// Forward declarations
const char *osl_get_sample_names_json(void);

EMSCRIPTEN_KEEPALIVE
int32_t osl_get_num_instruments(void) {
    return g_sf ? g_sf->GetNumInstruments() : 0;
}

EMSCRIPTEN_KEEPALIVE
int32_t osl_get_num_samples(void) {
    return g_sf ? g_sf->GetNumSamples() : 0;
}

/**
 * The sample instrument instrIdx (1-based) plays on OpenMPT C-5 (grid C-4):
 * an XM/IT instrument maps notes to samples through its keyboard table, so
 * its index is not a sample index. A module without instruments plays sample
 * instrIdx itself. 0 when the instrument has no sample there.
 */
EMSCRIPTEN_KEEPALIVE
int32_t osl_get_instrument_sample(int32_t instrIdx) {
    if (!g_sf || instrIdx < 1) return 0;
    if (g_sf->GetNumInstruments() == 0)
        return instrIdx <= static_cast<int32_t>(g_sf->GetNumSamples()) ? instrIdx : 0;
    if (instrIdx > static_cast<int32_t>(g_sf->GetNumInstruments())) return 0;
    const ModInstrument *ins = g_sf->Instruments[instrIdx];
    if (!ins) return 0;
    const SAMPLEINDEX smp = ins->Keyboard[NOTE_MIDDLEC - NOTE_MIN];
    return smp <= g_sf->GetNumSamples() ? smp : 0;
}

EMSCRIPTEN_KEEPALIVE
const char *osl_get_instrument_names_json(void) {
    if (!g_sf) return "[]";

    int num = g_sf->GetNumInstruments();
    // If no instruments (MOD/S3M), use sample names instead
    if (num == 0) return osl_get_sample_names_json();

    char *p = g_json_buf;
    int remaining = sizeof(g_json_buf);
    int n = snprintf(p, remaining, "[");
    p += n; remaining -= n;

    for (int i = 1; i <= num && remaining > 256; i++) {
        const ModInstrument *ins = g_sf->Instruments[i];
        char esc[200] = {0};
        if (ins) {
            std::string name = ins->GetName();
            json_escape_str(esc, sizeof(esc), name);
        }
        n = snprintf(p, remaining, "%s\"%s\"", i > 1 ? "," : "", esc);
        p += n; remaining -= n;
    }
    snprintf(p, remaining, "]");
    return g_json_buf;
}

EMSCRIPTEN_KEEPALIVE
const char *osl_get_sample_names_json(void) {
    if (!g_sf) return "[]";

    int num = g_sf->GetNumSamples();
    char *p = g_json_buf;
    int remaining = sizeof(g_json_buf);
    int n = snprintf(p, remaining, "[");
    p += n; remaining -= n;

    for (int i = 1; i <= num && remaining > 256; i++) {
        std::string name(g_sf->m_szNames[i].buf, strnlen(g_sf->m_szNames[i].buf, sizeof(g_sf->m_szNames[i].buf)));
        char esc[200];
        json_escape_str(esc, sizeof(esc), name);
        n = snprintf(p, remaining, "%s\"%s\"", i > 1 ? "," : "", esc);
        p += n; remaining -= n;
    }
    snprintf(p, remaining, "]");
    return g_json_buf;
}

// ============================================================================
// Sample PCM data — read/write
// ============================================================================

EMSCRIPTEN_KEEPALIVE
const char *osl_get_sample_info_json(int32_t sampleIdx) {
    if (!g_sf || sampleIdx < 1 || sampleIdx > static_cast<int32_t>(g_sf->GetNumSamples()))
        return "{}";

    const ModSample &smp = g_sf->GetSample(static_cast<SAMPLEINDEX>(sampleIdx));
    std::string name(g_sf->m_szNames[sampleIdx].buf, strnlen(g_sf->m_szNames[sampleIdx].buf, sizeof(g_sf->m_szNames[sampleIdx].buf)));
    char esc_name[200];
    json_escape_str(esc_name, sizeof(esc_name), name);

    // The 11 OPL register bytes of an AdLib instrument; its sample is a silent dummy of 4 frames.
    std::string adlib = "null";
    if (smp.uFlags[CHN_ADLIB]) {
        adlib = "[";
        for (int i = 0; i < 11; i++) adlib += (i ? "," : "") + std::to_string(static_cast<unsigned>(smp.adlib[i]));
        adlib += "]";
    }

    snprintf(g_json_buf, sizeof(g_json_buf),
        "{"
        "\"name\":\"%s\","
        "\"length\":%u,"
        "\"loopStart\":%u,"
        "\"loopEnd\":%u,"
        "\"sustainStart\":%u,"
        "\"sustainEnd\":%u,"
        "\"c5Speed\":%u,"
        "\"globalVol\":%u,"
        "\"defaultVol\":%u,"
        "\"pan\":%u,"
        "\"relativeTone\":%d,"
        "\"fineTune\":%d,"
        "\"is16Bit\":%s,"
        "\"isStereo\":%s,"
        "\"hasLoop\":%s,"
        "\"hasSustainLoop\":%s,"
        "\"pingPongLoop\":%s,"
        "\"adlib\":%s"
        "}",
        esc_name,
        static_cast<unsigned>(smp.nLength),
        static_cast<unsigned>(smp.nLoopStart),
        static_cast<unsigned>(smp.nLoopEnd),
        static_cast<unsigned>(smp.nSustainStart),
        static_cast<unsigned>(smp.nSustainEnd),
        smp.GetSampleRate(g_sf->GetType()),
        static_cast<unsigned>(smp.nGlobalVol),
        static_cast<unsigned>(smp.nVolume),
        static_cast<unsigned>(smp.nPan),
        static_cast<int>(smp.RelativeTone),
        static_cast<int>(smp.nFineTune),
        (smp.uFlags[CHN_16BIT]) ? "true" : "false",
        (smp.uFlags[CHN_STEREO]) ? "true" : "false",
        (smp.uFlags[CHN_LOOP]) ? "true" : "false",
        (smp.uFlags[CHN_SUSTAINLOOP]) ? "true" : "false",
        (smp.uFlags[CHN_PINGPONGLOOP]) ? "true" : "false",
        adlib.c_str()
    );
    return g_json_buf;
}

/**
 * Get sample PCM data size in bytes.
 */
EMSCRIPTEN_KEEPALIVE
int32_t osl_get_sample_data_size(int32_t sampleIdx) {
    if (!g_sf || sampleIdx < 1 || sampleIdx > static_cast<int32_t>(g_sf->GetNumSamples()))
        return 0;
    const ModSample &smp = g_sf->GetSample(static_cast<SAMPLEINDEX>(sampleIdx));
    return static_cast<int32_t>(smp.GetSampleSizeInBytes());
}

/**
 * Get pointer to raw sample PCM data in WASM heap.
 * 8-bit samples: signed int8. 16-bit samples: signed int16.
 * Stereo samples are interleaved L/R.
 */
EMSCRIPTEN_KEEPALIVE
const void *osl_get_sample_data(int32_t sampleIdx) {
    if (!g_sf || sampleIdx < 1 || sampleIdx > static_cast<int32_t>(g_sf->GetNumSamples()))
        return nullptr;
    const ModSample &smp = g_sf->GetSample(static_cast<SAMPLEINDEX>(sampleIdx));
    return smp.samplev();
}

/**
 * Replace sample PCM data. The data pointer must be in WASM heap (_malloc'd).
 * bitsPerSample: 8 or 16. channels: 1 or 2.
 */
EMSCRIPTEN_KEEPALIVE
int osl_set_sample_data(int32_t sampleIdx, const void *data, int32_t numFrames,
                         int bitsPerSample, int channels, uint32_t c5Speed) {
    if (!g_sf || sampleIdx < 1) return 0;

    // Ensure sample slot exists
    if (sampleIdx > static_cast<int32_t>(g_sf->GetNumSamples())) {
        // Can't add beyond limit
        return 0;
    }

    ModSample &smp = g_sf->GetSample(static_cast<SAMPLEINDEX>(sampleIdx));

    // Free old data
    smp.FreeSample();

    // Allocate and copy new data
    smp.nLength = static_cast<SmpLength>(numFrames);
    smp.nC5Speed = c5Speed;
    // MOD, XM and the other finetune/transpose formats play a sample from
    // RelativeTone + nFineTune and ignore nC5Speed, so a 44.1 kHz sample
    // left at the default transpose plays as 8363 Hz (2-3 octaves low).
    // Derive the transpose from the rate the same way ModSample::Convert does.
    if (g_sf->UseFinetuneAndTranspose()) {
        if (g_sf->GetType() == MOD_TYPE_MOD)
            smp.nC5Speed = Util::muldivr_unsigned(smp.nC5Speed, 8363, 8287);
        smp.FrequencyToTranspose();
        smp.nC5Speed = c5Speed;
    }

    if (bitsPerSample == 16) smp.uFlags.set(CHN_16BIT);
    else smp.uFlags.reset(CHN_16BIT);

    if (channels == 2) smp.uFlags.set(CHN_STEREO);
    else smp.uFlags.reset(CHN_STEREO);

    size_t dataSize = static_cast<size_t>(numFrames) * (bitsPerSample / 8) * channels;
    if (smp.AllocateSample()) {
        memcpy(smp.sampleb(), data, dataSize);
        return 1;
    }
    return 0;
}

/**
 * Change the module's type in memory. Only MOD -> XM: a MOD file stores no sample
 * rate (finetune only, ProTracker periods), so a 16-bit sample at an enhanced rate
 * plays at its pitch only as XM, which carries relative note + finetune. Each
 * sample keeps its MOD pitch: a MOD sample at C-5 plays at 8287 Hz x its finetune
 * (period 428), an XM sample at 8363 Hz x its transpose, so the transpose is
 * recomputed from the MOD rate. Slides stay Amiga (period) slides.
 * Returns 1 when the module is now XM.
 */
EMSCRIPTEN_KEEPALIVE
int osl_change_mod_type(int modtype) {
    if (!g_sf || modtype != 1) return 0;
    if (g_sf->GetType() == MOD_TYPE_XM) {
        // An XM restored from its own save: the file holds no channel panning, the MOD's LRRL comes back here.
        g_sf->SetupMODPanning(true);
        return 1;
    }
    if (g_sf->GetType() != MOD_TYPE_MOD) return 0;
    for (SAMPLEINDEX i = 1; i <= g_sf->GetNumSamples(); i++) {
        ModSample &smp = g_sf->GetSample(i);
        smp.nC5Speed = Util::muldivr_unsigned(ModSample::TransposeToFrequency(smp.RelativeTone, smp.nFineTune), 8287, 8363);
    }
    g_sf->ChangeModTypeTo(MOD_TYPE_XM);
    g_sf->m_SongFlags.reset(SONG_LINEARSLIDES);
    for (SAMPLEINDEX i = 1; i <= g_sf->GetNumSamples(); i++)
        g_sf->GetSample(i).FrequencyToTranspose();
    return 1;
}

/**
 * Set a sample's loop in place (the sample data stays). Points are frames.
 * loopType: 0 = none, 1 = forward, 2 = ping-pong. Returns 1 on success.
 * The same entry a sample-editor drag reaches, so the running module and the
 * next serialization (osl_save_*) carry the loop the editor shows.
 */
EMSCRIPTEN_KEEPALIVE
int osl_set_sample_loop(int32_t sampleIdx, uint32_t loopStart, uint32_t loopEnd, int loopType) {
    if (!g_sf || sampleIdx < 1 || sampleIdx > static_cast<int32_t>(g_sf->GetNumSamples())) return 0;
    ModSample &smp = g_sf->GetSample(static_cast<SAMPLEINDEX>(sampleIdx));
    if (loopEnd > smp.nLength) loopEnd = smp.nLength;
    smp.nLoopStart = loopStart;
    smp.nLoopEnd = loopEnd;
    smp.uFlags.reset(CHN_LOOP);
    smp.uFlags.reset(CHN_PINGPONGLOOP);
    if (loopType != 0 && loopEnd > loopStart) {
        smp.uFlags.set(CHN_LOOP);
        if (loopType == 2) smp.uFlags.set(CHN_PINGPONGLOOP);
    }
    smp.PrecomputeLoops(*g_sf, false);
    return 1;
}

/**
 * Grow the sample list so slot sampleIdx exists (new slots start empty, with
 * the module type's defaults). Lets an instrument added in the editor reach a
 * module built by osl_create_new: osl_set_sample_data refuses an index past
 * GetNumSamples().
 * Only for modules without instruments: there XM/IT instrument n plays
 * sample n, so the editor's instrument id is the sample slot. A module with
 * instruments maps notes to samples through its keyboard tables, where the
 * same index would overwrite an unrelated sample; returns 0 then.
 * Returns 1 when the slot exists afterwards.
 */
EMSCRIPTEN_KEEPALIVE
int osl_ensure_sample_slot(int32_t sampleIdx) {
    if (!g_sf || sampleIdx < 1 || sampleIdx >= static_cast<int32_t>(MAX_SAMPLES)) return 0;
    if (g_sf->GetNumInstruments() > 0) return 0;
    const SAMPLEINDEX target = static_cast<SAMPLEINDEX>(sampleIdx);
    if (target <= g_sf->GetNumSamples()) return 1;
    if (target > g_sf->GetModSpecifications().samplesMax) return 0;
    for (SAMPLEINDEX i = g_sf->GetNumSamples() + 1; i <= target; i++) {
        g_sf->GetSample(i).Initialize(g_sf->GetType());
        g_sf->m_szNames[i] = "";
    }
    g_sf->m_nSamples = target;
    return 1;
}

/**
 * Empty sample slot sampleIdx (data, name), the way OpenMPT's own Remove Sample
 * does: an instrument deleted in the editor frees its slot for the next sample.
 * Returns 1 when the slot is empty afterwards (or was never there).
 */
EMSCRIPTEN_KEEPALIVE
int osl_clear_sample(int32_t sampleIdx) {
    if (!g_sf || sampleIdx < 1 || sampleIdx >= static_cast<int32_t>(MAX_SAMPLES)) return 0;
    if (sampleIdx > static_cast<int32_t>(g_sf->GetNumSamples())) return 1;
    std::vector<bool> keep(static_cast<size_t>(sampleIdx) + 1, true);
    keep[static_cast<size_t>(sampleIdx)] = false;
    g_sf->RemoveSelectedSamples(keep);
    return 1;
}

static bool sample_has_audio(SAMPLEINDEX smp) {
    return smp > 0 && smp <= g_sf->GetNumSamples()
        && (g_sf->GetSample(smp).HasSampleData() || g_sf->GetSample(smp).uFlags[CHN_ADLIB]);
}

/** Whether instrument idx (XM/IT) or its unmapped file samples hold anything to play. */
static bool instrument_has_audio(INSTRUMENTINDEX idx) {
    const ModInstrument *ins = idx <= g_sf->GetNumInstruments() ? g_sf->Instruments[idx] : nullptr;
    if (!ins) return false;
    const auto &slots = g_sf->m_xmSampleSlots[idx];
    return std::any_of(std::begin(ins->Keyboard), std::end(ins->Keyboard), sample_has_audio)
        || std::any_of(slots.begin(), slots.end(), sample_has_audio);
}

/** Whether an instrument other than idx maps sample smp, or loaded it from its XM file. */
static bool sample_used_elsewhere(SAMPLEINDEX smp, INSTRUMENTINDEX idx) {
    for (INSTRUMENTINDEX i = 1; i <= g_sf->GetNumInstruments(); i++) {
        if (i == idx) continue;
        const auto &slots = g_sf->m_xmSampleSlots[i];
        if (g_sf->IsSampleReferencedByInstrument(smp, i) || std::find(slots.begin(), slots.end(), smp) != slots.end()) return true;
    }
    return false;
}

/** 1 when the editor's instrument idx holds audio in the module (without instruments: sample idx). */
EMSCRIPTEN_KEEPALIVE
int osl_instrument_has_audio(int32_t idx) {
    if (!g_sf || idx < 1 || idx >= static_cast<int32_t>(MAX_INSTRUMENTS)) return 0;
    if (g_sf->GetNumInstruments() > 0) return instrument_has_audio(static_cast<INSTRUMENTINDEX>(idx)) ? 1 : 0;
    return idx < static_cast<int32_t>(MAX_SAMPLES) && sample_has_audio(static_cast<SAMPLEINDEX>(idx)) ? 1 : 0;
}

/**
 * The sample number that holds the audio of the editor's instrument idx, made
 * when it does not exist yet; 0 when idx cannot have one.
 * A module without instruments: sample idx itself (osl_ensure_sample_slot).
 * A module with instruments: an instrument that plays a sample keeps it. An
 * empty or missing one becomes a new instrument with the whole keyboard on its
 * own empty sample, else on a new sample after the last, so no sample of
 * another instrument is written. The instrument limit is the file format's
 * (XM 128, IT 99), not OpenMPT's extended one (255).
 */
EMSCRIPTEN_KEEPALIVE
int32_t osl_ensure_instrument(int32_t idx) {
    if (!g_sf || idx < 1) return 0;
    if (g_sf->GetNumInstruments() == 0) return osl_ensure_sample_slot(idx) ? idx : 0;
    const auto &specs = g_sf->GetType() == MOD_TYPE_XM ? ModSpecs::xm
        : g_sf->GetType() == MOD_TYPE_IT ? ModSpecs::it : g_sf->GetModSpecifications();
    if (idx > static_cast<int32_t>(std::max(specs.instrumentsMax, g_sf->GetNumInstruments()))) return 0;
    const INSTRUMENTINDEX ins = static_cast<INSTRUMENTINDEX>(idx);
    SAMPLEINDEX smp = static_cast<SAMPLEINDEX>(osl_get_instrument_sample(idx));
    if (instrument_has_audio(ins))
        return smp && g_sf->GetSample(smp).HasSampleData() && !g_sf->GetSample(smp).uFlags[CHN_ADLIB] ? smp : 0;
    if (!smp || sample_used_elsewhere(smp, ins)) {
        smp = g_sf->GetNumSamples() + 1;
        if (smp > g_sf->GetModSpecifications().samplesMax) return 0;
        g_sf->GetSample(smp).Initialize(g_sf->GetType());
        g_sf->m_szNames[smp] = "";
        g_sf->m_nSamples = smp;
    }
    if (!g_sf->AllocateInstrument(ins, smp)) return 0;
    // The XM writer saves the file samples first: the sample that plays leads, the empty ones (often song text) stay.
    auto &slots = g_sf->m_xmSampleSlots[ins];
    if (!slots.empty()) {
        slots.erase(std::remove(slots.begin(), slots.end(), smp), slots.end());
        slots.insert(slots.begin(), smp);
    }
    return smp;
}

/**
 * Empty the editor's instrument idx, which osl_ensure_instrument made. A module
 * with instruments: the instrument and its sample are removed when they are the
 * last ones; else both stay, empty and mapped to each other, because the XM
 * writer gives a sample without an instrument to the instrument before it.
 */
EMSCRIPTEN_KEEPALIVE
int osl_clear_instrument(int32_t idx) {
    if (!g_sf || idx < 1) return 0;
    if (g_sf->GetNumInstruments() == 0) return osl_clear_sample(idx);
    if (idx > static_cast<int32_t>(g_sf->GetNumInstruments())) return 1;
    const INSTRUMENTINDEX ins = static_cast<INSTRUMENTINDEX>(idx);
    const SAMPLEINDEX smp = static_cast<SAMPLEINDEX>(osl_get_instrument_sample(idx));
    if (!smp || sample_used_elsewhere(smp, ins)) return 0;
    const SAMPLEINDEX numSamples = g_sf->GetNumSamples();
    osl_clear_sample(smp);
    if (ins > 1 && ins == g_sf->GetNumInstruments() && smp == numSamples) {
        g_sf->DestroyInstrument(ins, doNoDeleteAssociatedSamples);
        g_sf->m_xmSampleSlots[ins].clear();
        g_sf->m_nInstruments = ins - 1;
        g_sf->m_nSamples = smp - 1;
        return 1;
    }
    g_sf->m_nSamples = numSamples;  // RemoveSelectedSamples drops a last sample from the count
    return g_sf->AllocateInstrument(ins, smp) ? 1 : 0;
}

/** A name as the editor shows it: control bytes out, spaces off both ends. */
static std::string shown_name(const std::string &name) {
    std::string out;
    for (const char ch : name) {
        if (ch == '\0') break;
        if (static_cast<unsigned char>(ch) >= 0x20) out += ch;
    }
    const auto blank = [](char ch) { return ch == ' ' || ch == '\xA0'; };
    while (!out.empty() && blank(out.back())) out.pop_back();
    size_t lead = 0;
    while (lead < out.size() && blank(out[lead])) lead++;
    return out.substr(lead);
}

/**
 * Name the editor's instrument idx (1-based), one byte per character.
 * A module without instruments: the name of sample idx (the slot is made when
 * the module has fewer). IT: the instrument's name; its samples keep theirs.
 * XM: the editor shows the name of the instrument's first sample in the file,
 * and the instrument's own name only where that is empty. The name is written
 * where the reload shows it: the first sample the XM writer saves (the first
 * file sample), or the instrument when that sample has no name.
 * Returns 1 when the module changed; 0 when it already shows that name (its
 * bytes stay as loaded) or has no such instrument.
 */
EMSCRIPTEN_KEEPALIVE
int osl_set_instrument_name(int32_t idx, const char *name) {
    if (!g_sf || !name || idx < 1) return 0;
    const std::string wanted = shown_name(name);

    ModInstrument *ins = nullptr;
    SAMPLEINDEX smp = 0;
    if (g_sf->GetNumInstruments() > 0) {
        if (idx > static_cast<int32_t>(g_sf->GetNumInstruments())) return 0;
        ins = g_sf->Instruments[idx];
        if (!ins) return 0;
        if (g_sf->GetType() == MOD_TYPE_XM) {
            // The editor shows the instrument's first sample in the file, which the loader recorded (the note map may
            // never reach it); the XM writer saves the file samples first, in file order, so the reload shows it too.
            // An instrument not loaded from XM saves its first key-mapped sample first (XMInstrument::GetSampleList).
            const auto &slots = g_sf->m_xmSampleSlots[idx];
            const SAMPLEINDEX first = slots.empty() ? 0 : slots[0];
            SAMPLEINDEX saved = first;
            for (size_t k = 12; k < 12 + 96 && !saved; k++) saved = ins->Keyboard[k];
            if (saved && saved <= g_sf->GetNumSamples() && !shown_name(g_sf->m_szNames[saved]).empty())
                smp = saved;
            // A name the editor already shows is not an edit.
            if (first && first <= g_sf->GetNumSamples()) {
                const std::string firstName = shown_name(g_sf->m_szNames[first]);
                if ((firstName.empty() ? shown_name(ins->name) : firstName) == wanted) return 0;
            }
        }
    } else {
        if (idx > static_cast<int32_t>(g_sf->GetNumSamples()) && (wanted.empty() || !osl_ensure_sample_slot(idx))) return 0;
        smp = static_cast<SAMPLEINDEX>(idx);
    }

    const std::string current = smp ? std::string(g_sf->m_szNames[smp]) : std::string(ins->name);
    if (shown_name(current) == wanted) return 0;
    if (smp) g_sf->m_szNames[smp] = wanted;
    else ins->name = wanted;
    return 1;
}

// ============================================================================
// MIDI macro config (Zxx / Symphonie DSP)
// ============================================================================

/**
 * Get MIDI macro string (Zxx) at index 0-127.
 * Returns pointer to a static buffer — copy before the next call.
 */
EMSCRIPTEN_KEEPALIVE
const char *osl_get_midi_macro_string(int idx) {
    static char buf[64];
    buf[0] = '\0';
    if (!g_sf || idx < 0 || idx >= 128) return buf;
    const std::string macroStr = static_cast<std::string>(g_sf->m_MidiCfg.Zxx[static_cast<size_t>(idx)]);
    snprintf(buf, sizeof(buf), "%s", macroStr.c_str());
    return buf;
}

/**
 * Set MIDI macro string (Zxx) at index 0-127.
 */
EMSCRIPTEN_KEEPALIVE
void osl_set_midi_macro_string(int idx, const char *str) {
    if (!g_sf || idx < 0 || idx >= 128 || !str) return;
    g_sf->m_MidiCfg.Zxx[static_cast<size_t>(idx)] = std::string_view(str);
}

// ============================================================================
// Speed/tempo
// ============================================================================

EMSCRIPTEN_KEEPALIVE
void osl_set_initial_speed(int32_t speed) {
    if (g_sf) g_sf->Order().SetDefaultSpeed(static_cast<uint32_t>(speed));
}

EMSCRIPTEN_KEEPALIVE
void osl_set_initial_tempo(int32_t tempo) {
    if (g_sf) g_sf->Order().SetDefaultTempoInt(static_cast<uint32_t>(tempo));
}

// Sample pre-amp of the song (48 by default, up to MAX_PREAMP). The XM writer
// stores it in the SPA. extension chunk, so a saved module keeps its level.
EMSCRIPTEN_KEEPALIVE
void osl_set_sample_preamp(int32_t preamp) {
    if (g_sf && preamp > 0) g_sf->m_nSamplePreAmp = std::min(static_cast<uint32_t>(preamp), MAX_PREAMP);
}

// ============================================================================
// Save / Export
// ============================================================================

#ifndef MODPLUG_NO_FILESAVE

// libc++'s stringbuf refuses to seek past what was written, so SaveS3M (which
// seeks forward to the first pattern, then writes sample headers back) silently
// dropped everything after the header. Zero-fill up to a forward seek target.
struct GrowingStringBuf : std::stringbuf {
    GrowingStringBuf() : std::stringbuf(std::ios::out | std::ios::binary) {}
protected:
    pos_type seekoff(off_type off, std::ios_base::seekdir dir, std::ios_base::openmode which) override {
        if (dir != std::ios_base::end && (which & std::ios_base::out)) {
            pos_type here = std::stringbuf::seekoff(0, std::ios_base::cur, std::ios_base::out);
            off_type target = (dir == std::ios_base::beg) ? off : off_type(here) + off;
            pos_type endPos = std::stringbuf::seekoff(0, std::ios_base::end, std::ios_base::out);
            if (target > off_type(endPos)) {
                std::string pad(size_t(target - off_type(endPos)), '\0');
                sputn(pad.data(), std::streamsize(pad.size()));
            }
            return std::stringbuf::seekoff(target, std::ios_base::beg, std::ios_base::out);
        }
        return std::stringbuf::seekoff(off, dir, which);
    }
    pos_type seekpos(pos_type pos, std::ios_base::openmode which) override {
        return seekoff(off_type(pos), std::ios_base::beg, which);
    }
};

static int do_save(int format) {
    if (!g_sf) return 0;
    g_save_buf.clear();

    GrowingStringBuf sbuf;
    std::ostream oss(&sbuf);
    bool ok = false;
    switch (format) {
        case 0: ok = g_sf->SaveMod(oss); break;
        case 1: ok = g_sf->SaveXM(oss, false); break;
        case 2: ok = g_sf->SaveIT(oss, mpt::PathString(), false); break;
        case 3: ok = g_sf->SaveS3M(oss); break;
        default: return 0;
    }

    if (ok) {
        std::string data = sbuf.str();
        g_save_buf.assign(data.begin(), data.end());
        return 1;
    }
    return 0;
}

/**
 * Save a MOD turned XM (osl_change_mod_type) for the player, at the MOD's channel panning. An XM has no
 * channel panning: every note takes its sample's pan. So each sample gets one copy per distinct channel
 * pan, each copy at that pan, and each channel's notes play the copy for its pan. Patterns, samples and
 * slots are restored after the save; the module in memory stays as the editor sees it.
 * shortcut: an 8xx/E8x pan in a MOD lasts until the next pan, in the XM until the next note; upgrade
 * if a song with pan commands is heard off.
 */
EMSCRIPTEN_KEEPALIVE
int osl_save_xm_mod_panned(void) {
    if (!g_sf || g_sf->GetType() != MOD_TYPE_XM || g_sf->GetNumInstruments() != 0) return do_save(1);
    const SAMPLEINDEX n = g_sf->GetNumSamples();
    std::vector<uint16_t> pans;  // distinct channel pans, channel 0's first
    std::vector<size_t> group(g_sf->GetNumChannels());
    for (CHANNELINDEX c = 0; c < g_sf->GetNumChannels(); c++) {
        const uint16_t p = g_sf->ChnSettings[c].nPan;
        auto it = std::find(pans.begin(), pans.end(), p);
        group[c] = it - pans.begin();
        if (it == pans.end()) pans.push_back(p);
    }
    if (pans.empty() || size_t(n) * pans.size() > 128) return do_save(1);  // XM holds 128 instruments

    const SAMPLEINDEX total = static_cast<SAMPLEINDEX>(n * pans.size());
    std::vector<ModSample> slots;
    for (SAMPLEINDEX i = 1; i <= total; i++) slots.push_back(g_sf->GetSample(i));
    for (size_t g = 0; g < pans.size(); g++)
        for (SAMPLEINDEX i = 1; i <= n; i++) {
            ModSample &s = g_sf->GetSample(static_cast<SAMPLEINDEX>(g * n + i));
            if (g) s = slots[i - 1];  // shares the data pointer; the slot is put back below, nothing is freed
            s.nPan = pans[g];
        }
    std::vector<std::pair<ModCommand *, ModCommand::INSTR>> moved;
    for (PATTERNINDEX p = 0; p < g_sf->Patterns.Size(); p++) {
        if (!g_sf->Patterns.IsValidPat(p)) continue;
        CPattern &pat = g_sf->Patterns[p];
        for (ROWINDEX r = 0; r < pat.GetNumRows(); r++)
            for (CHANNELINDEX c = 0; c < g_sf->GetNumChannels(); c++) {
                ModCommand *m = pat.GetpModCommand(r, c);
                if (!m->instr || !group[c] || m->instr > n) continue;
                moved.emplace_back(m, m->instr);
                m->instr = static_cast<ModCommand::INSTR>(m->instr + group[c] * n);
            }
    }
    g_sf->m_nSamples = total;
    const int ok = do_save(1);
    g_sf->m_nSamples = n;
    for (auto &mv : moved) mv.first->instr = mv.second;
    for (SAMPLEINDEX i = 1; i <= total; i++) g_sf->GetSample(i) = slots[i - 1];
    return ok;
}

EMSCRIPTEN_KEEPALIVE int osl_save_mod(void) { return do_save(0); }
EMSCRIPTEN_KEEPALIVE int osl_save_xm(void)  { return do_save(1); }
EMSCRIPTEN_KEEPALIVE int osl_save_it(void)  { return do_save(2); }
EMSCRIPTEN_KEEPALIVE int osl_save_s3m(void) { return do_save(3); }

/**
 * Write one 8-bit signed mono sample as a standalone sample file through
 * OpenMPT's own writers: format 0 = Amiga IFF 8SVX (SaveIFFSample, loop in the
 * VHDR), 1 = raw 8-bit signed PCM (SaveRAWSample). A loop is stored when
 * loopEnd > loopStart. Uses a temporary CSoundFile so the loaded module (g_sf)
 * stays untouched. Result in the save buffer (osl_get_save_buffer).
 */
EMSCRIPTEN_KEEPALIVE
int osl_save_sample8(const int8_t *data, int32_t numFrames, uint32_t sampleRate,
                     uint32_t loopStart, uint32_t loopEnd, int format) {
    g_save_buf.clear();
    if (!data || numFrames <= 0 || (format != 0 && format != 1)) return 0;

    CSoundFile *sf = new CSoundFile();
    sf->Create(MOD_TYPE_IT, 4);
    sf->m_nSamples = 1;
    sf->m_szNames[1] = "";
    ModSample &smp = sf->GetSample(1);
    smp.Initialize(MOD_TYPE_IT);
    smp.nLength = static_cast<SmpLength>(numFrames);
    smp.nC5Speed = sampleRate;
    bool ok = false;
    if (smp.AllocateSample()) {
        memcpy(smp.sampleb(), data, static_cast<size_t>(numFrames));
        if (loopEnd > loopStart && loopEnd <= static_cast<uint32_t>(numFrames)) {
            smp.nLoopStart = loopStart;
            smp.nLoopEnd = loopEnd;
            smp.uFlags.set(CHN_LOOP);
        }
        GrowingStringBuf sbuf;
        std::ostream oss(&sbuf);
        ok = format == 0 ? sf->SaveIFFSample(1, oss) : sf->SaveRAWSample(1, oss);
        if (ok) {
            std::string out = sbuf.str();
            g_save_buf.assign(out.begin(), out.end());
        }
    }
    sf->Destroy();
    delete sf;
    return ok ? 1 : 0;
}

EMSCRIPTEN_KEEPALIVE
const void *osl_get_save_buffer(void) {
    return g_save_buf.empty() ? nullptr : g_save_buf.data();
}

EMSCRIPTEN_KEEPALIVE
int32_t osl_get_save_buffer_size(void) {
    return static_cast<int32_t>(g_save_buf.size());
}

EMSCRIPTEN_KEEPALIVE
void osl_free_save_buffer(void) {
    g_save_buf.clear();
    g_save_buf.shrink_to_fit();
}

#endif // MODPLUG_NO_FILESAVE

} // extern "C"

OPENMPT_NAMESPACE_END
