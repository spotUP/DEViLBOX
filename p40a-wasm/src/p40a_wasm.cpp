// p40a_wasm.cpp - The Player 4.0A / 4.0B (.p40a/.p40b) grid decoder and edit writer.
//
// Format: public/data/format-docs/gmc/Formats.guide.txt (The Player 4.0A / 4.0B). Header, NOS 16-byte sample
// entries, pattern list of 4 track words per position (relative to the track data) ending in $FFFF, track data,
// then Protracker sample data. A track entry is 4 bytes: note*2|sample bit4, sample bits0-3|effect, value, info.
// info 1..7Fh: that many empty rows follow; >=80h: the entry is repeated 100h-info more times. First byte 80h:
// back reference, "repeat N rows from track-data offset A" (the rows produced, repeats and empty rows counted).
// The addresses in the header can be absolute (a module ripped from memory): the load base is recovered from
// the pattern list address, which must point right after the sample table.
//
// p40a_decode: patterns (one per distinct 4-track position), order, samples -> int32 buffer (layout below).
// p40a_apply: the loaded file plus the edited grid -> the file with each changed track appended at the end as
// a plain track (no references) and its pattern list words moved to it. Untouched tracks, their repeats and back
// references keep their bytes, so an unedited grid returns the file byte-identical. Cells with no P40 form are
// left as loaded and reported (pattern, channel, row, reason).
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <array>
#include <map>
#include <vector>

namespace {

constexpr int kRows = 64;
constexpr int kCellInts = 4;  // note, instrument, effTyp, eff
constexpr int kNoteBase = 36; // grid note = file note index (1 = C-1, period 856) + 36, as NRUParser/UNIC

struct Cell { int note = 0, ins = 0, eff = 0, val = 0; };
bool operator!=(const Cell& a, const Cell& b) { return a.note != b.note || a.ins != b.ins || a.eff != b.eff || a.val != b.val; }

struct Song {
  const uint8_t* d = nullptr;
  uint32_t size = 0;
  int nos = 0, nlist = 0;
  uint32_t base = 0, tda = 0, listPos = 0, sdaField = 0, sda = 0;
  std::vector<uint32_t> posKey;              // per position: the 4 track words packed (pattern identity)
  std::vector<std::array<uint16_t, 4>> pos;  // per position: track words
  std::vector<int> order;                    // position -> pattern
  std::vector<int> patPos;                   // pattern -> first position using it
  std::vector<int> patRows;                  // rows played (up to and including a B/D break)
};

uint32_t be32(const uint8_t* p) { return (uint32_t(p[0]) << 24) | (uint32_t(p[1]) << 16) | (uint32_t(p[2]) << 8) | p[3]; }
uint16_t be16(const uint8_t* p) { return uint16_t((p[0] << 8) | p[1]); }

Cell cellOf(const uint8_t* b) {
  Cell c;
  int n = b[0] >> 1;
  c.note = n ? n + kNoteBase : 0;
  c.ins = ((b[0] & 1) << 4) | (b[1] >> 4);
  int e = b[1] & 15, v = b[2];
  if (e == 8) e = 0;                                         // arpeggio is 8 in P40
  else if ((e == 5 || e == 6 || e == 10) && v >= 0x80) v = (v & 0x7f) << 4;  // A81 = A10 (slide up)
  c.eff = e; c.val = v;
  return c;
}

// The rows one track produces, read the way the replayer does; stops at `want` rows or the end of the file.
bool expand(const Song& s, uint32_t at, int want, std::vector<Cell>& out, int depth = 0) {
  if (depth > 8) return false;
  int got = 0;
  while (got < want) {
    if (at + 4 > s.size) { while (got++ < want) out.push_back(Cell()); return true; }
    const uint8_t* b = s.d + at; at += 4;
    if (b[0] & 0x80) {
      int n = b[1] < want - got ? b[1] : want - got;
      if (!expand(s, s.tda + be16(b + 2), n, out, depth + 1)) return false;
      got += n;
      continue;
    }
    Cell c = cellOf(b);
    out.push_back(c); got++;
    int extra = b[3] == 0 ? 0 : b[3] < 0x80 ? b[3] : 0x100 - b[3];
    for (int i = 0; i < extra && got < want; i++, got++) out.push_back(b[3] < 0x80 ? Cell() : c);
  }
  return true;
}

bool load(Song& s, const uint8_t* d, uint32_t size) {
  s.d = d; s.size = size;
  if (size < 20 || memcmp(d, "P40", 3) || d[3] != 'A') return false;
  s.nlist = d[5]; s.nos = d[6];
  s.listPos = 20 + 16u * s.nos;
  uint32_t tdaF = be32(d + 8), ttaF = be32(d + 12);
  s.sdaField = be32(d + 16);
  if (ttaF < s.listPos) return false;
  s.base = ttaF - s.listPos;
  s.tda = tdaF - s.base; s.sda = s.sdaField - s.base;
  if (s.tda > size || s.sda > size || s.listPos + 8u * s.nlist + 2 > size) return false;
  std::map<uint64_t, int> seen;
  for (int i = 0; i < s.nlist; i++) {
    std::array<uint16_t, 4> t;
    uint64_t key = 0;
    for (int c = 0; c < 4; c++) { t[c] = be16(d + s.listPos + 8 * i + 2 * c); key = (key << 16) | t[c]; }
    s.pos.push_back(t);
    auto it = seen.find(key);
    if (it == seen.end()) {
      int p = int(s.patPos.size());
      seen[key] = p; s.patPos.push_back(i); s.order.push_back(p);
      std::vector<Cell> ch[4];
      for (int c = 0; c < 4; c++) if (!expand(s, s.tda + t[c], kRows, ch[c])) return false;
      int rows = kRows;
      for (int r = 0; r < kRows && rows == kRows; r++)
        for (int c = 0; c < 4; c++) if (ch[c][r].eff == 0xB || ch[c][r].eff == 0xD) rows = r + 1;
      s.patRows.push_back(rows);
    } else {
      s.order.push_back(it->second);
    }
  }
  return true;
}

std::vector<int32_t> g_out;
std::vector<uint8_t> g_file;

void putCells(const Song& s, int p, std::vector<int32_t>& o) {
  const auto& t = s.pos[s.patPos[p]];
  std::vector<Cell> ch[4];
  for (int c = 0; c < 4; c++) expand(s, s.tda + t[c], s.patRows[p], ch[c]);
  for (int r = 0; r < s.patRows[p]; r++)
    for (int c = 0; c < 4; c++) { const Cell& x = ch[c][r]; o.insert(o.end(), {x.note, x.ins, x.eff, x.val}); }
}

const char* const kReasons[] = {
  "",
  "the track also plays at another place that holds different cells",
  "note outside C-1..B-3 (The Player 4 has 36 notes)",
  "instrument above 31",
  "effect or value out of range",
  "effect 8 has no Player 4 form (8 is arpeggio there)",
  "volume slide up and down at once has no Player 4 form",
};

// One cell in file form; returns 0, or the kReasons index of why it has none.
int encodeCell(const Cell& c, uint8_t* b) {
  int n = c.note ? c.note - kNoteBase : 0;
  if (n < 0 || n > 36) return 2;
  if (c.ins < 0 || c.ins > 31) return 3;
  if (c.eff < 0 || c.eff > 15 || c.val < 0 || c.val > 255) return 4;
  int e = c.eff, v = c.val;
  if (e == 8) return 5;
  if (e == 0 && v) e = 8;
  if (e == 5 || e == 6 || e == 10) {
    if ((v & 0xf0) && (v & 0x0f)) return 6;
    if (v & 0xf0) v = 0x80 | (v >> 4);
  }
  b[0] = uint8_t((n << 1) | (c.ins >> 4)); b[1] = uint8_t(((c.ins & 15) << 4) | e); b[2] = uint8_t(v); b[3] = 0;
  return 0;
}

}  // namespace

