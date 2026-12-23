// PT3 editor module (build.sh -> public/pt3/Pt3Edit.js): grid decode (pt3_decode), note mapping from the
// period the S.V. Bulba player sets, and the .ay wrapper that plays the untouched module in the aylet engine
// (real Z80 player, public/zx/pt3player.asm -DAYFILE). TypeScript only copies numbers in and out.
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>
#include <emscripten/emscripten.h>
#include "pt3_decode.h"
#include "pt3_ay_player.h"

namespace {
pt3::Module g_mod;
std::string g_err;
std::vector<int32_t> g_cells;
std::vector<uint8_t> g_ay;
constexpr int kCellInts = 11;  // note, instrument, volume, effTyp, eff, effTyp2, eff2, noteOffset, ornament (-1 none), sampleOffset, ornamentOffset
constexpr double kZxClock = 1773400.0;

// Octave-1 periods by header table (MM-PTxPlay.asm T_PACK/NT_DATA); each further octave halves the period.
// Table 2 of versions 3.0..3.4r (header digit < 4) is the old one. Same values as src/lib/export/zx/pt3Song.ts.
const uint16_t kTables[5][12] = {
  {0xC22, 0xB73, 0xACF, 0xA33, 0x9A1, 0x917, 0x894, 0x819, 0x7A4, 0x737, 0x6CF, 0x66D},
  {0xEF8, 0xE10, 0xD60, 0xC80, 0xBD8, 0xB28, 0xA88, 0x9F0, 0x960, 0x8E0, 0x858, 0x7E0},
  {0xD10, 0xC55, 0xBA4, 0xAFC, 0xA5F, 0x9CA, 0x93D, 0x8B8, 0x83B, 0x7C5, 0x755, 0x6EC},
  {0xCDA, 0xC22, 0xB73, 0xACF, 0xA33, 0x9A1, 0x917, 0x894, 0x819, 0x7A4, 0x737, 0x6CF},
  {0xD3E, 0xC80, 0xBCC, 0xB22, 0xA82, 0x9EC, 0x95C, 0x8D6, 0x858, 0x7E0, 0x76E, 0x704},  // old table 2
};
const uint16_t* table() {
  int t = g_mod.noteTable & 3;
  return (t == 2 && g_mod.version < 4) ? kTables[4] : kTables[t];
}
// XM note (C-0 = 1, A-4 = 58) of the frequency the AY plays for PT3 note n.
int xmNote(int n) {
  double period = table()[n % 12] / std::pow(2.0, n / 12);
  double hz = kZxClock / (16.0 * period);
  // Tables 0 and 3 sit 0.51 semitone above a semitone at this clock; the player's +1 period corrections put the
  // played pitch just under the half (measured: nodeus GoTaY, table 0, n = 12 plays period 0x613 = XM 26).
  return (int)std::lround(12.0 * std::log2(hz / 440.0) - 0.02) + 58;
}
// ---- Grid <-> line encoding (pt3_apply). Opcodes are the ones pt3_decode.cpp reads (MM-PTxPlay.asm PD_* table).
constexpr int kGridInts = 8;  // note, instrument, volume, effTyp, eff, effTyp2, eff2, ornament: the editable cell fields
int gridVolume(int v) { return 0x10 + (v * 64 + 7) / 15; }
// Grid effect (XM numbering) shown for a PT3 effect, false when the grid has no column for it (C_ORPOS, C_ENGLS):
// those stay hidden in the line and survive re-encoding.
bool gridEffect(const pt3::Effect& e, int& typ, int& par) {
  auto clip = [](int x) { return x > 255 ? 255 : x; };
  switch (e.cmd) {
    case 9: typ = 0x0F; par = e.args[0]; return true;                       // C_DELAY: speed
    case 3: typ = 0x09; par = e.args[0]; return true;                       // C_SMPOS: sample position
    case 1: { int step = (int16_t)(e.args[1] | (e.args[2] << 8));            // C_GLISS: +step = period up = pitch down
      typ = step < 0 ? 0x01 : 0x02; par = clip(std::abs(step)); return true; }
    case 2: { int step = (int16_t)(e.args[3] | (e.args[4] << 8));            // C_PORTM: tone portamento
      typ = 0x03; par = clip(std::abs(step)); return true; }
    case 5: if (e.args[0] < 16 && e.args[1] < 16) { typ = 0x1D; par = (e.args[0] << 4) | e.args[1]; return true; }  // C_VIBRT on/off = tremor Txy
      return false;
    default: return false;
  }
}
// The PT3 effect a grid column asks for; false when PT3 has none. Delays are 1 tick (the grid has no column for them).
bool pt3Effect(int typ, int par, pt3::Effect& e) {
  e = pt3::Effect{};
  auto step = [&](int cmd, int at, int v) { e.cmd = (uint8_t)cmd; e.args[0] = 1; e.args[at] = (uint8_t)v; e.args[at + 1] = (uint8_t)(v >> 8); };
  switch (typ) {
    case 0x0F: e.cmd = 9; e.nargs = 1; e.args[0] = (uint8_t)par; return par > 0;
    case 0x09: e.cmd = 3; e.nargs = 1; e.args[0] = (uint8_t)par; return true;
    case 0x01: step(1, 1, -par); e.nargs = 3; return true;
    case 0x02: step(1, 1, par); e.nargs = 3; return true;
    case 0x03: step(2, 3, par); e.nargs = 5; return true;
    case 0x1D: e.cmd = 5; e.nargs = 2; e.args[0] = (uint8_t)(par >> 4); e.args[1] = (uint8_t)(par & 15); return true;
    default: return false;
  }
}
// Editable fields of a decoded cell, in grid form (also the layout pt3_pattern hands to TypeScript).
void gridCell(const pt3::Cell& c, int32_t* o) {
  // The grid names notes 1..96. A PT3 note above that (Penguin Adventure: 14 cells) shows blank: 97 would read as a
  // release and 98.. as no note at all. Its line byte stays, mergeCell and patchLine only write a changed field.
  int note = c.note >= 0 && c.note != pt3::kNoteRelease ? xmNote(c.note) : 0;
  o[0] = c.note == pt3::kNoteRelease ? 97 : note <= 96 ? note : 0;
  o[1] = c.sample > 0 ? c.sample : 0;
  o[2] = c.volume >= 0 ? gridVolume(c.volume) : 0;
  o[3] = o[4] = o[5] = o[6] = 0;
  int col = 0;
  for (const pt3::Effect& e : c.effects) {
    int typ, par;
    if (col < 2 && gridEffect(e, typ, par)) { o[3 + 2 * col] = typ; o[4 + 2 * col] = par; col++; }
  }
  o[7] = c.ornament;
}
bool sameGrid(const int32_t* a, const int32_t* b) { return std::equal(a, a + kGridInts, b); }
bool emptyGrid(const int32_t* g) { return !g[0] && !g[1] && !g[2] && !g[3] && !g[4] && !g[5] && !g[6] && g[7] < 0; }

// Original cell `o` with the grid fields that changed (g0 -> g) applied. Fields the grid does not show (envelope,
// noise, skip, hidden effects, effect delays of untouched columns) stay.
pt3::Cell mergeCell(const pt3::Cell& o, const int32_t* g0, const int32_t* g) {
  pt3::Cell m = o;
  if (g[0] != g0[0]) {
    m.note = pt3::kNoValue;
    if (g[0] == 97) m.note = pt3::kNoteRelease;
    else for (int n = 0; n < 96 && g[0]; n++) if (xmNote(n) == g[0]) { m.note = n; break; }
  }
  if (g[1] != g0[1]) m.sample = g[1] > 0 && g[1] < 32 ? g[1] : pt3::kNoValue;
  if (g[2] != g0[2]) {
    m.volume = pt3::kNoValue;
    if (g[2] >= 0x10) for (int v = 0, best = 1 << 30; v < 16; v++)
      if (std::abs(gridVolume(v) - g[2]) < best) { best = std::abs(gridVolume(v) - g[2]); m.volume = v; }
  }
  if (g[7] != g0[7]) m.ornament = g[7] >= 0 && g[7] < 16 ? g[7] : pt3::kNoValue;
  if (!std::equal(g + 3, g + 7, g0 + 3)) {
    std::vector<pt3::Effect> shown, kept;
    for (const pt3::Effect& e : o.effects) {
      int typ, par;
      if (shown.size() < 2 && gridEffect(e, typ, par)) shown.push_back(e); else kept.push_back(e);
    }
    for (int col = 0; col < 2; col++) {
      int typ = g[3 + 2 * col], par = g[4 + 2 * col];
      if (!typ && !par) continue;
      pt3::Effect e;
      bool same = false;
      for (const pt3::Effect& s : shown) { int t, p; gridEffect(s, t, p); if (t == typ && p == par) { e = s; same = true; break; } }
      if (same || pt3Effect(typ, par, e)) kept.push_back(e);
    }
    m.effects = kept;
  }
  return m;
}
// One line in canonical opcode order: [B1 skip] env/ornament/sample, noise, volume, effect opcodes, end byte, effect params (LIFO).
void encodeLine(const pt3::Cell& m, int skipByte, std::vector<uint8_t>& out) {
  if (skipByte >= 0) { out.push_back(0xB1); out.push_back((uint8_t)skipByte); }
  bool sampleDone = false, ornDone = false;
  if (m.envType == 0 && m.ornament >= 0 && m.sample >= 0) {
    out.push_back((uint8_t)(0xF0 + m.ornament)); out.push_back((uint8_t)(m.sample << 1)); sampleDone = ornDone = true;
  } else if (m.envType > 0 && m.sample >= 0) {
    out.push_back((uint8_t)(0x10 + m.envType)); out.push_back((uint8_t)(m.envPeriod >> 8)); out.push_back((uint8_t)m.envPeriod);
    out.push_back((uint8_t)(m.sample << 1)); sampleDone = true;
  } else if (m.envType == 0 && m.sample >= 0) {
    out.push_back(0x10); out.push_back((uint8_t)(m.sample << 1)); sampleDone = true;
  } else if (m.envType > 0 && m.envType < 15) {
    out.push_back((uint8_t)(0xB1 + m.envType)); out.push_back((uint8_t)(m.envPeriod >> 8)); out.push_back((uint8_t)m.envPeriod);
  } else if (m.envType == 0) out.push_back(0xB0);
  // shortcut: envelope shape 15 without a sample on the line has no opcode and is dropped; no PT3 tracker writes it.
  if (m.ornament >= 0 && !ornDone) out.push_back((uint8_t)(0x40 + m.ornament));
  if (m.sample >= 1 && !sampleDone) out.push_back((uint8_t)(0xD0 + m.sample));
  if (m.noise >= 0) out.push_back((uint8_t)(0x20 + m.noise));
  if (m.volume >= 1) out.push_back((uint8_t)(0xC0 + m.volume));  // volume 0 has no opcode (0xC0 is release)
  for (const pt3::Effect& e : m.effects) out.push_back(e.cmd);
  out.push_back(m.note >= 0 ? (uint8_t)(0x50 + m.note) : m.note == pt3::kNoteRelease ? 0xC0 : 0xD0);
  for (size_t i = m.effects.size(); i-- > 0;) for (int k = 0; k < m.effects[i].nargs; k++) out.push_back(m.effects[i].args[k]);
}
// Note / sample / ornament changes rewrite the line's own bytes (same length, so the note byte keeps its file
// offset); false when the change needs another layout (volume, effects, a removed sample or ornament).
bool patchLine(const pt3::Cell& o, const int32_t* g0, const int32_t* g, std::vector<uint8_t>& line) {
  if (!std::equal(g + 2, g + 7, g0 + 2)) return false;
  int params = 0;
  for (const pt3::Effect& e : o.effects) params += e.nargs;
  int endAt = (int)line.size() - 1 - params;  // the byte that ended the line: 0x50 + n, 0xC0 or 0xD0
  if (endAt < 0) return false;
  if (g[0] != g0[0]) {
    int b = g[0] == 97 ? 0xC0 : g[0] == 0 ? 0xD0 : -1;
    for (int n = 0; n < 96 && b < 0; n++) if (xmNote(n) == g[0]) b = 0x50 + n;
    if (b < 0) return false;
    line[endAt] = (uint8_t)b;
  }
  if (g[1] != g0[1]) {
    if (o.sampleOffset < 0 || g[1] < 1 || g[1] > 31) return false;
    uint8_t& b = line[o.sampleOffset - o.lineBegin];
    b = (uint8_t)(b > 0xD0 && b < 0xF0 ? 0xD0 + g[1] : g[1] << 1);
  }
  if (g[7] != g0[7]) {
    if (o.ornamentOffset < 0 || g[7] < 0 || g[7] > 15) return false;
    uint8_t& b = line[o.ornamentOffset - o.lineBegin];
    b = (uint8_t)(b >= 0xF0 ? 0xF0 + g[7] : 0x40 + g[7]);
  }
  return true;
}
// Channel stream for the edited grid `g` (rows x 3 x kGridInts) of pattern P. Unchanged lines are copied verbatim;
// changed or new lines are encoded. The running B1 skip starts at 1, as pt3_decode assumes.
std::vector<uint8_t> encodeChannel(const uint8_t* src, const pt3::Pattern& P, int ch, const int32_t* g) {
  std::vector<int> lines;
  for (int r = 0; r < P.rows; r++) {
    const int32_t* gr = g + ((size_t)r * 3 + ch) * kGridInts;
    if (r == 0 || P.cell[ch][r].lineStart || !emptyGrid(gr)) lines.push_back(r);
  }
  std::vector<uint8_t> out;
  int running = 1;
  for (size_t i = 0; i < lines.size(); i++) {
    int r = lines[i], span = (i + 1 < lines.size() ? lines[i + 1] : P.rows) - r;
    bool last = i + 1 == lines.size();
    auto fits = [&](int skip) { return skip == span || (last && ch > 0 && skip >= span); };  // B/C may run past A's end
    const pt3::Cell& o = P.cell[ch][r];
    int32_t g0[kGridInts];
    gridCell(o, g0);
    const int32_t* gr = g + ((size_t)r * 3 + ch) * kGridInts;
    std::vector<uint8_t> line;
    if (o.lineStart && o.lineBegin >= 0) line.assign(src + o.lineBegin, src + o.lineEnd);
    if (!line.empty() && (sameGrid(g0, gr) || patchLine(o, g0, gr, line))) {
      int own = o.skip == pt3::kNoValue ? -1 : (o.skip < 1 ? 256 : o.skip);
      if (own < 0 || fits(own)) {
        if (own < 0 && !fits(running)) { out.push_back(0xB1); out.push_back((uint8_t)span); running = span; }
        if (own >= 0) running = own;
        out.insert(out.end(), line.begin(), line.end());
        continue;
      }
    }
    pt3::Cell m = o.lineStart ? mergeCell(o, g0, gr) : mergeCell(pt3::Cell{}, g0, gr);
    int skipByte = -1;
    if (!fits(running)) { skipByte = span & 0xFF; running = span; }
    encodeLine(m, skipByte, out);
  }
  if (ch == 0) out.push_back(0x00);
  return out;
}
std::vector<uint8_t> g_out;
int g_lossy = 0;
void put16(std::vector<uint8_t>& v, size_t at, int x) { v[at] = (uint8_t)(x >> 8); v[at + 1] = (uint8_t)x; }
void rel(std::vector<uint8_t>& v, size_t at, size_t target) { put16(v, at, (int)(target - at)); }
}  // namespace

