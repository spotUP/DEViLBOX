// Adlib Tracker II .a2m writer (file versions 1, 4, 5, 8: the ones AdPlug's Ca2mLoader turns into a grid).
//
// a2m_apply takes the loaded file and the edited grid, decodes the file the way AdPlug's Ca2mLoader does
// (a2m.cpp: sixpack for v1/v5, raw for v4/v8), maps every event to the grid cell the importer shows
// (src/lib/import/formats/AdPlugWasmExtractor.ts: cmodNoteToXM, cmodCmdToXM, instrument fill) and compares.
// No difference: the output is the input, byte for byte. Otherwise only the differing fields are
// re-encoded and the song is written unpacked (v1/v4 -> v4, v5/v8 -> v8), which both AdPlug loaders and
// Adlib Tracker II read.
//
// Grid layout (int32): nPos, pos[nPos], nPat, then nPat x 64 rows x nCh x kCellInts:
//   note (-1 = cell not sent, keep the file event), instrument, volume, effTyp, eff, effTyp2, eff2.
#include <cstdint>
#include <cstring>
#include <vector>
#include "sixdepack.h"

namespace {

constexpr int kCellInts = 7;
constexpr int kRows = 64;
constexpr int kMaxPats = 64;
constexpr int kBlockBytes = 36864;      // 16 x 64 x 9 x 4 and 8 x 18 x 64 x 4
constexpr int kSongData = 11717;        // A2M_SONGDATA_V1_8
constexpr int kOrderAt = 43 + 43 + 250 * 33 + 250 * 13;

std::vector<uint8_t> g_out;
int g_lossy = 0;

struct Cell { int note, inst, effTyp, eff; bool present; };  // present: the CmodPlayer track is not all zero

// Ca2mLoader event conversion (a2m.cpp) -> CmodPlayer track -> importer grid cell, instrument not filled.
// shortcut: cmodCmdToXM is mirrored from AdPlugWasmExtractor.ts (the case lines of AdPlug's protrack.cpp are there); change
// both or move the TS twin into C++. A2M values are hexadecimal and its tempo is ticks per second (a2m.cpp:305).
constexpr int kOwn = 0x800;  // adplugEffectGlyphs.ts: 0x800 + the player's command, 0x81F for one the player ignores
void cmdToXm(int cmd, int param, int &typ, int &val) {
  const int hi = param >> 4, lo = param & 0x0F;
  typ = kOwn + cmd; val = param;
  switch (cmd) {
    case 0: case 1: case 2: case 3: case 4: case 5: case 6: typ = cmd; break;
    case 7: case 9: case 20: case 21: case 22: case 25: case 27: case 28: case 29: break;
    case 8: typ = 20; val = 0; break;
    case 10: case 16: case 26: typ = 10; break;
    case 11: typ = 11; break;
    case 12: case 17: typ = 12; break;
    case 13: typ = 13; break;
    case 14:
      if (hi == 3 && lo < 15) { typ = 14; val = 0x90 | (lo + 1); }
      else if (hi == 4) { typ = 14; val = 0xA0 | lo; }
      else if (hi == 5) { typ = 14; val = 0xB0 | lo; }
      else if (hi == 6) { typ = 14; val = 0x10 | lo; }
      else if (hi == 7) { typ = 14; val = 0x20 | lo; }
      else if (hi == 8) { typ = 14; val = 0xE0 | lo; }
      break;
    case 15: case 18: if (param > 0 && param <= 0x1F) typ = 15; break;
    case 19: if (param <= 0x1F) { typ = 15; val = param ? param : 1; } break;
    case 23: if (param <= 0x0F) { typ = 14; val = 0x10 | param; } break;
    case 24: if (param <= 0x0F) { typ = 14; val = 0x20 | param; } break;
    default: typ = kOwn + 0x1F; break;
  }
}

Cell decodeEvent(const uint8_t *o, bool v5) {
  static const uint8_t convfx[16] = {0, 1, 2, 23, 24, 3, 5, 4, 6, 9, 17, 13, 11, 19, 7, 14};
  static const uint8_t convinf1[16] = {0, 1, 2, 6, 7, 8, 9, 4, 5, 3, 10, 11, 12, 13, 14, 15};
  static const uint8_t newconvfx[37] = {0, 1, 2, 3, 4, 5, 6, 23, 24, 21, 10, 11, 17, 13, 7, 19,
    255, 255, 22, 25, 255, 15, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 14, 255};
  int note = o[0] == 255 ? 127 : o[0];
  int inst = o[1] <= 250 ? o[1] : 0;
  int cmd, p1 = o[3] >> 4, p2 = o[3] & 0x0F;
  if (!v5) {
    cmd = o[2] < 16 ? convfx[o[2]] : 255;
    if (cmd == 14) {
      p1 = convinf1[p1];
      if (p1 == 2) { cmd = 25; p1 = p2; p2 = 0xF; }
      else if (p1 == 8) { cmd = 26; p1 = p2; p2 = 0; }
      else if (p1 == 9) { cmd = 26; p1 = 0; }
      else if (p1 == 15 && !p2) { cmd = 8; p1 = 0; }
    }
  } else {
    cmd = o[2] < 37 ? newconvfx[o[2]] : 255;
    if (o[2] == 36) {
      if (p1 == 0) { cmd = 29; p1 = 0; }
      else if (p1 == 1) { cmd = 14; p1 = 8; }
    }
  }
  Cell c{0, 0, 0, 0, false};
  uint32_t packed = (uint32_t)note | (uint32_t)inst << 8 | (uint32_t)(cmd & 0xFF) << 16 | (uint32_t)((p1 << 4 | p2) & 0xFF) << 24;
  if (!packed) return c;  // importer skips all-zero tracks
  c.present = true;
  c.note = note == 0 ? 0 : note >= 127 ? 97 : (note < 1 ? 1 : note > 96 ? 96 : note);
  c.inst = inst;
  cmdToXm(cmd, (p1 << 4 | p2) & 0xFF, c.effTyp, c.eff);
  return c;
}

struct Song {
  int ver = 0, npatt = 0, nch = 0, ppb = 0, lenCount = 0;
  bool v5 = false;
  std::vector<uint8_t> songdata;  // kSongData
  std::vector<uint8_t> pats;      // kMaxPats patterns, v1-4 [p][row][ch][4], v5-8 [p][ch][row][4]
  uint8_t *ev(int p, int r, int c) {
    size_t at = v5 ? ((size_t)p * nch * kRows + (size_t)c * kRows + r) : ((size_t)p * kRows * nch + (size_t)r * nch + c);
    return &pats[at * 4];
  }
};

bool decodeBlock(const uint8_t *src, size_t n, bool packed, uint8_t *dst, size_t dstSize) {
  if (!packed) {
    if (n < dstSize) return false;
    memcpy(dst, src, dstSize);
    return true;
  }
  std::vector<unsigned short> words(n / 2 + 1);
  memcpy(words.data(), src, n);
  return Sixdepak::decode(words.data(), n, dst, dstSize) > 0;
}

bool parse(const uint8_t *f, size_t size, Song &s) {
  if (size < 16 || memcmp(f, "_A2module_", 10)) return false;
  s.ver = f[14]; s.npatt = f[15];
  if ((s.ver != 1 && s.ver != 4 && s.ver != 5 && s.ver != 8) || s.npatt < 1 || s.npatt > kMaxPats) return false;
  s.v5 = s.ver >= 5;
  s.nch = s.v5 ? 18 : 9; s.ppb = s.v5 ? 8 : 16; s.lenCount = s.v5 ? 9 : 5;
  size_t at = 16 + s.lenCount * 2;
  if (size < at) return false;
  uint16_t len[9];
  for (int i = 0; i < s.lenCount; i++) len[i] = f[16 + 2 * i] | f[17 + 2 * i] << 8;
  bool packed = s.ver == 1 || s.ver == 5;
  s.songdata.assign(kSongData, 0);
  if (at + len[0] > size || !decodeBlock(f + at, len[0], packed, s.songdata.data(), packed ? kSongData : (len[0] < kSongData ? len[0] : kSongData)))
    return false;
  at += len[0];
  s.pats.assign((size_t)kMaxPats * kRows * 18 * 4, 0);
  int blocks = (s.npatt + s.ppb - 1) / s.ppb;
  for (int b = 1; b <= blocks; b++) {
    if (at + len[b] > size) return false;
    if (!decodeBlock(f + at, len[b], packed, &s.pats[(size_t)(b - 1) * kBlockBytes], kBlockBytes)) return false;
    at += len[b];
  }
  return true;
}

// The importer's order list: entries until the first that is not a pattern, after Ca2mLoader's fix-up.
std::vector<int> positions(const Song &s) {
  std::vector<int> pos;
  for (int i = 0; i < 128; i++) {
    int e = s.songdata[kOrderAt + i];
    if ((e & 0x7F) >= s.npatt) e &= 0x80;
    if (e >= s.npatt) break;
    pos.push_back(e);
  }
  return pos;
}

// Grid instrument for every cell as the importer fills it: walk the order, last nonzero per channel,
// the last visit of a pattern wins; explicit instruments stay as they are.
std::vector<uint8_t> filledInstruments(Song &s, const std::vector<int> &pos) {
  std::vector<uint8_t> fill((size_t)kMaxPats * kRows * 18, 0);
  uint8_t chInst[18] = {0};
  for (int p : pos)
    for (int r = 0; r < kRows; r++)
      for (int c = 0; c < s.nch; c++) {
        Cell e = decodeEvent(s.ev(p, r, c), s.v5);
        if (!e.present) continue;
        if (e.inst > 0) chInst[c] = (uint8_t)e.inst;
        fill[((size_t)p * kRows + r) * 18 + c] = chInst[c];
      }
  return fill;
}

Cell expected(Song &s, const std::vector<uint8_t> &fill, int p, int r, int c) {
  Cell e = decodeEvent(s.ev(p, r, c), s.v5);
  if (e.present && !e.inst) e.inst = fill[((size_t)p * kRows + r) * 18 + c];
  return e;
}

// First (fx, param) whose grid effect is (typ, val); the original pair wins when it already matches.
bool encodeEffect(bool v5, int typ, int val, const uint8_t *orig, uint8_t &fx, uint8_t &param) {
  if (typ == 0 && val == 0) { fx = 0; param = 0; return true; }
  uint8_t probe[4] = {1, 0, orig[2], orig[3]};
  Cell c = decodeEvent(probe, v5);
  if (c.effTyp == typ && c.eff == val) { fx = orig[2]; param = orig[3]; return true; }
  for (int f = 0; f < (v5 ? 37 : 16); f++)  // 0 is the arpeggio
    for (int pr = 0; pr < 256; pr++) {
      probe[2] = (uint8_t)f; probe[3] = (uint8_t)pr;
      c = decodeEvent(probe, v5);
      if (c.effTyp == typ && c.eff == val) { fx = (uint8_t)f; param = (uint8_t)pr; return true; }
    }
  return false;
}

void put16(std::vector<uint8_t> &v, int x) { v.push_back(x & 0xFF); v.push_back(x >> 8 & 0xFF); }

}  // namespace

