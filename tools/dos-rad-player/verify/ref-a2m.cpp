// Reference: the vendored AdPlug a2m-v2.cpp (AT2's own player, the source the AdPlug WASM compiles), logging every OPL
// write per tick plus the PIT divisor the tick rate needs. usage: ref-a2m <song.a2m> <ticks>
#include <cstdio>
#include <cstdlib>
#include "a2m-v2.h"
#include "fprovide.h"
#include "adplug.h"
CAdPlugDatabase *CAdPlug::database = 0;
static int tick;
struct LogOpl : Copl {
  void write(int reg, int val) { printf("%d %03x %02x\n", tick, (currChip ? 0x100 : 0) | (reg & 0xff), val & 0xff); }
  void init() {}
};
int main(int c, char **v) {
  LogOpl opl;
  CProvider_Filesystem fp;
  Ca2mv2Player p(&opl);
  if (!p.load(v[1], fp)) { fprintf(stderr, "load failed\n"); return 1; }
  int ticks = atoi(v[2]); unsigned last = 0;
  // PIT counts for the current refresh, capped at 65536: the same rule as a2mplay.cpp's setDivisor().
  for (tick = 0; tick <= ticks; tick++) {
    if (tick) p.update();
    unsigned d = 1193182u / (unsigned)p.getrefresh(); if (d > 65536) d = 65536;
    if (d != last) { printf("%d pit %u\n", tick, d); last = d; }
  }
}
