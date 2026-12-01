// DSMI AMF (.amf, "AMF" + version) writer: re-packs the track table of the loaded module from the edited grid.
//
// A DSMI song is an order list in which every order names one track per channel (through a track map, so orders share
// tracks). The grid the app shows has one pattern per order (AMFParser.ts parseDSMIAMF). This writer decodes each order's
// original tracks into cells exactly as the parser does; a channel whose cells still equal the edited grid keeps its
// original track reference, a changed channel gets a newly encoded track (deduplicated against every track already in
// the file and every new one). The header, sample headers, original track bytes and sample data are copied verbatim, so
// an unedited song comes back byte-identical. TypeScript (src/lib/export/AMFExporter.ts) only copies numbers in and out.
#include <cstdint>
#include <cstring>
#include <string>
#include <vector>

namespace {

constexpr int kCellInts = 5;  // note, instrument, volume, effTyp, eff (AMFExporter.ts CELL_INTS)

struct Cell { int note = 0, instrument = 0, volume = 0, effTyp = 0, eff = 0; };
bool operator==(const Cell& a, const Cell& b) {
  return a.note == b.note && a.instrument == b.instrument && a.volume == b.volume && a.effTyp == b.effTyp && a.eff == b.eff;
}

std::string g_error;
std::vector<uint8_t> g_out;
int g_dropped = 0;

int u16(const uint8_t* p) { return p[0] | (p[1] << 8); }
uint32_t u32(const uint8_t* p) { return p[0] | (p[1] << 8) | (p[2] << 16) | (uint32_t(p[3]) << 24); }
void put16(std::vector<uint8_t>& o, int v) { o.push_back(v & 0xFF); o.push_back((v >> 8) & 0xFF); }

// AMFParser.ts convertAMFDSMIEffect, verbatim.
void convertEffect(int command, int param, Cell& cell) {
  static const int effTrans[] = { 0x00, 0x0F, 0x0A, 0x0C, 0x01, 0x00, 0x03, 0x1D, 0x00, 0x04, 0x05, 0x06,
                                  0x0D, 0x0B, 0x00, 0x1B, 0x09, 0x0A, 0x01, 0x0E, 0x0E, 0x0F, 0x01, 0x08 };
  const int masked = command & 0x7F;
  if (masked >= int(sizeof(effTrans) / sizeof(effTrans[0]))) return;
  int cmd = effTrans[masked];
  int p = param;
  switch (masked) {
    case 0x02: case 0x0A: case 0x0B:
      p = (p & 0x80) ? ((-p) & 0xFF) & 0x0F : (p & 0x0F) << 4;
      break;
    case 0x03:
      if (p > 64) p = 64;
      if (cell.volume == 0) { cell.volume = p; cmd = 0; p = 0; }
      break;
    case 0x04:
      if (p & 0x80) p = ((-p) & 0xFF) & 0x7F; else cmd = 0x02;
      break;
    case 0x11:
      if (p == 0) { cmd = 0; break; }
      p = (p & 0x80) ? 0xF0 | (((-p) & 0xFF) & 0x0F) : 0x0F | ((p & 0x0F) << 4);
      break;
    case 0x12: case 0x16:
      if (p == 0) { cmd = 0; break; }
      if (p & 0x80) { cmd = 0x01; p = ((-p) & 0xFF) & 0x0F; } else cmd = 0x02;
      p |= (masked == 0x16) ? 0xE0 : 0xF0;
      break;
    case 0x13: p = 0xD0 | (p & 0x0F); break;
    case 0x14: p = 0xC0 | (p & 0x0F); break;
    case 0x17:
      if (p == 100) p = 0xA4;
      else {
        p = (p < 128 ? p : p - 256) + 64;
        p = p < 0 ? 0 : p > 128 ? 128 : p;
        if (cell.effTyp != 0) {
          if (cell.volume == 0) cell.volume = p / 2;
          cmd = 0; p = 0;
        }
      }
      break;
  }
  if (cmd != 0 || p != 0) { cell.effTyp = cmd; cell.eff = p; }
}

// AMFParser.ts amfReadTrack, verbatim: events are (row, command, value) triplets.
void readTrack(const uint8_t* d, int len, int numRows, std::vector<Cell>& rows) {
  for (int pos = 0; pos + 2 < len; pos += 3) {
    const int row = d[pos], command = d[pos + 1], value = d[pos + 2];
    if (row >= numRows) break;
    Cell& cell = rows[row];
    if (command < 0x7F) {
      if (command == 0 && value == 0) cell.note = 97;
      else { cell.note = command + 1; if (value != 0xFF) cell.volume = value; }
    } else if (command == 0x80) cell.instrument = value + 1;
    else if (command > 0x80) convertEffect(command, value, cell);
  }
}

int negByte(int v) { return (-v) & 0xFF; }

// Inverse of convertEffect: the (command, param) the parser turns back into (effTyp, eff); false when AMF has none.
bool encodeEffect(int effTyp, int eff, int& command, int& param) {
  const int hi = eff >> 4, lo = eff & 0x0F;
  auto slide = [&](int c) { command = c; param = hi ? hi : negByte(lo); };
  switch (effTyp) {
    case 0x00: if (!eff) return false; command = 0x08; param = eff; break;
    case 0x0F: command = eff < 0x20 ? 0x01 : 0x15; param = eff; break;
    case 0x0A:
      if (hi == 0xF && lo) { command = 0x11; param = negByte(lo); }
      else if (lo == 0xF && hi) { command = 0x11; param = hi; }
      else slide(0x02);
      break;
    case 0x05: slide(0x0A); break;
    case 0x06: slide(0x0B); break;
    case 0x01:
      if (hi == 0xF || hi == 0xE) { command = hi == 0xF ? 0x12 : 0x16; param = negByte(lo); }
      else { command = 0x04; param = eff ? negByte(eff & 0x7F) : 0x80; }
      break;
    case 0x02:
      if (hi == 0xF || hi == 0xE) { command = hi == 0xF ? 0x12 : 0x16; param = lo; }
      else { command = 0x04; param = eff > 0x7F ? 0x7F : eff; }
      break;
    case 0x03: command = 0x06; param = eff; break;
    case 0x1D: command = 0x07; param = eff; break;
    case 0x04: command = 0x09; param = eff; break;
    case 0x0D: command = 0x0C; param = eff; break;
    case 0x0B: command = 0x0D; param = eff; break;
    case 0x1B: command = 0x0F; param = eff; break;
    case 0x09: command = 0x10; param = eff; break;
    case 0x0C: command = 0x03; param = eff; break;
    case 0x0E:
      if (hi == 0xD) { command = 0x13; param = lo; }
      else if (hi == 0xC) { command = 0x14; param = lo; }
      else return false;
      break;
    case 0x08:
      command = 0x17;
      param = eff == 0xA4 ? 100 : ((eff > 128 ? 128 : eff) - 64) & 0xFF;
      break;
    default: return false;
  }
  command |= 0x80;
  return true;
}

// One channel's cells as an AMF track: 2-byte event count, type byte, then the events in row order.
std::vector<uint8_t> encodeTrack(const std::vector<Cell>& rows) {
  std::vector<uint8_t> ev;
  auto push = [&](int r, int c, int v) { ev.push_back(r); ev.push_back(c); ev.push_back(v & 0xFF); };
  for (int r = 0; r < int(rows.size()) && r < 256; r++) {
    const Cell& c = rows[r];
    if (c.instrument > 0) push(r, 0x80, c.instrument - 1);
    const bool realNote = c.note >= 1 && c.note <= 0x7F && c.note != 97;
    if (realNote) push(r, c.note - 1, c.volume > 0 ? (c.volume > 0xFE ? 0xFE : c.volume) : 0xFF);
    else if (c.note == 97) push(r, 0, 0);
    if (!realNote && c.volume > 0) push(r, 0x83, c.volume > 64 ? 64 : c.volume);
    int command, param;
    if (encodeEffect(c.effTyp, c.eff, command, param)) push(r, command, param);
    else if (c.effTyp || c.eff) g_dropped++;
  }
  std::vector<uint8_t> t;
  put16(t, int(ev.size() / 3));
  t.push_back(0);
  t.insert(t.end(), ev.begin(), ev.end());
  return t;
}

}  // namespace

