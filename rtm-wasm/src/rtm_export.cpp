// Real Tracker 2 (.rtm) writer. Decodes every pattern exactly as RTMParser.ts does and compares it with the edited
// grid. Unchanged patterns and unchanged rows keep their original bytes, so an unedited song exports byte-identical;
// only edited rows are re-encoded. Patterns, orders and instruments are stored back to back (no absolute offsets),
// so growing a pattern or the order list only needs the size fields fixed.
#include <cstdint>
#include <cstring>
#include <string>
#include <vector>

namespace {

constexpr int kCellInts = 7;  // note, instrument, volume, effTyp, eff, effTyp2, eff2 (RTMExporter.ts CELL_INTS)
constexpr int kObjHdr = 42;
constexpr int kNoteOff = 97;

std::string g_error;
std::vector<uint8_t> g_out;
int g_dropped = 0;    // edited notes / instruments / effects RTM has no encoding for
int g_volumes = 0;    // edited cells with a volume column value (RTM has none)
int g_ordersIgnored = 0;

int u16(const uint8_t* p) { return p[0] | (p[1] << 8); }
uint32_t u32(const uint8_t* p) { return uint32_t(p[0]) | (uint32_t(p[1]) << 8) | (uint32_t(p[2]) << 16) | (uint32_t(p[3]) << 24); }
void set16(uint8_t* p, int v) { p[0] = uint8_t(v); p[1] = uint8_t(v >> 8); }
void set32(uint8_t* p, uint32_t v) { p[0] = uint8_t(v); p[1] = uint8_t(v >> 8); p[2] = uint8_t(v >> 16); p[3] = uint8_t(v >> 24); }

// RTMParser.ts convertRTMEffect
void decodeEffect(int cmd, int param, int& typ, int& eff) {
  typ = 0; eff = 0;
  if (cmd == 0 && param == 0) return;
  if (cmd == 8) { typ = 8; eff = param * 2 > 255 ? 255 : param * 2; return; }
  if (cmd == 28 && (param & 0xF0) == 0xA0) { typ = 0x13; eff = param; return; }
  if (cmd >= 1 && cmd <= 33) { typ = cmd; eff = param; return; }
  switch (cmd) {
    case 36: typ = 0x0A; eff = param; return;
    case 37: typ = 0x01; eff = param; return;
    case 38: typ = 0x02; eff = param; return;
    case 39: typ = 0x06; eff = param; return;
    case 40: typ = 0x0F; eff = param; return;
    default: return;
  }
}

// Finds a (cmd, param) that decodes to (typ, eff); the direct XM code first. False when none exists.
bool encodeEffect(int typ, int eff, int& cmd, int& param) {
  cmd = 0; param = 0;
  if (typ == 0 && eff == 0) return true;
  int t, e;
  if (typ >= 0 && typ <= 40 && eff >= 0 && eff <= 255) {
    decodeEffect(typ, eff, t, e);
    if (t == typ && e == eff) { cmd = typ; param = eff; return true; }
  }
  for (int c = 0; c <= 40; c++)
    for (int p = 0; p <= 255; p++) {
      if (c == 0 && p == 0) continue;
      decodeEffect(c, p, t, e);
      if (t == typ && e == eff) { cmd = c; param = p; return true; }
    }
  return false;
}

struct Pat {
  size_t objStart = 0, packedStart = 0, packedEnd = 0;
  int numRows = 0;
  bool clean = true;              // every row ended with its 0 byte and nothing broke the decode
  std::vector<size_t> rowStart, rowEnd;  // rowEnd == 0: the row has no bytes of its own
  std::vector<int> cells;         // numRows * numChannels * kCellInts, row-major
};

void decodePattern(const uint8_t* src, Pat& pt, int numChannels) {
  pt.cells.assign(size_t(pt.numRows) * numChannels * kCellInts, 0);
  pt.rowStart.assign(pt.numRows, 0);
  pt.rowEnd.assign(pt.numRows, 0);
  size_t pos = pt.packedStart;
  const size_t end = pt.packedEnd;
  int row = 0, chn = 0;
  if (pt.numRows > 0) pt.rowStart[0] = pos;
  while (row < pt.numRows && pos < end) {
    const int b = src[pos++];
    if (b == 0) {
      pt.rowEnd[row] = pos;
      row++; chn = 0;
      if (row < pt.numRows) pt.rowStart[row] = pos;
      continue;
    }
    if (b & 0x01) { if (pos >= end) { pt.clean = false; break; } chn = src[pos++]; }
    if (chn >= numChannels) { pt.clean = false; break; }
    int* cell = &pt.cells[(size_t(row) * numChannels + chn) * kCellInts];
    if (b & 0x02) {
      if (pos >= end) { pt.clean = false; break; }
      const int nr = src[pos++];
      if (nr == 0xFE) cell[0] = kNoteOff; else if (nr < 120) cell[0] = nr + 1;
    }
    if (b & 0x04) { if (pos >= end) { pt.clean = false; break; } cell[1] = src[pos++]; }
    int c1 = 0, p1 = 0, c2 = 0, p2 = 0;
    if (b & 0x08) { if (pos >= end) { pt.clean = false; break; } c1 = src[pos++]; }
    if (b & 0x10) { if (pos >= end) { pt.clean = false; break; } p1 = src[pos++]; }
    if (b & 0x20) { if (pos >= end) { pt.clean = false; break; } c2 = src[pos++]; }
    if (b & 0x40) { if (pos >= end) { pt.clean = false; break; } p2 = src[pos++]; }
    if (c1 || p1) decodeEffect(c1, p1, cell[3], cell[4]);
    if (c2 || p2) decodeEffect(c2, p2, cell[5], cell[6]);
    chn++;
  }
  if (row < pt.numRows) pt.clean = false;
}

void encodeRow(const int32_t* rowCells, int numChannels, std::vector<uint8_t>& out) {
  int chn = 0;
  for (int c = 0; c < numChannels; c++) {
    const int32_t* x = rowCells + size_t(c) * kCellInts;
    if (x[2] != 0) g_volumes++;
    int flags = 0, note = -1, inst = -1, c1 = 0, p1 = 0, c2 = 0, p2 = 0;
    if (x[0] == kNoteOff) note = 0xFE;
    else if (x[0] >= 1 && x[0] <= 120) note = x[0] - 1;
    else if (x[0] != 0) g_dropped++;
    if (x[1] >= 1 && x[1] <= 255) inst = x[1]; else if (x[1] != 0) g_dropped++;
    if (!encodeEffect(x[3], x[4], c1, p1)) { g_dropped++; c1 = p1 = 0; }
    if (!encodeEffect(x[5], x[6], c2, p2)) { g_dropped++; c2 = p2 = 0; }
    if (note >= 0) flags |= 0x02;
    if (inst >= 0) flags |= 0x04;
    if (c1) flags |= 0x08;
    if (p1) flags |= 0x10;
    if (c2) flags |= 0x20;
    if (p2) flags |= 0x40;
    if (!flags) continue;
    if (c != chn) flags |= 0x01;
    out.push_back(uint8_t(flags));
    if (flags & 0x01) out.push_back(uint8_t(c));
    if (note >= 0) out.push_back(uint8_t(note));
    if (inst >= 0) out.push_back(uint8_t(inst));
    if (c1) out.push_back(uint8_t(c1));
    if (p1) out.push_back(uint8_t(p1));
    if (c2) out.push_back(uint8_t(c2));
    if (p2) out.push_back(uint8_t(p2));
    chn = c + 1;
  }
  out.push_back(0);
}

// Pattern object: 42-byte object header, body (pattern header: numRows u16 at +3, packedSize u32 at +5), packed data.
void writePattern(const uint8_t* src, const Pat& model, int numRows, const std::vector<uint8_t>& packed,
                  std::vector<uint8_t>& out) {
  const size_t hdrStart = out.size();
  out.insert(out.end(), src + model.objStart, src + model.packedStart);
  uint8_t* body = out.data() + hdrStart + kObjHdr;
  set16(body + 3, numRows);
  set32(body + 5, uint32_t(packed.size()));
  out.insert(out.end(), packed.begin(), packed.end());
}

}  // namespace

