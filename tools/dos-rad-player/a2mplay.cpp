// Adlib Tracker II (.a2m / .a2t) as an MS-DOS .EXE (link-flat --exe: the .COM layout past 64 KB): AdPlug's a2m-v2 player, which Dmitry Smagin adapted directly
// from AT2's own FreePascal source, over the DOS glue shared with radplay (screen, INT 8, OPL ports, DBXR tail).
// The tail after "DBXR" title\0 author\0 message\0 holds a little-endian uint32 tune length, then the tune.
//
// Needs a 386 with x87 (387 or 486DX): the player computes its timer rate and vibrato tables in floating point.
// Song data (median ~70 KB, up to 2 MB) lives above the 64 KB segment, reached in unreal mode (DS/ES limit 4 GB),
// so the player refuses to start under a V86 memory manager (EMM386). The heap lives in extended memory: the player
// keeps every pattern AT2 can hold plus 255 FM-register macros (about 1.5 MB for a v9-14 song), far past 640 KB.
//
// Compiled a second time with -DADL (build.sh: public/dos/adlplay.exe) for the small AdPlug players below. That tail
// carries the song's file extension (3 letters and a zero) between the length and the tune, which picks the player.
// A third time with -DADL -DROL_EDL (public/dos/adlplay2.exe) for .rol, .edl and .imf/.wlf: all players together do not fit the one
// 64 KB segment of code. A .rol tune is followed by a uint32 length and the instrument bank (standard.bnk) its instrument names refer to.
// A fourth time with -DADL -DTRACKERS (public/dos/adlplay3.exe) for the small tracker formats: .amd .xms .sa2 .sat .dfm .cff .mad
// .bam .mkj .jbm .xsm .mtk .dmo.
// A fifth time with -DADL -DKSM_XAD (public/dos/adlplay4.exe) for .ksm, .xad and .s3m songs with AdLib instruments. A .ksm tune is followed by its instrument file
// (insts.dat), a .sci tune (adlplay.exe) by the patch.003 of its game, both as the bank of a .rol is.
// A sixth time with -DADL -DMORE (public/dos/adlplay5.exe) for .pis .mtr .plx .m .dtm .fmk, and the Herad songs (.sdb .agd .sqx .hsq .ha2).
// A seventh time with -DADL -DMORE -DWESTWOOD (public/dos/adlplay6.exe) for Westwood .adl, which is past 64 KB with the others. An .adl file holds several tunes: the number of the one to play follows it as a bank of one byte.
// An eighth time with -DADL -DPIXEL (public/dos/adlplay7.exe) for the Pixel Painters songs .fmf and .ftf and Sound Images Generation 2 .sig and Sound Interface System .lem, by bbmp's
// replayers, and Faust Music Creator .sng. A .sig file holds several songs: the number of the one to play follows it as a bank of one byte.
// A ninth time with -DADL -DD01SB (public/dos/adlplay8.exe) for EdLib songs with samples (.d01), by bbmp's replayer. The tune is followed by a bank:
// the number of the song to play in one byte, then the .s01 with the samples, which play on a Sound Blaster (sbdsp.h).
// A tenth time with -DADL -DFMT_VIB (public/dos/adlplay9.exe) for FM Tracker .fmt, Vibrants .vib and Shadowlands .cal by bbmp's replayers, Nick Jones'
// driver (.mus) by the app's own port, and AdLib Tracker .sng. A .cal or .mus holds several tunes: the number of the one to play follows it as a bank of
// one byte. An AdLib Tracker song is followed by its instruments (.ins) as the bank.
#include <stdint.h>
#include <stddef.h>
#include "libc.h"
#ifdef MORE
#include <stdarg.h>
#endif

static void dosPrint(const char *s);
static void xmsRelease();

