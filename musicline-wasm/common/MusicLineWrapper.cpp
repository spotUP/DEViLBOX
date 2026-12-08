// MusicLineWrapper.cpp
// C-linkage shim wrapping MlineBackend + MLModule for Emscripten export.
//
// Song API:   ml_init / ml_load / ml_render / ml_stop / ml_is_finished
//             ml_get_subsong_count / ml_set_subsong
//             ml_get_title / ml_get_author
//             ml_detect_duration
//             ml_get_position / ml_get_row / ml_get_speed
//
// Preview API: ml_preview_load / ml_preview_note_on / ml_preview_note_off
//              ml_preview_render / ml_preview_stop
//
// Utility:    ml_get_sample_rate

#include "mline_backend.h"
#include "../module.h"
#include "../structs.h"

#include <cstdint>
#include <cstddef>
#include <cstring>
#include <cstdlib>
#include <cstdio>

// ---------------------------------------------------------------------------
// Song instance
// ---------------------------------------------------------------------------
static MlineBackend* s_song    = nullptr;
static int           s_sampleRate = 28150; // INTERNAL_RATE; JS-side must resample

// ---------------------------------------------------------------------------
// Preview instance (separate backend so song playback is unaffected)
// ---------------------------------------------------------------------------
static MlineBackend* s_preview = nullptr;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
static const char* safe_str(const char* s) {
    return (s && s[0]) ? s : "";
}

