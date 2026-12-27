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
extern int PosInTick;
extern int SamplesPerTick;
int ptk_skip(void);             // replay.cpp, the lines marked DEViLBOX
void ptk_reset_flangers(void);
extern int Chan_Mute_State[MAX_TRACKS];
extern float sp_Tvol_Mod[MAX_TRACKS];
extern CSynth Synthesizer[MAX_TRACKS][MAX_POLYPHONY];
extern int sp_Stage[MAX_TRACKS][MAX_POLYPHONY];
extern int Cut_Stage[MAX_TRACKS][MAX_POLYPHONY];
Uint32 STDCALL Mixer(Uint8* Buffer, Uint32 Len);
int Get_Free_Sub_Channel(int channel, int polyphony);
void Schedule_Instrument(int channel, int sub_channel, int inote, int sample, unsigned int offset,
                         int glide, int Play_Selection, int midi_sub_channel, float vol, int Pos,
                         int Row);

// Written by the two lines marked DEViLBOX in replay.cpp.
float ptk_track_level[MAX_TRACKS];
unsigned ptk_isolated = 0;  // replay.cpp skips these tracks in the mix (ptk_isolate)
int ptk_quiet = 0;          // replay.cpp runs the song on without making its sound (run_to_seek)
unsigned ptk_303_muted = 0; // replay.cpp drops these 303 units from the mix (ptk_303_set_mute)
#if defined(PTK_303)
extern para303 tb303[2];
extern gear303 tb303engine[2];
extern unsigned char track3031, track3032;
#endif
extern int SamplesPerTick;
extern unsigned int SamplesPerSub;
void Initreverb(void);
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
std::vector<uint8_t> g_order;         // the edited song order (ptk_set_order), empty: the file's own; kept the same way
std::map<int, int> g_param_edits;    // synth parameter by instrument * 256 + parameter id, kept the same way
static void ptk_apply_param_edits();
std::map<int, double> g_field_edits; // song field by id << 16 | index (ptk_set_field), kept the same way
static void ptk_apply_field_edits();
std::vector<uint8_t> g_saved;
std::vector<int32_t> g_log;         // pos, row, track, column, note, instrument
bool g_log_on = false;
int g_ended = 0;
unsigned g_muted = 0;
float g_tracks[MAX_TRACKS][kMaxFrames];
uint32_t g_starts[MAX_TRACKS];      // notes started per track, for the level meters
// The row a start in the middle is on its way to (ptk_seek). `direct`: the song itself never plays the position, so
// it starts there with silent tracks. `arrived`: the position is reached, the row not yet.
struct Seek { bool on, direct, arrived; int position, row; } g_seek;
float g_bpm;                        // the song's own start values: effects change the live ones
int g_tpb, g_shuffle;

int g_home[128];                    // keyboard: the track an instrument is played on
struct KeyVoice { int track, voice; };
KeyVoice g_keys[128];               // the voice each instrument's held key plays, track -1: no key
uint32_t g_voice_age[MAX_TRACKS][kKeyVoices], g_key_count = 0; // when a key last took the voice
// voices (track, voice) let go before the replayer started their note: it starts a note with the next frame it plays
std::vector<std::pair<int, int>> g_off_waits;
int g_home303[2] = {0, 0}; // the track a 303 unit plays on: the last effect 0x31/0x32 in the song
bool g_key_303[2] = {false, false}; // the 303 units a key plays

void apply_mute() {
  for (int t = 0; t < MAX_TRACKS; ++t) Chan_Mute_State[t] = (g_muted >> t) & 1;
}

void apply_order() {
  if (g_order.empty()) return;
  std::memcpy(pSequence, g_order.data(), g_order.size());
  Song_Length = static_cast<unsigned char>(g_order.size());
}

