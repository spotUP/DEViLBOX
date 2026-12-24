// Reference: the vendored AdPlug HSC, LDS, D00, CMF, LAA and ROL players, the small tracker players of adlplay3.exe and bbmp's EdLib player, logging every OPL write per tick plus the PIT divisor the
// tick rate needs. CMF and LAA wait from event to event, ROL and EDL may tick slowly: each wait is split into timer periods of at most 1/60 s, and
// `tick` counts those periods. usage: ref-adl <song.hsc|.lds|.ld0|.d00|.cmf|.laa|.edl|.rol|.amd|.xms|.sa2|.sat|.dfm|.cff|.mad|.bam|.mkj|.jbm|.xsm|.mtk|.dmo|.s3m|.ksm|.xad|.sci|.imf|.wlf|.pis|.mtr|.plx|.m|.dtm|.fmk|.sdb|.agd|.sqx|.hsq|.ha2|.adl|.fmf|.ftf|.as3m|.adlib|.sig|.sng|.d01|.fmt|.vib|.cal|.mus> <ticks>
// (a .rol takes the standard.bnk beside it, a .ksm the insts.dat, a .sci the patch.003 whose name starts with the same three letters)
// A .sig, .d01, .cal or .mus holds several too: SUBSONG=<number> picks one, 0 without it.
// An .adl holds several tunes: SUBSONG=<number> picks one; ticks "tune" prints the one the app opens (adplug_wasm.cpp chooseDefaultSubsong).
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <new>
#include <string>
#include <vector>
#include "hsc.h"
#include "lds.h"
#include "d00.h"
#include "cmf.h"
#include "cmfmcsop.h"
#include "mid.h"
#include "rol.h"
#include "imf.h"
#include "amd.h"
#include "sa2.h"
#include "dfm.h"
#include "cff.h"
#include "mad.h"
#include "bam.h"
#include "mkj.h"
#include "jbm.h"
#include "xsm.h"
#include "mtk.h"
#include "dmo.h"
#include "s3m.h"
#include "ksm.h"
#include "bmf.h"
#include "flash.h"
#include "hybrid.h"
#include "hyp.h"
#include "psi.h"
#include "rat.h"
#include "mtr.h"
#include "dtm.h"
#include "pis.h"
#include "plx.h"
#include "u6m.h"
#include "herad.h"
#include "fmk.h"
#include "adl.h"
#include "fmc.h"
#include "adtrack.h"
#include "nick_jones.h"
#include "bbmp_players.h"
#include "fprovide.h"
#include "adplug.h"
CAdPlugDatabase *CAdPlug::database = 0;
// Zeroed blocks, as the DOS player's operator new: a field the player never sets reads the same on both sides.
void *operator new(size_t n) { return calloc(1, n); }
void operator delete(void *p) noexcept { free(p); }
static int tick;
static bool quiet, keyOn;
struct LogOpl : Copl {
  void write(int reg, int val) {
    if (((reg & 0xF0) == 0xB0 && (reg & 15) < 9 && (val & 0x20)) || ((reg & 0xff) == 0xBD && (val & 0x20) && (val & 0x1F))) keyOn = true;
    if (!quiet) printf("%d %03x %02x\n", tick, (currChip ? 0x100 : 0) | (reg & 0xff), val & 0xff);
  }
  void init() {}
};
// Sample starts and stops of a .d01, with an Adler-32 of the bytes that play.
static std::vector<unsigned char> samples;
void refLine(const std::string &s) {
  int start, length, tc;
  if (quiet) return;
  if (sscanf(s.c_str(), "P %d %d %d", &start, &length, &tc) != 3) { printf("%d %s\n", tick, s.c_str()); return; }
  unsigned a = 1, b = 0;
  for (int i = 0; i < length; i++) { a = (a + samples[start + i]) % 65521; b = (b + a) % 65521; }
  printf("%d P %d %d %d %08x\n", tick, start, length, tc, b << 16 | a);
}
// Seconds between the first and the last key-on in the first 10 s, or -1 without one.
static double keyOnSpan(CPlayer *p) {
  double t = 0, first = -1, last = -1;
  while (t < 10) {
    keyOn = false;
    bool more = p->update();
    if (keyOn) { if (first < 0) first = t; last = t; }
    t += 1 / p->getrefresh();
    if (!more) break;
  }
  return first < 0 ? -1 : last - first;
}
static int openedTune(CPlayer *p) {
  const int start = p->getsubsong(), n = p->getsubsongs();
  if (n < 2 || keyOnSpan(p) >= 0) return start;
  int any = -1;
  for (int s = 0; s < n && s < 256; s++) {
    p->rewind(s);
    double span = keyOnSpan(p);
    if (span >= 2) return s;
    if (span >= 0 && any < 0) any = s;
  }
  return any < 0 ? start : any;
}
static CPlayer *pickCmf(const char *name, Copl *opl) {
  char sig[4] = {};
  if (FILE *f = fopen(name, "rb")) { fread(sig, 1, 4, f); fclose(f); }
  return !memcmp(sig, "A.H.", 4) ? (CPlayer *)new CcmfmacsoperaPlayer(opl) : new CcmfPlayer(opl);
}
static CPlayer *pickXad(const char *name, Copl *o) {
  char head[80] = {};
  if (FILE *f = fopen(name, "rb")) { fread(head, 1, 80, f); fclose(f); }
  switch (head[76]) {
    case 1: return new CxadhypPlayer(o);
    case 2: return new CxadpsiPlayer(o);
    case 3: return new CxadflashPlayer(o);
    case 4: return new CxadbmfPlayer(o);
    case 5: return new CxadratPlayer(o);
    default: return new CxadhybridPlayer(o);
  }
}
// The formats of adlplay3.exe to adlplay7.exe.
static CPlayer *pickTracker(const char *name, const char *ext, Copl *o) {
  auto is = [ext](const char *e) { return !strcasecmp(ext, e); };
  if (is("amd") || is("xms")) return new CamdLoader(o);
  if (is("sa2") || is("sat")) return new Csa2Loader(o);
  if (is("dfm")) return new CdfmLoader(o);
  if (is("cff")) return new CcffLoader(o);
  if (is("mad")) return new CmadLoader(o);
  if (is("bam")) return new CbamPlayer(o);
  if (is("mkj")) return new CmkjPlayer(o);
  if (is("jbm")) return new CjbmPlayer(o);
  if (is("xsm")) return new CxsmPlayer(o);
  if (is("mtk")) return new CmtkLoader(o);
  if (is("dmo")) return new CdmoLoader(o);
  if (is("s3m") || is("as3m")) return new Cs3mPlayer(o);
  if (is("imf") || is("wlf") || is("adlib")) return new CimfPlayer(o);
  if (is("ksm")) return new CksmPlayer(o);
  if (is("xad")) return pickXad(name, o);
  if (is("pis")) return new CpisPlayer(o);
  if (is("mtr")) return new CmtrLoader(o);
  if (is("plx")) return new CplxPlayer(o);
  if (is("m")) return new Cu6mPlayer(o);
  if (is("dtm")) return new CdtmLoader(o);
  if (is("fmk")) return new CfmkPlayer(o);
  if (is("sdb") || is("agd") || is("sqx") || is("hsq") || is("ha2")) return new CheradPlayer(o);
  if (is("adl")) return new CadlPlayer(o);
  if (is("sng")) {
    long size = 0;
    if (FILE *f = fopen(name, "rb")) { fseek(f, 0, SEEK_END); size = ftell(f); fclose(f); }
    return size == 36000 ? (CPlayer *)new CadtrackLoader(o) : new CfmcLoader(o);
  }
  if (is("mus")) return nickJonesFactory(o);
  if (is("d01")) return bbmpD01Factory(o);
  if (is("fmf") || is("ftf") || is("sig") || is("lem") || is("fmt") || is("vib") || is("cal")) return bbmpAdlibFactory(o);
  return 0;
}
int main(int c, char **v) {
  LogOpl opl;
  CProvider_Filesystem fp;
  const char *ext = strrchr(v[1], '.') + 1;
  bool laa = !strcasecmp(ext, "laa") || !strcasecmp(ext, "sci"), cmf = !strcasecmp(ext, "cmf"), rol = !strcasecmp(ext, "rol"), edl = !strcasecmp(ext, "edl"), fmk = !strcasecmp(ext, "fmk"), pixel = !strcasecmp(ext, "fmf") || !strcasecmp(ext, "ftf") || !strcasecmp(ext, "sig") || !strcasecmp(ext, "lem") || !strcasecmp(ext, "fmt") || !strcasecmp(ext, "vib") || !strcasecmp(ext, "cal");
  const bool d01 = !strcasecmp(ext, "d01"), sig = d01 || !strcasecmp(ext, "sig") || !strcasecmp(ext, "cal") || !strcasecmp(ext, "mus"), tuneOnly = !strcmp(v[2], "tune");
  quiet = tuneOnly || sig; // loading a .sig, .d01, .cal or .mus starts its first song: only the picked one is logged
  CPlayer *tracker = pickTracker(v[1], ext, &opl);
  CPlayer *p = tracker ? tracker : rol ? new CrolPlayer(&opl) : edl ? bbmpEdlFactory(&opl) : (*ext | 32) == 'h' ? (CPlayer *)new ChscPlayer(&opl) : laa ? new CmidPlayer(&opl) : cmf ? pickCmf(v[1], &opl) : (*ext | 32) == 'l' ? (CPlayer *)new CldsPlayer(&opl) : new Cd00Player(&opl);
  if (!p->load(v[1], fp)) { fprintf(stderr, "load failed\n"); return 1; }
  if (d01) {
    std::string name = v[1];
    name[name.size() - 3] = 's';
    if (FILE *f = fopen(name.c_str(), "rb")) { for (int ch; (ch = fgetc(f)) != EOF;) samples.push_back(ch); fclose(f); }
  }
  if (tuneOnly) { printf("%d\n", openedTune(p)); return 0; }
  const int subsong = getenv("SUBSONG") && (sig || !strcasecmp(ext, "adl")) ? atoi(getenv("SUBSONG")) : 0;
  if (sig || !strcasecmp(ext, "adl")) { quiet = false; p->rewind(subsong); }
  // (adlplay.exe clears OPL3 mode, register 105h, before the player starts; verify.sh drops that one line.)
  int ticks = atoi(v[2]); unsigned last = 0, left = 0, wait = 17045, parts = 0, most = tracker || laa || cmf || rol || edl ? 19886 : 65536;
  for (tick = 0; tick <= ticks; tick++) {
    if (!left) {
      if (tick && !p->update() && (laa || rol || fmk || pixel)) {
        for (int i = 0; i < 9; i++) opl.write(0xB0 + i, 0);
        opl.write(0xBD, 0);
        p->rewind(subsong);
      }
      // Tempo 0 keeps the tick length (70 Hz before the first rate), as adplug_wasm.cpp does.
      if (p->getrefresh() > 0) wait = (unsigned)(1193182.0f / p->getrefresh() + 0.5f);
      left = wait;
      if (most == 65536 && left > 65536) left = 65536;
      parts = (left + most - 1) / most;
    }
    unsigned d = left / parts--;
    left -= d;
    if (d != last) { printf("%d pit %u\n", tick, d); last = d; }
  }
}
