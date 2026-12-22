// Reference: the vendored AdPlug HSC, LDS, D00, CMF, LAA and ROL players and bbmp's EdLib player, logging every OPL write per tick plus the PIT divisor the
// tick rate needs. CMF and LAA wait from event to event, ROL and EDL may tick slowly: each wait is split into timer periods of at most 1/60 s, and
// `tick` counts those periods. usage: ref-adl <song.hsc|.lds|.ld0|.d00|.cmf|.laa|.edl|.rol> <ticks>  (a .rol takes the standard.bnk beside it)
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <new>
#include "hsc.h"
#include "lds.h"
#include "d00.h"
#include "cmf.h"
#include "cmfmcsop.h"
#include "mid.h"
#include "rol.h"
#include "bbmp_players.h"
#include "fprovide.h"
#include "adplug.h"
CAdPlugDatabase *CAdPlug::database = 0;
// Zeroed blocks, as the DOS player's operator new: a field the player never sets reads the same on both sides.
void *operator new(size_t n) { return calloc(1, n); }
void operator delete(void *p) noexcept { free(p); }
std::vector<unsigned char> bbmpReadAll(const CFileProvider &fp, const std::string &name) { // as in bbmp_players.cpp
  std::vector<unsigned char> out;
  binistream *f = fp.open(name);
  if (!f) return out;
  out.resize(CFileProvider::filesize(f));
  f->readString((char *)out.data(), out.size());
  fp.close(f);
  return out;
}
static int tick;
struct LogOpl : Copl {
  void write(int reg, int val) { printf("%d %03x %02x\n", tick, reg & 0xff, val & 0xff); }
  void init() {}
};
static CPlayer *pickCmf(const char *name, Copl *opl) {
  char sig[4] = {};
  if (FILE *f = fopen(name, "rb")) { fread(sig, 1, 4, f); fclose(f); }
  return !memcmp(sig, "A.H.", 4) ? (CPlayer *)new CcmfmacsoperaPlayer(opl) : new CcmfPlayer(opl);
}
int main(int c, char **v) {
  LogOpl opl;
  CProvider_Filesystem fp;
  const char *ext = strrchr(v[1], '.') + 1;
  bool laa = !strcasecmp(ext, "laa"), cmf = !strcasecmp(ext, "cmf"), rol = !strcasecmp(ext, "rol"), edl = !strcasecmp(ext, "edl");
  CPlayer *p = rol ? new CrolPlayer(&opl) : edl ? bbmpEdlFactory(&opl) : (*ext | 32) == 'h' ? (CPlayer *)new ChscPlayer(&opl) : laa ? new CmidPlayer(&opl) : cmf ? pickCmf(v[1], &opl) : (*ext | 32) == 'l' ? (CPlayer *)new CldsPlayer(&opl) : new Cd00Player(&opl);
  if (!p->load(v[1], fp)) { fprintf(stderr, "load failed\n"); return 1; }
  // (adlplay.exe clears OPL3 mode, register 105h, before the player starts; verify.sh drops that one line.)
  int ticks = atoi(v[2]); unsigned last = 0, left = 0, parts = 0, most = laa || cmf || rol || edl ? 19886 : 65536;
  for (tick = 0; tick <= ticks; tick++) {
    if (!left) {
      if (tick && !p->update() && (laa || rol)) {
        for (int i = 0; i < 9; i++) opl.write(0xB0 + i, 0);
        opl.write(0xBD, 0);
        p->rewind(0);
      }
      left = (unsigned)(1193182.0f / p->getrefresh() + 0.5f);
      if (most == 65536 && left > 65536) left = 65536;
      parts = (left + most - 1) / most;
    }
    unsigned d = left / parts--;
    left -= d;
    if (d != last) { printf("%d pit %u\n", tick, d); last = d; }
  }
}
