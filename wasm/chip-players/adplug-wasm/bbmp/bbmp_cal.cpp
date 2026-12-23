// DEViLBOX adapter: the patterns of Shadowlands' music (.cal), read as bbmp's replayer
// (Cal::readRow) reads them.
#include "bbmp_capture.h"
#include "bbmp_players.h"

// The replayer lives in an anonymous namespace of its file; it is compiled here.
#include "adlib/cal_cr.cpp"

namespace adlib {

bool calGrid(const std::vector<uint8_t>& d, const Capture& played, BbmpTrackerGrid& g) {
  Layout lay;
  if (!layout(d, lay)) return false;
  size_t s = 0;   // the tune's record: the track counts the sounds that have channels
  for (size_t k = 0, tune = 0; k < lay.sounds; k++) {
    const size_t r = 0x158 + 16 * k;
    if (d[r + 13] != 0 && static_cast<int>(tune++) == played.info.track) s = r;
  }
  if (s == 0) return false;
  auto at = [&](size_t o) { return o < d.size() ? d[o] : 0; };
  g.channels = kSlots;

  for (size_t i = 0; i < played.info.names.size(); i++) {
    const size_t o = 16 * static_cast<size_t>(lay.instr) + ((lay.area + 10 + 64 * i) & 0xffff);   // as loadInstrument()
    BbmpTrackerGrid::Instrument ins = {played.info.names[i], {}};
    for (int op = 0; op < 2; op++) {
      auto b = [&](int n) { return at(o + 13 * op + n); };
      ins.regs[op] = (b(9) ? 0x80 : 0) | (b(10) ? 0x40 : 0) | (b(5) ? 0x20 : 0) | (b(11) ? 0x10 : 0) | (b(1) & 15);
      ins.regs[2 + op] = b(0) * 64 | ((63 - b(8)) & 0x3f);
      ins.regs[4 + op] = b(3) * 16 | (b(6) & 15);
      ins.regs[6 + op] = ((15 - b(4)) & 15) * 16 | (b(7) & 15);
      ins.regs[8 + op] = at(o + 26 + op) & 3;
    }
    ins.regs[10] = (at(o + 2) & 7) * 2;
    g.instruments.push_back(ins);
  }

  const int melodic = d[s + 13], inFile = d[0x118] ? d[0x118] : 16;
  g.cells.assign(lay.patterns * 64 * BbmpTrackerGrid::kChannels, 0);
  for (size_t p = 0; p < lay.patterns; p++) {
    const size_t w = lay.table + 2 * p;
    const size_t b = 16 * static_cast<size_t>(static_cast<uint16_t>((at(w) | at(w + 1) << 8) - lay.first));
    uint32_t q = lay.area;
    auto byte = [&](uint32_t o) { return at(b + (o & 0xffff)); };
    for (int row = 0; row < 64; row++) {
      const int mask = byte(q) | byte(q + 1) << 8;
      q = (q + 2) & 0xffff;
      for (int bit = 0; bit < 16 && bit < inFile + 5; bit++) {
        if (!(mask >> (15 - bit) & 1)) continue;
        const int c = bit < inFile ? (bit < melodic ? bit : -1) : 6 + bit - inFile;
        const uint8_t note = byte(q), instrument = byte(q + 1), argument = byte(q + 3);
        uint8_t effect = byte(q + 2) & 0x1f;
        q = (q + 4) & 0xffff;
        if (c < 0) continue;   // a melodic cell this tune does not play
        const uint8_t k = note - 12;
        unsigned shown = note != 0 && k < 96 ? k + 1 : 0;
        if (note == 0 && effect == 6) {
          shown = 127;
          effect = 0;
        }
        g.cells[(p * 64 + row) * BbmpTrackerGrid::kChannels + c] = shown | instrument << 8 | effect << 16 | static_cast<unsigned>(argument) << 24;
      }
    }
  }
  // The player's orders count from the start of the list all tunes share, and so do its jumps.
  for (int o = 0; o <= d[s + 11]; o++) g.orders.push_back(d[0x18 + o]);
  return true;
}

}  // namespace adlib
