// DEViLBOX adapter: bbmp's clean-room Ad Lib replayers (bbmp/PROVENANCE.md) as AdPlug
// players, so they play through the same OPL, render loop and muting as every other
// AdPlug format.
#include "bbmp_players.h"

#include <algorithm>

#include <binstr.h>
#include <fprovide.h>
#include <player.h>
#include <silentopl.h>

#include "bbmp_capture.h"

namespace adlib {
// bbmp_fmt.cpp and bbmp_cal.cpp: the patterns as the replayers read them.
bool fmtGrid(const std::vector<uint8_t>& d, const Capture& played, BbmpTrackerGrid& g);
bool calGrid(const std::vector<uint8_t>& d, const Capture& played, BbmpTrackerGrid& g);
}  // namespace adlib

// The D01 replayer lives in an anonymous namespace of its file; it is compiled here.
#include "adlib/d01_cr.cpp"

std::vector<unsigned char> bbmpReadAll(const CFileProvider& fp, const std::string& name) {
  std::vector<unsigned char> out;
  binistream* f = fp.open(name);
  if (!f) return out;
  const unsigned long size = CFileProvider::filesize(f);
  out.resize(size);
  if (size) f->readString(reinterpret_cast<char*>(out.data()), size);
  fp.close(f);
  return out;
}

namespace {

int g_bbmpRate = 48000;

std::string fileName(const std::string& path) {
  const size_t slash = path.find_last_of('/');
  return slash == std::string::npos ? path : path.substr(slash + 1);
}

// Pixel Painters, Sound Images Generation 2, Lemmings, Vibrants: these engines only
// write chip registers, so one run at load records every tick's writes, and update()
// replays one tick's worth on AdPlug's OPL.
class CbbmpAdlibPlayer : public CPlayer {
 public:
  explicit CbbmpAdlibPlayer(Copl* newopl) : CPlayer(newopl) {}

  bool load(const std::string& filename, const CFileProvider& fp) override {
    if (CFileProvider::extension(filename, ".fmf") || CFileProvider::extension(filename, ".ftf"))
      engine_ = adlib::playPpfCr;
    else if (CFileProvider::extension(filename, ".sig"))
      engine_ = adlib::playSigCr;
    else if (CFileProvider::extension(filename, ".lem"))
      engine_ = adlib::playLemCr;
    else if (CFileProvider::extension(filename, ".vib"))
      engine_ = adlib::playVibCr;
    else if (CFileProvider::extension(filename, ".fmt"))
      engine_ = adlib::playFmtCr, readGrid_ = adlib::fmtGrid;
    else if (CFileProvider::extension(filename, ".cal"))
      engine_ = adlib::playCalCr, readGrid_ = adlib::calGrid;
    else
      return false;
    std::vector<unsigned char> d = bbmpReadAll(fp, filename);
    if (d.empty()) return false;
    name_ = fileName(filename);
    adlib::memoryFiles()[name_] = std::vector<uint8_t>(d.begin(), d.end());
    track_ = -1;
    if (!capture(0)) return false;
    rewind(0);
    return true;
  }

  bool update() override {
    if (pos_ >= cap_.tickEnd.size()) return false;
    const uint32_t from = pos_ ? cap_.tickEnd[pos_ - 1] : cap_.pre;
    replay(from, cap_.tickEnd[pos_]);
    pos_++;
    return pos_ < cap_.tickEnd.size();
  }

  void rewind(int subsong) override {
    if (subsong < 0) subsong = track_ < 0 ? 0 : track_;
    if (subsong != track_ && !capture(subsong)) capture(0);
    opl->init();
    replay(0, cap_.pre);
    pos_ = 0;
  }

  float getrefresh() override { return static_cast<float>(cap_.hz > 0 ? cap_.hz : 70.0); }
  std::string gettype() override { return cap_.info.type; }
  std::string gettitle() override { return cap_.info.title; }
  std::string getauthor() override { return cap_.info.author; }
  unsigned int getsubsongs() override { return cap_.info.tracks > 0 ? cap_.info.tracks : 1; }
  unsigned int getsubsong() override { return track_ < 0 ? 0 : track_; }

