// Epic MegaGames MASI new PSM (.psm, "PSM " + "FILE") writer: re-encodes the PBOD pattern chunks of the loaded module
// from the edited grid.
//
// The grid the app shows has one pattern per PBOD pattern number (PSMParser.ts _parseNewPSM). This writer decodes every
// PBOD exactly as the parser does. A PBOD whose decoded cells equal the edited grid is copied verbatim; in a changed
// PBOD every row whose cells are unchanged keeps its original bytes, and in a changed row every unchanged channel keeps
// its original event bytes. Only edited cells are encoded anew, with the (command, parameter) pair the parser decodes back
// to exactly the edited effect. Every other chunk (SONG, DSMP, TITL, ...) is copied verbatim, so an unedited song comes
// back byte-identical. An edited order list is written into the OPLH (one SONG only): order entries are replaced in
// place, surplus ones dropped from the end, new ones added after the last; other opcodes stay as they are. TypeScript (src/lib/export/PSMExporter.ts) only
// copies numbers in and out.
#include <algorithm>
#include <cstdint>
#include <cstring>
#include <string>
#include <vector>

namespace {

constexpr int kCellInts = 5;  // note, instrument, volume, effTyp, eff (PSMExporter.ts CELL_INTS)

struct Cell { int note = 0, instrument = 0, volume = 0, effTyp = 0, eff = 0; };
bool operator==(const Cell& a, const Cell& b) {
  return a.note == b.note && a.instrument == b.instrument && a.volume == b.volume && a.effTyp == b.effTyp && a.eff == b.eff;
}
bool operator!=(const Cell& a, const Cell& b) { return !(a == b); }

std::string g_error;
std::vector<uint8_t> g_out;
int g_dropped = 0;     // edited notes / effects new PSM has no encoding for
int g_unwritten = 0;   // edited cells in patterns the file holds no PBOD for
int g_ordersIgnored = 0;

int u16(const uint8_t* p) { return p[0] | (p[1] << 8); }
uint32_t u32(const uint8_t* p) { return p[0] | (p[1] << 8) | (p[2] << 16) | (uint32_t(p[3]) << 24); }
void set32(uint8_t* p, uint32_t v) { p[0] = v & 0xFF; p[1] = (v >> 8) & 0xFF; p[2] = (v >> 16) & 0xFF; p[3] = v >> 24; }

// PSMParser.ts readPSMPatternIndex.
int patternIndex(const uint8_t* src, int size, int pos, bool& sinaria, int& consumed) {
  consumed = 0;
  if (pos + 4 > size) return 0;
  const bool patt = std::memcmp(src + pos, "PATT", 4) == 0;
  if (patt) sinaria = true;
  consumed = patt ? 8 : 4;
  if (patt && pos + 8 > size) return 0;
  int n = 0; bool any = false;
  for (int i = patt ? 4 : 1; i < (patt ? 8 : 4); i++) {
    const int c = src[pos + i];
    if (c < '0' || c > '9') break;
    n = n * 10 + (c - '0'); any = true;
  }
  return any ? n : 0;
}

// PSMParser.ts convertNewPSMNote.
int decodeNote(int raw, bool sinaria) {
  if (sinaria) return raw < 85 ? raw + 24 : 0;
  if (raw == 0xFF) return 121;
  if (raw >= 129) return 0;
  return std::max(1, std::min(120, (raw & 0x0F) + 12 * (raw >> 4) + 1));
}

int porta(int p, bool sinaria) { return sinaria ? p : p < 4 ? (p | 0xF0) : (p >> 2); }

// PSMParser.ts convertNewPSMEffect (position jump param / 2 truncates, as HEAP32 does with the parser's value).
// Returns the extra bytes after (cmd, param).
int decodeEffect(int cmd, int p, bool s, int& effTyp, int& eff) {
  effTyp = 0; eff = 0;
  switch (cmd) {
    case 0x01: effTyp = 0x0A; eff = s ? ((p << 4) | 0x0F) : (((p & 0x1E) << 3) | 0x0F); break;
    case 0x02: effTyp = 0x0A; eff = s ? (0xF0 & (p << 4)) : (0xF0 & (p << 3)); break;
    case 0x03: effTyp = 0x0A; eff = s ? (p | 0xF0) : (0xF0 | (p >> 1)); break;
    case 0x04: effTyp = 0x0A; eff = s ? (p & 0x0F) : p < 2 ? (p | 0xF0) : ((p >> 1) & 0x0F); break;
    case 0x0B: effTyp = 0x01; eff = 0xF0 | porta(p, s); break;
    case 0x0C: effTyp = 0x01; eff = porta(p, s); break;
    case 0x0D: effTyp = 0x02; eff = 0xF0 | porta(p, s); break;
    case 0x0E: effTyp = 0x02; eff = porta(p, s); break;
    case 0x0F: effTyp = 0x03; eff = s ? p : (p >> 2); break;
    case 0x10: effTyp = 0x05; eff = p & 0xF0; break;
    case 0x11: effTyp = 0x13; eff = 0x10 | (p & 0x01); break;
    case 0x12: effTyp = 0x05; eff = (p >> 4) & 0x0F; break;
    case 0x15: effTyp = 0x04; eff = p; break;
    case 0x16: effTyp = 0x13; eff = 0x30 | (p & 0x0F); break;
    case 0x17: effTyp = 0x06; eff = 0xF0 | p; break;
    case 0x18: effTyp = 0x06; eff = p; break;
    case 0x1F: effTyp = 0x07; eff = p; break;
    case 0x20: effTyp = 0x13; eff = 0x40 | (p & 0x0F); break;
    case 0x29: effTyp = 0x09; eff = p; return 2;
    case 0x2A: effTyp = 0x1B; eff = p; break;
    case 0x2B: effTyp = 0x13; eff = 0xC0 | (p & 0x0F); break;
    case 0x2C: effTyp = 0x13; eff = 0xD0 | (p & 0x0F); break;
    case 0x33: effTyp = 0x0B; eff = p / 2; return 1;
    case 0x34: effTyp = 0x0D; eff = 0; break;
    case 0x35: effTyp = 0x13; eff = 0xB0 | (p & 0x0F); break;
    case 0x36: effTyp = 0x13; eff = 0xE0 | (p & 0x0F); break;
    case 0x3D: case 0x3E: effTyp = 0x0F; eff = p; break;
    case 0x47: effTyp = 0x00; eff = p; break;
    case 0x48: effTyp = 0x13; eff = 0x20 | (p & 0x0F); break;
    case 0x49: effTyp = 0x13; eff = 0x80 | (p & 0x0F); break;
  }
  return 0;
}

// The first (cmd, param) the parser decodes to exactly (effTyp, eff); false when none does.
bool encodeEffect(int effTyp, int eff, bool s, int& cmd, int& param) {
  for (int c = 1; c <= 0x49; c++) {
    for (int p = 0; p < 256; p++) {
      if (c == 0x33 && (p & 1)) continue;  // the parser halves it: an odd value is not an integer row
      int t, e;
      decodeEffect(c, p, s, t, e);
      if ((t || e) && t == effTyp && e == eff) { cmd = c; param = p; return true; }
    }
  }
  return false;
}

struct Event { int channel, start, end; };
struct Row { int start = 0, end = 0; std::vector<Event> events; };  // start/end span the size word and the events
struct Pbod { int chunkOff, chunkEnd, bodyOff, rowsOff, numRows, patIndex; std::vector<Row> rows; std::vector<std::vector<Cell>> cells; };

// One PBOD, decoded as PSMParser.ts does: cells[row][channel], plus where each row and each event sits.
bool decodePbod(const uint8_t* src, int size, int chunkOff, int chunkSize, int numChannels, bool sinaria, Pbod& out) {
  out.chunkOff = chunkOff; out.chunkEnd = chunkOff + 8 + chunkSize; out.bodyOff = chunkOff + 8;
  int pp = out.bodyOff;
  if (chunkSize < 8 || int(u32(src + pp)) != chunkSize) return false;
  pp += 4;
  bool sin = sinaria; int consumed;
  out.patIndex = patternIndex(src, size, pp, sin, consumed);
  pp += consumed;
  if (pp + 2 > size) return false;
  out.numRows = u16(src + pp);
  out.rowsOff = pp;
  pp += 2;
  const int rows = std::min(out.numRows, 256);
  if (rows == 0) return false;
  out.cells.assign(rows, std::vector<Cell>(numChannels));
  out.rows.assign(rows, Row{});
  for (int r = 0; r < rows; r++) {
    if (pp + 2 > size) break;
    Row& row = out.rows[r];
    row.start = pp;
    const int rowSize = u16(src + pp);
    pp += 2;
    row.end = pp;
    if (rowSize <= 2) continue;
    const int rowEnd = pp + rowSize - 2;
    if (rowEnd > size) { row.end = row.start; break; }
    while (pp + 2 <= rowEnd) {
      const int start = pp, flags = src[pp], ch = std::min<int>(src[pp + 1], numChannels - 1);
      pp += 2;
      Cell& c = out.cells[r][ch];
      if ((flags & 0x80) && pp < rowEnd) c.note = decodeNote(src[pp++], sinaria);
      if ((flags & 0x40) && pp < rowEnd) c.instrument = src[pp++] + 1;
      if ((flags & 0x20) && pp < rowEnd) c.volume = (std::min<int>(src[pp++], 127) + 2) / 2;  // Math.round((v + 1) / 2)
      if ((flags & 0x10) && pp + 2 <= rowEnd) {
        pp += 2 + decodeEffect(src[pp], src[pp + 1], sinaria, c.effTyp, c.eff);
        if (pp > rowEnd) pp = rowEnd;
      }
      row.events.push_back({ch, start, pp});
    }
    row.end = rowEnd;
    pp = rowEnd;
  }
  return true;
}

// One edited cell as a new PSM event (flags, channel, note, instrument, volume, effect).
void encodeEvent(std::vector<uint8_t>& o, int ch, const Cell& c, bool sinaria) {
  int flags = 0, note = -1, cmd = 0, param = 0;
  if (c.note == 121 || c.note == 97) note = sinaria ? -1 : 0xFF;
  else if (c.note >= 1 && c.note <= 120) {
    if (sinaria) note = c.note >= 24 && c.note - 24 < 85 ? c.note - 24 : -1;
    else { note = ((c.note - 1) / 12) << 4 | ((c.note - 1) % 12); if (note >= 129) note = -1; }  // decodeNote reads >= 129 as empty
  }
  if (c.note && note < 0) g_dropped++;
  if (note >= 0) flags |= 0x80;
  if (c.instrument >= 1 && c.instrument <= 256) flags |= 0x40;
  if (c.volume >= 1) flags |= 0x20;
  const bool fx = (c.effTyp || c.eff) && encodeEffect(c.effTyp, c.eff, sinaria, cmd, param);
  if ((c.effTyp || c.eff) && !fx) g_dropped++;
  if (fx) flags |= 0x10;
  if (!flags) return;
  o.push_back(flags); o.push_back(ch);
  if (flags & 0x80) o.push_back(note);
  if (flags & 0x40) o.push_back(c.instrument - 1);
  if (flags & 0x20) o.push_back(std::min(c.volume, 64) * 2 - 1);
  if (fx) {
    o.push_back(cmd); o.push_back(param);
    if (cmd == 0x29) { o.push_back(0); o.push_back(0); }
    if (cmd == 0x33) o.push_back(0);
  }
}

}  // namespace

