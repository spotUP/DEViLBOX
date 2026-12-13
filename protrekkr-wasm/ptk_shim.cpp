// SPDX-License-Identifier: GPL-3.0-or-later
// DEViLBOX's interface to the ProTrekkr replayer: the player for the worklet, and
// the song's own data for the pattern grid. The replayer itself is in protrekkr/,
// the loader checks around it in bbmp/ (see PROVENANCE.md).

#include "engine.h"

#include <include/version.h>
#include <replay/include/replay.h>
#include <files/include/files.h>

#include <emscripten.h>

#include <algorithm>
#include <array>
#include <map>
#include <cstdlib>
#include <cstring>
#include <cmath>
#include <cstddef>
#include <vector>

extern Uint8* Mod_Memory;
extern Synth_Parameters PARASynth[128];
extern char nameins[128][20];
extern char SampleName[128][16][64];
extern int done;
extern int Song_Position_Visual;
extern int Pattern_Line_Visual;
extern int Chan_Mute_State[MAX_TRACKS];
extern float sp_Tvol_Mod[MAX_TRACKS];
extern CSynth Synthesizer[MAX_TRACKS][MAX_POLYPHONY];
extern int sp_Stage[MAX_TRACKS][MAX_POLYPHONY];
Uint32 STDCALL Mixer(Uint8* Buffer, Uint32 Len);
int Get_Free_Sub_Channel(int channel, int polyphony);
void Schedule_Instrument(int channel, int sub_channel, int inote, int sample, unsigned int offset,
                         int glide, int Play_Selection, int midi_sub_channel, float vol, int Pos,
                         int Row);

// Written by the two lines marked DEViLBOX in replay.cpp.
float ptk_track_level[MAX_TRACKS];
unsigned ptk_isolated = 0;  // replay.cpp skips these tracks in the mix (ptk_isolate)
void ptk_log_note(int track, int column, int note, int instr, int pos, int row);

namespace {

const int kMaxFrames = 4096;
const int kNoteOff = 120;
const int kNoNote = 121;
const int kKeyVoices = 8;

synth_info g_info;
std::vector<uint8_t> g_file;
// cell edits by (pattern, row, track): open_file reloads g_file on restart and at song end,
// so every edit is written again after each open
std::map<int, std::array<uint8_t, PATTERN_BYTES>> g_edits;
std::map<int, char> g_active_edits;  // track on/off by position * MAX_TRACKS + track, kept the same way
std::map<int, int> g_param_edits;    // synth parameter by instrument * 256 + parameter id, kept the same way
static void ptk_apply_param_edits();
std::vector<uint8_t> g_saved;
std::vector<int32_t> g_log;         // pos, row, track, column, note, instrument
bool g_log_on = false;
int g_ended = 0;
unsigned g_muted = 0;
float g_tracks[MAX_TRACKS][kMaxFrames];
uint32_t g_starts[MAX_TRACKS];      // notes started per track, for the level meters
float g_bpm;                        // the song's own start values: effects change the live ones
int g_tpb, g_shuffle;

int g_home[128];                    // keyboard: the track an instrument is played on
int g_key_track = -1, g_key_voice = -1;

void apply_mute() {
  for (int t = 0; t < MAX_TRACKS; ++t) Chan_Mute_State[t] = (g_muted >> t) & 1;
}

int open_file() {
  // the replayer keeps its song in globals and allocates without freeing the last one
  if (Mod_Memory) { free(Mod_Memory); Mod_Memory = nullptr; }
  if (RawPatterns) { free(RawPatterns); RawPatterns = nullptr; }
  std::memset(&g_info, 0, sizeof(g_info));
  std::memset(g_starts, 0, sizeof(g_starts));
  std::memset(g_tracks, 0, sizeof(g_tracks));
  g_log.clear();
  g_key_track = g_key_voice = -1;
  Song_Position = Pattern_Line = 0;
  if (!synthw_protrekkr_open("", g_file.data(), g_file.size(), 0, &g_info)) return 0;
  for (const auto& [key, bytes] : g_edits)
    std::memcpy(RawPatterns + key * PATTERN_BYTES, bytes.data(), PATTERN_BYTES);
  for (const auto& [key, on] : g_active_edits) Chan_Active_State[key / MAX_TRACKS][key % MAX_TRACKS] = on;
  ptk_apply_param_edits();
  Ptk_SetPosition(0);
  g_bpm = Beats_Per_Min;
  g_tpb = Ticks_Per_Beat;
  g_shuffle = shuffle_amount;
  apply_mute();
  return 1;
}

unsigned char* cell(int pattern, int row, int track) {
  return RawPatterns + pattern * PATTERN_LEN + row * PATTERN_ROW_LEN + track * PATTERN_BYTES;
}

}  // namespace