extern "C" {
void *memset(void *d, int c, size_t n) { uint8_t *p = (uint8_t *)d; while (n--) *p++ = (uint8_t)c; return d; }
void *memcpy(void *d, const void *s, size_t n) {
  uint8_t *p = (uint8_t *)d; const uint8_t *q = (const uint8_t *)s;
  while (n--) *p++ = *q++;
  return d;
}
void *memmove(void *d, const void *s, size_t n) {
  uint8_t *p = (uint8_t *)d; const uint8_t *q = (const uint8_t *)s;
  if (p < q) while (n--) *p++ = *q++;
  else while (n--) p[n] = q[n];
  return d;
}
int memcmp(const void *a, const void *b, size_t n) {
  const uint8_t *p = (const uint8_t *)a, *q = (const uint8_t *)b;
  for (; n; n--, p++, q++) if (*p != *q) return *p - *q;
  return 0;
}
// 64-bit shifts, which -Oz calls instead of writing them out. Halves only: a 64-bit shift here would call itself.
union Halves { uint64_t all; uint32_t half[2]; };
uint64_t __ashldi3(uint64_t v, int n) {
  Halves h; h.all = v;
  for (; n > 0; n--) { h.half[1] = h.half[1] << 1 | h.half[0] >> 31; h.half[0] <<= 1; }
  return h.all;
}
uint64_t __lshrdi3(uint64_t v, int n) {
  Halves h; h.all = v;
  for (; n > 0; n--) { h.half[0] = h.half[0] >> 1 | h.half[1] << 31; h.half[1] >>= 1; }
  return h.all;
}
size_t strlen(const char *s) { size_t n = 0; while (s[n]) n++; return n; }
int strncmp(const char *a, const char *b, size_t n) {
  for (; n; n--, a++, b++) { if (*a != *b) return (uint8_t)*a - (uint8_t)*b; if (!*a) return 0; }
  return 0;
}
char *strncpy(char *d, const char *s, size_t n) {
  size_t i = 0;
  for (; i < n && s[i]; i++) d[i] = s[i];
  for (; i < n; i++) d[i] = 0;
  return d;
}

// shortcut: bump heap with a size header; free only returns the most recent block. A song loads once per run;
// upgrade to a free list if a driver ever allocates in its tick.
static uint8_t *heapPtr, *heapEnd;
// The vendored loader never checks an allocation: running out is fatal here, never a null pointer it writes through.
void *malloc(size_t n) {
  size_t need = ((n + 15) & ~(size_t)15) + 16;
  if ((size_t)(heapEnd - heapPtr) < need) { dosPrint("Not enough memory for this song (needs extended memory).\r\n$"); abort(); }
  uint8_t *b = heapPtr;
  heapPtr += need;
  *(size_t *)b = need;
  return b + 16;
}
void free(void *p) {
  if (!p) return;
  uint8_t *b = (uint8_t *)p - 16;
  if (b + *(size_t *)b == heapPtr) heapPtr = b;
}
void *calloc(size_t n, size_t m) { void *p = malloc(n * m); if (p) memset(p, 0, n * m); return p; }
void *realloc(void *p, size_t n) {
  if (!p) return malloc(n);
  size_t old = *(size_t *)((uint8_t *)p - 16) - 16;
  void *q = malloc(n);
  if (q) memmove(q, p, old < n ? old : n);
  return q;
}
int strcmp(const char *a, const char *b) { return strncmp(a, b, ~(size_t)0); }
#ifdef ROL_EDL
int toupper(int c) { return c >= 'a' && c <= 'z' ? c - 32 : c; }
int stricmp(const char *a, const char *b) {
  while (*a && toupper((uint8_t)*a) == toupper((uint8_t)*b)) a++, b++;
  return toupper((uint8_t)*a) - toupper((uint8_t)*b);
}
#endif
char *strcpy(char *d, const char *s) { memcpy(d, s, strlen(s) + 1); return d; }
double sqrt(double v) { long double r; asm("fsqrt" : "=t"(r) : "0"((long double)v)); return r; }
// 2^(e log2 b) in x87 extended precision, for b > 0.
double pow(double b, double e) {
  long double x, whole, r;
  asm("fyl2x" : "=t"(x) : "0"((long double)b), "u"((long double)e) : "st(1)");
  asm("frndint" : "=t"(whole) : "0"(x));
  asm("f2xm1" : "=t"(r) : "0"(x - whole));
  asm("fscale" : "=t"(r) : "0"(r + 1.0L), "u"(whole));
  return r;
}
int abs(int v) { return v < 0 ? -v : v; }
double round(double v) { return v < 0 ? -(double)(int32_t)(-v + 0.5) : (double)(int32_t)(v + 0.5); }
int snprintf(char *s, size_t n, const char *, ...) { if (n) *s = 0; return 0; }
int printf(const char *, ...) { return 0; }
#ifdef MORE
// Hexadecimal fields of a fixed width ("%02x"), all that mtr.cpp reads.
int sscanf(const char *s, const char *fmt, ...) {
  va_list to;
  va_start(to, fmt);
  int fields = 0;
  while (*fmt) {
    if (*fmt++ != '%') continue;
    int width = 0;
    while (*fmt >= '0' && *fmt <= '9') width = width * 10 + *fmt++ - '0';
    fmt++;
    while (*s == ' ' || (*s >= 9 && *s <= 13)) s++;
    unsigned v = 0;
    int digits = 0;
    for (; digits < width; digits++, s++) {
      const int c = *s | 32, d = *s >= '0' && *s <= '9' ? *s - '0' : c >= 'a' && c <= 'f' ? c - 'a' + 10 : -1;
      if (d < 0) break;
      v = v << 4 | d;
    }
    if (!digits) break;
    *va_arg(to, unsigned *) = v;
    fields++;
  }
  va_end(to);
  return fields;
}
#endif
void abort(void) { xmsRelease(); asm volatile("movw $0x4C01, %%ax; int $0x21" : : : "ax"); for (;;) {} }
void __cxa_pure_virtual() { abort(); }
}
void *operator new(size_t n) { return calloc(1, n); }
void *operator new[](size_t n) { return calloc(1, n); }
void *operator new(size_t, void *p) { return p; }
void operator delete(void *p) { free(p); }
void operator delete[](void *p) { free(p); }
void operator delete(void *p, size_t) { free(p); }
void operator delete[](void *p, size_t) { free(p); }