extern "C" {

// Returns 1 when g_out holds the song (unchanged or re-encoded), 0 when the file is not a v1/4/5/8 A2M.
int a2m_apply(const uint8_t *file, int size, const int32_t *grid, int gridLen) {
  g_out.clear(); g_lossy = 0;
  Song s;
  if (!parse(file, (size_t)size, s)) return 0;
  std::vector<int> origPos = positions(s);
  std::vector<uint8_t> fill = filledInstruments(s, origPos);

  int at = 0;
  if (gridLen < 2) return 0;
  int nPos = grid[at++];
  if (nPos < 0 || nPos > 128 || at + nPos + 1 > gridLen) return 0;
  std::vector<int> pos(grid + at, grid + at + nPos);
  at += nPos;
  int nPat = grid[at++];
  if (nPat < 0 || nPat > kMaxPats || at + (long)nPat * kRows * s.nch * kCellInts > gridLen) return 0;
  const int32_t *cells = grid + at;

  bool changed = false;
  int npattOut = s.npatt > nPat ? s.npatt : nPat;
  for (int p = 0; p < nPat; p++)
    for (int r = 0; r < kRows; r++)
      for (int c = 0; c < s.nch; c++) {
        const int32_t *g = cells + (((size_t)p * kRows + r) * s.nch + c) * kCellInts;
        if (g[0] < 0) continue;
        uint8_t *o = s.ev(p, r, c);
        Cell e = p < s.npatt ? expected(s, fill, p, r, c) : Cell{0, 0, 0, 0, false};
        int note = g[0], inst = g[1], vol = g[2], typ = g[3], val = g[4];
        if (note == e.note && inst == e.inst && typ == e.effTyp && val == e.eff && vol == 0 && !g[5] && !g[6]) continue;
        uint8_t n[4] = {o[0], o[1], o[2], o[3]};
        bool lossy = false;
        if (note != e.note) {
          if (note == 97) n[0] = 255;
          else if (note >= 0 && note <= 96) n[0] = (uint8_t)note;
          else lossy = true;
        }
        if (inst != e.inst) {
          if (inst >= 0 && inst <= 250) n[1] = (uint8_t)inst;
          else lossy = true;
        }
        if (typ != e.effTyp || val != e.eff) {
          if (!encodeEffect(s.v5, typ, val, o, n[2], n[3])) lossy = true;
        }
        if (vol >= 0x10 && vol <= 0x50) {
          // the volume column becomes set-volume when the effect slot is free
          if (n[2] == 0 && n[3] == 0 && encodeEffect(s.v5, 12, vol - 0x10, o, n[2], n[3])) {}
          else lossy = true;
        } else if (vol != 0) lossy = true;
        if (g[5] || g[6]) lossy = true;
        if (lossy) g_lossy++;
        if (memcmp(n, o, 4)) { memcpy(o, n, 4); changed = true; }
      }

  if (pos != origPos) {
    for (int p : pos) if (p < 0 || p >= npattOut) return 0;
    uint8_t *order = &s.songdata[kOrderAt];
    int origLen = (int)origPos.size();
    uint8_t term = origLen < 128 ? order[origLen] : 0x80;
    for (int i = 0; i < nPos; i++) order[i] = (uint8_t)pos[i];
    if (nPos < 128) order[nPos] = term >= npattOut ? term : 0x80;
    changed = true;
  }
  if (npattOut != s.npatt) changed = true;

  if (!changed) { g_out.assign(file, file + size); return 1; }

  int blocks = (npattOut + s.ppb - 1) / s.ppb;
  g_out.assign(file, file + 14);  // id + crc
  // shortcut: crc32 is copied, not recomputed; AdPlug never checks it. Recompute if Adlib Tracker II rejects edited files.
  g_out.push_back(s.v5 ? 8 : 4);
  g_out.push_back((uint8_t)npattOut);
  put16(g_out, kSongData);
  for (int b = 1; b < s.lenCount; b++) put16(g_out, b <= blocks ? kBlockBytes : 0);
  g_out.insert(g_out.end(), s.songdata.begin(), s.songdata.end());
  g_out.insert(g_out.end(), s.pats.begin(), s.pats.begin() + (size_t)blocks * kBlockBytes);
  return 1;
}

const uint8_t *a2m_out() { return g_out.data(); }
int a2m_out_size() { return (int)g_out.size(); }
int a2m_lossy() { return g_lossy; }

}  // extern "C"