extern "C" {

const char* psm_error() { return g_error.c_str(); }
const uint8_t* psm_out() { return g_out.data(); }
int psm_out_size() { return int(g_out.size()); }
int psm_dropped_effects() { return g_dropped; }
int psm_unwritten_cells() { return g_unwritten; }
int psm_orders_ignored() { return g_ordersIgnored; }

// src: the loaded module. cells: per pattern, per channel, per row kCellInts ints. patRows: rows per pattern.
// positions: the song's order list. Returns 1 and fills psm_out, or 0 with psm_error.
int psm_export(const uint8_t* src, int size, const int32_t* cells, int numPatterns, int numChannelsIn,
               const int32_t* patRows, const int32_t* positions, int numPositions) {
  g_error.clear(); g_out.clear(); g_dropped = 0; g_unwritten = 0; g_ordersIgnored = 0;
  if (size < 12 || std::memcmp(src, "PSM ", 4) != 0 || std::memcmp(src + 8, "FILE", 4) != 0) { g_error = "not a new PSM module"; return 0; }

  // Top-level chunks, the channel count and the order list, as PSMParser.ts reads them.
  std::vector<std::pair<int, int>> pbods;  // chunk offset, chunk size
  int numChannels = 0;
  bool sinaria = false;
  std::vector<int> orders;
  std::vector<std::pair<int, int>> orderOps;  // start (the 0x01 byte), end of each order entry in orders
  int oplhCount = 0, songOff = 0, songEnd = 0, oplhOff = 0, oplhEnd = 0;
  for (int pos = 12; pos + 8 <= size;) {
    const uint32_t csize = u32(src + pos + 4);
    if (std::memcmp(src + pos, "PBOD", 4) == 0) pbods.push_back({pos, int(csize)});
    if (std::memcmp(src + pos, "SONG", 4) == 0 && pos + 8 + 11 <= size) {
      const int sc = pos + 8;
      numChannels = std::max<int>(numChannels, src[sc + 10]);
      const int subEnd = std::min<int>(size, sc + int(csize));
      for (int sub = sc + 11; sub + 8 <= subEnd;) {
        const int ssize = int(u32(src + sub + 4));
        if (std::memcmp(src + sub, "OPLH", 4) == 0 && ssize >= 9) {
          int sp = sub + 8 + 2;
          const int end = std::min(size, sub + 8 + ssize);
          oplhCount++; songOff = pos; songEnd = std::min(size, pos + 8 + int(csize)); oplhOff = sub; oplhEnd = end;
          while (sp < end) {
            const int op = src[sp++];
            if (op == 0) break;
            int consumed = 0;
            if (op == 0x01) {
              const int p = patternIndex(src, size, sp, sinaria, consumed); sp += consumed;
              if (p < 0xFE) { orders.push_back(p); orderOps.push_back({sp - consumed - 1, sp}); }
            }
            else if (op == 0x02) sp += 4;
            else if (op == 0x03) sp += 3;
            else if (op == 0x04 || op == 0x05 || op == 0x0E) sp += 2;
            else if (op == 0x06 || op == 0x07 || op == 0x08) sp += 1;
            else if (op == 0x0C) sp += 6;
            else if (op == 0x0D) sp += 3;
            else break;
          }
        }
        sub += 8 + ssize;
      }
    }
    pos += 8 + int(csize);
  }
  if (numChannels < 1 || numChannels > 64) { g_error = "no SONG chunk with a channel count"; return 0; }
  if (numChannelsIn != numChannels) { g_error = "the channel count differs from the module's"; return 0; }
  bool ordersChanged = numPositions != int(orders.size());
  for (int k = 0; k < numPositions && !ordersChanged; k++) if (positions[k] != orders[k]) ordersChanged = true;

  // The grid shows the last PBOD of each pattern number.
  std::vector<Pbod> decoded;
  std::vector<int> owner(numPatterns, -1);
  for (const auto& pb : pbods) {
    Pbod d;
    if (!decodePbod(src, size, pb.first, pb.second, numChannels, sinaria, d)) continue;
    if (d.patIndex < numPatterns) owner[d.patIndex] = int(decoded.size());
    decoded.push_back(std::move(d));
  }

  // The new SONG chunk when the order list changed (empty = unchanged). An order entry names a pattern by the ID its
  // PBOD carries, so every position must point at a pattern the file holds.
  std::vector<uint8_t> song;
  if (ordersChanged) {
    bool ok = oplhCount == 1 && numPositions > 0 && !orderOps.empty();
    for (int k = 0; k < numPositions && ok; k++) ok = positions[k] >= 0 && positions[k] < numPatterns && owner[positions[k]] >= 0;
    if (!ok) g_ordersIgnored = 1;
    else {
      auto entry = [&](std::vector<uint8_t>& o, int pat) {
        const Pbod& d = decoded[owner[pat]];
        o.push_back(0x01);
        o.insert(o.end(), src + d.bodyOff + 4, src + d.rowsOff);
      };
      std::vector<uint8_t> body(src + oplhOff + 8, src + oplhOff + 8);
      int at = oplhOff + 8;
      for (size_t k = 0; k < orderOps.size(); k++) {
        body.insert(body.end(), src + at, src + orderOps[k].first);
        if (int(k) < numPositions) entry(body, positions[k]);
        at = orderOps[k].second;
      }
      for (int k = int(orderOps.size()); k < numPositions; k++) entry(body, positions[k]);
      body.insert(body.end(), src + at, src + oplhEnd);
      // First two bytes: the number of OPLH entries.
      const int count = u16(body.data()) + numPositions - int(orderOps.size());
      body[0] = count & 0xFF; body[1] = (count >> 8) & 0xFF;
      song.assign(src + songOff, src + oplhOff + 4);
      uint8_t len[4]; set32(len, uint32_t(body.size()));
      song.insert(song.end(), len, len + 4);
      song.insert(song.end(), body.begin(), body.end());
      song.insert(song.end(), src + oplhEnd, src + songEnd);
      set32(song.data() + 4, uint32_t(song.size() - 8));
    }
  }

  // Each grid pattern's cells, cellsOf[p][row][channel].
  std::vector<std::vector<std::vector<Cell>>> grid(numPatterns);
  const int32_t* cp = cells;
  for (int p = 0; p < numPatterns; p++) {
    const int rows = patRows[p];
    if (rows < 1 || rows > 0xFFFF) { g_error = "pattern length out of range"; return 0; }
    grid[p].assign(rows, std::vector<Cell>(numChannels));
    for (int c = 0; c < numChannels; c++)
      for (int r = 0; r < rows; r++, cp += kCellInts) grid[p][r][c] = Cell{cp[0], cp[1], cp[2], cp[3], cp[4]};
    if (owner[p] < 0)
      for (const auto& row : grid[p]) for (const Cell& x : row) if (x != Cell{}) g_unwritten++;
  }

  // New body per decoded PBOD that changed (empty = unchanged).
  std::vector<std::vector<uint8_t>> bodies(decoded.size());
  for (int p = 0; p < numPatterns; p++) {
    if (owner[p] < 0) continue;
    const Pbod& d = decoded[owner[p]];
    const auto& want = grid[p];
    if (want == d.cells) continue;
    std::vector<uint8_t>& b = bodies[owner[p]];
    b.assign(4, 0);
    b.insert(b.end(), src + d.bodyOff + 4, src + d.rowsOff);  // pattern ID
    b.push_back(want.size() & 0xFF); b.push_back((want.size() >> 8) & 0xFF);
    for (int r = 0; r < int(want.size()); r++) {
      const bool orig = r < int(d.cells.size());
      if (orig && want[r] == d.cells[r] && d.rows[r].end > d.rows[r].start) {
        b.insert(b.end(), src + d.rows[r].start, src + d.rows[r].end);
        continue;
      }
      const size_t sizeAt = b.size();
      b.push_back(0); b.push_back(0);
      for (int c = 0; c < numChannels; c++) {
        if (orig && want[r][c] == d.cells[r][c]) {
          for (const Event& e : d.rows[r].events) if (e.channel == c) b.insert(b.end(), src + e.start, src + e.end);
        } else {
          encodeEvent(b, c, want[r][c], sinaria);
        }
      }
      const size_t rowSize = b.size() - sizeAt;
      if (rowSize > 0xFFFF) { g_error = "a row is too large"; return 0; }
      b[sizeAt] = rowSize & 0xFF; b[sizeAt + 1] = (rowSize >> 8) & 0xFF;
    }
    set32(b.data(), uint32_t(b.size()));
  }

  // Replaced byte ranges in file order: changed PBODs and the SONG chunk.
  struct Splice { int from, to; std::vector<uint8_t> bytes; };
  std::vector<Splice> splices;
  for (size_t i = 0; i < decoded.size(); i++) {
    if (bodies[i].empty()) continue;
    const Pbod& d = decoded[i];
    Splice sp{d.chunkOff + 4, d.chunkEnd, {}};
    sp.bytes.resize(4); set32(sp.bytes.data(), uint32_t(bodies[i].size()));
    sp.bytes.insert(sp.bytes.end(), bodies[i].begin(), bodies[i].end());
    splices.push_back(std::move(sp));
  }
  if (!song.empty()) splices.push_back({songOff, songEnd, std::move(song)});
  std::sort(splices.begin(), splices.end(), [](const Splice& a, const Splice& b) { return a.from < b.from; });
  g_out.clear();
  int copied = 0;
  for (const Splice& sp : splices) {
    g_out.insert(g_out.end(), src + copied, src + sp.from);
    g_out.insert(g_out.end(), sp.bytes.begin(), sp.bytes.end());
    copied = sp.to;
  }
  g_out.insert(g_out.end(), src + copied, src + size);
  // The file header's size field counts everything after its 12 bytes.
  set32(g_out.data() + 4, u32(src + 4) + uint32_t(int(g_out.size()) - size));
  return 1;
}

}  // extern "C"
