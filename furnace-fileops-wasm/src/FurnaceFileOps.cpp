/**
 * FurnaceFileOps.cpp — WASM wrapper for Furnace file parsing/saving
 *
 * Uses Furnace's REAL C++ parser (loadFur/saveFur) compiled to WASM.
 * Exposes a C API for TypeScript to load .fur files and read pattern data.
 *
 * This eliminates all TS parser regressions by using the exact same code
 * as the Furnace CLI — byte-for-byte identical parsing.
 */

#include "engine.h"
#include <cstring>
#include <cstdio>
#include <string>
#include <vector>
#include <cstdlib>

// Access private DivEngine members via derived class
class DivEngineAccess: public DivEngine {
public:
  bool doLoadFur(unsigned char* data, size_t len) { return loadFur(data, len); }
  bool doLoad(unsigned char* data, size_t len, const char* nameHint=NULL) { return load(data, len, nameHint); }
  SafeWriter* doSaveFur() { return saveFur(false); }
  void doRegisterSystems() { registerSystems(); }
  void setActive(bool a) { active = a; }
  String getError() { return lastError; }
  void clearWarnings() { warnings=""; }
};

// ============================================================
// Global engine instance — holds the loaded song
// ============================================================
static DivEngineAccess g_engine;
static bool g_initialized = false;
static char g_errorBuf[1024] = {0};

static void ensureInit() {
  if (!g_initialized) {
    g_engine.doRegisterSystems();
    g_engine.setActive(false);  // Skip dispatch init in loadFur
    g_initialized = true;
  }
}

// ============================================================
// C API exports
// ============================================================
// nsfToFur.cpp (C++ linkage)
bool nsfBuildSong(DivSong& song, const uint8_t* data, size_t len, int track, int frames, int patLen, std::string& err);
bool nedBuildSong(DivSong& song, const uint8_t* data, size_t len, std::string& err);
bool nedSaveSong(const uint8_t* data, size_t len, const int32_t* cells, size_t nCells, bool forceAll,
                 std::vector<uint8_t>& out, std::string& warn, std::string& err);