#ifdef ADL
#define PLAYER "AdLib player"
static char *strstr(char *s, const char *t) {
  size_t n = strlen(t);
  for (; *s; s++) if (!strncmp(s, t, n)) return s;
  return 0;
}
#if defined(PIXEL) || defined(D01SB) || defined(FMT_VIB)
// What bbmp's replayers use of its common.h. The log is never on.
#include <vector>
#include "player.h"
namespace adlib {
struct Song {
  virtual ~Song() {}
  virtual bool tick() = 0;
  virtual double hz() const = 0;
};
struct OplLog {
  void write(int, int) {}
  void line(const char *) {}
  void tickStart() {}
  void tickEnd(bool) {}
};
}
#endif
#ifdef ROL_EDL
#include "d00.cpp"
#include "composer.cpp"
#include "rol.cpp"
#include "imf.cpp"
// EdLib .edl: bbmp's converter (edl.inc and blast.inc, cut out by build.sh) unpacks the song and makes the D00 that
// AdPlug's D00 player plays, as the app does. There are no exceptions here: a damaged song ends the program.
static void dosPrint(const char *s);
namespace std { using ::memcmp; using ::memcpy; using ::strlen; }
[[noreturn]] static void badSong() { dosPrint("This song is damaged.\r\n$"); abort(); }
#include "blast.inc"
#define throw badSong(), (void)
#include "edl.inc"
#undef throw
#elif defined(TRACKERS)
#include "protrack.cpp"
#include "amd.cpp"
#include "sa2.cpp"
#include "dfm.cpp"
#include "cff.cpp"
#include "mad.cpp"
#include "bam.cpp"
#include "mkj.cpp"
#include "xsm.cpp"
#include "hsc.cpp"
#include "mtk.cpp"
#define notetable jbm_notetable // jbm.cpp and s3m.cpp both name a file static so
#include "jbm.cpp"
#undef notetable
#include "s3m.cpp"
#include "dmo.cpp"
#elif defined(KSM_XAD)
#include "s3m.cpp"
#include "ksm.cpp"
#include "xad.cpp"
#include "bmf.cpp"
#include "flash.cpp"
#include "hybrid.cpp"
#include "hyp.cpp"
#include "psi.cpp"
#include "rat.cpp"
#elif defined(PIXEL)
// ppf.inc, sig.inc and lem.inc (cut out by build.sh) are bbmp's ppf_cr.cpp, sig_cr.cpp and lem_cr.cpp.
#include "ppf.inc"
#include "sig.inc"
#include "lem.inc"
#include "protrack.cpp"
#include "fmc.cpp"
#elif defined(D01SB)
// d01.inc (cut out by build.sh) is bbmp's d01_cr.cpp; its sample starts go to the Sound Blaster.
#include "sbdsp.h"
#include "d01.inc"
#elif defined(FMT_VIB)
// fmt.inc, vib.inc and cal.inc (cut out by build.sh) are bbmp's fmt_cr.cpp, vib_cr.cpp and cal_cr.cpp, nickjones.inc the driver in the app's nick_jones.cpp.
#include <algorithm>
namespace std {
using ::memcmp; using ::memcpy;
template <class I, class O> void copy(I a, I b, O to) { while (a != b) *to++ = *a++; }
template <class I> void fill(I a, I b, int v) { while (a != b) *a++ = v; }
}
namespace adlib { static void onRow(int, int) {} } // the pattern grid's
// The images a Vibrants song has gone through, by fingerprint: open addressing, room for the 1200 s after which the app ends a song (84,002 ticks).
class SeenImages {
  enum : uint32_t { kSlots = 1 << 17, kMost = 84002 };
  uint64_t *slot;
  uint32_t n = 0;
public:
  // One table for all rounds: free() only takes back the newest block, so a table per round would be lost each time the song starts again.
  SeenImages() {
    static uint64_t *table = 0;
    if (table) memset(table, 0, kSlots * sizeof *table); else table = new uint64_t[kSlots];
    slot = table;
  }
  // True when the image is new.
  bool add(uint64_t h) {
    if (n >= kMost) return false;
    if (!h) h = 1;
    uint32_t i = (uint32_t)h & (kSlots - 1);
    for (; slot[i]; i = (i + 1) & (kSlots - 1)) if (slot[i] == h) return false;
    slot[i] = h;
    n++;
    return true;
  }
};
#include "fmt.inc"
#include "vib.inc"
#include "cal.inc"
#include "nickjones.inc"
#include "protrack.cpp"
#include "adtrack.cpp"
#elif defined(WESTWOOD)
#include "adl.cpp"
#undef override
#elif defined(MORE)
#include "protrack.cpp"
#include "mtr.cpp"
#include "dtm.cpp"
#include "pis.cpp"
#include "plx.cpp"
#include "u6m.cpp"
#include "herad.cpp"
#include "fmk.cpp"
#undef override
#else
#include "hsc.cpp"
#include "lds.cpp"
#include "d00.cpp"
#include "cmf.cpp"
#include "cmfmcsop.cpp"
#include "mid.cpp"
#endif
#else
#define PLAYER "A2M player"
// The vendored player sources (copied next to this file by build.sh), one translation unit for link-flat.
// The depackers are C: let their malloc results convert as in C, and keep unlzss's file statics apart from unlzh's.
struct CVoidPtr { void *p; template <class T> operator T *() const { return (T *)p; } };
#define malloc(n) (CVoidPtr{malloc(n)})
#define calloc(n, m) (CVoidPtr{calloc(n, m)})
#define EOF (-1)
#include "unlzw.c"
#include "unlzh.c"
#define input_size lzss_input_size
#define output_size lzss_output_size
#define input_ptr lzss_input_ptr
#define output_ptr lzss_output_ptr
#define output_maxsize lzss_output_maxsize
#include "unlzss.c"
#undef input_size
#undef output_size
#undef input_ptr
#undef output_ptr
#undef output_maxsize
#include "depack.c"
#undef malloc
#undef calloc
#include "sixdepack.cpp"
#include "a2m-v2.cpp"
#endif