int open_file() {
  // the replayer keeps its song in globals and allocates without freeing the last one
  if (Mod_Memory) { free(Mod_Memory); Mod_Memory = nullptr; }
  if (RawPatterns) { free(RawPatterns); RawPatterns = nullptr; }
  std::memset(&g_info, 0, sizeof(g_info));
  std::memset(g_starts, 0, sizeof(g_starts));
  std::memset(g_tracks, 0, sizeof(g_tracks));
  g_log.clear();
  std::fill(g_keys, g_keys + 128, KeyVoice{-1, 0});
  g_off_waits.clear();
  g_seek.on = false;
  Song_Position = Pattern_Line = 0;
  if (!synthw_protrekkr_open("", g_file.data(), g_file.size(), 0, &g_info)) return 0;
  ptk_reset_flangers();
  for (const auto& [key, bytes] : g_edits)
    std::memcpy(RawPatterns + key * PATTERN_BYTES, bytes.data(), PATTERN_BYTES);
  apply_order();
  for (const auto& [key, on] : g_active_edits) Chan_Active_State[key / MAX_TRACKS][key % MAX_TRACKS] = on;
  ptk_apply_param_edits();
  ptk_apply_field_edits();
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
  if (g_seek.on) return;  // an unheard note must not flash the meters
  ++g_starts[track];
  if (g_log_on) g_log.insert(g_log.end(), {pos, row, track, column, note, instr});
}