extern "C" {

/**
 * Load a .fur file from a memory buffer.
 * Returns 0 on success, -1 on error. Call fur_get_error() for details.
 */
int fur_load(const uint8_t* data, size_t len) {
  ensureInit();

  // load() takes ownership of the buffer and deletes it,
  // so we must provide a copy allocated with new[]
  unsigned char* buf = new unsigned char[len];
  memcpy(buf, data, len);

  // Use load() dispatcher which handles .fur, .dmf, .ftm, and other formats
  bool ok = g_engine.doLoad(buf, len);
  if (!ok) {
    snprintf(g_errorBuf, sizeof(g_errorBuf), "load failed: %s",
             g_engine.getError().c_str());
    return -1;
  }

  // A load can succeed and still have something to say — a DefleMask file with
  // a damaged sample block loads without its last samples rather than failing.
  snprintf(g_errorBuf, sizeof(g_errorBuf), "%s", g_engine.getError().c_str());
  return 0;
}

/**
 * Save the current song as .fur format.
 * Returns pointer to buffer (caller must free with fur_free_buffer).
 * Sets *outLen to buffer size. Returns NULL on error.
 */
uint8_t* fur_save(size_t* outLen) {
  ensureInit();
  *outLen = 0;

  SafeWriter* w = g_engine.doSaveFur();
  if (!w) {
    snprintf(g_errorBuf, sizeof(g_errorBuf), "saveFur failed");
    return NULL;
  }

  size_t sz = w->size();
  uint8_t* result = (uint8_t*)malloc(sz);
  if (!result) {
    delete w;
    return NULL;
  }
  memcpy(result, w->getFinalBuf(), sz);
  *outLen = sz;
  delete w;
  return result;
}

/**
 * Save the current song as DefleMask .dmf (DivEngine::saveDMF, version 26 = DefleMask 1.1.3+).
 * DMF holds one system from a fixed list; saveDMF refuses the rest and its message is
 * returned by fur_get_error(). On success fur_get_error() holds saveDMF's warnings (may be empty).
 */
uint8_t* fur_save_dmf(size_t* outLen) {
  ensureInit();
  *outLen = 0;
  g_engine.clearWarnings();
  SafeWriter* w = g_engine.saveDMF(26);
  if (!w) {
    snprintf(g_errorBuf, sizeof(g_errorBuf), "%s", g_engine.getError().c_str());
    return NULL;
  }
  size_t sz = w->size();
  uint8_t* result = (uint8_t*)malloc(sz ? sz : 1);
  if (!result) {
    delete w;
    return NULL;
  }
  memcpy(result, w->getFinalBuf(), sz);
  *outLen = sz;
  delete w;
  snprintf(g_errorBuf, sizeof(g_errorBuf), "%s", g_engine.getWarnings().c_str());
  return result;
}

// DivSong::unload() frees instruments, samples and subsongs but keeps the header text, so a
// converter that builds into g_engine.song would inherit the previous song's name and author.
static void clearSongText(DivSong& s) {
  for (String* f : {&s.name, &s.author, &s.systemName, &s.carrier, &s.composer, &s.vendor, &s.category,
                    &s.writer, &s.arranger, &s.copyright, &s.manGroup, &s.manInfo, &s.createdDate,
                    &s.revisionDate, &s.nameJ, &s.authorJ, &s.categoryJ, &s.systemNameJ, &s.notes})
    f->clear();
}

/**
 * Convert NSF bytes to .fur bytes (nsfToFur.cpp): track 0-based, frames = PLAY calls to record.
 * Leaves the converted song loaded. Returns buffer for fur_free_buffer, or NULL with fur_get_error set.
 */
uint8_t* nsf_to_fur(const uint8_t* data, size_t len, int track, int frames, int patLen, size_t* outLen) {
  ensureInit();
  *outLen = 0;
  std::string err;
  clearSongText(g_engine.song);
  if (!nsfBuildSong(g_engine.song, data, len, track, frames, patLen, err)) {
    snprintf(g_errorBuf, sizeof(g_errorBuf), "%s", err.c_str());
    return NULL;
  }
  return fur_save(outLen);
}

// NerdTracker II .ned -> .fur bytes (nedToFur.cpp). NULL on error (fur_get_error).
uint8_t* ned_to_fur(const uint8_t* data, size_t len, size_t* outLen) {
  ensureInit();
  *outLen = 0;
  std::string err;
  clearSongText(g_engine.song);
  if (!nedBuildSong(g_engine.song, data, len, err)) {
    snprintf(g_errorBuf, sizeof(g_errorBuf), "%s", err.c_str());
    return NULL;
  }
  return fur_save(outLen);
}

// Edited song cells -> the .ned they were loaded from (nedToFur.cpp). NULL on error.
// Warnings (one per line) are left in fur_get_error() on success.
uint8_t* ned_save(const uint8_t* data, size_t len, const int32_t* cells, size_t nCells, int forceAll, size_t* outLen) {
  ensureInit();
  *outLen = 0;
  g_errorBuf[0] = 0;
  std::vector<uint8_t> out;
  std::string warn, err;
  if (!nedSaveSong(data, len, cells, nCells, forceAll != 0, out, warn, err)) {
    snprintf(g_errorBuf, sizeof(g_errorBuf), "%s", err.c_str());
    return NULL;
  }
  snprintf(g_errorBuf, sizeof(g_errorBuf), "%s", warn.c_str());
  uint8_t* buf = (uint8_t*)malloc(out.size() ? out.size() : 1);
  if (!buf) return NULL;
  memcpy(buf, out.data(), out.size());
  *outLen = out.size();
  return buf;
}

void fur_free_buffer(uint8_t* buf) {
  free(buf);
}

const char* fur_get_error() {
  return g_errorBuf;
}

// ============================================================
// Song metadata
// ============================================================

int fur_get_num_subsongs() {
  return (int)g_engine.song.subsong.size();
}

int fur_get_num_channels() {
  return g_engine.song.chans;
}

int fur_get_num_instruments() {
  return (int)g_engine.song.ins.size();
}

int fur_get_num_samples() {
  return (int)g_engine.song.sample.size();
}

int fur_get_num_wavetables() {
  return (int)g_engine.song.wave.size();
}

int fur_get_system_len() {
  return g_engine.song.systemLen;
}

int fur_get_system_id(int idx) {
  if (idx < 0 || idx >= g_engine.song.systemLen) return 0;
  return (int)g_engine.song.system[idx];
}

int fur_get_system_channels(int idx) {
  if (idx < 0 || idx >= g_engine.song.systemLen) return 0;
  return g_engine.song.systemChans[idx];
}

/** Furnace's display name for a chip, e.g. "Yamaha YM2612 (OPN2)". */
const char* fur_get_system_name(int idx) {
  if (idx < 0 || idx >= g_engine.song.systemLen) return "";
  return g_engine.getSystemName(g_engine.song.system[idx]);
}

/**
 * The song chip an instrument plays on: the system of the first channel that
 * takes the instrument's type, by the channel definitions Furnace itself
 * uses to pick a preview channel (DivEngine::getPreferInsType). A DefleMask
 * Genesis song's STD instruments belong to its SN76489. -1 when no channel
 * of the song takes the type.
 */
static int firstChannelTaking(int insIdx) {
  if (insIdx < 0 || insIdx >= (int)g_engine.song.ins.size()) return -1;
  DivInstrumentType type = g_engine.song.ins[insIdx]->type;
  g_engine.song.recalcChans();
  for (int ch = 0; ch < g_engine.song.chans; ch++) {
    const DivChanDef& def = g_engine.song.chanDef[ch];
    if (def.insType[0] == type || def.insType[1] == type) return ch;
  }
  return -1;
}

int fur_get_ins_system(int insIdx) {
  int ch = firstChannelTaking(insIdx);
  return ch < 0 ? -1 : (int)g_engine.song.sysOfChan[ch];
}

/**
 * The channel of that chip the instrument previews on, counted from the
 * chip's first channel: a DefleMask "Legacy Samples" instrument plays on the
 * YM2612's sixth channel (its DAC), not on its first. -1 when none.
 */
int fur_get_ins_chip_channel(int insIdx) {
  int ch = firstChannelTaking(insIdx);
  return ch < 0 ? -1 : ch - g_engine.song.dispatchFirstChan[ch];
}

/**
 * Get system flags as a string (key=value\n format).
 * Returns pointer to internal buffer — valid until next call.
 */
static char g_flagsBuf[4096];
const char* fur_get_system_flags(int idx) {
  if (idx < 0 || idx >= g_engine.song.systemLen) return "";
  String s = g_engine.song.systemFlags[idx].toString();
  strncpy(g_flagsBuf, s.c_str(), sizeof(g_flagsBuf) - 1);
  g_flagsBuf[sizeof(g_flagsBuf) - 1] = 0;
  return g_flagsBuf;
}

// ============================================================
// Subsong metadata
// ============================================================

int fur_get_pat_len(int subsong) {
  if (subsong < 0 || subsong >= (int)g_engine.song.subsong.size()) return 0;
  return g_engine.song.subsong[subsong]->patLen;
}

int fur_get_orders_len(int subsong) {
  if (subsong < 0 || subsong >= (int)g_engine.song.subsong.size()) return 0;
  return g_engine.song.subsong[subsong]->ordersLen;
}

int fur_get_effect_cols(int subsong, int chan) {
  if (subsong < 0 || subsong >= (int)g_engine.song.subsong.size()) return 1;
  if (chan < 0 || chan >= DIV_MAX_CHANS) return 1;
  return g_engine.song.subsong[subsong]->pat[chan].effectCols;
}

int fur_get_speed(int subsong, int which) {
  if (subsong < 0 || subsong >= (int)g_engine.song.subsong.size()) return 6;
  if (which < 0 || which >= (int)g_engine.song.subsong[subsong]->speeds.len) return 6;
  return g_engine.song.subsong[subsong]->speeds.val[which];
}

int fur_get_tempo(int subsong) {
  if (subsong < 0 || subsong >= (int)g_engine.song.subsong.size()) return 150;
  return (int)g_engine.song.subsong[subsong]->virtualTempoN;
}

float fur_get_hz(int subsong) {
  if (subsong < 0 || subsong >= (int)g_engine.song.subsong.size()) return 60.0f;
  return g_engine.song.subsong[subsong]->hz;
}

int fur_get_virtual_tempo(int subsong, int which) {
  if (subsong < 0 || subsong >= (int)g_engine.song.subsong.size()) return 150;
  if (which == 0) return g_engine.song.subsong[subsong]->virtualTempoN;
  return g_engine.song.subsong[subsong]->virtualTempoD;
}

int fur_get_arp_len(int subsong) {
  if (subsong < 0 || subsong >= (int)g_engine.song.subsong.size()) return 1;
  return g_engine.song.subsong[subsong]->arpLen;
}

int fur_get_groove(int subsong, int grooveIdx, int pos) {
  if (grooveIdx < 0 || grooveIdx >= (int)g_engine.song.grooves.size()) return -1;
  if (pos < 0 || pos >= (int)g_engine.song.grooves[grooveIdx].len) return -1;
  return g_engine.song.grooves[grooveIdx].val[pos];
}

// ============================================================
// Song name/author
// ============================================================
static char g_nameBuf[1024];

const char* fur_get_song_name() {
  strncpy(g_nameBuf, g_engine.song.name.c_str(), sizeof(g_nameBuf) - 1);
  g_nameBuf[sizeof(g_nameBuf) - 1] = 0;
  return g_nameBuf;
}

const char* fur_get_song_author() {
  strncpy(g_nameBuf, g_engine.song.author.c_str(), sizeof(g_nameBuf) - 1);
  g_nameBuf[sizeof(g_nameBuf) - 1] = 0;
  return g_nameBuf;
}

const char* fur_get_subsong_name(int subsong) {
  if (subsong < 0 || subsong >= (int)g_engine.song.subsong.size()) return "";
  strncpy(g_nameBuf, g_engine.song.subsong[subsong]->name.c_str(), sizeof(g_nameBuf) - 1);
  g_nameBuf[sizeof(g_nameBuf) - 1] = 0;
  return g_nameBuf;
}

/**
 * The hardware type of a song channel, from the chip's own channel
 * definition: 0 FM, 1 pulse, 2 noise, 3 wave, 4 PCM, 5 operator (DivChanTypes).
 * A chip's noise channel is its drum channel whatever instrument plays on it,
 * which is chip fact rather than anything the musician typed. -1 for a
 * channel the song's systems do not define.
 */
int fur_get_channel_type(int chan) {
  g_engine.song.recalcChans();
  if (chan < 0 || chan >= g_engine.song.chans) return -1;
  if (g_engine.song.dispatchChanOfChan[chan] < 0) return -1;
  return g_engine.song.chanDef[chan].type;
}

const char* fur_get_channel_name(int subsong, int chan) {
  if (subsong < 0 || subsong >= (int)g_engine.song.subsong.size()) return "";
  if (chan < 0 || chan >= DIV_MAX_CHANS) return "";
  strncpy(g_nameBuf, g_engine.song.subsong[subsong]->chanName[chan].c_str(), sizeof(g_nameBuf) - 1);
  g_nameBuf[sizeof(g_nameBuf) - 1] = 0;
  return g_nameBuf;
}

// ============================================================
// Pattern data access
// ============================================================

int fur_get_order(int subsong, int chan, int pos) {
  if (subsong < 0 || subsong >= (int)g_engine.song.subsong.size()) return 0;
  if (chan < 0 || chan >= DIV_MAX_CHANS) return 0;
  if (pos < 0 || pos >= DIV_MAX_PATTERNS) return 0;
  return g_engine.song.subsong[subsong]->orders.ord[chan][pos];
}

/**
 * Get a pattern cell value.
 * col layout: 0=note, 1=octave, 2=ins, 3=vol,
 *             4=fx0cmd, 5=fx0val, 6=fx1cmd, 7=fx1val, ...
 *
 * Returns the raw short value from DivPattern::data[row][col].
 * Returns -2 on invalid args.
 */
int fur_get_cell(int subsong, int chan, int pat, int row, int col) {
  if (subsong < 0 || subsong >= (int)g_engine.song.subsong.size()) return -2;
  if (chan < 0 || chan >= DIV_MAX_CHANS) return -2;
  if (pat < 0 || pat >= DIV_MAX_PATTERNS) return -2;

  DivSubSong* sub = g_engine.song.subsong[subsong];
  DivPattern* p = sub->pat[chan].getPattern(pat, false);
  if (!p) return -2;
  if (row < 0 || row >= sub->patLen) return -2;
  if (col < 0 || col >= (2 + sub->pat[chan].effectCols * 2 + 2)) return -2;

  return p->newData[row][col];
}

/**
 * Set a pattern cell value (for editing).
 */
void fur_set_cell(int subsong, int chan, int pat, int row, int col, int val) {
  if (subsong < 0 || subsong >= (int)g_engine.song.subsong.size()) return;
  if (chan < 0 || chan >= DIV_MAX_CHANS) return;
  if (pat < 0 || pat >= DIV_MAX_PATTERNS) return;

  DivSubSong* sub = g_engine.song.subsong[subsong];
  DivPattern* p = sub->pat[chan].getPattern(pat, true);  // create=true
  if (!p) return;
  if (row < 0 || row >= sub->patLen) return;

  p->newData[row][col] = (short)val;
}

/**
 * Set one order-list entry (pattern index for chan at pos), so fur_save writes the edited order list.
 */
void fur_set_order(int subsong, int chan, int pos, int val) {
  if (subsong < 0 || subsong >= (int)g_engine.song.subsong.size()) return;
  if (chan < 0 || chan >= DIV_MAX_CHANS) return;
  if (pos < 0 || pos >= DIV_MAX_PATTERNS) return;
  if (val < 0 || val >= DIV_MAX_PATTERNS) return;
  g_engine.song.subsong[subsong]->orders.ord[chan][pos] = (unsigned char)val;
}

/** Set the order-list length (1..DIV_MAX_PATTERNS). */
void fur_set_orders_len(int subsong, int len) {
  if (subsong < 0 || subsong >= (int)g_engine.song.subsong.size()) return;
  if (len < 1 || len > DIV_MAX_PATTERNS) return;
  g_engine.song.subsong[subsong]->ordersLen = len;
}

// ============================================================
// Compat flags (for sequencer setup)
// ============================================================

/**
 * Get dispatch compat flags as raw struct bytes.
 * Returns pointer to DivCompatFlags struct (valid until next fur_load).
 * Use fur_get_dispatch_compat_flags_size() to get byte count.
 */
const void* fur_get_dispatch_compat_flags() {
  return &g_engine.song.compatFlags;
}

int fur_get_dispatch_compat_flags_size() {
  return (int)sizeof(DivCompatFlags);
}

/**
 * Get A-4 tuning frequency in Hz (default 440.0).
 */
float fur_get_tuning() {
  return g_engine.song.tuning;
}

/**
 * Get master volume (float, default 1.0; old format default 2.0).
 */
float fur_get_master_vol() {
  return g_engine.song.masterVol;
}

/**
 * Get per-system volume (float, 0.0-1.0+).
 * idx = system slot index (0-based).
 */
float fur_get_system_vol(int idx) {
  if (idx < 0 || idx >= g_engine.song.systemLen) return 1.0f;
  return g_engine.song.systemVol[idx];
}

/**
 * Get per-system panning (float, -1.0..+1.0, 0=center).
 * idx = system slot index.
 */
float fur_get_system_pan(int idx) {
  if (idx < 0 || idx >= g_engine.song.systemLen) return 0.0f;
  return g_engine.song.systemPan[idx];
}

/**
 * Get per-system front/rear panning (float, -1.0..+1.0, 0=center).
 * idx = system slot index.
 */
float fur_get_system_pan_fr(int idx) {
  if (idx < 0 || idx >= g_engine.song.systemLen) return 0.0f;
  return g_engine.song.systemPanFR[idx];
}

/**
 * Get compat flags pre-packed into the WASM sequencer's bitmask format.
 * which=0: flags (uint32 bitmask), which=1: flagsExt (uint32 packed multi-bit),
 * which=2: pitchSlideSpeed (int)
 *
 * This packs DivCompatFlags directly into the same format that
 * furnace_seq_set_compat_flags() expects — no TS intermediary needed.
 */
int fur_get_packed_compat_flags(int which) {
  const DivCompatFlags& cf = g_engine.song.compatFlags;

  if (which == 0) {
    // Primary bitmask — matches SEQ_COMPAT_* defines in FurnaceSequencer.h
    uint32_t flags = 0;
    if (cf.limitSlides)            flags |= (1u << 0);
    if (cf.properNoiseLayout)      flags |= (1u << 1);
    if (cf.waveDutyIsVol)          flags |= (1u << 2);
    if (cf.resetMacroOnPorta)      flags |= (1u << 3);
    if (cf.legacyVolumeSlides)     flags |= (1u << 4);
    if (cf.compatibleArpeggio)     flags |= (1u << 5);
    if (cf.noteOffResetsSlides)    flags |= (1u << 6);
    if (cf.targetResetsSlides)     flags |= (1u << 7);
    if (cf.arpNonPorta)            flags |= (1u << 8);
    if (cf.algMacroBehavior)       flags |= (1u << 9);
    if (cf.brokenShortcutSlides)   flags |= (1u << 10);
    if (cf.ignoreDuplicateSlides)  flags |= (1u << 11);
    if (cf.stopPortaOnNoteOff)     flags |= (1u << 12);
    if (cf.continuousVibrato)      flags |= (1u << 13);
    if (cf.oneTickCut)             flags |= (1u << 14);
    if (cf.newInsTriggersInPorta)  flags |= (1u << 15);
    if (cf.arp0Reset)              flags |= (1u << 16);
    if (cf.noSlidesOnFirstTick)    flags |= (1u << 17);
    if (cf.brokenPortaLegato)      flags |= (1u << 18);
    if (cf.buggyPortaAfterSlide)   flags |= (1u << 19);
    if (cf.ignoreJumpAtEnd)        flags |= (1u << 20);
    if (cf.brokenSpeedSel)         flags |= (1u << 21);
    if (cf.e1e2StopOnSameNote)     flags |= (1u << 22);
    if (cf.e1e2AlsoTakePriority)   flags |= (1u << 23);
    if (cf.rowResetsArpPos)        flags |= (1u << 24);
    if (cf.oldSampleOffset)        flags |= (1u << 25);
    if (cf.noVolSlideReset)        flags |= (1u << 26);
    if (cf.resetArpPhaseOnNewNote) flags |= (1u << 27);
    if (cf.oldAlwaysSetVolume)     flags |= (1u << 28);
    if (cf.preNoteNoEffect)        flags |= (1u << 29);
    if (cf.arpSpeedGlobal)         flags |= (1u << 30);
    return (int)flags;
  }
  else if (which == 1) {
    // Extended flags — multi-bit values packed into uint32
    uint32_t ext = 0;
    ext |= ((uint32_t)cf.linearPitch & 0x3u)     << 0;   // bits 0-1
    // bits 2-3 reserved for pitchSlideSpeed (but it's passed separately)
    ext |= ((uint32_t)cf.loopModality & 0x3u)     << 4;   // bits 4-5
    ext |= ((uint32_t)cf.delayBehavior & 0x3u)    << 6;   // bits 6-7
    ext |= ((uint32_t)cf.jumpTreatment & 0x3u)    << 8;   // bits 8-9
    return (int)ext;
  }
  else if (which == 2) {
    // pitchSlideSpeed — full 0-255 range
    return (int)cf.pitchSlideSpeed;
  }
  return 0;
}

/**
 * Get speed pattern length. Returns 0 if using speed1/speed2.
 */
int fur_get_speed_len(int subsong) {
  if (subsong < 0 || subsong >= (int)g_engine.song.subsong.size()) return 0;
  return g_engine.song.subsong[subsong]->speeds.len;
}

// ============================================================
// Instrument data access
// ============================================================

/**
 * Get instrument binary data (INS2 format).
 * Writes to the provided buffer. Returns bytes written, or -1 on error.
 * If buf is NULL, returns required size.
 */
int fur_get_ins_data(int idx, uint8_t* buf, size_t bufLen) {
  if (idx < 0 || idx >= (int)g_engine.song.ins.size()) return -1;
  DivInstrument* ins = g_engine.song.ins[idx];
  if (!ins) return -1;

  SafeWriter w;
  w.init();
  ins->putInsData2(&w, false, NULL, true);

  size_t sz = w.size();
  if (!buf) return (int)sz;
  if (bufLen < sz) return -1;
  memcpy(buf, w.getFinalBuf(), sz);
  w.finish();
  return (int)sz;
}

/**
 * Replace instrument idx with an INS2 block (the editor's encodeInstrumentAsINS2), read by Furnace's own
 * DivInstrument::readInsData, so fur_save writes the edited instrument. Returns 0, or -1 (fur_get_error says why).
 */
int fur_set_ins_data(int idx, const uint8_t* data, size_t len) {
  if (idx < 0 || idx >= (int)g_engine.song.ins.size() || !data) return -1;
  DivInstrument* ins=new DivInstrument;
  try {
    SafeReader reader(data,len);
    if (ins->readInsData(reader,DIV_ENGINE_VERSION,&g_engine.song)!=DIV_DATA_SUCCESS) {
      delete ins;
      snprintf(g_errorBuf,sizeof(g_errorBuf),"invalid INS2 instrument data");
      return -1;
    }
  } catch (EndOfFileException& e) {
    delete ins;
    snprintf(g_errorBuf,sizeof(g_errorBuf),"premature end of INS2 data");
    return -1;
  }
  delete g_engine.song.ins[idx];
  g_engine.song.ins[idx]=ins;
  return 0;
}

// ============================================================
// Sample data access
// ============================================================

/**
 * Get sample info.
 * Returns sample info packed as: [centerRate, loopStart, loopEnd, depth, loop, samples]
 */
int fur_get_sample_info(int idx, int field) {
  if (idx < 0 || idx >= (int)g_engine.song.sample.size()) return 0;
  DivSample* s = g_engine.song.sample[idx];
  if (!s) return 0;
  switch (field) {
    case 0: return s->centerRate;
    case 1: return s->loopStart;
    case 2: return s->loopEnd;
    case 3: return (int)s->depth;
    case 4: return s->loop ? 1 : 0;
    case 5: return (int)s->samples;
    case 6: return (int)s->getCurBufLen();
    case 7: return (int)s->loopMode;  // loop direction: DIV_SAMPLE_LOOP_FORWARD / BACKWARD / PINGPONG
    default: return 0;
  }
}

/** Sample name (SMP2 name), so a re-export keeps it. */
const char* fur_get_sample_name(int idx) {
  if (idx < 0 || idx >= (int)g_engine.song.sample.size()) return "";
  DivSample* s = g_engine.song.sample[idx];
  return s ? s->name.c_str() : "";
}

/**
 * Get sample data pointer and length.
 * Returns pointer to the sample's current depth buffer.
 * Sets *outLen to byte length.
 */
const void* fur_get_sample_data(int idx, size_t* outLen) {
  if (idx < 0 || idx >= (int)g_engine.song.sample.size()) { *outLen = 0; return NULL; }
  DivSample* s = g_engine.song.sample[idx];
  if (!s) { *outLen = 0; return NULL; }
  *outLen = s->getCurBufLen();
  return s->getCurBuf();
}

/**
 * Replace sample idx with 16-bit PCM (frames values at dataPtr), so fur_save writes the edited sample.
 * loopStart/loopEnd < 0 = no loop. Returns 0 on success, -1 on a bad index or length.
 */
int fur_set_sample(int idx, const int16_t* data, int frames, int centerRate, int loopStart, int loopEnd) {
  if (idx < 0 || idx >= (int)g_engine.song.sample.size() || frames < 0 || !data) return -1;
  DivSample* s = g_engine.song.sample[idx];
  if (!s) return -1;
  s->depth = DIV_SAMPLE_DEPTH_16BIT;
  if (!s->init(frames)) return -1;
  memcpy(s->data16, data, (size_t)frames * 2);
  s->centerRate = centerRate;
  s->loop = loopStart >= 0 && loopEnd > loopStart;
  s->loopStart = s->loop ? loopStart : -1;
  s->loopEnd = s->loop ? loopEnd : -1;
  return 0;
}

// ============================================================
// Wavetable data access
// ============================================================

int fur_get_wave_info(int idx, int field) {
  if (idx < 0 || idx >= (int)g_engine.song.wave.size()) return 0;
  DivWavetable* w = g_engine.song.wave[idx];
  if (!w) return 0;
  switch (field) {
    case 0: return w->len;
    case 1: return w->min;
    case 2: return w->max;
    default: return 0;
  }
}

/**
 * Get wavetable data at position.
 */
int fur_get_wave_data(int idx, int pos) {
  if (idx < 0 || idx >= (int)g_engine.song.wave.size()) return 0;
  DivWavetable* w = g_engine.song.wave[idx];
  if (!w || pos < 0 || pos >= w->len) return 0;
  return w->data[pos];
}


/**
 * Song wavetable list edits, so the .fur save writes the editor's list. idx == size appends.
 * Returns 0 on success, -1 on a bad index or length.
 */
int fur_set_wave(int idx, const int32_t* values, int len, int max) {
  if (idx < 0 || idx > (int)g_engine.song.wave.size() || len < 1 || len > 256 || !values) return -1;
  if (idx == (int)g_engine.song.wave.size()) g_engine.song.wave.push_back(new DivWavetable);
  DivWavetable* w = g_engine.song.wave[idx];
  if (!w) return -1;
  w->len = len;
  w->max = max;
  for (int i = 0; i < len; i++) w->data[i] = values[i];
  g_engine.song.waveLen = (int)g_engine.song.wave.size();
  return 0;
}

/** Drop wavetables from the end of the list down to count entries. */
int fur_truncate_waves(int count) {
  if (count < 0 || count > (int)g_engine.song.wave.size()) return -1;
  while ((int)g_engine.song.wave.size() > count) {
    delete g_engine.song.wave.back();
    g_engine.song.wave.pop_back();
  }
  g_engine.song.waveLen = (int)g_engine.song.wave.size();
  return 0;
}

/**
 * Rewrite every wavetable reference: wave macros, wavetable synth waves, N163 wave and the 10xx set-wave
 * effect in all subsongs. map[old] is the new index; references at or past n stay.
 */
void fur_remap_waves(const int32_t* map, int n) {
  auto re = [&](int v) { return (v >= 0 && v < n) ? map[v] : v; };
  for (DivInstrument* ins : g_engine.song.ins) {
    if (!ins) continue;
    for (int i = 0; i < ins->std.waveMacro.len && i < 256; i++) ins->std.waveMacro.val[i] = re(ins->std.waveMacro.val[i]);
    ins->ws.wave1 = re(ins->ws.wave1);
    ins->ws.wave2 = re(ins->ws.wave2);
    ins->n163.wave = re(ins->n163.wave);
  }
  for (DivSubSong* sub : g_engine.song.subsong) {
    for (int ch = 0; ch < DIV_MAX_CHANS; ch++) {
      for (int pi = 0; pi < DIV_MAX_PATTERNS; pi++) {
        DivPattern* p = sub->pat[ch].data[pi];
        if (!p) continue;
        for (int row = 0; row < sub->patLen && row < DIV_MAX_ROWS; row++) {
          for (int e = 0; e < DIV_MAX_EFFECTS; e++) {
            if (p->newData[row][DIV_PAT_FX(e)] == 0x10 && p->newData[row][DIV_PAT_FXVAL(e)] >= 0) {
              p->newData[row][DIV_PAT_FXVAL(e)] = (short)re(p->newData[row][DIV_PAT_FXVAL(e)]);
            }
          }
        }
      }
    }
  }
}

// ============================================================
// Instrument files (.tfi .vgi .opni .y12 .opli .sbi .wopl .bnk .wopn .s3i .eif .ff .gyb .opm .fti .bti .dmp .fui)
// Furnace's own DivEngine::instrumentFromFile reads them; results are handed back as .fui bytes.
// ============================================================
static std::vector<DivInstrument*> g_insFile;

// The wavetable list fur_ins_to_fui embeds (Furnace's LW feature + WAVE blocks); the instrument's wave macro indexes it.
static DivSong g_fuiWaves;

static void clearFuiWaves() {
  for (DivWavetable* w: g_fuiWaves.wave) delete w;
  g_fuiWaves.wave.clear();
  g_fuiWaves.waveLen=0;
}

static void clearInsFile() {
  for (DivInstrument* i: g_insFile) delete i;
  g_insFile.clear();
  clearFuiWaves();
}

// Appends one wave (len 1..256) to the list the next .fui embeds. Call after fur_ins_from_ins2, in list order.
int fur_ins_add_wave(const int32_t* values, int len, int max) {
  if (len<1 || len>256) return -1;
  DivWavetable* w=new DivWavetable;
  w->len=len;
  w->max=max;
  for (int i=0; i<len; i++) w->data[i]=values[i];
  g_fuiWaves.wave.push_back(w);
  g_fuiWaves.waveLen=(int)g_fuiWaves.wave.size();
  return g_fuiWaves.waveLen;
}

// Returns the number of instruments read (a .bnk/.wopl holds many), or -1 on error.
int fur_ins_load_file(const uint8_t* data, size_t len, const char* fileName) {
  ensureInit();
  clearInsFile();
  const char* base=strrchr(fileName,'/');
  base=base?base+1:fileName;
  std::string path=std::string("/")+base;  // MEMFS root; the extension picks the format
  FILE* f=fopen(path.c_str(),"wb");
  if (!f) return -1;
  fwrite(data,1,len,f);
  fclose(f);
  g_insFile=g_engine.instrumentFromFile(path.c_str(),false,true);
  remove(path.c_str());
  if (g_insFile.empty()) {
    snprintf(g_errorBuf,sizeof(g_errorBuf),"%s",g_engine.getError().c_str());
    return -1;
  }
  return (int)g_insFile.size();
}

// Reads the INS2 block the editor writes from its own instrument state (encodeInstrumentAsINS2) with Furnace's
// DivInstrument::readInsData, into slot 0, so fur_ins_to_fui / fur_ins_to_dmp save the CURRENT edited instrument.
int fur_ins_from_ins2(const uint8_t* data, size_t len) {
  ensureInit();
  clearInsFile();
  DivInstrument* ins=new DivInstrument;
  try {
    SafeReader reader(data,len);
    // The editor's store holds current units (songs load through this engine), so no conversion from an older version.
    if (ins->readInsData(reader,DIV_ENGINE_VERSION,NULL)!=DIV_DATA_SUCCESS) {
      delete ins;
      snprintf(g_errorBuf,sizeof(g_errorBuf),"invalid INS2 instrument data");
      return -1;
    }
  } catch (EndOfFileException& e) {
    delete ins;
    snprintf(g_errorBuf,sizeof(g_errorBuf),"premature end of INS2 data");
    return -1;
  }
  g_insFile.push_back(ins);
  return 1;
}

const char* fur_ins_get_name(int i) {
  if (i<0 || i>=(int)g_insFile.size()) return "";
  return g_insFile[i]->name.c_str();
}

int fur_ins_get_type(int i) {
  if (i<0 || i>=(int)g_insFile.size()) return -1;
  return (int)g_insFile[i]->type;
}

// .fui bytes of instrument i; NULL buf returns the size.
int fur_ins_to_fui(int i, uint8_t* buf, size_t bufLen) {
  if (i<0 || i>=(int)g_insFile.size()) return -1;
  SafeWriter w;
  w.init();
  g_insFile[i]->putInsData2(&w,true,g_fuiWaves.wave.empty()?NULL:&g_fuiWaves,true);
  size_t sz=w.size();
  if (!buf) { w.finish(); return (int)sz; }
  if (bufLen<sz) { w.finish(); return -1; }
  memcpy(buf,w.getFinalBuf(),sz);
  w.finish();
  return (int)sz;
}

// .dmp bytes of instrument i via DivInstrument::saveDMP; NULL buf returns the size.
int fur_ins_to_dmp(int i, uint8_t* buf, size_t bufLen) {
  if (i<0 || i>=(int)g_insFile.size()) return -1;
  const char* path="/__ins_out.dmp";
  if (!g_insFile[i]->saveDMP(path)) return -1;
  FILE* f=fopen(path,"rb");
  if (!f) return -1;
  fseek(f,0,SEEK_END);
  long sz=ftell(f);
  fseek(f,0,SEEK_SET);
  int ret=(int)sz;
  if (buf) {
    if ((long)bufLen<sz || fread(buf,1,sz,f)!=(size_t)sz) ret=-1;
  }
  fclose(f);
  remove(path);
  return ret;
}

// ============================================================
// Wavetable files (.fuw .dmw, raw binary): Furnace's own DivEngine::waveFromFile / DivWavetable::save / saveDMP-style writers.
// ============================================================
static DivWavetable* g_waveFile=NULL;

// Returns the wavetable length, or -1 on error. The extension-less content decides the format (Furnace sniffs magic / .dmw layout / raw).
int fur_wave_load(const uint8_t* data, size_t len, const char* fileName) {
  ensureInit();
  delete g_waveFile;
  g_waveFile=NULL;
  const char* base=strrchr(fileName,'/');
  base=base?base+1:fileName;
  std::string path=std::string("/")+base;
  FILE* f=fopen(path.c_str(),"wb");
  if (!f) return -1;
  fwrite(data,1,len,f);
  fclose(f);
  g_waveFile=g_engine.waveFromFile(path.c_str(),true);
  remove(path.c_str());
  if (!g_waveFile) {
    snprintf(g_errorBuf,sizeof(g_errorBuf),"%s",g_engine.getError().c_str());
    return -1;
  }
  return g_waveFile->len;
}

// Sets the slot from the editor's values (len 1..256) so the writers below save the CURRENT edited wavetable.
int fur_wave_set(const int32_t* values, int len, int max) {
  ensureInit();
  if (len<1 || len>256) return -1;
  delete g_waveFile;
  g_waveFile=new DivWavetable;
  g_waveFile->len=len;
  g_waveFile->max=max;
  for (int i=0; i<len; i++) g_waveFile->data[i]=values[i];
  return len;
}

int fur_wave_get_max() { return g_waveFile?g_waveFile->max:-1; }
int fur_wave_get_value(int pos) { return (g_waveFile && pos>=0 && pos<g_waveFile->len)?g_waveFile->data[pos]:0; }

// fmt 0 = .fuw, 1 = .dmw; NULL buf returns the size.
int fur_wave_to_file(int fmt, uint8_t* buf, size_t bufLen) {
  if (!g_waveFile) return -1;
  const char* path="/__wave_out.bin";
  if (!(fmt==0?g_waveFile->save(path):g_waveFile->saveDMW(path))) return -1;
  FILE* f=fopen(path,"rb");
  if (!f) return -1;
  fseek(f,0,SEEK_END);
  long sz=ftell(f);
  fseek(f,0,SEEK_SET);
  int ret=(int)sz;
  if (buf) {
    if ((long)bufLen<sz || fread(buf,1,sz,f)!=(size_t)sz) ret=-1;
  }
  fclose(f);
  remove(path);
  return ret;
}

/**
 * Save the current song as Furnace's text export (DivEngine::saveText).
 * Returns pointer to buffer (caller must free with fur_free_buffer). NULL on error.
 */
uint8_t* fur_save_text(size_t* outLen, int separatePatterns) {
  ensureInit();
  *outLen = 0;
  SafeWriter* w = g_engine.saveText(separatePatterns != 0);
  if (!w) {
    snprintf(g_errorBuf, sizeof(g_errorBuf), "saveText failed");
    return NULL;
  }
  size_t sz = w->size();
  uint8_t* result = (uint8_t*)malloc(sz ? sz : 1);
  if (!result) {
    delete w;
    return NULL;
  }
  memcpy(result, w->getFinalBuf(), sz);
  *outLen = sz;
  delete w;
  return result;
}

} // extern "C"