#include "dosglue.h"

struct DosOpl : Copl {
  void write(int reg, int val) {
    oplWrite(0, (uint16_t)((currChip ? 0x100 : 0) | (reg & 0xff)), (uint8_t)val);
  }
  void init() {}
};
#ifdef ADL
alignas(8) static uint8_t oplMem[sizeof(DosOpl)];
static CPlayer *player;
static bool atEnd; // the player stops at the end of the song and has to be started again
#else
alignas(8) static uint8_t oplMem[sizeof(DosOpl)], playerMem[sizeof(Ca2mv2Player)];
static Ca2mv2Player *player;
#endif
static binistream tuneStream;
static CFileProvider tuneProvider;
#if defined(ADL) && !defined(TRACKERS)
static binistream bankStream;
static uint32_t le32(const uint8_t *p) { return p[0] | p[1] << 8 | (uint32_t)p[2] << 16 | (uint32_t)p[3] << 24; }
// The second file follows the tune: a uint32 length, then its bytes.
static void openBank() {
  bankStream.size = le32(tuneStream.data + tuneStream.size);
  bankStream.data = tuneStream.data + tuneStream.size + 4;
  tuneProvider.bank = &bankStream;
}
#endif
#ifdef ROL_EDL
struct EdlPlayer : misc::GuardedD00 {
  explicit EdlPlayer(Copl *o) : GuardedD00(o, true) {}
  // As CedlPlayer::load in bbmp_edl.cpp.
  bool load(const std::string &name, const CFileProvider &) override {
    const std::vector<uint8_t> file(tuneStream.data, tuneStream.data + tuneStream.size);
    std::vector<uint8_t> song;
    if (!misc::unpack(file, song).empty()) return false;
    misc::Converter conv(song);
    const misc::Area &i = conv.block3();
    if (memcmp(i.m.data(), misc::kId, 6) != 0 || i.byte(6) != 0 || i.byte(0x0A) != 0) return false;
    const std::vector<uint8_t> &d00 = *new std::vector<uint8_t>(conv.run()); // the player reads it to the end
    tuneStream.data = d00.data();
    tuneStream.size = d00.size();
    tuneProvider.ext = "d00";
    if (!GuardedD00::load(name, tuneProvider)) return false;
    rewind(0);
    return true;
  }
};
#endif

#ifdef PIXEL
// The app's CbbmpAdlibPlayer (bbmp_players.cpp) records these ticks at load and replays them; here they run live.
struct PixelPlayer : CPlayer {
  std::vector<uint8_t> file;
  adlib::FmfLayout fmf;
  adlib::FtfLayout ftf;
  adlib::Song *song = 0;
  bool isFmf = false;
  explicit PixelPlayer(Copl *o) : CPlayer(o) {}
  bool load(const std::string &, const CFileProvider &) override {
    file = std::vector<uint8_t>(tuneStream.data, tuneStream.data + tuneStream.size);
    isFmf = adlib::fmfLayout(file, fmf);
    if (!isFmf && !adlib::ftfLayout(file, ftf)) return false;
    rewind(0);
    return true;
  }
  void rewind(int) override {
    delete song;
    if (isFmf) song = new adlib::Fmf(file, fmf, *opl, 0);
    else song = new adlib::Ftf(file, ftf, *opl, 0);
  }
  bool update() override { return song->tick(); }
  float getrefresh() override { return (float)song->hz(); }
  std::string gettype() override { return std::string(); }
};
struct SigPlayer : CPlayer {
  std::vector<uint8_t> file;
  adlib::Sig *song = 0;
  int number = 0;
  explicit SigPlayer(Copl *o) : CPlayer(o) {}
  bool load(const std::string &, const CFileProvider &) override {
    file = std::vector<uint8_t>(tuneStream.data, tuneStream.data + tuneStream.size);
    if (!adlib::Sig::ok(file)) return false;
    // As playSigCr: the tunes the app offers are the songs that last more than two ticks. The rest are silent stubs.
    struct NoOpl : Copl { void write(int, int) {} void init() {} } none;
    int left = *bankStream.data;
    for (int s = 1; s <= file[4] && !number; s++) {
      adlib::Sig probe(file, s, none, 0);
      if (probe.tick() && probe.tick() && !left--) number = s;
    }
    if (!number) return false;
    rewind(0);
    return true;
  }
  void rewind(int) override { delete song; song = new adlib::Sig(file, number, *opl, 0); }
  bool update() override { return song->tick(); }
  float getrefresh() override { return (float)song->hz(); }
  std::string gettype() override { return std::string(); }
};
struct LemPlayer : CPlayer {
  std::vector<uint8_t> file;
  adlib::Lem *song = 0;
  explicit LemPlayer(Copl *o) : CPlayer(o) {}
  bool load(const std::string &, const CFileProvider &) override {
    file = std::vector<uint8_t>(tuneStream.data, tuneStream.data + tuneStream.size);
    if (!adlib::Lem::ok(file)) return false;
    rewind(0);
    return true;
  }
  void rewind(int) override { delete song; song = new adlib::Lem(file, *opl, 0); }
  bool update() override { return song->tick(); }
  float getrefresh() override { return (float)song->hz(); }
  std::string gettype() override { return std::string(); }
};
#endif