void ptk_log_note(int track, int column, int note, int instr, int pos, int row) {
  ++g_starts[track];
  if (g_log_on) g_log.insert(g_log.end(), {pos, row, track, column, note, instr});
}

extern "C" {

// ---- player ----

EMSCRIPTEN_KEEPALIVE int ptk_open(const uint8_t* data, int size) {
  g_file.assign(data, data + size);
  g_edits.clear();
  g_active_edits.clear();
  g_param_edits.clear();
  g_ended = 0;
  return open_file();
}
EMSCRIPTEN_KEEPALIVE const char* ptk_error() { return g_info.error; }

// The song from its start, with everything its effects changed put back.
EMSCRIPTEN_KEEPALIVE int ptk_restart() { return open_file(); }

// Always fills `frames`: past its end a song goes on where its sequence says.
EMSCRIPTEN_KEEPALIVE int ptk_render(float* out, int frames) {
  frames = std::min(frames, kMaxFrames);
  for (int i = 0; i < frames; ++i) {
    // one frame a call, so that the level of every track can be read in between
    int tries = 0;
    while (!Mixer(reinterpret_cast<Uint8*>(out + 2 * i), 1)) {
      if (!Song_Playing && !open_file()) return i;   // effect 0F 00 stopped the song
      if (++tries == 1) ++g_ended;
      if (tries > 4) return i;
    }
    for (int t = 0; t < Song_Tracks; ++t) g_tracks[t][i] = ptk_track_level[t] / 32767.0f * mas_vol;
  }
  return frames;
}
EMSCRIPTEN_KEEPALIVE int ptk_ended() { return g_ended; }
EMSCRIPTEN_KEEPALIVE int ptk_position() { return Song_Position_Visual; }
EMSCRIPTEN_KEEPALIVE int ptk_row() { return Pattern_Line_Visual; }
EMSCRIPTEN_KEEPALIVE void ptk_seek(int position) { Ptk_SetPosition(position); }
EMSCRIPTEN_KEEPALIVE void ptk_mute(unsigned mask) { g_muted = mask; apply_mute(); }
// Tracks held by the worklet's isolation slots (bit t): out of the stereo mix, still in their track buffers.
EMSCRIPTEN_KEEPALIVE void ptk_isolate(unsigned mask) { ptk_isolated = mask; }
EMSCRIPTEN_KEEPALIVE const float* ptk_track_buffer(int track) { return g_tracks[track]; }
EMSCRIPTEN_KEEPALIVE uint32_t ptk_note_starts(int track) { return g_starts[track]; }

// ---- the song's data ----

EMSCRIPTEN_KEEPALIVE int ptk_duration_ms() { return static_cast<int>(g_info.duration_ms); }
EMSCRIPTEN_KEEPALIVE const char* ptk_title() { return g_info.title; }
EMSCRIPTEN_KEEPALIVE const char* ptk_type() { return g_info.type; }
EMSCRIPTEN_KEEPALIVE int ptk_tracks() { return Song_Tracks; }
EMSCRIPTEN_KEEPALIVE int ptk_song_length() { return Song_Length; }
EMSCRIPTEN_KEEPALIVE int ptk_sequence(int position) { return pSequence[position]; }
EMSCRIPTEN_KEEPALIVE int ptk_pattern_rows(int pattern) { return patternLines[pattern]; }
EMSCRIPTEN_KEEPALIVE const uint8_t* ptk_cell(int pattern, int row, int track) { return cell(pattern, row, track); }
// Write one cell, 42 bytes in RawPatterns layout, into the playing song (and the next save).
EMSCRIPTEN_KEEPALIVE void ptk_set_cell(int pattern, int row, int track, const uint8_t* bytes) {
  if (pattern < 0 || pattern >= MAX_PATTERNS || row < 0 || row >= MAX_ROWS || track < 0 || track >= MAX_TRACKS) return;
  const int key = static_cast<int>((cell(pattern, row, track) - RawPatterns) / PATTERN_BYTES);
  std::array<uint8_t, PATTERN_BYTES> copy;
  std::memcpy(copy.data(), bytes, PATTERN_BYTES);
  g_edits[key] = copy;
  std::memcpy(cell(pattern, row, track), bytes, PATTERN_BYTES);
}
// The song as a packed .ptk through the vendored Save_Ptk + Pack_Data, as Pack_Module writes it.
EMSCRIPTEN_KEEPALIVE int ptk_save() {
  char name[21] = {0};
  Uint8* keep = Mod_Memory;           // Save_Ptk points Mod_Memory at its buffer
  int depack = Save_Ptk(name, FALSE, SAVE_CALCLEN, nullptr);
  std::vector<Uint8> raw(depack);
  Save_Ptk(name, FALSE, SAVE_WRITEMEM, raw.data());
  Mod_Memory = keep;
  int len = depack;
  Uint8* packed = Pack_Data(raw.data(), &len);
  g_saved.assign({'P', 'R', 'O', 'T', 'R', 'E', 'K', 'V', 0});
  const uint8_t* d = reinterpret_cast<const uint8_t*>(&depack);  // wasm is little-endian, as the file
  g_saved.insert(g_saved.end(), d, d + 4);
  g_saved.insert(g_saved.end(), packed, packed + len);
  free(packed);
  return static_cast<int>(g_saved.size());
}
EMSCRIPTEN_KEEPALIVE const uint8_t* ptk_saved() { return g_saved.data(); }
EMSCRIPTEN_KEEPALIVE int ptk_note_columns(int track) { return Channels_MultiNotes[track]; }
EMSCRIPTEN_KEEPALIVE int ptk_effect_columns(int track) { return Channels_Effects[track]; }
EMSCRIPTEN_KEEPALIVE float ptk_bpm() { return g_bpm; }
EMSCRIPTEN_KEEPALIVE int ptk_tpb() { return g_tpb; }
EMSCRIPTEN_KEEPALIVE int ptk_shuffle() { return g_shuffle; }
// The sequencer can switch a track off at one position; its notes are then not played.
EMSCRIPTEN_KEEPALIVE int ptk_active(int position, int track) { return Chan_Active_State[position][track] != 0; }
// Switch a track on or off at one position, in the playing song (kept across restart) and the next save.
EMSCRIPTEN_KEEPALIVE void ptk_set_active(int position, int track, int on) {
  if (position < 0 || position >= 256 || track < 0 || track >= MAX_TRACKS) return;
  const char v = on ? TRUE : FALSE;
  g_active_edits[position * MAX_TRACKS + track] = v;
  Chan_Active_State[position][track] = v;
}
EMSCRIPTEN_KEEPALIVE const char* ptk_instrument_name(int i) {
  static char name[sizeof(nameins[0]) + 1];
  std::memcpy(name, nameins[i], sizeof(nameins[0]));
  return name;
}
// bit 0: the instrument has samples, bit 1: it has a synthesizer
EMSCRIPTEN_KEEPALIVE int ptk_instrument_kind(int i) {
  int kind = Synthprg[i] ? 2 : 0;
  for (int s = 0; s < MAX_INSTRS_SPLITS; ++s) if (SampleType[i][s]) kind |= 1;
  return kind;
}

// ---- what the replayer triggered (tests) ----

EMSCRIPTEN_KEEPALIVE void ptk_log_enable(int on) { g_log_on = on != 0; g_log.clear(); }
EMSCRIPTEN_KEEPALIVE int ptk_log_count() { return static_cast<int>(g_log.size() / 6); }
EMSCRIPTEN_KEEPALIVE const int32_t* ptk_log_ptr() { return g_log.data(); }

// ---- keyboard ----
//
// The replayer has one song in its globals, so keys are played in a second instance
// of this module: the same song with its patterns emptied. Tracks have their own
// filter, sends and volume, so an instrument is played on the first track that uses it.

EMSCRIPTEN_KEEPALIVE int ptk_key_open(const uint8_t* data, int size) {
  g_muted = 0;
  if (!ptk_open(data, size)) return 0;
  std::fill(g_home, g_home + 128, 0);
  for (int t = Song_Tracks - 1; t >= 0; --t)
    for (int pos = 0; pos < Song_Length; ++pos)
      for (int row = 0; row < patternLines[pSequence[pos]]; ++row)
        for (int c = 0; c < Channels_MultiNotes[t]; ++c) {
          const int instr = cell(pSequence[pos], row, t)[c * 2 + 1];
          if (instr < 128) g_home[instr] = t;
        }
  for (int p = 0; p < MAX_PATTERNS; ++p)
    for (int row = 0; row < MAX_ROWS; ++row)
      for (int t = 0; t < MAX_TRACKS; ++t) {
        unsigned char* c = cell(p, row, t);
        for (int i = 0; i < PATTERN_VOLUME; i += 2) { c[i] = kNoNote; c[i + 1] = 255; }
        c[PATTERN_VOLUME] = c[PATTERN_PANNING] = 255;
        std::memset(c + PATTERN_FX, 0, PATTERN_BYTES - PATTERN_FX);
      }
  for (int t = 0; t < MAX_TRACKS; ++t) {
    Channels_Polyphony[t] = kKeyVoices;
    for (int pos = 0; pos < MAX_SEQUENCES; ++pos) Chan_Active_State[pos][t] = TRUE;
  }
  return 1;
}

EMSCRIPTEN_KEEPALIVE void ptk_key_off() {
  if (g_key_track < 0) return;
  // as Sp_Player does it for a note off in a pattern
  Synthesizer[g_key_track][g_key_voice].Note_Off();
  sp_Stage[g_key_track][g_key_voice] = PLAYING_SAMPLE_NOTEOFF;
  g_key_track = -1;
}

EMSCRIPTEN_KEEPALIVE void ptk_key_on(int instr, int note, float volume) {
  if (instr < 0 || instr >= 128 || note < 0 || note >= kNoteOff) return;
  ptk_key_off();
  g_key_track = g_home[instr];
  g_key_voice = std::max(0, Get_Free_Sub_Channel(g_key_track, kKeyVoices));
  sp_Tvol_Mod[g_key_track] = 1.0f;
  Schedule_Instrument(g_key_track, g_key_voice, note, instr, 0, FALSE, FALSE, 1, volume,
                      Song_Position, Pattern_Line);
}


// ---- instrument parameters (PARASynth and the per-instrument fields below, read by Save_Ptk and
// at every note trigger, so a set is heard from the next note) ----

// at: the field of instrument i; flags: PTK_SCALED (a float 0..1 given as 0..128, as the original
// editor's slider), PTK_READ_ONLY (read for the editor, never written).
enum { PTK_SCALED = 1, PTK_READ_ONLY = 2 };
struct PtkParam { const char* name; unsigned char* (*at)(int i); size_t size; int flags; };
#define PTK_P(f) { #f, [](int i) { return (unsigned char*)&PARASynth[i].f; }, sizeof(PARASynth[0].f), 0 }
// Per-instrument fields outside Synth_Parameters: Synthprg (0 synth off, 1 synth on this instrument's
// sample, n synth on instrument n - 2's sample), Sample_Vol, and per split the base note from which
// the split plays (Sp_Player picks the highest split whose base note <= note and that holds a sample).
#define PTK_SPLIT(s) \
  { "basenote_" #s, [](int i) { return (unsigned char*)&Basenote[i][s]; }, sizeof(Basenote[0][0]), 0 }, \
  { "sample_type_" #s, [](int i) { return (unsigned char*)&SampleType[i][s]; }, sizeof(SampleType[0][0]), PTK_READ_ONLY }
static const PtkParam g_params[] = {
  { "synthprg", [](int i) { return (unsigned char*)&Synthprg[i]; }, sizeof(Synthprg[0]), 0 },
  { "sample_vol", [](int i) { return (unsigned char*)&Sample_Vol[i]; }, sizeof(Sample_Vol[0]), PTK_SCALED },
  PTK_SPLIT(0), PTK_SPLIT(1), PTK_SPLIT(2), PTK_SPLIT(3), PTK_SPLIT(4), PTK_SPLIT(5), PTK_SPLIT(6), PTK_SPLIT(7),
  PTK_SPLIT(8), PTK_SPLIT(9), PTK_SPLIT(10), PTK_SPLIT(11), PTK_SPLIT(12), PTK_SPLIT(13), PTK_SPLIT(14), PTK_SPLIT(15),
  PTK_P(osc_1_waveform),
  PTK_P(osc_2_waveform),
  PTK_P(osc_combine),
  PTK_P(osc_1_pw),
  PTK_P(osc_2_pw),
  PTK_P(osc_2_detune),
  PTK_P(osc_2_finetune),
  PTK_P(vcf_cutoff),
  PTK_P(vcf_resonance),
  PTK_P(vcf_type),
  PTK_P(env_1_attack),
  PTK_P(env_1_decay),
  PTK_P(env_1_sustain),
  PTK_P(env_1_release),
  PTK_P(env_2_attack),
  PTK_P(env_2_decay),
  PTK_P(env_2_sustain),
  PTK_P(env_2_release),
  PTK_P(lfo_1_period),
  PTK_P(lfo_2_period),
  PTK_P(lfo_1_osc_1_pw),
  PTK_P(lfo_1_osc_2_pw),
  PTK_P(lfo_1_osc_1_pitch),
  PTK_P(lfo_1_osc_2_pitch),
  PTK_P(lfo_1_osc_1_volume),
  PTK_P(lfo_1_osc_2_volume),
  PTK_P(lfo_1_vcf_cutoff),
  PTK_P(lfo_1_vcf_resonance),
  PTK_P(lfo_2_osc_1_pw),
  PTK_P(lfo_2_osc_2_pw),
  PTK_P(lfo_2_osc_1_pitch),
  PTK_P(lfo_2_osc_2_pitch),
  PTK_P(lfo_2_osc_1_volume),
  PTK_P(lfo_2_osc_2_volume),
  PTK_P(lfo_2_vcf_cutoff),
  PTK_P(lfo_2_vcf_resonance),
  PTK_P(env_1_osc_1_pw),
  PTK_P(env_1_osc_2_pw),
  PTK_P(env_1_osc_1_pitch),
  PTK_P(env_1_osc_2_pitch),
  PTK_P(env_1_osc_1_volume),
  PTK_P(env_1_osc_2_volume),
  PTK_P(env_1_vcf_cutoff),
  PTK_P(env_1_vcf_resonance),
  PTK_P(env_2_osc_1_pw),
  PTK_P(env_2_osc_2_pw),
  PTK_P(env_2_osc_1_pitch),
  PTK_P(env_2_osc_2_pitch),
  PTK_P(env_2_osc_1_volume),
  PTK_P(env_2_osc_2_volume),
  PTK_P(env_2_vcf_cutoff),
  PTK_P(env_2_vcf_resonance),
  PTK_P(osc_3_volume),
  PTK_P(osc_3_switch),
  PTK_P(ptc_glide),
  PTK_P(glb_volume),
  PTK_P(disto),
  PTK_P(lfo_1_attack),
  PTK_P(lfo_1_decay),
  PTK_P(lfo_1_sustain),
  PTK_P(lfo_1_release),
  PTK_P(lfo_2_attack),
  PTK_P(lfo_2_decay),
  PTK_P(lfo_2_sustain),
  PTK_P(lfo_2_release),
  PTK_P(lfo_1_disto),
  PTK_P(lfo_2_disto),
  PTK_P(env_1_disto),
  PTK_P(env_2_disto),
  PTK_P(osc_sync),
  PTK_P(osc_3_interval),
};
static const int g_param_count = (int)(sizeof(g_params) / sizeof(g_params[0]));

EMSCRIPTEN_KEEPALIVE int ptk_param_count() { return g_param_count; }
EMSCRIPTEN_KEEPALIVE const char* ptk_param_name(int id) {
  return id >= 0 && id < g_param_count ? g_params[id].name : "";
}
EMSCRIPTEN_KEEPALIVE int ptk_instrument_param(int inst, int id) {
  if (inst < 0 || inst >= 128 || id < 0 || id >= g_param_count) return 0;
  const PtkParam& d = g_params[id];
  const unsigned char* p = d.at(inst);
  if (d.size == 1) return *p;
  if (d.flags & PTK_SCALED) { float f; std::memcpy(&f, p, sizeof f); return (int)std::lround(f * 128.0f); }
  int v; std::memcpy(&v, p, sizeof v); return v;
}
EMSCRIPTEN_KEEPALIVE void ptk_set_instrument_param(int inst, int id, int value) {
  if (inst < 0 || inst >= 128 || id < 0 || id >= g_param_count) return;
  const PtkParam& d = g_params[id];
  // unchanged: leave the stored value as it is (a scaled float keeps its full precision on export)
  if ((d.flags & PTK_READ_ONLY) || ptk_instrument_param(inst, id) == value) return;
  unsigned char* p = d.at(inst);
  g_param_edits[inst * 256 + id] = value;
  if (d.size == 1) { *p = (unsigned char)value; return; }
  if (d.flags & PTK_SCALED) { const float f = value / 128.0f; std::memcpy(p, &f, sizeof f); return; }
  std::memcpy(p, &value, sizeof value);
}
}  // extern "C"

namespace {
void ptk_apply_param_edits() {
  for (const auto& [key, value] : g_param_edits) ptk_set_instrument_param(key / 256, key % 256, value);
}
}  // namespace