extern "C" {
EMSCRIPTEN_KEEPALIVE int pt3_grid_open(const uint8_t* p, int n) {
  g_mod = pt3::Module();
  g_err.clear();
  return pt3::decode(p, (size_t)n, g_mod, g_err) ? 1 : 0;
}
EMSCRIPTEN_KEEPALIVE const char* pt3_error() { return g_err.c_str(); }
EMSCRIPTEN_KEEPALIVE int pt3_positions() { return (int)g_mod.positions.size(); }
EMSCRIPTEN_KEEPALIVE int pt3_position(int k) { return g_mod.positions[k]; }
EMSCRIPTEN_KEEPALIVE int pt3_loop() { return g_mod.loopPos; }
EMSCRIPTEN_KEEPALIVE int pt3_speed() { return g_mod.speed; }
EMSCRIPTEN_KEEPALIVE int pt3_pattern_count() { return (int)g_mod.patterns.size(); }
EMSCRIPTEN_KEEPALIVE int pt3_pattern_rows(int p) { return g_mod.patterns[p].rows; }
EMSCRIPTEN_KEEPALIVE int pt3_xm_note(int n) { return xmNote(n); }
// rows x 3 channels x kCellInts int32 block for pattern p.
EMSCRIPTEN_KEEPALIVE int32_t* pt3_pattern(int p) {
  const pt3::Pattern& pat = g_mod.patterns[p];
  g_cells.assign((size_t)pat.rows * 3 * kCellInts, 0);
  for (int r = 0; r < pat.rows; r++) for (int ch = 0; ch < 3; ch++) {
    if ((size_t)r >= pat.cell[ch].size()) continue;
    const pt3::Cell& c = pat.cell[ch][r];
    int32_t* o = &g_cells[((size_t)r * 3 + ch) * kCellInts];
    int32_t g[kGridInts];
    gridCell(c, g);
    for (int k = 0; k < 7; k++) o[k] = g[k];
    o[7] = c.noteOffset;
    o[8] = g[7];
    o[9] = c.sampleOffset;
    o[10] = c.ornamentOffset;
  }
  return g_cells.data();
}
// Sample i (1..31): tick count, -1 when the module has none; loop tick. Ornament i (0..15): step count, -1 when absent; loop step.
EMSCRIPTEN_KEEPALIVE int pt3_sample_ticks(int i) { return i >= 0 && i < 32 && g_mod.samples[i].present ? (int)g_mod.samples[i].ticks.size() : -1; }
EMSCRIPTEN_KEEPALIVE int pt3_sample_loop(int i) { return i >= 0 && i < 32 ? g_mod.samples[i].loop : 0; }
EMSCRIPTEN_KEEPALIVE int pt3_ornament_len(int i) { return i >= 0 && i < 16 && g_mod.ornaments[i].present ? (int)g_mod.ornaments[i].offsets.size() : -1; }
EMSCRIPTEN_KEEPALIVE int pt3_ornament_loop(int i) { return i >= 0 && i < 16 ? g_mod.ornaments[i].loop : 0; }
// Re-encodes the pattern channels whose grid changed and returns the new module (pt3_out_size bytes); nullptr when
// the module does not decode. `grid`: count, then per pattern: song pattern index (n-th distinct pattern in position
// order), rows, rows x 3 x 8 ints (note, instrument, volume, effTyp, eff, effTyp2, eff2, ornament).
// Unchanged channels keep their bytes, so an unedited grid returns the file byte for byte. A channel stream that grows
// is written at the end of the file and its pattern table entry repointed; a stream shared with another pattern is
// copied there, so the other pattern keeps playing its own bytes.
// shortcut: the old bytes of a moved stream stay in the file as dead space (no compaction); compact if files near 64 KB.
// pt3_lossy: grid cells (of the patterns sent) that do not decode back as sent (no PT3 form for them).
EMSCRIPTEN_KEEPALIVE uint8_t* pt3_apply(const uint8_t* mod, int n, const int32_t* grid, int gridLen) {
  g_lossy = 0;
  pt3::Module m;
  std::string err;
  if (!pt3::decode(mod, (size_t)n, m, err)) return nullptr;
  g_mod = m;  // xmNote reads the note table
  std::vector<int> numbers;
  for (int p : m.positions) if (std::find(numbers.begin(), numbers.end(), p) == numbers.end()) numbers.push_back(p);
  g_out.assign(mod, mod + n);
  struct Req { int pat; const int32_t* g; };
  std::vector<Req> reqs;
  int count = gridLen > 0 ? grid[0] : 0;
  size_t k = 1;
  for (int i = 0; i < count && k + 2 <= (size_t)gridLen; i++) {
    int idx = grid[k], rows = grid[k + 1];
    const int32_t* g = grid + k + 2;
    k += 2 + (size_t)rows * 3 * kGridInts;
    if (k > (size_t)gridLen) break;
    if (idx < 0 || idx >= (int)numbers.size() || m.patterns[numbers[idx]].rows != rows) { g_lossy += rows * 3; continue; }
    reqs.push_back({numbers[idx], g});
  }
  auto range = [&](const pt3::Pattern& P, int ch) { return std::make_pair(P.at[ch], P.end[ch] + (ch == 0 ? 1 : 0)); };
  for (const Req& q : reqs) {
    const pt3::Pattern& P = m.patterns[q.pat];
    for (int ch = 0; ch < 3; ch++) {
      bool changed = false;
      for (int r = 0; r < P.rows && !changed; r++) {
        int32_t g0[kGridInts];
        gridCell(P.cell[ch][r], g0);
        changed = !sameGrid(g0, q.g + ((size_t)r * 3 + ch) * kGridInts);
      }
      if (!changed || P.at[ch] < 0) continue;
      std::vector<uint8_t> s = encodeChannel(mod, P, ch, q.g);
      auto [at, end] = range(P, ch);
      bool shared = false;
      for (size_t pi = 0; pi < m.patterns.size() && !shared; pi++) for (int c2 = 0; c2 < 3; c2++) {
        if ((int)pi == q.pat && c2 == ch) continue;
        auto [a2, e2] = range(m.patterns[pi], c2);
        if (a2 >= 0 && a2 < end && at < e2) { shared = true; break; }
      }
      if (!shared && (int)s.size() <= end - at) { std::copy(s.begin(), s.end(), g_out.begin() + at); continue; }
      if (!shared && end == (int)g_out.size()) g_out.resize(at);  // the stream is the file tail: rewrite it in place
      size_t to = g_out.size();
      g_out.insert(g_out.end(), s.begin(), s.end());
      size_t e = (size_t)m.patPtr + 6 * q.pat + 2 * ch;
      g_out[e] = (uint8_t)to; g_out[e + 1] = (uint8_t)(to >> 8);
    }
  }
  pt3::Module back;
  if (g_out.size() > 0xFFFF || !pt3::decode(g_out.data(), g_out.size(), back, err)) { g_mod = m; g_lossy = -1; return nullptr; }
  for (const Req& q : reqs) {
    const pt3::Pattern& P = back.patterns[q.pat];
    for (int r = 0; r < P.rows; r++) for (int ch = 0; ch < 3; ch++) {
      int32_t got[kGridInts];
      gridCell(P.cell[ch][r], got);
      if (!sameGrid(got, q.g + ((size_t)r * 3 + ch) * kGridInts)) g_lossy++;
    }
  }
  return g_out.data();
}
// The module as a keyboard copy: channel A holds one grid note `xm` on `sample`, with the ornament, envelope, noise base
// and volume the song first plays that sample with, for 64 rows of 255 ticks; B and C rest. pt3_out_size bytes; nullptr
// when the module does not decode, lacks the sample, or its note table has no such note.
EMSCRIPTEN_KEEPALIVE uint8_t* pt3_key(const uint8_t* mod, int n, int sample, int xm) {
  pt3::Module m;
  std::string err;
  if (!pt3::decode(mod, (size_t)n, m, err) || sample < 1 || sample > 31 || !m.samples[sample].present) return nullptr;
  g_mod = m;  // xmNote reads the note table
  pt3::Cell key;
  for (int k = 0; k < 96 && key.note < 0; k++) if (xmNote(k) == xm) key.note = k;
  if (key.note < 0) return nullptr;
  pt3::Cell now[3];  // what each channel holds, as the player keeps it from note to note
  for (pt3::Cell& c : now) { c.sample = 1; c.ornament = 0; c.volume = 15; c.envType = 0; }
  bool found = false;
  for (size_t i = 0; i < m.positions.size() && !found; i++) {
    const pt3::Pattern& P = m.patterns[m.positions[i]];
    int noise = 0;  // Ns_Base starts every pattern at 0
    for (int r = 0; r < P.rows && !found; r++) for (int ch = 0; ch < 3 && !found; ch++) {
      const pt3::Cell& c = P.cell[ch][r];
      pt3::Cell& h = now[ch];
      if (c.sample >= 0) h.sample = c.sample;
      if (c.ornament >= 0) h.ornament = c.ornament;
      if (c.volume >= 0) h.volume = c.volume;
      if (c.envType >= 0) { h.envType = c.envType; h.envPeriod = c.envPeriod; }
      if (c.noise >= 0) noise = c.noise;
      if (c.note < 0 || c.note == pt3::kNoteRelease || h.sample != sample || h.volume < 1) continue;
      found = true;
      key.ornament = h.ornament; key.volume = h.volume; key.envType = h.envType; key.envPeriod = h.envPeriod;
      key.noise = noise;
    }
  }
  if (!found) { key.ornament = 0; key.volume = 15; key.envType = 0; }
  key.sample = sample;
  g_out.assign(mod, mod + n);
  const size_t a = g_out.size();
  encodeLine(key, 64, g_out);
  g_out.push_back(0x00);
  const size_t rest = g_out.size();
  g_out.insert(g_out.end(), {0xB1, 64, 0xC0});
  if (g_out.size() > 0xFFFF) return nullptr;
  const size_t e = (size_t)m.patPtr + 6 * m.positions[0];
  for (int ch = 0; ch < 3; ch++) {
    const size_t at = ch ? rest : a;
    g_out[e + 2 * ch] = (uint8_t)at; g_out[e + 2 * ch + 1] = (uint8_t)(at >> 8);
  }
  g_out[100] = 255; g_out[101] = 1; g_out[102] = 0;  // speed, positions, loop
  g_out[202] = 0xFF;                                 // the list ends after its first position
  return g_out.data();
}
EMSCRIPTEN_KEEPALIVE int pt3_out_size() { return (int)g_out.size(); }
EMSCRIPTEN_KEEPALIVE int pt3_lossy() { return g_lossy; }
EMSCRIPTEN_KEEPALIVE void pt3_grid_close() { g_mod = pt3::Module(); g_cells.clear(); }

// ZXAYEMUL file: one song, the AY build of the Bulba player at kPt3AyLoad, the module at kPt3AyModule.
// aylet calls INIT once and INTERRUPT every 1/50 s.
EMSCRIPTEN_KEEPALIVE uint8_t* pt3_ay_build(const uint8_t* mod, int n) {
  if (n <= 0 || kPt3AyModule + n > 0x10000) return nullptr;
  std::vector<uint8_t>& v = g_ay;
  v.assign(58, 0);
  std::memcpy(&v[0], "ZXAYEMUL", 8);
  const size_t strAt = v.size();
  v.push_back(0);  // empty name / author / misc
  rel(v, 12, strAt); rel(v, 14, strAt);
  rel(v, 18, 20);                      // songs structure
  rel(v, 20, strAt); rel(v, 22, 24);   // song name, song data
  v[24] = 0; v[25] = 1; v[26] = 2; v[27] = 3;
  put16(v, 28, 0);                     // song length 0: aylet plays until stopped
  put16(v, 30, 0);
  rel(v, 34, 38); rel(v, 36, 44);      // points, addresses
  put16(v, 38, 0x7F00); put16(v, 40, kPt3AyStart); put16(v, 42, kPt3AyStart + 5);
  const size_t playerAt = v.size();
  v.insert(v.end(), kPt3AyPlayer, kPt3AyPlayer + sizeof(kPt3AyPlayer));
  const size_t modAt = v.size();
  v.insert(v.end(), mod, mod + n);
  put16(v, 44, kPt3AyLoad); put16(v, 46, (int)sizeof(kPt3AyPlayer)); rel(v, 48, playerAt);
  put16(v, 50, kPt3AyModule); put16(v, 52, n); rel(v, 54, modAt);
  put16(v, 56, 0);
  return v.data();
}
EMSCRIPTEN_KEEPALIVE int pt3_ay_size() { return (int)g_ay.size(); }
// Z80 address of the module's first byte in the .ay build: module file offset k sits at this + k in aylet memory.
EMSCRIPTEN_KEEPALIVE int pt3_ay_module_addr() { return kPt3AyModule; }
}
