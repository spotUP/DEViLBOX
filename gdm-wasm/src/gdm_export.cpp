// General DigiMusic (.gdm) writer: re-encodes the pattern chunks and the order list of the loaded module from the
// edited grid.
//
// The grid has one 64-row pattern per GDM pattern (GDMParser.ts parseGDMFile). This writer decodes every pattern
// exactly as the parser does. A pattern whose decoded cells equal the edited grid is copied verbatim; in a changed
// pattern every unchanged row keeps its original bytes, and in a changed row every unchanged channel keeps its
// original event bytes. Only edited cells are encoded anew, with the (command, parameter) pair the parser decodes back
// to exactly the edited effect. Grid patterns past the file's last one are appended after it. Header offsets past a
// resized block are moved by the size change, so the sample headers, sample data and texts stay where the header
// says. An unedited song comes back byte-identical. TypeScript (src/lib/export/GDMExporter.ts) only copies numbers.
#include <algorithm>
#include <cstdint>
#include <cstring>
#include <string>
#include <vector>

namespace {

constexpr int kCellInts = 7;  // note, instrument, volume, effTyp, eff, effTyp2, eff2 (GDMExporter.ts CELL_INTS)
constexpr int kRows = 64;     // GDMParser.ts ROWS_PER_PATTERN

struct Cell { int note = 0, instrument = 0, volume = 0, effTyp = 0, eff = 0, effTyp2 = 0, eff2 = 0; };
bool operator==(const Cell& a, const Cell& b) {
  return a.note == b.note && a.instrument == b.instrument && a.volume == b.volume && a.effTyp == b.effTyp &&
         a.eff == b.eff && a.effTyp2 == b.effTyp2 && a.eff2 == b.eff2;
}
bool operator!=(const Cell& a, const Cell& b) { return !(a == b); }

std::string g_error;
std::vector<uint8_t> g_out;
int g_dropped = 0;    // edited notes / instruments / effects GDM has no encoding for
int g_unwritten = 0;  // edited cells on rows past 64
int g_ordersIgnored = 0;

int u16(const uint8_t* p) { return p[0] | (p[1] << 8); }
uint32_t u32(const uint8_t* p) { return p[0] | (p[1] << 8) | (p[2] << 16) | (uint32_t(p[3]) << 24); }
void set32(uint8_t* p, uint32_t v) { p[0] = v & 0xFF; p[1] = (v >> 8) & 0xFF; p[2] = (v >> 16) & 0xFF; p[3] = v >> 24; }

// GDMParser.ts GDM_EFF_TRANS.
const int kEffTrans[32] = {0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x1D, 0x09, 0x0A, 0x0B, 0x0C, 0x0D, 0x0E, 0x0F,
                           0x00, 0x00, 0x1B, 0x10, 0x15, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x1E, 0x1F};

// GDMParser.ts translateGDMEffect. Returns true when the command is a volume (goes to the volume column, in vol).
bool decodeEffect(int raw, int param, int& effTyp, int& eff, int& vol) {
  const int cmd = raw & 0x1F;
  effTyp = kEffTrans[cmd]; eff = param; vol = 0;
  switch (cmd) {
    case 0x01: case 0x02: if (eff >= 0xE0) eff = 0xDF; break;
    case 0x05: case 0x06: if (eff & 0xF0) eff &= 0xF0; break;
    case 0x0C: vol = std::min(eff, 64); effTyp = 0; eff = 0; return true;
    case 0x0E:
      if ((param >> 4) == 0x8) { effTyp = 0x01; eff = 0xE0 | (param & 0x0F); }
      else if ((param >> 4) == 0x9) { effTyp = 0x02; eff = 0xE0 | (param & 0x0F); }
      break;
    case 0x12: effTyp = 0x0E; eff = 0x90 | (param & 0x0F); break;
    case 0x1E:
      if (param == 0x01) eff = 0x91;
      else if ((param & 0xF0) != 0x80) { effTyp = 0; eff = 0; }
      break;
  }
  return false;
}

// The first non-volume (command, parameter) the parser decodes to exactly (effTyp, eff); false when none does.
bool encodeEffect(int effTyp, int eff, int& cmd, int& param) {
  for (int c = 0; c < 32; c++) {
    if (c == 0x0C) continue;
    for (int p = 0; p < 256; p++) {
      int t, e, v;
      decodeEffect(c, p, t, e, v);
      if (t == effTyp && e == eff) { cmd = c; param = p; return true; }
    }
  }
  return false;
}

struct Row { int start = 0, end = 0; bool terminated = false; std::vector<std::vector<std::pair<int, int>>> events; };
struct Pat { int lenOff = 0, end = 0; bool decoded = false; std::vector<Row> rows; std::vector<std::vector<Cell>> cells; };

// One pattern chunk [p, end) decoded as GDMParser.ts does: cells[row][channel] plus where each row and each event sits.
// events[numChannels] holds events of channels past the song's channel count (kept, never shown).
void decodePattern(const uint8_t* src, int p, int end, int numChannels, int gridOffset, Pat& out) {
  out.cells.assign(kRows, std::vector<Cell>(numChannels));
  out.rows.assign(kRows, Row{});
  auto rd = [&]() { return p < end ? int(src[p++]) : 0; };
  for (int r = 0; r < kRows; r++) {
    Row& row = out.rows[r];
    row.events.assign(numChannels + 1, {});
    row.start = p;
    while (p + 1 <= end) {
      const int evStart = p;
      const int cb = rd();
      if (cb == 0) { row.terminated = true; break; }
      const int ch = cb & 0x1F;
      Cell scratch;
      Cell& c = ch < numChannels ? out.cells[r][ch] : scratch;
      if (cb & 0x20) {
        const int rawNote = rd(), instr = rd();
        if (rawNote != 0) {
          const int n = (rawNote & 0x7F) - 1;
          const int xm = (n >> 4) * 12 + (n & 0x0F) + 13 - gridOffset;
          c.note = xm >= 1 && xm <= 120 ? xm : 0;
        }
        if (instr != 0) c.instrument = instr;
      }
      if (cb & 0x40) {
        bool more = true, first = true;
        while (more && p + 2 <= end) {
          const int eb = rd(), param = rd();
          more = (eb & 0x20) != 0;
          int t, e, v;
          const bool isVol = decodeEffect(eb, param, t, e, v);
          if (isVol) c.volume = v;
          else if (first) { c.effTyp = t; c.eff = e; }
          else if (c.effTyp2 == 0) { c.effTyp2 = t; c.eff2 = e; }
          first = false;
        }
      }
      row.events[std::min(ch, numChannels)].push_back({evStart, p});
    }
    row.end = p;
  }
  out.decoded = true;
}

// One edited cell as a GDM channel event.
void encodeEvent(std::vector<uint8_t>& o, int ch, const Cell& c, int gridOffset) {
  int rawNote = 0, instr = 0;
  if (c.note >= 1 && c.note <= 120) {
    const int n = c.note + gridOffset - 13;
    if (n >= 0 && n / 12 <= 7) rawNote = ((n / 12) << 4 | (n % 12)) + 1;
    else g_dropped++;
  } else if (c.note) g_dropped++;  // note-off and other specials have no GDM encoding
  if (c.instrument >= 1 && c.instrument <= 255) instr = c.instrument;
  else if (c.instrument) g_dropped++;

  // Effect slot order so the parser fills the same fields: the first non-volume effect lands in effTyp, later ones
  // in effTyp2, a volume command anywhere in the volume column.
  std::vector<std::pair<int, int>> fx;
  const bool hasA = c.effTyp || c.eff, hasB = c.effTyp2 || c.eff2;
  int cmd, param;
  if (hasA) { if (encodeEffect(c.effTyp, c.eff, cmd, param)) fx.push_back({cmd, param}); else g_dropped++; }
  if (c.volume >= 1 && c.volume <= 64) fx.push_back({0x0C, c.volume});
  else if (c.volume) g_dropped++;
  if (hasB) {
    if (!encodeEffect(c.effTyp2, c.eff2, cmd, param)) g_dropped++;
    else {
      if (fx.empty()) fx.push_back({0x00, 0x00});  // an empty first effect, so this one decodes into effTyp2
      fx.push_back({cmd, param});
    }
  }
  if (!rawNote && !instr && fx.empty()) return;
  o.push_back(ch | ((rawNote || instr) ? 0x20 : 0) | (fx.empty() ? 0 : 0x40));
  if (rawNote || instr) { o.push_back(rawNote); o.push_back(instr); }
  for (size_t i = 0; i < fx.size(); i++) {
    o.push_back((fx[i].first & 0x1F) | (i + 1 < fx.size() ? 0x20 : 0) | (int(i & 3) << 6));
    o.push_back(fx[i].second);
  }
}

}  // namespace