#ifdef D01SB
// As Cd01Player (bbmp_players.cpp).
struct D01Player : CPlayer {
  std::vector<uint8_t> file, samples;
  adlib::D01 *song = 0;
  int number = -1;
  explicit D01Player(Copl *o) : CPlayer(o) {}
  bool load(const std::string &, const CFileProvider &) override {
    file = std::vector<uint8_t>(tuneStream.data, tuneStream.data + tuneStream.size);
    if (file.size() < 0x77 || !adlib::hasId(file) || file[6] != 0x80 || !file[9]) return false;
    samples = std::vector<uint8_t>(bankStream.data + 1, bankStream.data + bankStream.size);
    // The songs the app offers are those that last more than two seconds.
    struct NoOpl : Copl { void write(int, int) {} void init() {} } none;
    int left = *bankStream.data;
    for (int s = 0; s < file[9] && number < 0; s++) {
      adlib::D01 probe(file, 0, s, 1, none, 0);
      int n = 0;
      while (n < 2 * adlib::timerRate(file) && probe.tick()) n++;
      if (n == 2 * adlib::timerRate(file) && !left--) number = s;
    }
    if (number < 0) return false;
    if (!sbOpen(samples.data(), samples.size(), bankStream.data + bankStream.size))
      message = "NO SOUND BLASTER FOUND: THE SAMPLES OF THIS SONG ARE MISSING.   ";
    rewind(0);
    return true;
  }
  void rewind(int) override { sbOff(); delete song; song = new adlib::D01(file, &samples, number, 1, *opl, 0); }
  // False from the tick on in which every voice has jumped back, but the voices play on from there by themselves.
  bool update() override { return song->tick() || song->sounding(); }
  float getrefresh() override { return (float)song->hz(); }
  std::string gettype() override { return std::string(); }
};
#endif

#ifdef FMT_VIB
struct NoOpl : Copl { void write(int, int) {} void init() {} };
// As CbbmpAdlibPlayer (bbmp_players.cpp), but live.
struct BbmpPlayer : CPlayer {
  std::vector<uint8_t> file;
  adlib::Song *song = 0;
  explicit BbmpPlayer(Copl *o) : CPlayer(o) {}
  virtual bool open() = 0; // false: not a song of this format
  virtual adlib::Song *start() = 0;
  bool load(const std::string &, const CFileProvider &) override {
    file = std::vector<uint8_t>(tuneStream.data, tuneStream.data + tuneStream.size);
    if (!open()) return false;
    rewind(0);
    return true;
  }
  void rewind(int) override { delete song; song = start(); }
  bool update() override { return song->tick(); }
  float getrefresh() override { return (float)song->hz(); }
  std::string gettype() override { return std::string(); }
};
struct FmtPlayer : BbmpPlayer {
  adlib::fmt::Layout layout;
  explicit FmtPlayer(Copl *o) : BbmpPlayer(o) {}
  bool open() override { layout = adlib::fmt::parse(file); return layout.ok; }
  adlib::Song *start() override { return new adlib::fmt::Fmt(file, layout, *opl, 0); }
};
struct VibPlayer : BbmpPlayer {
  explicit VibPlayer(Copl *o) : BbmpPlayer(o) {}
  bool open() override { return adlib::vib::Vib::ok(file); }
  adlib::Song *start() override { return new adlib::vib::Vib(file, *opl, 0); }
};
struct CalPlayer : BbmpPlayer {
  adlib::cal::Layout place;
  int sound = -1;
  explicit CalPlayer(Copl *o) : BbmpPlayer(o) {}
  bool open() override {
    if (!adlib::cal::layout(file, place)) return false;
    // As playCalCr: the tunes the app offers are the sounds with channels.
    int left = *bankStream.data;
    for (size_t k = 0; k < place.sounds && sound < 0; k++) if (file[0x158 + 16 * k + 13] && !left--) sound = k;
    return sound >= 0;
  }
  adlib::Song *start() override { return new adlib::cal::Cal(file, place, sound, *opl, 0); }
};
// As CnickJonesPlayer (nick_jones.cpp). The driver goes round by itself.
struct NickJonesPlayer : CPlayer {
  std::vector<uint8_t> file;
  nickjones::Driver *song = 0;
  int sound = -1;
  bool started = false;
  explicit NickJonesPlayer(Copl *o) : CPlayer(o) {}
  bool load(const std::string &, const CFileProvider &) override {
    using namespace nickjones;
    file = std::vector<uint8_t>(tuneStream.data, tuneStream.data + tuneStream.size);
    static const uint16_t kEntries[] = {0x367, 0x3eb, 0x423, 0x444, 0x465, 0x486, 0x3bd, 0x340};
    if (file.size() < kData + 12 || file.size() > 0xffff) return false;
    for (int i = 0; i < 8; i++) if (word(&file[4 * i]) != kEntries[i] || word(&file[4 * i + 2])) return false;
    const uint8_t *head = &file[kData];
    if (kData + word(head + 10) != file.size()) return false;
    for (int i = 0; i < 10; i += 2) if (word(head + i) >= word(head + i + 2)) return false;
    // The pieces are the control-channel sounds that start several voices; the rest are effects.
    NoOpl none;
    const int sounds = (word(head + 2) - word(head)) / 2;
    int left = *bankStream.data;
    for (int s = 0; s < sounds && s < 256 && sound < 0; s++) {
      Driver probe(file, none);
      const size_t at = probe.soundAt(s);
      if (at + 2 > file.size() || file[at] != kControl) continue;
      probe.reset();
      probe.start(s);
      probe.tick();
      if (probe.voices() >= 2 && !left--) sound = s;
    }
    if (sound < 0) return false;
    rewind(0);
    return true;
  }
  void rewind(int) override { delete song; song = new nickjones::Driver(file, *opl); started = false; }
  bool update() override {
    if (!started) { song->reset(); song->start(sound); started = true; }
    song->tick();
    return true;
  }
  float getrefresh() override { return (float)nickjones::kRate; }
  std::string gettype() override { return std::string(); }
};
#endif

