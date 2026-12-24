/*
 * strc.cpp - ZXAYSTRC (compiled Sound Tracker) for aylet_wasm.c.
 *
 * The replayer is bbmp's, unmodified (third-party/bbmp/ay/stc_cr.cpp,
 * GPL-3.0-or-later). It is included here because its Player lives in an
 * anonymous namespace. Its registers go to aylet's AY (sound.c), as the FXM
 * player's do, so bbmp's own chip and frame clock are stubs below.
 */
#include "../../../../third-party/bbmp/ay/stc_cr.cpp"

namespace ay {
Psg::Psg() : ay_{nullptr, nullptr} {}
Psg::~Psg() {}
void Psg::setup(int, double, Chip, Layout, int) {}
void Psg::write(int, const Regs&) {}
void Psg::render(int16_t*, int) {}
void FrameEngine::setup(int, double, double, Chip, Layout, int) {}
int FrameEngine::render(int16_t*, int) { return 0; }
}  // namespace ay

namespace {
ay::Memory g_memory;
uint16_t g_base = 0;
std::unique_ptr<ay::Player> g_player;
std::vector<uint8_t> g_grid;
long g_ticks = 0;  /* ticks played since strc_init() */

void put16(size_t v) {
  g_grid.push_back(v & 0xFF);
  g_grid.push_back((v >> 8) & 0xFF);
}
}  // namespace

extern "C" {

/* 1 = ready to play `track`, 0 = refused by the replayer's own checks. */
int strc_init(const unsigned char* data, int len, int track) {
  g_player.reset();
  const std::vector<uint8_t> d(data, data + len);
  try {
    ay::StrcEngine check;
    ay::Info info;
    check.open("", d, track, 44100, info);
  } catch (const ay::Refused&) {
    return 0;
  }
  /* open() has checked every pointer used here */
  auto pointer = [&](long p) { return p + static_cast<int16_t>((d[p] << 8) | d[p + 1]); };
  const long song = pointer(pointer(18) + 4L * track + 2);
  g_base = (d[song + 4] << 8) | d[song + 5];
  g_memory = ay::Memory();
  std::memcpy(g_memory.m.data() + g_base, d.data() + song + 10, std::min<size_t>(len - (song + 10), 65536 - g_base));
  g_player.reset(new ay::Player(g_memory, g_base));
  g_ticks = 0;
  return 1;
}

/* One 1/50 s tick into `regs`; 1 when register 13 is to be written (that restarts the envelope). */
int strc_frame(unsigned char* regs) {
  ay::Regs r;
  g_player->tick(r);
  ++g_ticks;
  std::memcpy(regs, r.r, 14);
  return r.shape_written;
}

/*
 * order << 8 | row of the tick last played, -1 before the first. The player's row and order counters are private to
 * it; both step at one fixed rate (kRows rows of kDelay ticks an order, then the first order again), so its tick
 * count gives them exactly.
 */
int strc_position(void) {
  using namespace ay;
  if (!g_player || g_ticks == 0) return -1;
  const int rows = g_memory.at(g_base + kRows), delay = g_memory.at(g_base + kDelay);
  int orders = 0;
  while (g_memory.at(g_base + kPositions + 7 * orders + 1) != 0) ++orders;
  if (!rows || !delay || !orders) return -1;
  const long row = (g_ticks - 1) / delay;
  return static_cast<int>(row / rows % orders) << 8 | static_cast<int>(row % rows);
}

/*
 * The song of the last strc_init() as Player::row() reads it, little endian:
 *   u8 rows, u8 delay, u16 positions, u16 patterns, u16 pattern[positions],
 *   then per pattern: u8 transpose, rows x 3 channels x { note, sample << 4 | command, value }.
 * note: 0..95 = kNotes index, 0x80 = the sound goes on, 0xFF = rest (both with 0, 0).
 * A pattern is one distinct set of three channel addresses and a transpose.
 */
const unsigned char* strc_grid(void) {
  using namespace ay;
  g_grid.clear();
  if (!g_player) return nullptr;
  const int rows = g_memory.at(g_base + kRows);
  std::vector<std::array<uint8_t, 7>> patterns;
  std::vector<size_t> order;
  for (unsigned at = g_base + kPositions; g_memory.at(at + 1) != 0; at += 7) {
    std::array<uint8_t, 7> p;
    for (int i = 0; i < 7; ++i) p[i] = g_memory.at(at + i);
    size_t n = 0;
    while (n < patterns.size() && patterns[n] != p) ++n;
    if (n == patterns.size()) patterns.push_back(p);
    order.push_back(n);
  }
  g_grid.push_back(rows);
  g_grid.push_back(g_memory.at(g_base + kDelay));
  put16(order.size());
  put16(patterns.size());
  for (size_t n : order) put16(n);
  for (const auto& p : patterns) {
    g_grid.push_back(p[6]);
    uint16_t at[3];
    for (int c = 0; c < 3; ++c) at[c] = p[2 * c] | (p[2 * c + 1] << 8);
    for (int row = 0; row < rows; ++row)
      for (uint16_t& a : at) {
        const uint8_t b = g_memory.at(a);
        const bool note = b < 0x80;
        g_grid.push_back(note || b == 0xFF ? b : 0x80);
        g_grid.push_back(note ? g_memory.at(a + 1) : 0);
        g_grid.push_back(note ? g_memory.at(a + 2) : 0);
        a += note ? 3 : 1;
      }
  }
  return g_grid.data();
}

}  // extern "C"
