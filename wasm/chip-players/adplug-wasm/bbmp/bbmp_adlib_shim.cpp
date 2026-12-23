// DEViLBOX adapter: the helpers bbmp's adlib/common.h declares, in place of bbmp's
// bbmp-adlib.cpp (which renders to stdout). Here nothing is rendered: Chip records the
// writes and play() runs the song's timer routine to its end, one tick at a time, into
// capture(). CbbmpAdlibPlayer replays that capture on AdPlug's OPL.
#include <algorithm>
#include <map>

#include "adlib/common.h"
#include "bbmp_capture.h"

namespace adlib {

Capture& capture() {
  static Capture c;
  return c;
}

std::map<std::string, std::vector<uint8_t>>& memoryFiles() {
  static std::map<std::string, std::vector<uint8_t>> files;
  return files;
}

// shortcut: bytes above 0x7F become '?', upgrade to a CP437 table if titles need it.
std::string fromCp437(const std::string& s) {
  std::string out;
  for (unsigned char c : s) out += c < 0x80 ? static_cast<char>(c) : '?';
  return out;
}

// field() and baseName() as bbmp-adlib.cpp has them.
std::string field(const void* p, size_t size) {
  const char* c = static_cast<const char*>(p);
  size_t n = 0;
  while (n < size && c[n]) n++;
  while (n > 0 && (c[n - 1] == ' ' || c[n - 1] == '\t')) n--;
  return std::string(c, n);
}

std::string baseName(const char* path) {
  std::string s(path);
  const size_t slash = s.find_last_of('/');
  if (slash != std::string::npos) s = s.substr(slash + 1);
  const size_t dot = s.find_last_of('.');
  if (dot != std::string::npos && dot > 0) s = s.substr(0, dot);
  return s;
}

std::string headerLine(const Info&) { return std::string(); }
void header(const Info&) {}
int fail(const std::string& why) {
  capture().error = why;
  return 1;
}
bool emit(const int16_t*, size_t) { return false; }

std::vector<uint8_t> readFile(const char* path) {
  auto& files = memoryFiles();
  auto it = files.find(path);
  return it == files.end() ? std::vector<uint8_t>() : it->second;
}

OplLog::OplLog(const char*, const char*, int, const Info&, long long, double, int, long long) {}
OplLog::~OplLog() {}
void OplLog::write(int, int) {}
void OplLog::line(const std::string&) {}
void OplLog::tickStart() {}
void OplLog::tickEnd(bool) {}

// Every engine builds its probes first and the chip it plays on last, so a new chip
// starts the capture afresh.
Chip::Chip(int) {
  currType = TYPE_OPL3;
  Capture& c = capture();
  c.reg.clear();
  c.val.clear();
  c.tickEnd.clear();
  c.rows.clear();
  c.pre = 0;
}
Chip::~Chip() {}

void onRow(int order, int row) {
  Capture& c = capture();
  c.rows.push_back({static_cast<uint32_t>(c.tickEnd.size() + 1), order, row});
}
void Chip::write(int reg, int val) {
  const int r = (currChip << 8 | reg) & 0x1ff;
  regs_[r] = static_cast<uint8_t>(val);
  capture().reg.push_back(static_cast<uint16_t>(r));
  capture().val.push_back(static_cast<uint8_t>(val));
}
void Chip::init() {
  currChip = 0;
  std::fill(regs_, regs_ + sizeof(regs_), 0);
  capture().reg.push_back(Capture::kInit);
  capture().val.push_back(0);
}
void Chip::update(short*, int) {}
void Chip::traceTick(long long) {}
void Chip::traceText(const std::string&) {}

int play(Song& song, Chip&, const Info& info, int, long long, long long, long long maxMs) {
  Capture& c = capture();
  c.info = info;
  c.hz = song.hz();
  c.pre = static_cast<uint32_t>(c.reg.size());
  const long long most = static_cast<long long>(maxMs / 1000.0 * song.hz());
  for (long long t = 0; t < most; t++) {
    const bool goesOn = song.tick();
    c.tickEnd.push_back(static_cast<uint32_t>(c.reg.size()));
    if (!goesOn) break;
  }
  return 0;
}

}  // namespace adlib