extern "C" {

const char* amf_error() { return g_error.c_str(); }
const uint8_t* amf_out() { return g_out.data(); }
int amf_out_size() { return int(g_out.size()); }
int amf_dropped_effects() { return g_dropped; }

// src: the loaded module. cells: per pattern, per channel, per row kCellInts ints. patRows: rows per pattern.
// positions: the song's order list (pattern numbers). Returns 1 and fills amf_out, or 0 with amf_error.
int amf_export(const uint8_t* src, int size, const int32_t* cells, int numPatterns, int numChannelsIn,
               const int32_t* patRows, const int32_t* positions, int numPositions) {
  g_error.clear(); g_out.clear(); g_dropped = 0;
  if (size < 8 || src[0] != 'A' || src[1] != 'M' || src[2] != 'F') { g_error = "not a DSMI AMF module"; return 0; }
  const int version = src[3];
  int off = 4 + 32;
  const int countsOff = off;
  if (off + 4 > size) { g_error = "truncated header"; return 0; }
  const int numSamples = src[off], numOrders = src[off + 1], numTracks = u16(src + off + 2);
  off += 4;
  int numChannels = 4;
  if (version >= 9) numChannels = src[off++];
  if (version >= 11) off += version >= 12 ? 32 : 16;
  else if (version >= 9) off += 16;
  if (version >= 13) off += 2;
  if (off > size) { g_error = "truncated header"; return 0; }
  if (numChannelsIn != numChannels) { g_error = "the channel count differs from the module's"; return 0; }
  const int ordersOff = off;
  const int orderBytes = (version >= 14 ? 2 : 0) + 2 * numChannels;
  std::vector<int> ordLen(numOrders, 64);
  std::vector<std::vector<int>> ordRefs(numOrders, std::vector<int>(numChannels, 0));
  for (int o = 0; o < numOrders; o++, off += orderBytes) {
    if (off + orderBytes > size) { g_error = "truncated order table"; return 0; }
    if (version >= 14) ordLen[o] = u16(src + off);
    for (int c = 0; c < numChannels; c++) ordRefs[o][c] = u16(src + off + (version >= 14 ? 2 : 0) + 2 * c);
  }
  const int sampleHdrOff = off;
  // Sample header size, as AMFParser.ts reads it (version 10 files may carry the old 59-byte headers).
  int hdr = version < 10 ? 59 : 65;
  if (version == 10) {
    for (int s = 0; s < numSamples; s++) {
      const uint8_t* h = src + off + s * 65;
      if (off + (s + 1) * 65 > size) break;
      const uint32_t len = u32(h + 50);
      if (h[0] > 1 || u32(h + 46) > uint32_t(numSamples) || len > 0x100000 || h[56] > 64 || u32(h + 57) > len || u32(h + 61) > len) { hdr = 59; break; }
    }
  }
  off += numSamples * hdr;
  const int trackMapOff = off;
  if (off + numTracks * 2 > size) { g_error = "truncated track map"; return 0; }
  std::vector<int> trackMap(numTracks);
  int trackCount = 0;
  for (int t = 0; t < numTracks; t++, off += 2) { trackMap[t] = u16(src + off); if (trackMap[t] > trackCount) trackCount = trackMap[t]; }
  const int trackDataOff = off;
  std::vector<std::pair<int, int>> tracks;  // real track -> (event offset, event byte length)
  for (int i = 0; i < trackCount && off + 3 <= size; i++) {
    const int n = u16(src + off);
    const int len = n ? n * 3 + (version == 1 ? 3 : 0) : 0;
    off += 3;
    const int end = off + len > size ? size : off + len;
    tracks.push_back({off, end - off});
    off = end;
  }
  const int sampleDataOff = off;

  auto origCells = [&](int ref, int rows) {
    std::vector<Cell> out(rows);
    if (ref <= 0 || ref > numTracks) return out;
    const int real = trackMap[ref - 1];
    if (real <= 0 || real > int(tracks.size())) return out;
    readTrack(src + tracks[real - 1].first, tracks[real - 1].second, rows, out);
    return out;
  };

  // Per edited pattern: its rows and the track reference each channel ends up with.
  std::vector<std::vector<int>> patRefs(numPatterns, std::vector<int>(numChannels, 0));
  std::vector<int> newMap(trackMap);
  std::vector<std::vector<uint8_t>> newTracks;
  bool changed = numPatterns != numOrders || numPositions != numOrders;
  const int32_t* cp = cells;
  for (int p = 0; p < numPatterns; p++) {
    const int rows = patRows[p];
    if (rows < 1 || rows > 256) { g_error = "pattern length out of range (1..256 rows)"; return 0; }
    if (rows != 64 && version < 14) { g_error = "this AMF version stores 64-row patterns only"; return 0; }
    if (p < numOrders && rows != ordLen[p]) changed = true;
    for (int c = 0; c < numChannels; c++) {
      std::vector<Cell> want(rows);
      for (int r = 0; r < rows; r++, cp += kCellInts) want[r] = Cell{cp[0], cp[1], cp[2], cp[3], cp[4]};
      const int ref = p < numOrders ? ordRefs[p][c] : 0;
      if (want == origCells(ref, rows)) { patRefs[p][c] = ref; continue; }
      changed = true;
      bool empty = true;
      for (const Cell& x : want) if (!(x == Cell{})) { empty = false; break; }
      if (empty) { patRefs[p][c] = 0; continue; }
      if (version == 1) { g_error = "AMF version 1 tracks cannot be written"; return 0; }
      const std::vector<uint8_t> t = encodeTrack(want);
      int real = 0;
      for (int i = 0; i < int(tracks.size()) && !real; i++)
        if (u16(t.data()) == u16(src + tracks[i].first - 3) && tracks[i].second == int(t.size()) - 3 &&
            std::memcmp(src + tracks[i].first, t.data() + 3, t.size() - 3) == 0) real = i + 1;
      for (int i = 0; i < int(newTracks.size()) && !real; i++) if (newTracks[i] == t) real = int(tracks.size()) + i + 1;
      if (!real) { newTracks.push_back(t); real = int(tracks.size()) + int(newTracks.size()); }
      int mapRef = 0;
      for (int m = 0; m < int(newMap.size()) && !mapRef; m++) if (newMap[m] == real) mapRef = m + 1;
      if (!mapRef) { newMap.push_back(real); mapRef = int(newMap.size()); }
      patRefs[p][c] = mapRef;
    }
  }
  for (int k = 0; k < numPositions && !changed; k++) if (positions[k] != k) changed = true;
  if (!changed) { g_out.assign(src, src + size); return 1; }
  if (numPositions < 1 || numPositions > 255) { g_error = "the order list must hold 1..255 entries"; return 0; }
  if (newMap.size() > 0xFFFF) { g_error = "too many tracks"; return 0; }

  g_out.assign(src, src + ordersOff);
  g_out[countsOff + 1] = uint8_t(numPositions);
  g_out[countsOff + 2] = newMap.size() & 0xFF;
  g_out[countsOff + 3] = (newMap.size() >> 8) & 0xFF;
  for (int k = 0; k < numPositions; k++) {
    const int p = positions[k];
    if (p < 0 || p >= numPatterns) { g_error = "the order list names a pattern that does not exist"; return 0; }
    if (version >= 14) put16(g_out, patRows[p]);
    for (int c = 0; c < numChannels; c++) put16(g_out, patRefs[p][c]);
  }
  g_out.insert(g_out.end(), src + sampleHdrOff, src + trackMapOff);
  for (int m : newMap) put16(g_out, m);
  g_out.insert(g_out.end(), src + trackDataOff, src + sampleDataOff);
  for (const auto& t : newTracks) g_out.insert(g_out.end(), t.begin(), t.end());
  g_out.insert(g_out.end(), src + sampleDataOff, src + size);
  return 1;
}

}  // extern "C"
