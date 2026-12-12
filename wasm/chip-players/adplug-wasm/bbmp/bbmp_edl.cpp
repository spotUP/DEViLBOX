// DEViLBOX adapter: bbmp's EdLib (.edl) engine (bbmp/PROVENANCE.md) as an AdPlug player.
// The song is unpacked and turned into a D00 file by bbmp's code, and AdPlug's own D00
// player (with bbmp's guard against damaged songs) plays it.
#include <string>
#include <vector>

#include "bbmp_players.h"

// The converter lives in an anonymous namespace of its file; it is compiled here.
#include "misc/edl_cr.cpp"

namespace misc {

// The helpers misc/common.h declares, in place of bbmp-misc.cpp (which renders to stdout).
// shortcut: bytes above 0x7F become '?', upgrade to a CP437 table if titles need it.
std::string fromCp437(const std::string& s) {
  std::string out;
  for (unsigned char c : s) out += c < 0x80 ? static_cast<char>(c) : '?';
  return out;
}
std::string field(const void* p, size_t size) {
  const char* c = static_cast<const char*>(p);
  size_t n = 0;
  while (n < size && c[n]) n++;
  while (n > 0 && (c[n - 1] == ' ' || c[n - 1] == '\t')) n--;
  return std::string(c, n);
}
void header(const Info&) {}
int fail(const std::string&) { return 1; }
bool emit(const int16_t*, size_t) { return false; }
std::vector<uint8_t> readFile(const char*) { return std::vector<uint8_t>(); }

namespace {

class CedlPlayer : public GuardedD00 {
 public:
  explicit CedlPlayer(Copl* newopl) : GuardedD00(newopl, true) {}

  bool load(const std::string& filename, const CFileProvider& fp) override {
    if (!CFileProvider::extension(filename, ".edl")) return false;
    const std::vector<unsigned char> raw = bbmpReadAll(fp, filename);
    const std::vector<uint8_t> file(raw.begin(), raw.end());
    std::vector<uint8_t> song;
    if (!unpack(file, song).empty()) return false;
    std::vector<uint8_t> d00;
    {
      Converter conv(song);
      const Area& i = conv.block3();
      if (std::memcmp(i.m.data(), kId, 6) != 0) return false;
      if (i.byte(6) != 0 || i.byte(0x0A) != 0) return false;   // made for another sound card
      try {
        d00 = conv.run();
      } catch (const Damaged&) {
        return false;
      }
    }
    MemoryProvider provider(d00);
    if (!GuardedD00::load("song.d00", provider)) return false;
    rewind(0);
    return true;
  }

  std::string gettype() override { return "EdLib song (" + GuardedD00::gettype() + ")"; }
};

}  // namespace
}  // namespace misc

CPlayer* bbmpEdlFactory(Copl* opl) { return new misc::CedlPlayer(opl); }