extern "C" {

const char* rtm_error() { return g_error.c_str(); }
const uint8_t* rtm_out() { return g_out.data(); }
int rtm_out_size() { return int(g_out.size()); }
int rtm_dropped_effects() { return g_dropped; }
int rtm_unwritten_volumes() { return g_volumes; }
int rtm_orders_ignored() { return g_ordersIgnored; }

// cells: per pattern, per channel, per row, kCellInts ints (the TS grid order). patRows: rows per grid pattern.
int rtm_export(const uint8_t* src, int size, const int32_t* cells, int numPatterns, int numChannelsIn,
               const int32_t* patRows, const int32_t* positions, int numPositions) {
  g_error.clear(); g_out.clear(); g_dropped = 0; g_volumes = 0; g_ordersIgnored = 0;
  if (size < kObjHdr + 98 || std::memcmp(src, "RTMM", 4) != 0) { g_error = "not a Real Tracker module"; return 0; }
  const size_t songBody = kObjHdr;
  const int objSize = u16(src + 40);
  const int numChannels = src[songBody + 54];
  const int hdrOrders = u16(src + songBody + 56);
  const int hdrPatterns = u16(src + songBody + 58);
  const uint32_t extraSize = u32(src + songBody + 94);
  if (numChannelsIn != numChannels) { g_error = "the channel count differs from the module's"; return 0; }
  if (numPatterns < 1 || numPatterns > 0xFFFF) { g_error = "pattern count out of range"; return 0; }
  const size_t extraStart = kObjHdr + size_t(objSize);
  const size_t extraEnd = extraStart + extraSize;
  if (extraEnd > size_t(size)) { g_error = "the module's extra data is cut short"; return 0; }

  // Patterns, as RTMParser.ts walks them.
  std::vector<Pat> pats;
  size_t cursor = extraEnd;
  for (int p = 0; p < hdrPatterns; p++) {
    if (cursor + kObjHdr + 9 > size_t(size)) break;
    Pat pt;
    pt.objStart = cursor;
    const size_t body = cursor + kObjHdr;
    pt.packedStart = body + u16(src + cursor + 40);
    pt.packedEnd = pt.packedStart + u32(src + body + 5);
    if (pt.packedStart < body + 9 || pt.packedEnd > size_t(size)) { g_error = "a pattern is cut short"; return 0; }
    const int raw = u16(src + body + 3);
    pt.numRows = raw < 1 ? 1 : raw;
    decodePattern(src, pt, numChannels);
    cursor = pt.packedEnd;
    pats.push_back(std::move(pt));
  }
  const size_t patternsEnd = cursor;
  const int decoded = int(pats.size());
  if (decoded < 1) { g_error = "the module has no readable pattern"; return 0; }
  if (numPatterns < decoded) { g_error = "removing patterns is not supported"; return 0; }
  if (numPatterns > decoded && decoded < hdrPatterns) { g_error = "the module's pattern block is cut short"; return 0; }

  // Orders: as many u16 as fit in the extra data, clamped like the parser does.
  int readOrders = 0;
  while (readOrders < hdrOrders && extraStart + size_t(readOrders + 1) * 2 <= extraEnd) readOrders++;
  bool ordersSame = numPositions == readOrders;
  for (int i = 0; ordersSame && i < readOrders; i++) {
    int o = u16(src + extraStart + size_t(i) * 2);
    if (o > decoded - 1) o = decoded - 1;
    ordersSame = positions[i] == o;
  }
  bool writeOrders = false;
  if (!ordersSame) {
    bool ok = readOrders == hdrOrders && numPositions >= 1 && numPositions <= 0xFFFF;
    for (int i = 0; ok && i < numPositions; i++) ok = positions[i] >= 0 && positions[i] < numPatterns;
    if (ok) writeOrders = true; else g_ordersIgnored = 1;
  }

  // Header + song body, then the extra data (order list replaced when edited).
  g_out.insert(g_out.end(), src, src + extraStart);
  if (writeOrders) {
    for (int i = 0; i < numPositions; i++) { g_out.push_back(uint8_t(positions[i])); g_out.push_back(uint8_t(positions[i] >> 8)); }
    g_out.insert(g_out.end(), src + extraStart + size_t(readOrders) * 2, src + extraEnd);
    set16(g_out.data() + songBody + 56, numPositions);
    set32(g_out.data() + songBody + 94, uint32_t(extraSize + (numPositions - readOrders) * 2));
  } else {
    g_out.insert(g_out.end(), src + extraStart, src + extraEnd);
  }

  // Patterns: unchanged ones verbatim, changed ones row by row.
  const int32_t* gp = cells;
  for (int p = 0; p < numPatterns; p++) {
    const int rows = patRows[p];
    if (rows < 1 || rows > 0xFFFF) { g_error = "pattern length out of range"; return 0; }
    // Grid is channel-major; gather row-major for this pattern.
    std::vector<int32_t> grid(size_t(rows) * numChannels * kCellInts);
    for (int c = 0; c < numChannels; c++)
      for (int r = 0; r < rows; r++, gp += kCellInts)
        std::memcpy(&grid[(size_t(r) * numChannels + c) * kCellInts], gp, sizeof(int32_t) * kCellInts);
    const Pat& model = pats[p < decoded ? p : decoded - 1];
    if (p < decoded) {
      const Pat& pt = pats[p];
      bool same = rows == pt.numRows;
      for (size_t i = 0; same && i < grid.size(); i++) same = grid[i] == pt.cells[i];
      if (same) { g_out.insert(g_out.end(), src + pt.objStart, src + pt.packedEnd); continue; }
    }
    std::vector<uint8_t> packed;
    for (int r = 0; r < rows; r++) {
      const int32_t* rowCells = &grid[size_t(r) * numChannels * kCellInts];
      if (p < decoded && pats[p].clean && r < pats[p].numRows && pats[p].rowEnd[r] &&
          std::memcmp(rowCells, &pats[p].cells[size_t(r) * numChannels * kCellInts],
                      sizeof(int32_t) * numChannels * kCellInts) == 0) {
        packed.insert(packed.end(), src + pats[p].rowStart[r], src + pats[p].rowEnd[r]);
      } else {
        encodeRow(rowCells, numChannels, packed);
      }
    }
    writePattern(src, model, rows, packed, g_out);
  }
  g_out.insert(g_out.end(), src + patternsEnd, src + size);
  if (numPatterns != hdrPatterns) set16(g_out.data() + songBody + 58, numPatterns);
  return 1;
}

}  // extern "C"