// Same rule as verify/ref-a2m.cpp: PIT counts for the player's current refresh, capped at the PIT's 65536.
static void setDivisor() {
#ifdef ADL
  // Same rule as verify/ref-adl.cpp. LDS gives its rate as 1193182 / divisor, so rounding restores the exact divisor.
  // volatile: x87 keeps excess precision otherwise, and would round some rates to another count than the reference.
  volatile float hz = player->getrefresh();
  // A song may set tempo 0. As the app does (adplug_wasm.cpp): the tick length stays, and is 1/70 s before the first rate.
  if (!(hz > 0)) { if (!divisor) divisor = 17045; return; }
  volatile float d = 1193182.0f / hz;
  d = d + 0.5f;
  divisor = (uint32_t)d;
  if (maxPeriod == 65536 && divisor > 65536) divisor = 65536;
#else
  uint32_t d = 1193182u / (uint32_t)player->getrefresh();
  divisor = d > 65536 ? 65536 : d;
#endif
}
static void playerTick() {
#ifdef ADL
  // The MIDI and ROL players stop at the end of the song: silence the chip (its rewind leaves that to Copl::init) and start again.
  if (!player->update() && atEnd) {
    for (int i = 0; i < 9; i++) player->opl->write(0xB0 + i, 0);
    player->opl->write(0xBD, 0);
    player->rewind(0);
  }
#else
  player->update();
#endif
  setDivisor();
}

#ifdef ADL
static void x87Single() { static const uint16_t single = 0x007F; asm volatile("fldcw %0" : : "m"(single)); }
#endif

static void dosPrint(const char *s) { asm volatile("int $0x21" : : "a"(0x0900), "d"((uint16_t)(uintptr_t)s) : "memory"); }

alignas(8) static const uint64_t gdt[2] = {0, 0x008F92000000FFFFull}; // data: base 0, limit 4 GB, 16-bit
// Initialised so it lands in .data below 64 KB: lgdt in inline asm takes a 16-bit address.
static struct __attribute__((packed)) { uint16_t limit; uint32_t base; } gdtr = {sizeof(gdt) - 1, 0};

// Unreal mode: load DS/ES/SS through a 4 GB descriptor, drop back to real mode; the cached limits stay
// (SS too, so a heap address the compiler happens to reach through EBP still works).
static bool enterUnreal(uint16_t cs) {
  uint16_t msw;
  asm volatile("smsw %0" : "=r"(msw));
  if (msw & 1) return false;
  gdtr.limit = sizeof(gdt) - 1;
  gdtr.base = ((uint32_t)cs << 4) + (uint32_t)(uintptr_t)gdt;
  asm volatile("cli; lgdtl %0; movl %%cr0, %%eax; orb $1, %%al; movl %%eax, %%cr0; jmp 1f; 1:"
               "movw $8, %%bx; movw %%bx, %%ds; movw %%bx, %%es; movw %%bx, %%ss;"
               "andb $0xFE, %%al; movl %%eax, %%cr0; jmp 2f; 2:"
               "movw %%cx, %%ds; movw %%cx, %%es; movw %%cx, %%ss; sti"
               : : "m"(gdtr), "c"(cs) : "eax", "ebx", "memory");
  return true;
}