extern "C" {

// Decoded song in an int32 buffer: [nPat, nPos, order[nPos], per pattern: rows, rows*4 cells of kCellInts,
//  nos, per sample: fileOffset, lengthBytes, loopStartBytes, loopLengthBytes, volume, finetune]. 0 if not P40.
int32_t* p40a_decode(const uint8_t* d, uint32_t size) {
  Song s;
  if (!load(s, d, size)) return nullptr;
  g_out.clear();
  g_out.push_back(int32_t(s.patPos.size()));
  g_out.push_back(s.nlist);
  for (int p : s.order) g_out.push_back(p);
  for (size_t p = 0; p < s.patPos.size(); p++) { g_out.push_back(s.patRows[p]); putCells(s, int(p), g_out); }
  g_out.push_back(s.nos);
  // Sample addresses: SDA-relative (first is 0), or absolute like the header in a ripped module.
  bool absolute = s.nos > 0 && be32(d + 20) == s.sdaField;
  for (int i = 0; i < s.nos; i++) {
    const uint8_t* e = d + 20 + 16 * i;
    uint32_t a = be32(e), l = be32(e + 6);
    int32_t off = int32_t(s.sda + (absolute ? a - s.sdaField : a));
    int32_t loop = int32_t(s.sda + (absolute ? l - s.sdaField : l)) - off;
    g_out.insert(g_out.end(), {off, 2 * be16(e + 4), loop, 2 * be16(e + 10), e[15], be16(e + 12)});
  }
  return g_out.data();
}
int32_t p40a_decode_len() { return int32_t(g_out.size()); }

// grid: [nPat, per pattern: rows, rows*4 cells of kCellInts] in p40a_decode's pattern order.
// Returns 1 and the file in p40a_out; refusals in p40a_refused as [pattern, channel, row, reason index].
int p40a_apply(const uint8_t* d, uint32_t size, const int32_t* grid, int32_t len) {
  Song s;
  g_out.clear();
  if (!load(s, d, size) || len < 1 || grid[0] != int32_t(s.patPos.size())) return 0;
  // The wanted rows of each track word (first use wins; a different second use is refused).
  struct Want { std::vector<Cell> rows; bool changed = false; };
  std::map<uint16_t, Want> want;
  int at = 1;
  for (size_t p = 0; p < s.patPos.size(); p++) {
    if (at >= len || grid[at] != s.patRows[p]) return 0;
    int rows = grid[at++];
    if (at + rows * 4 * kCellInts > len) return 0;
    const auto& t = s.pos[s.patPos[p]];
    std::vector<Cell> orig[4];
    for (int c = 0; c < 4; c++) expand(s, s.tda + t[c], rows, orig[c]);
    for (int c = 0; c < 4; c++) {
      std::vector<Cell> mine(rows);
      for (int r = 0; r < rows; r++) {
        const int32_t* g = grid + at + (r * 4 + c) * kCellInts;
        mine[r] = {g[0], g[1], g[2], g[3]};
      }
      bool changed = false;
      for (int r = 0; r < rows; r++) if (mine[r] != orig[c][r]) changed = true;
      auto it = want.find(t[c]);
      if (it == want.end()) { want[t[c]] = {mine, changed}; continue; }
      Want& w = it->second;
      for (int r = 0; r < rows && r < int(w.rows.size()); r++)
        if (mine[r] != w.rows[r]) g_out.insert(g_out.end(), {int32_t(p), c, r, 1});
      if (rows > int(w.rows.size())) { w.rows.insert(w.rows.end(), mine.begin() + w.rows.size(), mine.end()); }
      w.changed = w.changed || changed;
    }
    at += rows * 4 * kCellInts;
  }
  // Encode each changed track as plain entries; unencodable cells keep their loaded value and are reported.
  std::vector<uint8_t> tracks;
  std::map<uint16_t, uint16_t> moved;
  // New tracks go after the end of the file: the samples and every byte a track reads past its own end (a
  // track can run into the sample data, and the replayer plays what it finds there) stay where they were.
  uint32_t trackEnd = size;
  for (auto& [word, w] : want) {
    if (!w.changed) continue;
    std::vector<Cell> orig;
    expand(s, s.tda + word, int(w.rows.size()), orig);
    std::vector<uint8_t> enc;
    for (size_t r = 0; r < w.rows.size(); r++) {
      uint8_t b[4];
      int why = encodeCell(w.rows[r], b);
      if (why) {
        // report against every place this track plays
        for (size_t p = 0; p < s.patPos.size(); p++)
          for (int c = 0; c < 4; c++)
            if (s.pos[s.patPos[p]][c] == word && int(r) < s.patRows[p]) g_out.insert(g_out.end(), {int32_t(p), c, int32_t(r), why});
        encodeCell(orig[r], b);
      }
      bool empty = !b[0] && !b[1] && !b[2];
      if (empty && !enc.empty() && enc.back() < 0x7f) { enc.back()++; continue; }
      enc.insert(enc.end(), b, b + 4);
    }
    uint32_t off = trackEnd + uint32_t(tracks.size()) - s.tda;
    if (off > 0xffff) return 0;
    moved[word] = uint16_t(off);
    tracks.insert(tracks.end(), enc.begin(), enc.end());
  }
  g_file.assign(d, d + size);
  g_file.insert(g_file.end(), tracks.begin(), tracks.end());
  for (int i = 0; i < s.nlist; i++)
    for (int c = 0; c < 4; c++) {
      auto it = moved.find(s.pos[i][c]);
      if (it != moved.end()) { g_file[s.listPos + 8 * i + 2 * c] = it->second >> 8; g_file[s.listPos + 8 * i + 2 * c + 1] = it->second & 0xff; }
    }
  return 1;
}
uint8_t* p40a_out() { return g_file.data(); }
int32_t p40a_out_size() { return int32_t(g_file.size()); }
int32_t* p40a_refused() { return g_out.data(); }
int32_t p40a_refused_len() { return int32_t(g_out.size()); }
const char* p40a_reason(int32_t i) { return i > 0 && i < int32_t(sizeof kReasons / sizeof *kReasons) ? kReasons[i] : ""; }

}  // extern "C"
