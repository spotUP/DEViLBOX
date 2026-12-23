// DEViLBOX adapter: the patterns of an FM Tracker song (.fmt), read as bbmp's replayer
// (Fmt::seek and Fmt::cell) reads them.
#include "bbmp_capture.h"
#include "bbmp_players.h"

// The replayer lives in an anonymous namespace of its file; it is compiled here.
#include "adlib/fmt_cr.cpp"

namespace adlib {

bool fmtGrid(const std::vector<uint8_t>& d, const Capture& played, BbmpTrackerGrid& g) {
  const Layout l = parse(d);
  if (!l.ok) return false;
  const bool rhythm = d[0x48] != 0;
  g.channels = rhythm ? 11 : 9;

  // One list for the six kinds, in the file's order; firstOf = where a kind starts.
  int firstOf[6];
  for (int k = 0; k < 6; k++) {
    firstOf[k] = static_cast<int>(g.instruments.size());
    for (const std::vector<uint8_t>& r : l.kinds[k]) {
      BbmpTrackerGrid::Instrument i = {"", {}};   // the file has no instrument names
      if (k < 2) {
        for (int b = 0; b < 8; b++) i.regs[b] = r[b];
        i.regs[8] = r[k ? 8 : 9];
        i.regs[9] = r[k ? 9 : 10];
        i.regs[10] = k ? 0 : r[8];
      } else {   // one operator: as the carrier, beside a silent modulator
        i.regs[2] = 0x3f;
        for (int b = 0; b < 5; b++) i.regs[2 * b + 1] = r[b];
        i.regs[10] = 1;
      }
      g.instruments.push_back(i);
    }
  }
  auto listed = [&](int c, int n) {   // 1-based; 0 for a number outside the kind's instruments
    const int kind = rhythm && c >= 6 ? c - 5 : 0;
    return n < static_cast<int>(l.kinds[kind].size()) ? firstOf[kind] + n + 1 : 0;
  };

  g.cells.assign(l.pattern.size() * 64 * BbmpTrackerGrid::kChannels, 0);
  for (size_t p = 0; p < l.pattern.size(); p++) {
    const std::vector<uint8_t>& s = l.pattern[p];
    auto pat = [&](size_t at) { return at < s.size() ? s[at] : 0; };
    size_t at = 0;
    for (int n = 0; n < 64 * g.channels;) {
      const int first = pat(at), key = first >> 4, low = first & 15;
      if (key == 15) {   // a run of empty cells
        n += low + 1;
        at++;
        continue;
      }
      const int c = n % g.channels;
      const bool melodic = !rhythm || c < 6;
      unsigned effect = melodic ? pat(at + 1) & 15 : low;
      unsigned argument = pat(at + (melodic ? 2 : 1));
      unsigned note = 0, instrument = 0;
      // The drums' notes have no octave in the file: shown in block 4.
      if (key >= 1 && key <= 12) note = 12 * (melodic ? low & 7 : 4) + key;
      else if (key == 13 && low == 0 && melodic) note = 127;
      if (effect == 9 && (instrument = listed(c, argument)) != 0) effect = argument = 0;
      g.cells[(p * 64 + n / g.channels) * BbmpTrackerGrid::kChannels + c] = note | instrument << 8 | effect << 16 | argument << 24;
      at += melodic ? 3 : 2;
      n++;
    }
  }
  for (int o = 0; o < 128 && static_cast<int8_t>(d[0x60 + o]) >= 0; o++) g.orders.push_back(d[0x60 + o]);

  // Effect 9 sets a channel's instrument for the notes after it: each note gets the one it is
  // first played with.
  int now[BbmpTrackerGrid::kChannels];
  for (int c = 0; c < g.channels; c++) now[c] = listed(c, d[0x4a] & 1 ? d[0x30 + c] : 0);
  for (const Capture::Row& r : played.rows) {
    if (r.order >= static_cast<int>(g.orders.size()) || g.orders[r.order] >= l.pattern.size()) continue;
    for (int c = 0; c < g.channels; c++) {
      unsigned& cell = g.cells[(g.orders[r.order] * 64 + r.row) * BbmpTrackerGrid::kChannels + c];
      if (cell >> 8 & 0xff) now[c] = cell >> 8 & 0xff;
      else if ((cell & 0xff) && (cell & 0xff) != 127) cell |= now[c] << 8;
    }
  }
  return true;
}

}  // namespace adlib