extern "C" {

// ============================================================================
// Utility API
// ============================================================================

/**
 * ml_get_sample_rate() → 28150 (INTERNAL_RATE).
 * MlineBackend always outputs at this fixed rate; the JS worklet must resample
 * to the Web Audio context rate. Exported so the worklet can query it instead
 * of hardcoding the value.
 */
int ml_get_sample_rate() {
    return 28150; // INTERNAL_RATE — MlineBackend always outputs at this rate
}

// ============================================================================
// Song API
// ============================================================================

/**
 * ml_init(sampleRate)
 * Creates (or recreates) the song backend.
 * Note: MlineBackend always runs at INTERNAL_RATE (28150 Hz).
 * The JS layer is responsible for resampling if a different rate is wanted.
 * We keep sampleRate so we can expose it via ml_get_speed if needed.
 */
void ml_init(int sampleRate) {
    s_sampleRate = sampleRate;
    delete s_song;
    s_song = new MlineBackend();
}

/**
 * ml_load(data, len) → 1 on success, 0 on failure.
 * data must be a pointer inside WASM heap (allocated with malloc).
 */
int ml_load(uint8_t* data, int len) {
    if (!s_song || !data || len <= 0) return 0;
    return s_song->load(data, static_cast<size_t>(len)) ? 1 : 0;
}

/**
 * ml_render(buffer, frames) → frames written, 0 on song end, -1 on error.
 * buffer: float* pointing to F32 stereo interleaved output (frames*2 floats).
 * Native rate is 28150 Hz; the JS worklet must resample.
 */
int ml_render(float* buffer, int frames) {
    if (!s_song) {
        if (buffer) memset(buffer, 0, frames * 2 * sizeof(float));
        return -1;
    }
    return s_song->render(buffer, frames);
}

/**
 * ml_stop() — frees the current module; ml_load() must be called again to play.
 */
void ml_stop() {
    if (s_song) s_song->stop();
}

/**
 * ml_is_finished() → 1 if the song has ended or looped back to start.
 */
int ml_is_finished() {
    if (!s_song) return 1;
    return s_song->is_finished() ? 1 : 0;
}

// ----------------------------------------------------------------------------
// Subsong control
// ----------------------------------------------------------------------------

int ml_get_subsong_count() {
    if (!s_song) return 0;
    return s_song->get_subsong_count();
}

void ml_set_subsong(int subsong) {
    if (s_song) s_song->set_subsong(subsong);
}

// ----------------------------------------------------------------------------
// Metadata
// ----------------------------------------------------------------------------

/**
 * ml_get_title() → null-terminated C string (valid until next ml_load call).
 */
const char* ml_get_title() {
    if (!s_song) return "";
    return safe_str(s_song->get_info_title());
}

/**
 * ml_get_author() → null-terminated C string.
 */
const char* ml_get_author() {
    if (!s_song) return "";
    return safe_str(s_song->get_info_author());
}

// ----------------------------------------------------------------------------
// Duration detection
// ----------------------------------------------------------------------------

/**
 * ml_detect_duration() → song length in seconds (double), or 0.0 on error.
 * This runs a dry-run (no audio generation) forward scan to find loop/end.
 * Caps at 600 seconds.
 */
double ml_detect_duration() {
    if (!s_song) return 0.0;
    return s_song->detect_duration(600);
}

// ----------------------------------------------------------------------------
// Position / speed queries
// ----------------------------------------------------------------------------

/**
 * ml_set_pattern_loop(start, end) — Play Pattern: every channel's tune position loops start..end (inclusive);
 * start < 0 clears it. Applies to the loaded module only: the worklet re-sends it after every load / subsong change.
 */
void ml_set_pattern_loop(int start, int end) {
    if (!s_song) return;
    MLModule* mod = s_song->get_module();
    if (!mod) return;
    const bool on = start >= 0 && end >= start;
    mod->m_PatLoopStart = on ? start : -1;
    mod->m_PatLoopEnd = on ? end : -1;
}

/**
 * ml_get_position() → current tune-list position (0-based).
 * This is the row index within the tune's channel list (m_TunePos on ch 0).
 */
int ml_get_position() {
    if (!s_song) return 0;
    MLModule* mod = s_song->get_module();
    if (!mod) return 0;
    // Return the tune-position of the first active channel (channel 0 in ChannelBuf).
    // m_TunePos is a u8 (0-255) on the Channel object, not on MLModule directly.
    if (mod->m_ChannelBuf[0]) {
        return mod->m_ChannelBuf[0]->m_TunePos;
    }
    return 0;
}

/**
 * ml_get_row() → current pattern row (0-based) for channel 0.
 * This is m_PartPos on the first channel.
 */
int ml_get_row() {
    if (!s_song) return 0;
    MLModule* mod = s_song->get_module();
    if (!mod) return 0;
    if (mod->m_ChannelBuf[0]) {
        return mod->m_ChannelBuf[0]->m_PartPos;
    }
    return 0;
}

/**
 * ml_get_channel_row(ch) → current pattern row for a specific channel.
 */
int ml_get_channel_row(int ch) {
    if (!s_song) return 0;
    MLModule* mod = s_song->get_module();
    if (!mod) return 0;
    int numCh = mod->m_TuneList[0] ? mod->m_TuneList[0]->Channels : 0;
    if (ch < 0 || ch >= numCh || !mod->m_ChannelBuf[ch]) return 0;
    return mod->m_ChannelBuf[ch]->m_PartPos;
}

/**
 * ml_get_channel_position(ch) → current tune-list position for a specific channel.
 */
int ml_get_channel_position(int ch) {
    if (!s_song) return 0;
    MLModule* mod = s_song->get_module();
    if (!mod) return 0;
    int numCh = mod->m_TuneList[0] ? mod->m_TuneList[0]->Channels : 0;
    if (ch < 0 || ch >= numCh || !mod->m_ChannelBuf[ch]) return 0;
    return mod->m_ChannelBuf[ch]->m_TunePos;
}

/**
 * ml_get_speed() → current tick size in samples (integer).
 * This is m_nCurrentTickSize on MLModule (562 or 563 at INTERNAL_RATE).
 */
int ml_get_speed() {
    if (!s_song) return 0;
    MLModule* mod = s_song->get_module();
    if (!mod) return 0;
    return static_cast<int>(mod->m_nCurrentTickSize);
}

// ============================================================================
// Preview API
// ============================================================================
// The preview backend loads the same .ml file as the song backend but is
// used only for single-note audition (instrument preview in the editor).
// It runs independently so song playback is unaffected.

/**
 * ml_preview_load(data, len) → 1 on success, 0 on failure.
 * Loads a module into the preview backend without affecting song playback.
 * After a successful load, renders a brief silent warmup to initialize
 * channel state so that ml_preview_note_on can safely call CheckInst()
 * without hitting uninitialized mixer state (null CMLineSfx pointers,
 * divide-by-zero in period calculation, etc.).
 */
int ml_preview_load(uint8_t* data, int len) {
    if (!data || len <= 0) return 0;
    delete s_preview;
    s_preview = new MlineBackend();
    bool ok = s_preview->load(data, static_cast<size_t>(len));
    if (ok) {
        // The preview backend auditions keyed notes only: the loaded tune must not play
        // under them (it masked instrument edits, ledger PICKER-SYNTHS).
        s_preview->get_module()->m_bSequencerOff = true;
        // Warm up: render a few frames to initialize channel state.
        // This ensures ml_preview_note_on can safely call CheckInst().
        float warmup[128];
        s_preview->render(warmup, 64);
        // Don't stop here — the module naturally starts; we'll reset via note-on.
    }
    return ok ? 1 : 0;
}

/**
 * ml_preview_note_on(instIdx, midiNote, velocity)
 * Triggers a single note on the preview backend.
 *
 * MusicLine notes are 1-based (1=C-1 through 60=B-5 approximately).
 * MIDI note 60 = C4. We map: mlNote = midiNote - 24 (C2 on MIDI → note 1 in ML).
 * Clamp to [1, 60].
 *
 * Implementation: Sets m_PartNote and m_PartInst on channel 0's instrument slot,
 * then calls CheckInst() to trigger PlayInst(). This mirrors what PlayVoice does
 * in channel.cpp when it encounters a new note in the pattern data.
 */
void ml_preview_note_on(int instIdx, int midiNote, int /*velocity*/) {
    if (!s_preview) return;
    MLModule* mod = s_preview->get_module();
    if (!mod) return;

    // Bounds check instrument index (1-based in ML, indices into m_InstList).
    // instIdx from JS is 0-based; ML instruments are 1-based.
    int mlInst = instIdx + 1;
    if (mlInst < 1 || mlInst >= MAX_INSTURUMENTS) return;
    if (!mod->m_InstList[mlInst]) return;

    // Convert MIDI note to MusicLine note (empirically, MIDI 60=C4 → ML ~37).
    // ML note encoding: note 1 = C-1, stepping by semitone.
    // MIDI 36 (C2) → ML 1; offset = -35.
    int mlNote = midiNote - 35;
    if (mlNote < 1)  mlNote = 1;
    if (mlNote > 60) mlNote = 60;

    // Use channel 0.
    Channel* chan = mod->m_ChannelBuf[0];
    if (!chan) return;

    CPlayInst* pi = chan->GetPlayingInstrument(); // m_Instrument[m_InstNum]
    if (!pi) return;

    // Set the note and instrument so CheckInst → PlayInst can pick them up.
    pi->m_PartNote = static_cast<u8>(mlNote);
    pi->m_PartInst = static_cast<u8>(mlInst);

    // Call CheckInst to resolve instrument pointer and trigger PlayInst.
    pi->CheckInst(mod);
}

/**
 * ml_preview_note_off(instIdx)
 * Stops a note that was triggered via ml_preview_note_on.
 * Sets volume to 0 on the preview channel's sfx mixer entry.
 */
void ml_preview_note_off(int /*instIdx*/) {
    if (!s_preview) return;
    MLModule* mod = s_preview->get_module();
    if (!mod) return;

    // Silence channel 0's mix entry.
    CMLineSfx* sfx = mod->GetChannel(0); // m_pMixChord[0]
    if (sfx) {
        sfx->m_fVolume  = 0.0f;
        sfx->m_fOVolume = 0.0f;
        sfx->m_nVolumeInt = 0;
        sfx->m_bMix = false;
    }
    // Also clear the work channel.
    CMLineSfx* work = mod->GetWorkChannel(0); // m_pChannel[0]
    if (work) {
        work->m_fVolume  = 0.0f;
        work->m_fOVolume = 0.0f;
        work->m_nVolumeInt = 0;
        work->m_bMix = false;
    }
}

/**
 * ml_preview_render(buffer, frames) → frames written (or -1 on error).
 * Generates audio from the preview backend into buffer (F32 stereo interleaved).
 */
int ml_preview_render(float* buffer, int frames) {
    if (!s_preview) {
        if (buffer) memset(buffer, 0, frames * 2 * sizeof(float));
        return -1;
    }
    return s_preview->render(buffer, frames);
}

/**
 * ml_preview_stop() — silences the preview backend (does not free it).
 */
void ml_preview_stop() {
    if (!s_preview) return;
    MLModule* mod = s_preview->get_module();
    if (!mod) return;
    // Silence all mix channels.
    for (int i = 0; i < MAXCHANS; i++) {
        CMLineSfx* sfx = mod->GetChannel(i);
        if (sfx) {
            sfx->m_fVolume  = 0.0f;
            sfx->m_fOVolume = 0.0f;
            sfx->m_nVolumeInt = 0;
            sfx->m_bMix = false;
        }
    }
}

// ============================================================================
// Pattern Data Access API
// ============================================================================

/**
 * ml_get_num_parts() -> number of allocated parts (patterns).
 */
int ml_get_num_parts() {
    if (!s_song) return 0;
    MLModule* mod = s_song->get_module();
    if (!mod) return 0;
    int count = 0;
    for (int i = 0; i < 1025; i++) {
        if (mod->m_PartList[i]) count++;
    }
    return count;
}

/**
 * ml_get_channel_capture_count() -> channels with per-channel samples from the
 * last ml_render() call (4-channel and 8-channel play mode alike).
 */
int ml_get_channel_capture_count() {
    if (!s_song) return 0;
    MLModule* mod = s_song->get_module();
    return mod ? mod->m_chanCaptureNum : 0;
}

/**
 * ml_get_channel_buffer(ch) -> channel ch's mono samples (-1..1 at volume 64)
 * of the last ml_render() call, one per rendered frame, or 0.
 */
const float* ml_get_channel_buffer(int ch) {
    if (!s_song) return nullptr;
    MLModule* mod = s_song->get_module();
    return mod ? mod->GetChannelOutput(ch) : nullptr;
}

/**
 * ml_get_num_channels() -> number of channels in the loaded song.
 */
int ml_get_num_channels() {
    if (!s_song) return 0;
    MLModule* mod = s_song->get_module();
    if (!mod || !mod->m_TuneList[0]) return 0;
    return mod->m_TuneList[0]->Channels;
}

/**
 * ml_get_part_note(partIdx, row) -> note (0=rest, 1-60=musical note).
 * PartSize is always 128 rows.
 */
int ml_get_part_note(int partIdx, int row) {
    if (!s_song || partIdx < 0 || partIdx >= 1025 || row < 0 || row >= PartSize) return 0;
    MLModule* mod = s_song->get_module();
    if (!mod || !mod->m_PartList[partIdx]) return 0;
    return mod->m_PartList[partIdx]->Data[row].Note;
}

/**
 * ml_get_part_inst(partIdx, row) -> instrument number (0=no change, 1-based).
 */
int ml_get_part_inst(int partIdx, int row) {
    if (!s_song || partIdx < 0 || partIdx >= 1025 || row < 0 || row >= PartSize) return 0;
    MLModule* mod = s_song->get_module();
    if (!mod || !mod->m_PartList[partIdx]) return 0;
    return mod->m_PartList[partIdx]->Data[row].Inst;
}

/**
 * ml_get_part_fx(partIdx, row, fxIdx) -> effect word (0-4, MAX_FX_CHANGES_PER_LINE=5).
 */
int ml_get_part_fx(int partIdx, int row, int fxIdx) {
    if (!s_song || partIdx < 0 || partIdx >= 1025 || row < 0 || row >= PartSize) return 0;
    if (fxIdx < 0 || fxIdx >= MAX_FX_CHANGES_PER_LINE) return 0;
    MLModule* mod = s_song->get_module();
    if (!mod || !mod->m_PartList[partIdx]) return 0;
    return mod->m_PartList[partIdx]->Data[row].Fx[fxIdx];
}

/**
 * ml_set_part_note(partIdx, row, note) -> 1 on success, 0 on error.
 */
int ml_set_part_note(int partIdx, int row, int note) {
    if (!s_song || partIdx < 0 || partIdx >= 1025 || row < 0 || row >= PartSize) return 0;
    MLModule* mod = s_song->get_module();
    if (!mod || !mod->m_PartList[partIdx]) return 0;
    mod->m_PartList[partIdx]->Data[row].Note = static_cast<u8>(note);
    return 1;
}

/**
 * ml_set_part_inst(partIdx, row, inst) -> 1 on success, 0 on error.
 */
int ml_set_part_inst(int partIdx, int row, int inst) {
    if (!s_song || partIdx < 0 || partIdx >= 1025 || row < 0 || row >= PartSize) return 0;
    MLModule* mod = s_song->get_module();
    if (!mod || !mod->m_PartList[partIdx]) return 0;
    mod->m_PartList[partIdx]->Data[row].Inst = static_cast<u8>(inst);
    return 1;
}

/**
 * ml_set_part_fx(partIdx, row, fxIdx, value) -> 1 on success, 0 on error.
 */
int ml_set_part_fx(int partIdx, int row, int fxIdx, int value) {
    if (!s_song || partIdx < 0 || partIdx >= 1025 || row < 0 || row >= PartSize) return 0;
    if (fxIdx < 0 || fxIdx >= MAX_FX_CHANGES_PER_LINE) return 0;
    MLModule* mod = s_song->get_module();
    if (!mod || !mod->m_PartList[partIdx]) return 0;
    mod->m_PartList[partIdx]->Data[row].Fx[fxIdx] = static_cast<u16>(value);
    return 1;
}

/**
 * ml_get_tune_entry(tuneIdx, channel, position) -> raw ChnlLine.Fx u16 value.
 * The tune table maps positions to parts (pattern indices + transpose).
 */
int ml_get_tune_entry(int tuneIdx, int channel, int position) {
    if (!s_song || tuneIdx < 0 || tuneIdx >= MAX_TUNES) return 0;
    if (channel < 0 || channel >= MAXCHANS || position < 0 || position >= 256) return 0;
    MLModule* mod = s_song->get_module();
    if (!mod || !mod->m_TuneList[tuneIdx]) return 0;
    Chnl* chnl = mod->m_TuneList[tuneIdx]->ChPtrs[channel];
    if (!chnl) return 0;
    return chnl->Data[position].Fx;
}

/**
 * ml_get_tune_length(tuneIdx) -> effective length of tune (first END command or 256).
 */
int ml_get_tune_length(int tuneIdx) {
    if (!s_song || tuneIdx < 0 || tuneIdx >= MAX_TUNES) return 0;
    MLModule* mod = s_song->get_module();
    if (!mod || !mod->m_TuneList[tuneIdx]) return 0;
    Tune* tune = mod->m_TuneList[tuneIdx];
    // Scan channel 0 for end command or empty
    Chnl* chnl = tune->ChPtrs[0];
    if (!chnl) return 0;
    for (int i = 0; i < 256; i++) {
        u16 fx = chnl->Data[i].Fx;
        // Check if this is an END command (iscom=1, command bits indicate end)
        if (fx == 0) return i;
    }
    return 256;
}

/**
 * ml_get_num_instruments() -> number of allocated instruments.
 */
int ml_get_num_instruments() {
    if (!s_song) return 0;
    MLModule* mod = s_song->get_module();
    if (!mod) return 0;
    int count = 0;
    for (int i = 1; i < MAX_INSTURUMENTS; i++) {
        if (mod->m_InstList[i]) count++;
    }
    return count;
}

// ---------------------------------------------------------------------------
// Instrument parameter access (for the editor UI)
// ---------------------------------------------------------------------------

static Inst* get_inst_ptr(int instIdx, bool preview) {
    MlineBackend* be = preview ? s_preview : s_song;
    if (!be) return nullptr;
    MLModule* mod = be->get_module();
    if (!mod) return nullptr;
    int mlIdx = instIdx + 1;
    if (mlIdx < 1 || mlIdx >= MAX_INSTURUMENTS) return nullptr;
    return mod->m_InstList[mlIdx];
}

int ml_get_inst_sizeof() { return (int)sizeof(Inst); }

int ml_read_inst_u8(int instIdx, int offset) {
    Inst* inst = get_inst_ptr(instIdx, true);
    if (!inst || offset < 0 || offset >= (int)sizeof(Inst)) return -1;
    return ((uint8_t*)inst)[offset];
}

int ml_read_inst_u16(int instIdx, int offset) {
    Inst* inst = get_inst_ptr(instIdx, true);
    if (!inst || offset < 0 || offset + 1 >= (int)sizeof(Inst)) return -1;
    uint8_t* p = ((uint8_t*)inst) + offset;
    return p[0] | (p[1] << 8);
}

int ml_read_inst_s16(int instIdx, int offset) {
    Inst* inst = get_inst_ptr(instIdx, true);
    if (!inst || offset < 0 || offset + 1 >= (int)sizeof(Inst)) return -1;
    uint8_t* p = ((uint8_t*)inst) + offset;
    int16_t val = (int16_t)(p[0] | (p[1] << 8));
    return (int)val;
}

void ml_write_inst_u8(int instIdx, int offset, int value) {
    Inst* inst = get_inst_ptr(instIdx, true);
    if (!inst || offset < 0 || offset >= (int)sizeof(Inst)) return;
    ((uint8_t*)inst)[offset] = (uint8_t)(value & 0xFF);
}

void ml_write_inst_u16(int instIdx, int offset, int value) {
    Inst* inst = get_inst_ptr(instIdx, true);
    if (!inst || offset < 0 || offset + 1 >= (int)sizeof(Inst)) return;
    uint8_t* p = ((uint8_t*)inst) + offset;
    p[0] = (uint8_t)(value & 0xFF);
    p[1] = (uint8_t)((value >> 8) & 0xFF);
}

void ml_write_inst_s16(int instIdx, int offset, int value) {
    ml_write_inst_u16(instIdx, offset, value);
}

const char* ml_get_inst_title(int instIdx) {
    Inst* inst = get_inst_ptr(instIdx, true);
    if (!inst) return "";
    return (const char*)inst->Title;
}

const char* ml_get_inst_name(int instIdx) {
    Inst* inst = get_inst_ptr(instIdx, true);
    if (!inst) return "";
    return (const char*)inst->Smpl.Title;
}

int ml_dump_inst_offsets(int* buffer) {
    int i = 0;
    #define OFF(field) buffer[i++] = (int)offsetof(Inst, field)
    #define SZ(field) buffer[i++] = (int)sizeof(((Inst*)0)->field)
    OFF(Smpl.Type); SZ(Smpl.Type);
    OFF(Smpl.FineTune); SZ(Smpl.FineTune);
    OFF(Smpl.SemiTone); SZ(Smpl.SemiTone);
    OFF(Volume); SZ(Volume);
    OFF(Transpose); SZ(Transpose);
    OFF(SlideSpeed); SZ(SlideSpeed);
    OFF(Effects); SZ(Effects);
    OFF(Env); SZ(Env);
    OFF(Vib); SZ(Vib);
    OFF(Tre); SZ(Tre);
    OFF(Arp); SZ(Arp);
    OFF(Tra); SZ(Tra);
    OFF(Pha); SZ(Pha);
    OFF(Mix); SZ(Mix);
    OFF(Res); SZ(Res);
    OFF(Fil); SZ(Fil);
    OFF(Loo); SZ(Loo);
    OFF(SmplStart); SZ(SmplStart);
    OFF(SmplEnd); SZ(SmplEnd);
    OFF(SmplRepStart); SZ(SmplRepStart);
    OFF(SmplRepLen); SZ(SmplRepLen);
    OFF(Title); SZ(Title);
    #undef OFF
    #undef SZ
    return i;
}

int ml_get_effect_flag(int instIdx, int fxIndex) {
    Inst* inst = get_inst_ptr(instIdx, true);
    if (!inst || fxIndex < 0 || fxIndex >= 32) return 0;
    return inst->Effects[fxIndex] ? 1 : 0;
}

void ml_set_effect_flag(int instIdx, int fxIndex, int value) {
    Inst* inst = get_inst_ptr(instIdx, true);
    if (!inst || fxIndex < 0 || fxIndex >= 32) return;
    inst->Effects[fxIndex] = (value != 0);
}

// ============================================================================
// Arpeggio Table Access API
// ============================================================================

/**
 * ml_get_num_arps() -> number of allocated arpeggio tables.
 * m_ArpgList has 256 slots; count non-null entries.
 */
/**
 * ml_get_inst_arp_table(instIdx) -> arp table index (iArp.Table) for the instrument.
 * Returns -1 if instrument not found.
 */
int ml_get_inst_arp_table(int instIdx) {
    Inst* inst = get_inst_ptr(instIdx, false);
    if (!inst) return -1;
    return inst->Arp.Table;
}

/**
 * ml_get_inst_arp_speed(instIdx) -> arp speed (iArp.Speed) for the instrument.
 */
int ml_get_inst_arp_speed(int instIdx) {
    Inst* inst = get_inst_ptr(instIdx, false);
    if (!inst) return 0;
    return inst->Arp.Speed;
}

/**
 * ml_get_inst_arp_groove(instIdx) -> arp groove (iArp.Groove) for the instrument.
 */
int ml_get_inst_arp_groove(int instIdx) {
    Inst* inst = get_inst_ptr(instIdx, false);
    if (!inst) return 0;
    return inst->Arp.Groove;
}

int ml_get_num_arps() {
    if (!s_song) return 0;
    MLModule* mod = s_song->get_module();
    if (!mod) return 0;
    int count = 0;
    for (int i = 0; i < 256; i++) {
        if (mod->m_ArpgList[i]) count++;
    }
    return count;
}

/**
 * ml_get_arp_length(arpIdx) -> length of arpeggio table (always 128 rows if allocated, 0 if not).
 */
int ml_get_arp_length(int arpIdx) {
    if (!s_song || arpIdx < 0 || arpIdx >= 256) return 0;
    MLModule* mod = s_song->get_module();
    if (!mod || !mod->m_ArpgList[arpIdx]) return 0;
    return 128;
}

/**
 * ml_get_arp_entry(arpIdx, row, fieldIdx) -> read a field from an arpeggio entry.
 * Fields: 0=Note, 1=Smpl (wavesample), 2=Fx[0] lo byte (fx1 cmd), 3=Fx[0] hi byte (fx1 param),
 *         4=Fx[1] lo byte (fx2 cmd), 5=Fx[1] hi byte (fx2 param).
 *
 * ArpgLine layout: u8 Note, u8 Smpl, u16 Fx[2]
 * Each Fx word: low byte = command, high byte = parameter.
 */
int ml_get_arp_entry(int arpIdx, int row, int fieldIdx) {
    if (!s_song || arpIdx < 0 || arpIdx >= 256 || row < 0 || row >= 128) return 0;
    if (fieldIdx < 0 || fieldIdx > 5) return 0;
    MLModule* mod = s_song->get_module();
    if (!mod || !mod->m_ArpgList[arpIdx]) return 0;
    ArpgLine* line = &mod->m_ArpgList[arpIdx]->Data[row];
    switch (fieldIdx) {
        case 0: return line->Note;
        case 1: return line->Smpl;
        case 2: return line->Fx[0] & 0xFF;        // fx1 command (low byte)
        case 3: return (line->Fx[0] >> 8) & 0xFF;  // fx1 parameter (high byte)
        case 4: return line->Fx[1] & 0xFF;        // fx2 command (low byte)
        case 5: return (line->Fx[1] >> 8) & 0xFF;  // fx2 parameter (high byte)
        default: return 0;
    }
}

/**
 * ml_set_arp_entry(arpIdx, row, fieldIdx, value) -> write a field of an arpeggio entry.
 * Returns 1 on success, 0 on error.
 */
int ml_set_arp_entry(int arpIdx, int row, int fieldIdx, int value) {
    if (!s_song || arpIdx < 0 || arpIdx >= 256 || row < 0 || row >= 128) return 0;
    if (fieldIdx < 0 || fieldIdx > 5) return 0;
    MLModule* mod = s_song->get_module();
    if (!mod || !mod->m_ArpgList[arpIdx]) return 0;
    ArpgLine* line = &mod->m_ArpgList[arpIdx]->Data[row];
    switch (fieldIdx) {
        case 0: line->Note = static_cast<u8>(value); break;
        case 1: line->Smpl = static_cast<u8>(value); break;
        case 2: line->Fx[0] = (line->Fx[0] & 0xFF00) | (static_cast<u16>(value) & 0xFF); break;
        case 3: line->Fx[0] = (line->Fx[0] & 0x00FF) | ((static_cast<u16>(value) & 0xFF) << 8); break;
        case 4: line->Fx[1] = (line->Fx[1] & 0xFF00) | (static_cast<u16>(value) & 0xFF); break;
        case 5: line->Fx[1] = (line->Fx[1] & 0x00FF) | ((static_cast<u16>(value) & 0xFF) << 8); break;
        default: return 0;
    }
    return 1;
}

// ============================================================================
// Channel Mute API
// ============================================================================

/**
 * ml_set_channel_on(ch, on) — mute/unmute a single channel.
 * ch: 0-based channel index (0-7).
 * on: 1 = unmuted (channel active), 0 = muted (channel silenced).
 *
 * Maps to MLModule::m_ChannelsOn bitfield: bit N = channel N active.
 * This is read by PlayTune on each tick to set m_ChannelOff per channel.
 */
void ml_set_channel_on(int ch, int on) {
    if (!s_song || ch < 0 || ch >= 8) return;
    MLModule* mod = s_song->get_module();
    if (!mod) return;
    if (on) {
        mod->m_ChannelsOn |= (1 << ch);
    } else {
        mod->m_ChannelsOn &= ~(1 << ch);
    }
    // m_ChannelsOn is only copied into the channel's m_ChannelOff when a tune
    // is initialised, so a live mute must set the channel flag itself.
    if (ch < mod->m_ChanNum && mod->m_ChannelBuf[ch]) {
        mod->m_ChannelBuf[ch]->m_ChannelOff = on ? 0 : 1;
    }
}

/**
 * ml_get_channels_on() — return the current m_ChannelsOn bitmask (8 bits).
 */
int ml_get_channels_on() {
    if (!s_song) return 0xFF;
    MLModule* mod = s_song->get_module();
    if (!mod) return 0xFF;
    return mod->m_ChannelsOn;
}

} // extern "C"