// ---- Extended memory for the heap ----
// XMS (HIMEM.SYS): the largest free block, locked, so its linear address is fixed; A20 on through the driver.
static uint32_t xmsEntry;
static uint16_t xmsHandle;
struct XmsRegs { uint16_t ax, bx, dx; };
static XmsRegs xmsCall(uint16_t ax, uint16_t dx) {
  uint16_t bx = 0;
  asm volatile("lcallw *%3" : "+a"(ax), "+b"(bx), "+d"(dx) : "m"(xmsEntry) : "cx", "memory");
  return {ax, bx, dx};
}
static void xmsRelease() {
  if (!xmsHandle) return;
  xmsCall(0x0D00, xmsHandle); xmsCall(0x0A00, xmsHandle); xmsCall(0x0600, 0);
  xmsHandle = 0;
}
// Returns the linear address of the block and its size in KB, or 0.
static uint32_t xmsAlloc(uint16_t &kb) {
  uint16_t ax = 0x4300;
  asm volatile("int $0x2f" : "+a"(ax));
  if ((ax & 0xff) != 0x80) return 0;
  uint16_t seg, off;
  asm volatile("pushw %%es; int $0x2f; movw %%es, %0; popw %%es" : "=r"(seg), "=b"(off) : "a"(0x4310) : "memory");
  xmsEntry = (uint32_t)seg << 16 | off;
  kb = xmsCall(0x0800, 0).ax;
  if (!kb) return 0;
  XmsRegs r = xmsCall(0x0900, kb);
  if (r.ax != 1) return 0;
  xmsHandle = r.dx;
  r = xmsCall(0x0C00, xmsHandle);
  if (r.ax != 1 || xmsCall(0x0500, 0).ax != 1) { xmsCall(0x0A00, xmsHandle); xmsHandle = 0; return 0; }
  return (uint32_t)r.dx << 16 | r.bx;
}
// No XMS driver: the BIOS count of KB above 1 MB, A20 on through port 92h.
// shortcut: assumes nothing else (VDISK, a RAM disk) owns extended memory; upgrade to INT 15h E820 if one ever does.
static uint32_t biosAlloc(uint16_t &kb) {
  uint16_t ax = 0x8800;
  asm volatile("clc; int $0x15; jnc 1f; xorw %%ax, %%ax; 1:" : "+a"(ax) : : "cc");
  kb = ax;
  if (!kb) return 0;
  uint8_t v;
  asm volatile("inb $0x92, %0" : "=a"(v));
  asm volatile("outb %0, $0x92" : : "a"((uint8_t)((v | 2) & ~1)));
  return 0x100000;
}