  // The formats with patterns (the others keep AdPlug's defaults).
  const BbmpTrackerGrid* grid() const { return readGrid_ ? &grid_ : nullptr; }
  unsigned int getpatterns() override { return grid_.cells.size() / (64 * BbmpTrackerGrid::kChannels); }
  unsigned int getorders() override { return grid_.orders.size(); }
  unsigned int getorder() override { return playing().order; }
  unsigned int getrow() override { return playing().row; }
  // The ticks of the song's first row.
  unsigned int getspeed() override { return cap_.rows.size() > 1 ? cap_.rows[1].tick - cap_.rows[0].tick : 0; }
  unsigned int getinstruments() override { return grid_.instruments.size(); }
  std::string getinstrument(unsigned int i) override { return i < grid_.instruments.size() ? grid_.instruments[i].name : ""; }

 private:
  adlib::Capture::Row playing() const {
    auto next = std::upper_bound(cap_.rows.begin(), cap_.rows.end(), pos_,
                                 [](size_t pos, const adlib::Capture::Row& r) { return pos < r.tick; });
    return next == cap_.rows.begin() ? adlib::Capture::Row{0, 0, 0} : *(next - 1);
  }
  bool capture(int track) {
    adlib::Capture& c = adlib::capture();
    c.error.clear();
    const int rc = engine_(name_.c_str(), track, 49716, 0);
    if (rc != 0 || c.tickEnd.empty()) return false;
    cap_ = c;
    // the engines keep their own copy; the global one is reused by the next load
    c.reg.clear();
    c.val.clear();
    c.tickEnd.clear();
    c.rows.clear();
    track_ = track;
    grid_ = BbmpTrackerGrid();
    if (readGrid_ && !readGrid_(adlib::memoryFiles()[name_], cap_, grid_)) return false;
    return true;
  }

  void replay(uint32_t from, uint32_t to) {
    for (uint32_t i = from; i < to; i++) {
      const uint16_t r = cap_.reg[i];
      if (r == adlib::Capture::kInit) {
        opl->init();
        continue;
      }
      opl->setchip(r >> 8);
      opl->write(r & 0xff, cap_.val[i]);
    }
    opl->setchip(0);
  }

  int (*engine_)(const char*, int, int, long long) = nullptr;
  std::string name_;
  bool (*readGrid_)(const std::vector<uint8_t>&, const adlib::Capture&, BbmpTrackerGrid&) = nullptr;
  BbmpTrackerGrid grid_;
  adlib::Capture cap_;
  int track_ = -1;
  size_t pos_ = 0;
};

class Cd01Player;
Cd01Player* g_extraOwner = nullptr;

// EdLib D01: played live, since the sample voice is mixed into the output as it plays.
class Cd01Player : public CPlayer {
 public:
  explicit Cd01Player(Copl* newopl) : CPlayer(newopl) {}
  ~Cd01Player() override {
    if (g_extraOwner == this) g_extraOwner = nullptr;
    delete song_;
  }

  bool load(const std::string& filename, const CFileProvider& fp) override {
    if (!CFileProvider::extension(filename, ".d01")) return false;
    std::vector<unsigned char> raw = bbmpReadAll(fp, filename);
    d_.assign(raw.begin(), raw.end());
    if (d_.size() < 0x77 || !adlib::hasId(d_) || d_[6] != 0x80 || d_[9] == 0) return false;

    const size_t dot = filename.find_last_of('.');
    const std::string stem = filename.substr(0, dot);
    raw = bbmpReadAll(fp, stem + ".s01");
    if (raw.empty()) raw = bbmpReadAll(fp, stem + ".S01");
    s_.assign(raw.begin(), raw.end());
    haveSamples_ = s_.size() >= 0x40 && adlib::hasId(s_);

    // the subsongs that last more than two seconds are the tracks, as playD01Cr has it
    const int hz = adlib::timerRate(d_);
    const long long most = 1200LL * hz;
    long long tried = 0;
    for (int s = 0; s < d_[9] && tried < adlib::kMostDryTicks; s++) {
      CSilentopl probe;
      adlib::D01 p(d_, nullptr, s, 8000, probe, nullptr);
      long long n = 1;
      while (p.tick() && ++n < most) {}
      tried += n;
      if (n > 2LL * hz) offered_.push_back(s);
    }
    if (offered_.empty()) return false;
    title_ = adlib::fromCp437(adlib::field(&d_[0x0b], 32));
    author_ = adlib::fromCp437(adlib::field(&d_[0x2b], 32));
    rewind(0);
    return true;
  }

