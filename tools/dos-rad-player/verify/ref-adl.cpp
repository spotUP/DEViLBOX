// Reference: the vendored AdPlug HSC, LDS and D00 players, logging every OPL write per tick plus the PIT divisor the
// tick rate needs. usage: ref-adl <song.hsc|.lds|.ld0|.d00> <ticks>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <new>
#include "hsc.h"
#include "lds.h"
#include "d00.h"
#include "fprovide.h"
#include "adplug.h"
CAdPlugDatabase *CAdPlug::database = 0;
// Zeroed blocks, as the DOS player's operator new: a field the player never sets reads the same on both sides.
void *operator new(size_t n) { return calloc(1, n); }
void operator delete(void *p) noexcept { free(p); }
static int tick;
struct LogOpl : Copl {
  void write(int reg, int val) { printf("%d %03x %02x\n", tick, reg & 0xff, val & 0xff); }
  void init() {}
};
int main(int c, char **v) {
  LogOpl opl;
  CProvider_Filesystem fp;
  const char *ext = strrchr(v[1], '.') + 1;
  CPlayer *p = (*ext | 32) == 'h' ? (CPlayer *)new ChscPlayer(&opl) : (*ext | 32) == 'l' ? (CPlayer *)new CldsPlayer(&opl) : new Cd00Player(&opl);
  if (!p->load(v[1], fp)) { fprintf(stderr, "load failed\n"); return 1; }
  // (adlplay.exe clears OPL3 mode, register 105h, before the player starts; verify.sh drops that one line.)
  int ticks = atoi(v[2]); unsigned last = 0;
  for (tick = 0; tick <= ticks; tick++) {
    if (tick) p->update();
    unsigned d = (unsigned)(1193182.0f / p->getrefresh() + 0.5f); if (d > 65536) d = 65536;
    if (d != last) { printf("%d pit %u\n", tick, d); last = d; }
  }
}
