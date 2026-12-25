// DEViLBOX adapter: bbmp's EdLib (.edl) engine (bbmp/PROVENANCE.md) as an AdPlug player.
// The song is unpacked and turned into a D00 file by bbmp's code, and AdPlug's own D00
// player (with bbmp's guard against damaged songs) plays it.
#include <string>
#include <vector>

#include <silentopl.h>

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
    std::vector<uint8_t>& d00 = song_;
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

  const std::vector<uint8_t>& song() const { return song_; }

 private:
  std::vector<uint8_t> song_;   // the D00 file the song is played as
};

// Plays a D00 song on a silent chip and notes what its sequences say.
class D00Probe : public GuardedD00 {
 public:
  explicit D00Probe(Copl* opl) : GuardedD00(opl, true) {}

  void run(size_t maxSteps, std::vector<BbmpD01Event>& events, std::vector<long long>& stepTicks) {
    const long long most = static_cast<long long>(1200 * getrefresh());
    bool goesOn = true;
    for (tick_ = 1; goesOn && tick_ <= most; tick_++) {
      if (steps()) {
        if (stepTicks.size() == maxSteps) return;
        stepTicks.push_back(tick_);
      }
      heard_.clear();
      goesOn = update();
      for (BbmpD01Event& e : heard_) {
        const auto& ch = channel[e.track];
        e.instrument = ch.inst;
        e.volume = ch.vol;
        e.vibrato = ch.vibdepth ? ch.vibdepth << 8 | (ch.vibspeed & 0xFF) : -1;
        e.slide = ch.slide;
        const bool special = e.setsInstrument && version == 4 && ch.ispfx != 0xffff;
        const char* at = reinterpret_cast<const char*>(spfx + ch.ispfx);   // only read when special
        if (special && at + sizeof(Sspfx) <= filedata + filesize)
          e.instrument = (static_cast<unsigned char>(at[0]) | static_cast<unsigned char>(at[1]) << 8) & 0xfff;
        events.push_back(e);
      }
    }
  }

 protected:
  void sequenceWord(unsigned char chan, unsigned short word) override {
    if (!channel[chan].pattpos) setsInstrument_[chan] = setsVolume_[chan] = false;   // a new sequence
    const int cnt = word >> 8, fx = word >> 12;
    int note = word & 0xFF;
    BbmpD01Event e{tick_, chan, false, false, 0x7E, 0, 0, 0, -1, 0};
    if (version ? cnt < 0x40 : !fx) {
      if (note == 0 || (note == 0x80 && version)) {
        e.rest = true;
      } else if (note != 0x7E && note != 0x80) {   // v0: 0x80 does not key off
        e.tie = version ? cnt >= 0x20 : cnt == 1;
        if (version && note > 0x80) note -= 0x80;   // locked: no track transpose
        static const int fnum[12] = {340, 363, 385, 408, 432, 458, 485, 514, 544, 577, 611, 647};
        e.typed = note;
        e.freq = fnum[note % 12] | (note / 12 & 7) << 10;
      }
    } else if (fx == 6) {   // cut
      e.rest = true;
    } else {   // an effect: the note it belongs to follows
      if (fx == 9) setsVolume_[chan] = true;
      if (fx == 12 || (fx == 11 && version == 4 && (word & 0xfff) != 0xfff)) setsInstrument_[chan] = true;
      return;
    }
    e.setsInstrument = setsInstrument_[chan];
    e.setsVolume = setsVolume_[chan];
    setsInstrument_[chan] = setsVolume_[chan] = false;
    heard_.push_back(e);
  }

 private:
  long long tick_ = 0;
  bool setsInstrument_[9] = {}, setsVolume_[9] = {};   // by the words since the track's last event
  std::vector<BbmpD01Event> heard_;

  // Whether a track takes a step in the coming tick (the test update() makes).
  bool steps() const {
    for (const auto& ch : channel)
      if (ch.speed && (version < 3 ? ch.del == 0 : ch.del > 0x7F)) return true;
    return false;
  }
};

}  // namespace
}  // namespace misc

bool bbmpD00Events(const char* data, size_t size, int subsong, size_t maxSteps,
                   std::vector<BbmpD01Event>& events, std::vector<long long>& stepTicks) {
  events.clear();
  stepTicks.clear();
  std::vector<uint8_t> file(data, data + size);
  misc::MemoryProvider provider(file);
  CSilentopl silent;
  misc::D00Probe probe(&silent);
  if (!probe.load("song.d00", provider)) return false;
  probe.rewind(subsong);
  probe.run(maxSteps, events, stepTicks);
  return !events.empty();
}

const std::vector<unsigned char>* bbmpEdlD00(CPlayer* p) {
  auto* edl = dynamic_cast<misc::CedlPlayer*>(p);
  return edl ? &edl->song() : nullptr;
}

CPlayer* bbmpEdlFactory(Copl* opl) { return new misc::CedlPlayer(opl); }
