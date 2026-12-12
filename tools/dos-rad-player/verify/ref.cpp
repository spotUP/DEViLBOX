// Reference: the vendored rad2.cpp RADPlayer (same source the AdPlug WASM compiles), unpatched, logging writes per tick.
#include <cstdio>
#include <cstdint>
#include <cstring>
#include <vector>
#include "rad2core.inc" // extracted by verify.sh from the vendored rad2.cpp
static int tick;
static void w(void *, uint16_t reg, uint8_t val) { printf("%d %03x %02x\n", tick, reg, val); }
int main(int c, char **v) {
  FILE *f = fopen(v[1], "rb"); std::vector<uint8_t> b(1 << 20); size_t n = fread(b.data(), 1, b.size(), f); b.resize(n);
  int ticks = atoi(v[2]);
  static RADPlayer p; p.Init(b.data(), w, 0);
  for (tick = 1; tick <= ticks; tick++) p.Update();
  tick = ticks + 1; p.Stop();
}