  bool update() override {
    g_extraOwner = this;
    return song_->tick();
  }

  void rewind(int subsong) override {
    if (subsong < 0 || subsong >= static_cast<int>(offered_.size())) subsong = 0;
    track_ = subsong;
    delete song_;
    song_ = new adlib::D01(d_, haveSamples_ ? &s_ : nullptr, offered_[subsong], g_bbmpRate, *opl, nullptr);
  }

  void mix(short* buf, int frames) {
    if (song_ && haveSamples_) song_->mix(buf, frames);
  }

  bool events(std::vector<BbmpD01Event>& out, int& rowTicks) const {
    out.clear();
    CSilentopl probe;
    adlib::D01 p(d_, nullptr, offered_[track_], 8000, probe, nullptr);
    long long tick = 0;
    p.onEvent = [&](const adlib::D01::Event& e) {
      out.push_back({tick, e.track, e.rest, e.tie, e.typed, e.freq, e.instrument, e.volume, e.vibrato, e.slide});
    };
    rowTicks = p.rowTicks();
    // as long as load() let the subsong run when it measured it
    const long long most = 1200LL * adlib::timerRate(d_);
    bool goesOn = true;
    while (goesOn && tick < most) {
      tick++;
      goesOn = p.tick();
    }
    return true;
  }

  // The instrument table runs to the next table in the header after it, or to the end.
  int instrumentCount() const {
    auto w = [this](size_t p) { return p + 1 < d_.size() ? d_[p] | d_[p + 1] << 8 : 0; };
    const size_t first = w(0x6f);
    size_t end = d_.size();
    for (size_t h = 0x6b; h <= 0x75; h += 2)
      if (static_cast<size_t>(w(h)) > first && static_cast<size_t>(w(h)) < end) end = w(h);
    return first < end ? static_cast<int>((end - first) / 16) : 0;
  }
  const unsigned char* instrument(int i) const {
    const size_t a = (d_[0x6f] | d_[0x70] << 8) + 16 * static_cast<size_t>(i);
    return i >= 0 && i < instrumentCount() && a + 16 <= d_.size() ? &d_[a] : nullptr;
  }

  float getrefresh() override { return static_cast<float>(adlib::timerRate(d_)); }
  std::string gettype() override { return haveSamples_ ? "EdLib D01" : "EdLib D01 (no .s01 samples)"; }
  std::string gettitle() override { return title_; }
  std::string getauthor() override { return author_; }
  unsigned int getsubsongs() override { return static_cast<unsigned int>(offered_.size()); }
  unsigned int getsubsong() override { return static_cast<unsigned int>(track_); }

 private:
  std::vector<uint8_t> d_, s_;
  bool haveSamples_ = false;
  std::vector<int> offered_;
  adlib::D01* song_ = nullptr;
  int track_ = 0;
  std::string title_, author_;
};

}  // namespace

CPlayer* bbmpAdlibFactory(Copl* opl) { return new CbbmpAdlibPlayer(opl); }
CPlayer* bbmpD01Factory(Copl* opl) { return new Cd01Player(opl); }

const BbmpTrackerGrid* bbmpTrackerGrid(CPlayer* p) {
  auto* a = dynamic_cast<CbbmpAdlibPlayer*>(p);
  return a ? a->grid() : nullptr;
}

bool bbmpD01Events(CPlayer* p, std::vector<BbmpD01Event>& events, int& rowTicks) {
  auto* d = dynamic_cast<Cd01Player*>(p);
  return d && d->events(events, rowTicks);
}
int bbmpD01InstrumentCount(CPlayer* p) {
  auto* d = dynamic_cast<Cd01Player*>(p);
  return d ? d->instrumentCount() : 0;
}
const unsigned char* bbmpD01Instrument(CPlayer* p, int index) {
  auto* d = dynamic_cast<Cd01Player*>(p);
  return d ? d->instrument(index) : nullptr;
}

void bbmpSetRate(int rate) { g_bbmpRate = rate; }
void bbmpMixExtra(short* stereo, int frames) {
  if (g_extraOwner) g_extraOwner->mix(stereo, frames);
}