extern "C" void radMain() {
  asm volatile("fninit");
  uint16_t cs;
  asm volatile("movw %%cs, %0" : "=r"(cs));
  // The tail sits past 64 KB: unreal mode first.
  if (!enterUnreal(cs)) { dosPrint(PLAYER " needs real mode: boot without EMM386.\r\n$"); return; }
  const uint8_t *tune = readTail();
  if (!tune) return;
#ifdef ADL
  tuneProvider.ext = (const char *)tune + 4;
  tuneStream.data = tune + 8;
#else
  tuneStream.data = tune + 4;
#endif
  tuneStream.size = tune[0] | tune[1] << 8 | (uint32_t)tune[2] << 16 | (uint32_t)tune[3] << 24;
  uint16_t kb = 0;
  uint32_t lin = xmsAlloc(kb);
  if (!lin) lin = biosAlloc(kb);
  if (!lin) { dosPrint(PLAYER " needs extended memory (HIMEM.SYS, or RAM above 1 MB).\r\n$"); return; }
  heapPtr = (uint8_t *)(uintptr_t)(lin - ((uint32_t)cs << 4));
  heapEnd = heapPtr + (uint32_t)kb * 1024;

  tuneProvider.file = &tuneStream;
#ifdef ADL
  Copl *opl = new (oplMem) DosOpl;
#ifdef TRACKERS
  const char *ext = tuneProvider.ext;
  switch (ext[0]) {
    case 'a': player = new CamdLoader(opl); break;
    case 'b': player = new CbamPlayer(opl); break;
    case 'c': player = new CcffLoader(opl); break;
    case 'd': if (ext[1] == 'f') player = new CdfmLoader(opl); else player = new CdmoLoader(opl); break;
    case 'j': player = new CjbmPlayer(opl); break;
    case 'm':
      if (ext[1] == 'a') player = new CmadLoader(opl);
      else if (ext[1] == 'k') player = new CmkjPlayer(opl);
      else player = new CmtkLoader(opl);
      break;
    case 's': player = new Csa2Loader(opl); break;
    default: if (ext[1] == 'm') player = new CamdLoader(opl); else player = new CxsmPlayer(opl);
  }
  // XSM ticks 5 times a second and tracker tempos may be slow: wait in periods of at most 1/60 s, so the screen keeps moving.
  maxPeriod = 19886;
#elif defined(KSM_XAD)
  if (tuneProvider.ext[0] == 'k') { openBank(); player = new CksmPlayer(opl); }
  else if (tuneProvider.ext[0] == 's') player = new Cs3mPlayer(opl);
  else switch (tuneStream.data[76]) { // the player number in the XAD header (xad.h)
    case 1: player = new CxadhypPlayer(opl); break;
    case 2: player = new CxadpsiPlayer(opl); break;
    case 3: player = new CxadflashPlayer(opl); break;
    case 4: player = new CxadbmfPlayer(opl); break;
    case 5: player = new CxadratPlayer(opl); break;
    default: player = new CxadhybridPlayer(opl);
  }
  // Flash songs tick 17.5 times a second, slower than the PC timer can: wait in periods of at most 1/60 s.
  maxPeriod = 19886;
#elif defined(PIXEL)
  x87Single();
  if (tuneProvider.ext[0] == 'f') { atEnd = true; player = new PixelPlayer(opl); }
  else if (tuneProvider.ext[1] == 'i') { atEnd = true; openBank(); player = new SigPlayer(opl); }
  else if (tuneProvider.ext[0] == 'l') { atEnd = true; player = new LemPlayer(opl); }
  else player = new CfmcLoader(opl);
  // FTF ticks 16.4 times a second, slower than the PC timer can: wait in periods of at most 1/60 s.
  maxPeriod = 19886;
#elif defined(D01SB)
  atEnd = true;
  openBank();
  player = new D01Player(opl);
  maxPeriod = 19886;
#elif defined(FMT_VIB)
  atEnd = true;
  openBank();
  switch (tuneProvider.ext[0]) {
    case 'f': player = new FmtPlayer(opl); break;
    case 'v': player = new VibPlayer(opl); break;
    case 'c': player = new CalPlayer(opl); break;
    case 'm': player = new NickJonesPlayer(opl); break;
    default: atEnd = false; player = new CadtrackLoader(opl);
  }
  // AdLib Tracker ticks 18.2 times a second: wait in periods of at most 1/60 s.
  maxPeriod = 19886;
#elif defined(WESTWOOD)
  player = new CadlPlayer(opl);
  maxPeriod = 19886;
#elif defined(MORE)
  x87Single(); // plx.cpp works out its rate in floats
  const char *ext = tuneProvider.ext;
  switch (ext[0]) {
    case 'p': if (ext[1] == 'i') player = new CpisPlayer(opl); else player = new CplxPlayer(opl); break;
    case 'm': if (ext[1]) player = new CmtrLoader(opl); else player = new Cu6mPlayer(opl); break;
    case 'd': player = new CdtmLoader(opl); break;
    case 'f': atEnd = true; player = new CfmkPlayer(opl); break; // stands still at the end of the song
    default: player = new CheradPlayer(opl);
  }
  // DeFy songs tick 18.2 times a second: wait in periods of at most 1/60 s.
  maxPeriod = 19886;
#else
  switch (tuneProvider.ext[0]) {
#ifndef ROL_EDL
    case 'h': player = new ChscPlayer(opl); break;
    case 'l':
      atEnd = tuneProvider.ext[1] == 'a';
      // mid.cpp works out its waits in 32-bit floats: x87 must round each step the same way, or some waits are one PIT count off.
      if (atEnd) x87Single();
      if (atEnd) player = new CmidPlayer(opl); else player = new CldsPlayer(opl);
      break;
    case 'c':
      if (!memcmp(tuneStream.data, "A.H.", 4)) player = new CcmfmacsoperaPlayer(opl); else player = new CcmfPlayer(opl);
      break;
    case 's': // Sierra: the MIDI player, with the instruments of the game's patch.003
      atEnd = true;
      x87Single();
      openBank();
      player = new CmidPlayer(opl);
      break;
    default: player = new Cd00Player(opl);
  }
  // CMF and LAA tick only when an event is due, up to minutes apart: wait in periods of 1/60 s, so the screen keeps moving.
  if (atEnd || tuneProvider.ext[0] == 'c') maxPeriod = 19886;
#else
    case 'r': // rol.cpp computes its rate in floats too
      x87Single();
      atEnd = true;
      openBank();
      player = new CrolPlayer(opl);
      break;
    case 'i': case 'w': // id Software music, .wlf at 700 Hz and .imf at 560 Hz (imf.cpp getrate); its rate is a float too
      x87Single();
      player = new CimfPlayer(opl);
      break;
    default: player = new EdlPlayer(opl);
  }
  // ROL ticks 4 to 30 times a second, IMF ticks once per event, and EDL may be slow too: wait in periods of at most 1/60 s, so the screen keeps moving.
  maxPeriod = 19886;
#endif
#endif
  // OPL2 songs: an OPL3 card must leave OPL3 mode, which an earlier program may have set.
  oplWrite(0, 0x105, 0);
#else
  player = new (playerMem) Ca2mv2Player(new (oplMem) DosOpl);
#endif
  if (!player->load(std::string("tune.a2m"), tuneProvider)) { dosPrint("Cannot load this song.\r\n$"); xmsRelease(); return; }
#ifdef WESTWOOD
  openBank();
  player->rewind(*bankStream.data);
#endif
  setDivisor();
#ifdef ADL
  runUntilKey(usesOpl3);
#ifdef D01SB
  sbClose();
#endif
#else
  runUntilKey(true);
#endif
  asm volatile("movw $0x0003, %%ax; int $0x10" : : : "ax");
  xmsRelease();
}