extern "C" {

const char* gdm_error() { return g_error.c_str(); }
const uint8_t* gdm_out() { return g_out.data(); }
int gdm_out_size() { return int(g_out.size()); }
int gdm_dropped_effects() { return g_dropped; }
int gdm_unwritten_cells() { return g_unwritten; }
int gdm_orders_ignored() { return g_ordersIgnored; }

// src: the loaded module. cells: per pattern, per channel, per row kCellInts ints. patRows: rows per pattern.
// positions: the song's order list. Returns 1 and fills gdm_out, or 0 with gdm_error.
int gdm_export(const uint8_t* src, int size, const int32_t* cells, int numPatterns, int numChannelsIn,
               const int32_t* patRows, const int32_t* positions, int numPositions) {
  g_error.clear(); g_out.clear(); g_dropped = 0; g_unwritten = 0; g_ordersIgnored = 0;
  if (size < 157 || std::memcmp(src, "GDM\xFE", 4) != 0 || std::memcmp(src + 71, "GMFS", 4) != 0) { g_error = "not a GDM module"; return 0; }
  int numChannels = 32;
  for (int i = 0; i < 32; i++) if (src[81 + i] == 0xFF) { numChannels = i; break; }
  if (numChannelsIn != numChannels) { g_error = "the channel count differs from the module's"; return 0; }
  if (numPatterns < 1 || numPatterns > 256) { g_error = "pattern count out of range"; return 0; }
  const int gridOffset = u16(src + 116) == 1 ? 36 : 12;
  const int orderOffset = int(u32(src + 118)), numOrders = src[122] + 1;
  const int patternOffset = int(u32(src + 123)), filePatterns = src[127] + 1;

  // Patterns as the parser walks them.
  std::vector<Pat> pats(std::max(numPatterns, filePatterns));
  int cursor = patternOffset, lastEnd = patternOffset;
  for (int i = 0; i < filePatterns; i++) {
    if (cursor + 2 > size) break;
    const int len = u16(src + cursor), chunk = len > 2 ? len - 2 : 0;
    Pat& pt = pats[i];
    pt.lenOff = cursor; pt.end = cursor + 2 + chunk;
    if (pt.end > size) break;
    if (chunk == 0) { pt.cells.assign(kRows, std::vector<Cell>(numChannels)); pt.rows.assign(kRows, Row{}); pt.decoded = true; }
    else decodePattern(src, cursor + 2, pt.end, numChannels, gridOffset, pt);
    for (Row& r : pt.rows) if (r.events.empty()) r.events.assign(numChannels + 1, {});
    cursor = lastEnd = pt.end;
  }
  int decodedCount = 0;
  while (decodedCount < filePatterns && pats[decodedCount].decoded) decodedCount++;

  // The grid, cells[p][row][channel]; rows past 64 cannot be stored.
  std::vector<std::vector<std::vector<Cell>>> grid(numPatterns);
  const int32_t* cp = cells;
  for (int p = 0; p < numPatterns; p++) {
    const int rows = patRows[p];
    if (rows < 1 || rows > 0xFFFF) { g_error = "pattern length out of range"; return 0; }
    grid[p].assign(kRows, std::vector<Cell>(numChannels));
    for (int c = 0; c < numChannels; c++)
      for (int r = 0; r < rows; r++, cp += kCellInts) {
        const Cell x{cp[0], cp[1], cp[2], cp[3], cp[4], cp[5], cp[6]};
        if (r < kRows) grid[p][r][c] = x;
        else if (x != Cell{}) g_unwritten++;
      }
  }

  struct Splice { int from, to; std::vector<uint8_t> bytes; };
  std::vector<Splice> splices;

  // Changed patterns: the length word and the body, rebuilt row by row.
  auto buildBody = [&](const Pat* orig, const std::vector<std::vector<Cell>>& want) {
    std::vector<std::vector<uint8_t>> rowBytes(kRows);
    std::vector<bool> needsTerm(kRows, false);
    for (int r = 0; r < kRows; r++) {
      auto& b = rowBytes[r];
      if (orig && want[r] == orig->cells[r]) {
        b.assign(src + orig->rows[r].start, src + orig->rows[r].end);
        needsTerm[r] = !orig->rows[r].terminated;
        continue;
      }
      for (int c = 0; c < numChannels; c++) {
        if (orig && want[r][c] == orig->cells[r][c])
          for (const auto& e : orig->rows[r].events[c]) b.insert(b.end(), src + e.first, src + e.second);
        else encodeEvent(b, c, want[r][c], gridOffset);
      }
      if (orig) for (const auto& e : orig->rows[r].events[numChannels]) b.insert(b.end(), src + e.first, src + e.second);
      b.push_back(0);
    }
    // A row with no terminator (the original chunk ended early) needs one when a later row has bytes.
    std::vector<uint8_t> body(2, 0);
    int last = kRows - 1;
    while (last >= 0 && rowBytes[last].empty()) last--;
    for (int r = 0; r <= last; r++) {
      body.insert(body.end(), rowBytes[r].begin(), rowBytes[r].end());
      if (needsTerm[r] && r < last) body.push_back(0);
    }
    const size_t len = body.size();
    body[0] = len & 0xFF; body[1] = (len >> 8) & 0xFF;
    return body;
  };
  for (int p = 0; p < std::min(numPatterns, decodedCount); p++) {
    if (grid[p] == pats[p].cells) continue;
    std::vector<uint8_t> body = buildBody(&pats[p], grid[p]);
    if (body.size() > 0xFFFF) { g_error = "a pattern is too large"; return 0; }
    splices.push_back({pats[p].lenOff, pats[p].end, std::move(body)});
  }
  // Grid patterns past the file's: appended after its last pattern.
  if (numPatterns > decodedCount) {
    if (decodedCount < filePatterns) { g_error = "the module's pattern block is cut short"; return 0; }
    std::vector<uint8_t> added;
    for (int p = decodedCount; p < numPatterns; p++) {
      std::vector<uint8_t> body = buildBody(nullptr, grid[p]);
      if (body.size() > 0xFFFF) { g_error = "a pattern is too large"; return 0; }
      added.insert(added.end(), body.begin(), body.end());
    }
    splices.push_back({lastEnd, lastEnd, std::move(added)});
  }

  // The order list, as the parser reads it: up to the first 0xFF, 0xFE markers left out of the positions.
  std::vector<int> orders;
  if (orderOffset + numOrders <= size)
    for (int i = 0; i < numOrders && src[orderOffset + i] != 0xFF; i++) if (src[orderOffset + i] != 0xFE) orders.push_back(src[orderOffset + i]);
  bool ordersChanged = numPositions != int(orders.size());
  for (int k = 0; k < numPositions && !ordersChanged; k++) if (positions[k] != orders[k]) ordersChanged = true;
  int newLastOrder = -1;
  if (ordersChanged) {
    bool ok = numPositions >= 1 && numPositions <= 256 && orderOffset + numOrders <= size;
    for (int k = 0; k < numPositions && ok; k++) ok = positions[k] >= 0 && positions[k] < numPatterns;
    if (!ok) g_ordersIgnored = 1;
    else {
      // shortcut: 0xFE skip markers of the original list are not kept in an edited list (the grid has none to place).
      std::vector<uint8_t> ord(positions, positions + numPositions);
      splices.push_back({orderOffset, orderOffset + numOrders, std::move(ord)});
      newLastOrder = numPositions - 1;
    }
  }

  std::sort(splices.begin(), splices.end(), [](const Splice& a, const Splice& b) { return a.from < b.from; });
  int copied = 0;
  for (const Splice& sp : splices) {
    if (sp.from < copied) { g_error = "overlapping blocks"; return 0; }
    g_out.insert(g_out.end(), src + copied, src + sp.from);
    g_out.insert(g_out.end(), sp.bytes.begin(), sp.bytes.end());
    copied = sp.to;
  }
  g_out.insert(g_out.end(), src + copied, src + size);

  // Header offsets of blocks past a resized one move by its size change.
  for (int field : {118, 123, 128, 132, 137, 145, 151}) {
    const int old = int(u32(src + field));
    if (old == 0) continue;
    int moved = old;
    for (const Splice& sp : splices)
      if (sp.to <= old && !(sp.from == sp.to && sp.from == old && field == 123)) moved += int(sp.bytes.size()) - (sp.to - sp.from);
    set32(g_out.data() + field, uint32_t(moved));
  }
  if (newLastOrder >= 0) g_out[122] = uint8_t(newLastOrder);
  if (numPatterns > decodedCount) g_out[127] = uint8_t(numPatterns - 1);
  return 1;
}

}  // extern "C"