extern "C" {

// ---- player ----

EMSCRIPTEN_KEEPALIVE int ptk_open(const uint8_t* data, int size) {
  g_file.assign(data, data + size);
  g_edits.clear();
  g_active_edits.clear();
  g_order.clear();
  g_param_edits.clear();
  g_field_edits.clear();
  g_ended = 0;
  return open_file();
}
EMSCRIPTEN_KEEPALIVE const char* ptk_error() { return g_info.error; }

// The song from its start, with everything its effects changed put back.
EMSCRIPTEN_KEEPALIVE int ptk_restart() { return open_file(); }

// as Sp_Player does it for a note off in a pattern
static void voice_off(int track, int voice) {
  Synthesizer[track][voice].Note_Off();
  sp_Stage[track][voice] = PLAYING_SAMPLE_NOTEOFF;
}

// The voices let go before their note started, once it has.
static void waiting_keys_off() {
  for (size_t k = g_off_waits.size(); k-- > 0;) {
    const auto [track, voice] = g_off_waits[k];
    if (Cut_Stage[track][voice]) continue;
    voice_off(track, voice);
    g_off_waits.erase(g_off_waits.begin() + k);
  }
}

// Work in one ptk_render while the song runs to the start row, in some 100 ns; the costs of a frame with its sound,
// of a frame without, and of one ptk_skip.
const int kSeekWork = 10000, kSoundCost = 9, kQuietCost = 5, kSkipCost = 25;

// The song is within a second of the start row, by its rows and present speed.
static bool near_seek() {
  const Seek& s = g_seek;
  int rows = -Pattern_Line - 1;   // the present row is partly over
  if (Song_Position > s.position) return false;
  for (int p = Song_Position; p < s.position; ++p) {
    rows += patternLines[pSequence[p]];
    if (rows * SamplesPerTick > MIX_RATE) return false;
  }
  return (rows + s.row) * SamplesPerTick <= MIX_RATE;
}

// Runs the song unheard towards g_seek, a share in each ptk_render so the audio thread never stalls. On the way only
// rows, ticks and the frames where a slope ends are played; ptk_skip jumps over the rest. The last second before the
// place is made in full, so filters, delay and reverb sound as they do when the song plays there.
static void run_to_seek() {
  Seek& s = g_seek;
  for (int work = 0; work < kSeekWork;) {
    const bool here = Song_Position == s.position;
    // on the row, or the position was left again before it (a pattern break)
    if (PosInTick == 0 && (here ? Pattern_Line >= s.row : s.arrived)) { s.on = false; break; }
    s.arrived = here;
    ptk_quiet = !near_seek();
    if (ptk_quiet && ptk_skip()) work += kSkipCost;
    float frame[2];
    if (!Mixer(reinterpret_cast<Uint8*>(frame), 1)) {   // the song ended or went back first
      if (s.direct) { s.on = false; break; }
      const Seek to = s;
      if (!open_file()) break;
      Ptk_SetPosition(to.position);
      s = {true, true, false, to.position, to.row};
    }
    work += ptk_quiet ? kQuietCost : kSoundCost;
  }
  ptk_quiet = 0;
}

// Always fills `frames`: past its end a song goes on where its sequence says.
EMSCRIPTEN_KEEPALIVE int ptk_render(float* out, int frames) {
  frames = std::min(frames, kMaxFrames);
  if (g_seek.on) {
    run_to_seek();
    std::fill(out, out + 2 * frames, 0.0f);
    for (int t = 0; t < MAX_TRACKS; ++t) std::fill(g_tracks[t], g_tracks[t] + frames, 0.0f);
    return frames;
  }
  for (int i = 0; i < frames; ++i) {
    // one frame a call, so that the level of every track can be read in between
    int tries = 0;
    while (!Mixer(reinterpret_cast<Uint8*>(out + 2 * i), 1)) {
      if (!Song_Playing && !open_file()) return i;   // effect 0F 00 stopped the song
      if (++tries == 1) ++g_ended;
      if (tries > 4) return i;
    }
    waiting_keys_off();
    for (int t = 0; t < Song_Tracks; ++t) g_tracks[t][i] = ptk_track_level[t] / 32767.0f * mas_vol;
  }
  return frames;
}
EMSCRIPTEN_KEEPALIVE int ptk_ended() { return g_ended; }
EMSCRIPTEN_KEEPALIVE int ptk_position() { return g_seek.on ? g_seek.position : Song_Position_Visual; }
EMSCRIPTEN_KEEPALIVE int ptk_row() { return g_seek.on ? g_seek.row : Pattern_Line_Visual; }
// The song from its start, unheard up to this row, so that every track is as the song has it there; ptk_render gives
// silence until then. Call ptk_restart first.
EMSCRIPTEN_KEEPALIVE void ptk_seek(int position, int row) {
  if (position < 0 || position >= Song_Length || row < 0) return;
  g_seek = {position > 0 || row > 0, false, false, position, row};
}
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
// The song order: one pattern number per position, in the playing song (kept across restart) and the next save.
EMSCRIPTEN_KEEPALIVE void ptk_set_order(const uint8_t* patterns, int length) {
  if (length < 1 || length > 255) return;  // Song_Length is a byte
  g_order.assign(patterns, patterns + length);
  apply_order();
}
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
// The name Save_Ptk writes for slot i: up to 20 bytes, zero padded; unchanged: no write.
EMSCRIPTEN_KEEPALIVE void ptk_set_instrument_name(int i, const char* s) {
  if (i < 0 || i >= 128) return;
  char name[sizeof(nameins[0])] = {0};
  std::strncpy(name, s, sizeof name);
  if (std::memcmp(name, nameins[i], sizeof name)) std::memcpy(nameins[i], name, sizeof name);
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
  g_home303[0] = g_home303[1] = 0;
  for (int t = Song_Tracks - 1; t >= 0; --t)
    for (int pos = 0; pos < Song_Length; ++pos)
      for (int row = 0; row < patternLines[pSequence[pos]]; ++row)
        for (int fx = 0; fx < MAX_FX; ++fx) {
          const int eff = cell(pSequence[pos], row, t)[PATTERN_FX + fx * 2];
          if (eff == 0x31 || eff == 0x32) g_home303[eff - 0x31] = t;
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

// The instrument whose held key plays this voice, -1: none.
static int key_of_voice(int track, int voice) {
  for (int i = 0; i < 128; ++i) if (g_keys[i].track == track && g_keys[i].voice == voice) return i;
  return -1;
}

// A voice for a new key: a free one, else the longest-sounding one let go, else the oldest held key's, which it ends.
static int take_key_voice(int track) {
  int voice = std::max(0, Get_Free_Sub_Channel(track, kKeyVoices));
  if (key_of_voice(track, voice) >= 0) {
    const auto order = [&](int v) { return std::make_pair(key_of_voice(track, v) >= 0, g_voice_age[track][v]); };
    for (int v = 0; v < kKeyVoices; ++v) if (order(v) < order(voice)) voice = v;
    const int robbed = key_of_voice(track, voice);
    if (robbed >= 0) g_keys[robbed].track = -1;
  }
  g_voice_age[track][voice] = ++g_key_count;
  return voice;
}

EMSCRIPTEN_KEEPALIVE void ptk_key_off_303(int unit) {
#if defined(PTK_303)
  if (unit < 0 || unit > 1 || !g_key_303[unit]) return;
  // as Note_Off_303 does it
  tb303engine[unit].RampVolume = 0.0f;
  tb303engine[unit].Note_Off = TRUE;
  g_key_303[unit] = false;
#endif
}

// Lets go of one instrument's key; -1: every key, the 303 units' too.
EMSCRIPTEN_KEEPALIVE void ptk_key_off(int instr) {
  for (int i = 0; i < 128; ++i) {
    KeyVoice& key = g_keys[i];
    if (key.track < 0 || (instr >= 0 && i != instr)) continue;
    if (Cut_Stage[key.track][key.voice]) g_off_waits.emplace_back(key.track, key.voice);
    else voice_off(key.track, key.voice);
    key.track = -1;
  }
  if (instr < 0) { ptk_key_off_303(0); ptk_key_off_303(1); }
}

// Every instrument has its own key: a new one ends only the instrument's last.
EMSCRIPTEN_KEEPALIVE void ptk_key_on(int instr, int note, float volume) {
  if (instr < 0 || instr >= 128 || note < 0 || note >= kNoteOff) return;
  ptk_key_off(instr);
  const int track = g_home[instr], voice = take_key_voice(track);
  g_keys[instr] = {track, voice};
  g_off_waits.erase(std::remove(g_off_waits.begin(), g_off_waits.end(), std::make_pair(track, voice)), g_off_waits.end());
  sp_Tvol_Mod[track] = 1.0f;
  Schedule_Instrument(track, voice, note, instr, 0, FALSE, FALSE, 1, volume, Song_Position, Pattern_Line);
}

// A key on a 303 unit: one note of the unit, as Fire303 starts it and Go303 plays a step, on the
// unit's home track. The step is a plain note (no slide, accent or transpose); the sequencer stays off.
EMSCRIPTEN_KEEPALIVE void ptk_key_on_303(int unit, int note, float volume) {
#if defined(PTK_303)
  if (unit < 0 || unit > 1) return;
  ptk_key_off_303(unit);
  if (unit == 0) track3031 = g_home303[0]; else track3032 = g_home303[1];
  gear303& e = tb303engine[unit];
  para303& p = tb303[unit];
  const int pat = p.selectedpattern & 31;
  const int last = std::max(0, p.patternlength[pat] - 1);
  e.tbPattern = pat;
  e.tbLine = 0;
  e.Note_Off = FALSE;
  e.tbTargetRealVolume = volume;
  e.tbCurMultiple = p.scale;
  const flag303 keep0 = p.flag[pat][0], keepLast = p.flag[pat][last];
  flag303 plain; std::memset(&plain, 0, sizeof plain); plain.pause = 1;
  p.flag[pat][0] = p.flag[pat][last] = plain;
  e.tbNoteOn(note, &p);
  p.flag[pat][0] = keep0; p.flag[pat][last] = keepLast;
  e.tbPattern = 255;
  g_key_303[unit] = true;
#endif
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

// ---- song fields: master, reverb, per track, per sample split, 303 and MIDI. All are globals that
// Save_Ptk writes, so an edit is saved as it is; one table so the editor reads and sets each the same way.
// Index: per track the track, per instrument the instrument, per split instrument * 16 + split,
// per 303 unit the unit, 303 pattern length unit * 32 + pattern, 303 step unit * 512 + pattern * 16 + step.

// flags: PTK_F_READ_ONLY (never written), and what a set must recompute because the replayer derives it
// at load: PTK_F_REVERB (Initreverb), PTK_F_TEMPO (samples per tick), PTK_F_CHORUS (chorus counters);
// PTK_F_LOOP clamps a loop point to the split's sample length. Per track, as the load does: PTK_F_COMP
// (Mas_Compressor_Set_Variables, the live threshold/ratio), PTK_F_FLANGER (read offsets from the delay),
// PTK_F_CHORUS_SEND (CCoef from CSend); PTK_F_COMP on a master field sets the master compressor.
enum { PTK_F_READ_ONLY = 1, PTK_F_REVERB = 2, PTK_F_TEMPO = 4, PTK_F_CHORUS = 8, PTK_F_LOOP = 16,
       PTK_F_COMP = 32, PTK_F_FLANGER = 64, PTK_F_CHORUS_SEND = 128, PTK_F_MASTER_COMP = 256 };
// acc reads index i of the field; given v, it first writes v converted to the field's own type.
// lo < hi: a set is clamped to lo..hi.
struct PtkField { const char* name; int count; double (*acc)(int i, const double* v); int flags; double lo, hi; };
extern "C++" {
template <class T> double ptk_access(T& r, const double* v) { if (v) r = (T)*v; return (double)r; }
#if defined(PTK_303)
// a 303 step's flags as the 4-byte word Save_303_Data writes: slide bit 0, accent 1, transpose up 2,
// transpose down 3, pause 4; the editor changes only the bits it means and keeps the rest
static_assert(sizeof(flag303) == 4, "flag303 is saved as 4 bytes");
static double ptk_access(flag303& r, const double* v) {
  Uint32 w;
  if (v) { w = (Uint32)*v; std::memcpy(&r, &w, 4); }
  std::memcpy(&w, &r, 4);
  return w;
}
#endif
}  // extern "C++"
#define PTK_F(n, cnt, ref, fl, lo, hi) { n, cnt, [](int i, const double* v) { return ptk_access(ref, v); }, fl, lo, hi }
#define PTK_TRACK(n, ref, fl, lo, hi) PTK_F("track." n, MAX_TRACKS, ref[i], fl, lo, hi)
#define PTK_SAMPLE(n, ref, fl, lo, hi) PTK_F("sample." n, MAX_INSTRS * 16, ref[i / 16][i % 16], fl, lo, hi)
#define PTK_303K(f, lo, hi) PTK_F("303." #f, 2, tb303[i].f, 0, lo, hi)

static const PtkField g_fields[] = {
  PTK_F("master.compressor", 1, compressor, 0, 0, 1),
  PTK_F("master.c_threshold", 1, c_threshold, PTK_F_REVERB, 0, 0),
  PTK_F("master.bpm", 1, Beats_Per_Min, PTK_F_TEMPO, 1, 255),
  PTK_F("master.tpb", 1, Ticks_Per_Beat, PTK_F_TEMPO, 1, 32),
  PTK_F("master.volume", 1, mas_vol, 0, 0, 1),
  PTK_F("master.comp_threshold", 1, mas_comp_threshold_Master, PTK_F_MASTER_COMP, 0.01, 100),
  PTK_F("master.comp_ratio", 1, mas_comp_ratio_Master, PTK_F_MASTER_COMP, 0.01, 100),
  PTK_F("master.shuffle", 1, shuffle_amount, PTK_F_TEMPO, 0, 100),
  PTK_F("master.use_cubic", 1, Use_Cubic, 0, 0, 0),
  PTK_F("master.feedback", 1, Feedback, 0, 0, 0),
  PTK_F("master.chorus_delay_left", 1, lchorus_delay, PTK_F_CHORUS, 0, MIX_RATE - 1),
  PTK_F("master.chorus_delay_right", 1, rchorus_delay, PTK_F_CHORUS, 0, MIX_RATE - 1),
  PTK_F("master.chorus_feedback_left", 1, lchorus_feedback, 0, 0, 0),
  PTK_F("master.chorus_feedback_right", 1, rchorus_feedback, 0, 0, 0),
#if defined(PTK_COMPRESSOR)
  PTK_F("reverb.echoes", 1, num_echoes, PTK_F_REVERB, 0, MAX_COMB_FILTERS),
  PTK_F("reverb.delay", MAX_COMB_FILTERS, delays[i], PTK_F_REVERB, 0, 0),
  PTK_F("reverb.decay", MAX_COMB_FILTERS, decays[i], PTK_F_REVERB, 0, 0),
#endif
  PTK_F("reverb.filter_cutoff", 1, Reverb_Filter_Cutoff, PTK_F_REVERB, 0, 0),
  PTK_F("reverb.filter_resonance", 1, Reverb_Filter_Resonance, PTK_F_REVERB, 0, 0),
  PTK_F("reverb.stereo_amount", 1, Reverb_Stereo_Amount, PTK_F_REVERB, 0, 255),
  PTK_F("reverb.damp", 1, Reverb_Damp, PTK_F_REVERB, 0, 0),
  PTK_TRACK("volume", Track_Volume, 0, 0, 0),
  PTK_TRACK("surround", Track_Surround, 0, 0, 1),
  PTK_F("track.eq_low", MAX_TRACKS, EqDat[i].lg, 0, 0, 0),
  PTK_F("track.eq_mid", MAX_TRACKS, EqDat[i].mg, 0, 0, 0),
  PTK_F("track.eq_high", MAX_TRACKS, EqDat[i].hg, 0, 0, 0),
  PTK_TRACK("cutoff", TCut, 0, 0, 0),
  PTK_TRACK("icut", ICut, 0, 0, 0),
  PTK_TRACK("pan", TPan, 0, 0, 1),
  PTK_TRACK("filter_type", FType, 0, 0, 0),
  PTK_TRACK("resonance", FRez, 0, 0, 0),
  PTK_TRACK("disto_threshold", DThreshold, 0, 0, 0),
  PTK_TRACK("disto_clamp", DClamp, 0, 0, 0),
  PTK_TRACK("reverb_send", DSend, 0, 0, 0),
  PTK_TRACK("chorus_send", CSend, PTK_F_CHORUS_SEND, 0, 0),
  PTK_TRACK("polyphony", Channels_Polyphony, 0, 1, MAX_POLYPHONY),
  PTK_TRACK("comp_threshold", mas_comp_threshold_Track, PTK_F_COMP, 0.01, 100),
  PTK_TRACK("comp_ratio", mas_comp_ratio_Track, PTK_F_COMP, 0.01, 100),
  PTK_TRACK("compress", Compress_Track, 0, 0, 1),
  PTK_TRACK("lfo_on", LFO_ON, 0, 0, 1),
  PTK_TRACK("lfo_rate", LFO_RATE, 0, 0, 0),
  PTK_TRACK("lfo_filter", LFO_AMPL_FILTER, 0, 0, 0),
  PTK_TRACK("lfo_volume", LFO_AMPL_VOLUME, 0, 0, 0),
  PTK_TRACK("lfo_panning", LFO_AMPL_PANNING, 0, 0, 0),
  PTK_TRACK("lfo_rate_scale", LFO_RATE_SCALE, 0, 0, 0),
  PTK_TRACK("flanger_on", FLANGER_ON, 0, 0, 1),
  PTK_TRACK("flanger_amount", FLANGER_AMOUNT, 0, 0, 0),
  PTK_TRACK("flanger_dephase", FLANGER_DEPHASE, 0, 0, 0),
  PTK_TRACK("flanger_rate", FLANGER_RATE, 0, 0, 0),
  PTK_TRACK("flanger_amplitude", FLANGER_AMPL, 0, 0, 0),
  PTK_TRACK("flanger_feedback", FLANGER_FEEDBACK, 0, 0, 0),
  PTK_TRACK("flanger_delay", FLANGER_DELAY, PTK_F_FLANGER, 0, 8192),
  PTK_TRACK("disclap", Disclap, 0, 0, 1),
  PTK_SAMPLE("loop_start", LoopStart, PTK_F_LOOP, 0, 0),
  PTK_SAMPLE("loop_end", LoopEnd, PTK_F_LOOP, 0, 0),
  PTK_SAMPLE("loop_type", LoopType, 0, 0, 0),
  PTK_SAMPLE("length", Sample_Length, PTK_F_READ_ONLY, 0, 0),   // the PCM is never resized here
  PTK_SAMPLE("finetune", Finetune, 0, -128, 127),
  PTK_SAMPLE("amplify", Sample_Amplify, 0, 0, 0),
  PTK_SAMPLE("decay", FDecay, 0, 0, 0),
  PTK_SAMPLE("channels", Sample_Channels, PTK_F_READ_ONLY, 0, 0),
  PTK_F("sample.beat_sync", 128, Beat_Sync[i], 0, 0, 1),
  PTK_F("sample.beat_lines", 128, Beat_Lines[i], 0, 0, 0),
  // pack scheme (SMP_PACK_*) and its bitrate index: stored per instrument, used when packing a .ptp
  PTK_F("sample.pack", MAX_INSTRS, SampleCompression[i], 0, 0, SMP_PACK_WAVPACK),
#if defined(PTK_MP3)
  PTK_F("sample.mp3_bitrate", MAX_INSTRS, Mp3_BitRate[i], 0, 0, 5),
#endif
#if defined(PTK_AT3)
  PTK_F("sample.at3_bitrate", MAX_INSTRS, At3_BitRate[i], 0, 0, 2),
#endif
  PTK_F("midi.program", MAX_INSTRS, Midiprg[i], 0, 0, 0),
  PTK_F("midi.track_program", MAX_TRACKS, Chan_Midi_Prg[i], 0, 0, 0),
#if defined(PTK_303)
  PTK_303K(enabled, 0, 1),
  PTK_303K(selectedpattern, 0, 31),
  PTK_303K(tune, 0, 255),
  PTK_303K(cutoff, 0, 255),
  PTK_303K(resonance, 0, 255),
  PTK_303K(envmod, 0, 255),
  PTK_303K(decay, 0, 255),
  PTK_303K(accent, 0, 255),
  PTK_303K(waveform, 0, 1),
  PTK_303K(scale, 0, 255),
  PTK_F("303.volume", 2, tb303engine[i].tbVolume, 0, 0, 0),
  PTK_F("303.length", 64, tb303[i / 32].patternlength[i % 32], 0, 1, 16),
  PTK_F("303.tone", 1024, tb303[i / 512].tone[(i / 16) % 32][i % 16], 0, 0, 255),
  PTK_F("303.flags", 1024, tb303[i / 512].flag[(i / 16) % 32][i % 16], 0, 0, 0),
#endif
};
static const int g_field_count = (int)(sizeof(g_fields) / sizeof(g_fields[0]));

// recompute what the replayer derived at load from the fields a set changed
static void ptk_field_effects(int flags) {
#if defined(PTK_COMPRESSOR)
  if (flags & PTK_F_REVERB) Initreverb();
#endif
  if (flags & PTK_F_TEMPO) {   // as effects 0F/F0 do
    SamplesPerTick = (int)((60 * MIX_RATE) / (Beats_Per_Min * Ticks_Per_Beat));
    SamplesPerSub = SamplesPerTick / 6;
    g_bpm = Beats_Per_Min; g_tpb = Ticks_Per_Beat; g_shuffle = shuffle_amount;
  }
#if defined(PTK_LIMITER_MASTER)
  if (flags & PTK_F_MASTER_COMP)   // as Init_Tracker_Context_After_ModLoad does
    Mas_Compressor_Set_Variables_Master(mas_comp_threshold_Master, mas_comp_ratio_Master);
#endif
  if (flags & PTK_F_CHORUS) {   // as Post_Song_Init does
    lchorus_counter = MIX_RATE; rchorus_counter = MIX_RATE;
    lchorus_counter2 = MIX_RATE - lchorus_delay; rchorus_counter2 = MIX_RATE - rchorus_delay;
  }
}
// what the load derives from one track's field (files.cpp Load_Ptk, Init_Tracker_Context_After_ModLoad)
static void ptk_track_effects(int flags, int t) {
#if defined(PTK_LIMITER_TRACKS)
  if (flags & PTK_F_COMP) Mas_Compressor_Set_Variables_Track(t, mas_comp_threshold_Track[t], mas_comp_ratio_Track[t]);
#endif
#if defined(PTK_FLANGER)
  if (flags & PTK_F_FLANGER) FLANGER_OFFSET2[t] = FLANGER_OFFSET1[t] = float(FLANGER_OFFSET[t] - FLANGER_DELAY[t]);
#endif
  if (flags & PTK_F_CHORUS_SEND) CCoef[t] = float((float)CSend[t] / 127.0f);
}
// returns the flags whose recompute is due, 0 when nothing was written
static int ptk_write_field(int id, int index, double value) {
  if (id < 0 || id >= g_field_count || index < 0 || index >= g_fields[id].count) return 0;
  const PtkField& f = g_fields[id];
  if (f.flags & PTK_F_READ_ONLY) return 0;
  if (f.lo < f.hi) value = std::min(std::max(value, f.lo), f.hi);
  if (f.flags & PTK_F_LOOP) value = std::min(value, (double)Sample_Length[index / 16][index % 16]);
  // unchanged: no write, so an unedited song saves byte-identical (a float read back as a double is exact)
  if (f.acc(index, nullptr) == value) return 0;
  g_field_edits[id << 16 | index] = value;
  f.acc(index, &value);
  ptk_track_effects(f.flags, index);
  return f.flags | 0x8000;
}
static int ptk_field_id(const char* name) {
  for (int id = 0; id < g_field_count; ++id) if (!std::strcmp(g_fields[id].name, name)) return id;
  return -1;
}

EMSCRIPTEN_KEEPALIVE int ptk_field_count() { return g_field_count; }
EMSCRIPTEN_KEEPALIVE const char* ptk_field_name(int id) { return id >= 0 && id < g_field_count ? g_fields[id].name : ""; }
EMSCRIPTEN_KEEPALIVE int ptk_field_size(int id) { return id >= 0 && id < g_field_count ? g_fields[id].count : 0; }
EMSCRIPTEN_KEEPALIVE int ptk_field_read_only(int id) { return id >= 0 && id < g_field_count && (g_fields[id].flags & PTK_F_READ_ONLY); }
EMSCRIPTEN_KEEPALIVE double ptk_field(int id, int index) {
  if (id < 0 || id >= g_field_count || index < 0 || index >= g_fields[id].count) return 0;
  return g_fields[id].acc(index, nullptr);
}
EMSCRIPTEN_KEEPALIVE void ptk_set_field(int id, int index, double value) {
  ptk_field_effects(ptk_write_field(id, index, value));
}

// ---- sample PCM: RawSamples of instrument i, split s, channel ch (0 left/mono, 1 right), as
// sample.length 16-bit frames; 0 when the split holds no sample ----
EMSCRIPTEN_KEEPALIVE const short* ptk_sample_pcm(int i, int s, int ch) {
  if (i < 0 || i >= MAX_INSTRS || s < 0 || s >= MAX_INSTRS_SPLITS || ch < 0 || ch > 1) return nullptr;
  return RawSamples[i][ch][s];
}

#if defined(PTK_303)
// ---- 303 (two units, 32 patterns of 16 steps): the named calls the editor uses, over the table ----
static bool ptk_303_ok(int u, int p, int s) { return u >= 0 && u < 2 && p >= 0 && p < 32 && s >= 0 && s < 16; }
EMSCRIPTEN_KEEPALIVE int ptk_303_scale(int u) { return u >= 0 && u < 2 ? tb303[u].scale : 0; }
EMSCRIPTEN_KEEPALIVE int ptk_303_length(int u, int p) { return ptk_303_ok(u, p, 0) ? tb303[u].patternlength[p] : 0; }
EMSCRIPTEN_KEEPALIVE int ptk_303_tone(int u, int p, int s) { return ptk_303_ok(u, p, s) ? tb303[u].tone[p][s] : 0; }
EMSCRIPTEN_KEEPALIVE unsigned ptk_303_flags(int u, int p, int s) {
  return ptk_303_ok(u, p, s) ? (unsigned)ptk_access(tb303[u].flag[p][s], nullptr) : 0;
}
EMSCRIPTEN_KEEPALIVE void ptk_303_set_step(int u, int p, int s, int tone, unsigned flags) {
  if (!ptk_303_ok(u, p, s)) return;
  static const int tone_id = ptk_field_id("303.tone"), flags_id = ptk_field_id("303.flags");
  ptk_write_field(tone_id, u * 512 + p * 16 + s, tone);
  ptk_write_field(flags_id, u * 512 + p * 16 + s, flags);
}
EMSCRIPTEN_KEEPALIVE void ptk_303_set_length(int u, int p, int length) {
  if (!ptk_303_ok(u, p, 0)) return;
  static const int id = ptk_field_id("303.length");
  ptk_write_field(id, u * 32 + p, length);
}
// playback only, never saved: the unit's output is dropped in the mix (replay.cpp, DEViLBOX lines)
EMSCRIPTEN_KEEPALIVE void ptk_303_set_mute(int u, int on) {
  if (u < 0 || u > 1) return;
  ptk_303_muted = on ? (ptk_303_muted | 1u << u) : (ptk_303_muted & ~(1u << u));
}
EMSCRIPTEN_KEEPALIVE unsigned ptk_303_mute() { return ptk_303_muted; }
#endif
}  // extern "C"

namespace {
void ptk_apply_param_edits() {
  for (const auto& [key, value] : g_param_edits) ptk_set_instrument_param(key / 256, key % 256, value);
}
void ptk_apply_field_edits() {
  int flags = 0;
  const auto edits = g_field_edits;   // ptk_write_field stores into g_field_edits again
  for (const auto& [key, value] : edits) flags |= ptk_write_field(key >> 16, key & 0xffff, value);
  ptk_field_effects(flags);
}
}  // namespace
