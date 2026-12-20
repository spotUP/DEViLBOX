// voices8.cpp - "8 Voices" (Shining, 1989, Amiga) loader, replayer and software mixer.
//
// Transcribed from the editor's own 68k code (8Voices_Decrunched.exe, disassembly listing.s):
//   $0332 step table, $18ac pattern pointer, $19ea main loop, $1aac mixer, $1b6c tick,
//   $1bca row read, $1d3a/$1d6e effects. Comments name the routine each part follows.
//
// File layout: 36 sample entries x 32 bytes (name[20], u32 BE length at +0x14), speed at
// 0x480, song length at 0x481, order[128] at 0x482, patterns at 0x502 (0x800 each:
// 64 rows x 8 channels x [note 1..36, sample, effect, param]), sample data after the
// highest pattern named in the order list, slots in order, empty slots take no bytes.
// Samples are 7-bit unsigned (centre 0x40); a pair of voices sums to 8 bits, ^0x80 = signed.
//
// Short files (the owner's Demo-SongI lacks samples 9-11) never fail: missing pattern bytes
// read as 0 and missing sample bytes as 0x40 (silence) with the header lengths kept, so
// voice-end timing stays as the editor plays it.
#include <cmath>
#include <emscripten/emscripten.h>
#include <cstdint>
#include <cstring>
#include <string>
#include <vector>

namespace {

constexpr int PAT_AT = 0x502;
constexpr int PAT_SIZE = 0x800;
constexpr int SLOTS = 36;
constexpr int CHANNELS = 8;
constexpr int ROWS = 64;
constexpr int MIX_RATE = 15625;     // editor plays AUDx at period 227 (PAL): 3546895/227
constexpr int TICK_SAMPLES = 313;   // one PAL frame of output per tick ($1aac loop count)

const uint16_t PERIODS[36] = {
  856, 808, 762, 720, 678, 640, 604, 570, 538, 508, 480, 453,
  428, 404, 381, 360, 340, 320, 302, 285, 269, 254, 240, 226,
  214, 202, 190, 180, 170, 160, 151, 143, 135, 127, 120, 113,
};

struct Segment { int32_t ptr = 0, len = 0, step = 0; };   // ptr: offset in mem (0 = the 0x40 byte)
struct Voice { Segment cur, queued; };

struct Song {
  std::vector<uint8_t> head;      // 0x502 header bytes, zero-padded
  std::vector<uint8_t> pat;       // N * 0x800 pattern bytes, zero-padded
  std::vector<uint8_t> mem;       // [0] = 0x40 (address 0 on the Amiga), then sample data
  int32_t sampleStart[SLOTS] = {};
  int32_t sampleLen[SLOTS] = {};
  int patterns = 0;
  int speed = 6, length = 1;
  uint8_t order[128] = {};
};

uint32_t be32(const uint8_t* p) { return (uint32_t)p[0] << 24 | p[1] << 16 | p[2] << 8 | p[3]; }

std::string g_error;

bool load(const uint8_t* d, int size, Song& s) {
  if (!d || size < 0) { g_error = "no data"; return false; }
  s.head.assign(PAT_AT, 0);
  memcpy(s.head.data(), d, size < PAT_AT ? size : PAT_AT);
  s.speed = s.head[0x480];
  s.length = s.head[0x481];
  memcpy(s.order, &s.head[0x482], 128);
  int hi = 0;
  for (int i = 0; i < 128; i++) if (s.order[i] > hi) hi = s.order[i];
  s.patterns = hi + 1;
  s.pat.assign((size_t)s.patterns * PAT_SIZE, 0);
  int64_t avail = (int64_t)size - PAT_AT;
  if (avail > 0) memcpy(s.pat.data(), d + PAT_AT, (size_t)(avail < (int64_t)s.pat.size() ? avail : s.pat.size()));
  // Sample data: 0x40 guard at [0] (address 0), guard bytes around every sample for reverse reads.
  int64_t src = PAT_AT + (int64_t)s.patterns * PAT_SIZE;
  s.mem.assign(16, 0x40);
  for (int i = 0; i < SLOTS; i++) {
    uint32_t len = be32(&s.head[i * 32 + 0x14]);
    if (len > 0x100000) len = 0;   // not a plausible Amiga sample: treat the slot as empty
    s.sampleLen[i] = (int32_t)len;
    s.sampleStart[i] = (int32_t)s.mem.size();
    for (uint32_t k = 0; k < len; k++, src++) s.mem.push_back(src < size ? d[src] : 0x40);
    s.mem.insert(s.mem.end(), 16, 0x40);
  }
  return true;
}

// ---------------------------------------------------------------------------------------
struct Player {
  Song s;
  Voice v[CHANNELS];
  int32_t stepTable[36];
  int speed = 6;           // $1cd2
  int counter = 0;         // $1dc7 (word $1dc6)
  int row = 0;             // $1dcc
  int position = 0;        // $18f8
  int patBase = 0;         // $1dc8 minus row*0x20: start of the current pattern in s.pat
  uint8_t muteMask = 0xFF; // $18aa, bit (7-ch) set = channel plays
  bool filter = false;     // LED filter state (effect f), heard in render_core
  int8_t out[4][TICK_SAMPLES];
  int8_t vout[CHANNELS][TICK_SAMPLES];   // each voice's share of its pair (sample - 0x40); a pair's two shares sum to out[p]
  bool looped = false;
  Voice pre[CHANNELS];     // the voices as this tick's mix started: a song swap re-mixes the tick from them

  void init() {
    // $0332: d0 = 0x38c000 / period (divu.w, quotient word), * 4.
    for (int i = 0; i < 36; i++) stepTable[i] = (int32_t)(((uint32_t)0x38c000 / PERIODS[i]) & 0xFFFF) * 4;
    for (auto& x : v) x = Voice();
    for (auto& x : pre) x = Voice();
    // $191a..$1950: song mode, position 0, $18ac, row -1, pointer -0x20, speed from header, counter 0.
    position = 0;
    setPattern();
    row = -1;
    speed = s.speed;
    counter = 0;
    looped = false;
  }

  // $18ac: pattern pointer from order[position] (song mode), row 0.
  void setPattern() { patBase = s.order[position & 0x7F] * PAT_SIZE; row = 0; }

  const uint8_t* cell(int ch) const { return &s.pat[(size_t)patBase + (size_t)row * 0x20 + ch * 4]; }

  // $1bca row read.
  void readRow() {
    counter = speed;
    row++;
    if (row == ROWS) {
      row = 0;
      position++;
      if (position == s.length) { position = 0; speed = s.speed; looped = true; }
      setPattern();
    }
    for (int ch = 0; ch < CHANNELS; ch++) {
      if (!(muteMask & (0x80 >> ch))) continue;
      const uint8_t* c = cell(ch);
      uint8_t note = c[0], smp = c[1], eff = c[2], prm = c[3];
      if (note != 0 && note <= 36 && smp < SLOTS) {
        Voice& x = v[ch];
        x.cur.step = stepTable[note - 1];
        x.cur.ptr = s.sampleStart[smp];
        x.cur.len = s.sampleLen[smp];
        x.queued = Segment();
        if (eff == 0x1B) {   // r: reverse
          Segment rev{ x.cur.ptr + x.cur.len - 1, -x.cur.len, -x.cur.step };
          if (prm == 0) x.cur = rev;
          else if (prm == 1) x.queued = rev;
          else if (prm == 2) { x.queued = x.cur; x.cur = rev; }
        }
      }
      if (eff == 0x1C && prm != 0) { speed = prm & 0xF; counter = prm & 0xF; }   // s: speed
      if (eff == 0x0F) filter = prm != 0;                                         // f: filter
    }
  }

  // $1b6c tick: row read when the counter is 0, counter - 1, then u/d slides on every channel.
  void tick() {
    if (counter == 0) readRow();
    counter--;
    for (int ch = 0; ch < CHANNELS; ch++) {
      const uint8_t* c = cell(ch);
      int32_t add = (int32_t)c[3] << 4;
      Segment& g = v[ch].cur;
      if (c[2] == 0x1E) g.step += g.step >= 0 ? add : -add;        // u
      else if (c[2] == 0x0D) g.step += g.step >= 0 ? -add : add;   // d
    }
  }

  // $1aac: end check per voice, then the 313-sample pair mix.
  void endCheck(Voice& x) {
    int32_t s3 = x.cur.step >> 3;
    int32_t m = (int32_t)(int16_t)(s3 & 0xFFFF) * TICK_SAMPLES;   // muls.w
    m = (int32_t)((uint32_t)m << 3);
    int32_t adv = (int16_t)((uint32_t)m >> 16);                    // swap, ext.l
    bool end = x.cur.step >= 0 ? adv >= x.cur.len : adv <= x.cur.len;
    if (end) {
      x.cur = Segment();
      if (x.queued.len != 0) { x.cur = x.queued; x.queued = Segment(); }
    }
  }

  uint8_t at(int32_t a) const { return a >= 0 && a < (int32_t)s.mem.size() ? s.mem[a] : 0x40; }

  void mixPair(Voice& a, Voice& b, int8_t* dst, int8_t* va, int8_t* vb) {
    endCheck(a);
    endCheck(b);
    int32_t ia = 0, ib = 0;
    for (int i = 0; i < TICK_SAMPLES; i++) {
      uint8_t sa = a.cur.ptr ? at(a.cur.ptr + (int16_t)((uint32_t)ia >> 16)) : 0x40;
      uint8_t sb = b.cur.ptr ? at(b.cur.ptr + (int16_t)((uint32_t)ib >> 16)) : 0x40;
      dst[i] = (int8_t)(uint8_t)((sa + sb) ^ 0x80);   // = sa + sb - 0x80 (sa, sb are 7-bit)
      va[i] = (int8_t)(sa - 0x40); vb[i] = (int8_t)(sb - 0x40);
      ia += a.cur.step;
      ib += b.cur.step;
    }
    for (Voice* x : { &a, &b }) {
      int32_t n = (int16_t)((uint32_t)(x == &a ? ia : ib) >> 16);
      if (x->cur.ptr) { x->cur.ptr += n; x->cur.len -= n; }
    }
  }

  void frame() {
    tick();
    memcpy(pre, v, sizeof v);
    mix();
  }
  void mix() {
    for (int p = 0; p < 4; p++) mixPair(v[p * 2], v[p * 2 + 1], out[p], vout[p * 2], vout[p * 2 + 1]);
  }
};

// ---------------------------------------------------------------------------------------
Player* g_play = nullptr;
int g_rate = 48000;
int g_made = TICK_SAMPLES;   // samples of the current tick already sent
double g_frac = 0;           // output-rate phase in 15625 Hz samples
int64_t g_ticks = 0, g_songTicks = 0;

// The Amiga's switchable low-pass ("LED filter"): 2-pole, 10k/10k/6800pF/3900pF = 3090.533 Hz, Q 0.660225. Same
// bilinear form and values as pt2-replayer-wasm (pt2_rcfilters.c). Linear, so the filtered voices still sum to the mix.
struct LedFilter {
  double x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  static double a1, a2, b1, b2;
  static void setup(double rate) {
    const double fc = 3090.533 < rate / 2 ? 3090.533 : rate / 2 - 0.0001;
    const double a = 1.0 / tan(3.14159265358979323846 * fc / rate), b = 1.0 / 0.660225;
    a1 = 1.0 / (1.0 + b * a + a * a); a2 = 2.0 * a1;
    b1 = 2.0 * (1.0 - a * a) * a1; b2 = (1.0 - b * a + a * a) * a1;
  }
  // Always fed, so a switch in mid-song starts from the running signal; `on` picks the filtered output.
  float run(float in, bool on) {
    const double y = in * a1 + x1 * a2 + x2 * a1 - y1 * b1 - y2 * b2;
    x2 = x1; x1 = in; y2 = y1; y1 = y;
    return on ? (float)y : in;
  }
};
double LedFilter::a1, LedFilter::a2, LedFilter::b1, LedFilter::b2;
LedFilter g_led[2 + CHANNELS];   // left, right, then each voice

int64_t songTicks(const Song& s) {
  Player p; p.s = s; p.init();
  int64_t n = 0;
  while (!p.looped && n < 50 * 60 * 30) { p.tick(); n++; }
  return n;
}

}  // namespace

extern "C" {

EMSCRIPTEN_KEEPALIVE int voices8_open(const uint8_t* data, int size, int rate) {
  delete g_play; g_play = new Player();
  if (!load(data, size, g_play->s)) { delete g_play; g_play = nullptr; return 0; }
  g_play->init();
  g_rate = rate > 0 ? rate : 48000;
  g_made = TICK_SAMPLES; g_frac = 0; g_ticks = 0;
  LedFilter::setup(g_rate);
  for (LedFilter& f : g_led) f = LedFilter();
  g_songTicks = songTicks(g_play->s);
  return 1;
}
EMSCRIPTEN_KEEPALIVE const char* voices8_error(void) { return g_error.c_str(); }
EMSCRIPTEN_KEEPALIVE int voices8_duration_ms(void) { return (int)(g_songTicks * TICK_SAMPLES * 1000 / MIX_RATE); }
EMSCRIPTEN_KEEPALIVE int voices8_channels(void) { return CHANNELS; }
// (order position << 6) | row, the row the editor last read.
EMSCRIPTEN_KEEPALIVE int voices8_position(void) {
  if (!g_play) return 0;
  return (g_play->position << 6) | (g_play->row < 0 ? 0 : g_play->row);
}
// Stereo float, interleaved. Paula hard pan: AUD0 + AUD3 left, AUD1 + AUD2 right. The
// 15625 Hz stream is held per output sample (Paula holds each sample too), then the LED filter while
// effect f has it on.
// Returns frames rendered; fewer than asked = song end (wrap to position 0).
// voices (optional): CHANNELS mono buffers of `frames` floats, channel c at voices + c*frames, each the
// channel's share of its Paula side at the same scale; left = 0+1+6+7, right = 2+3+4+5, exactly.
static int render_core(float* out, float* voices, int frames) {
  if (!g_play) return 0;
  const double step = (double)MIX_RATE / g_rate;
  for (int i = 0; i < frames; i++) {
    while (g_frac >= 1.0 || g_made >= TICK_SAMPLES) {
      if (g_frac >= 1.0) { g_frac -= 1.0; g_made++; }
      if (g_made >= TICK_SAMPLES) {
        g_play->frame(); g_made = 0; g_ticks++;
        if (g_play->looped) { g_play->looped = false; return i; }
      }
    }
    const auto& o = g_play->out;
    const bool led = g_play->filter;
    out[i * 2] = g_led[0].run((o[0][g_made] + o[3][g_made]) / 256.0f, led);
    out[i * 2 + 1] = g_led[1].run((o[1][g_made] + o[2][g_made]) / 256.0f, led);
    if (voices) for (int c = 0; c < CHANNELS; c++) voices[c * frames + i] = g_led[2 + c].run(g_play->vout[c][g_made] / 256.0f, led);
    g_frac += step;
  }
  return frames;
}
EMSCRIPTEN_KEEPALIVE int voices8_render(float* out, int frames) { return render_core(out, nullptr, frames); }
// Stereo mix into out plus each channel's share into voices (see render_core); for isolation slots.
EMSCRIPTEN_KEEPALIVE int voices8_render_voices(float* out, float* voices, int frames) { return render_core(out, voices, frames); }
EMSCRIPTEN_KEEPALIVE void voices8_close(void) { delete g_play; g_play = nullptr; }
// A grid edit heard live: `len` bytes at file offset `offset` (inside the pattern block) are
// written into the playing song's pattern bytes; the row reads them when it next plays.
EMSCRIPTEN_KEEPALIVE void voices8_poke(int offset, const uint8_t* src, int len) {
  if (!g_play || !src || len <= 0 || offset < PAT_AT) return;
  const size_t at = (size_t)(offset - PAT_AT);
  if (at + (size_t)len > g_play->s.pat.size()) return;
  memcpy(&g_play->s.pat[at], src, (size_t)len);
}

// An instrument edit heard live: the edited song file replaces the playing song's bytes (samples,
// names, patterns) while position, row, speed and the voices play on. A sounding segment is moved
// to its slot's new address at the same offset, cut to the slot's new length.
static void remapSegment(Segment& g, const Song& from, const Song& to) {
  if (!g.ptr) return;
  for (int k = 0; k < SLOTS; k++) {
    const int32_t off = g.ptr - from.sampleStart[k];
    if (off < -16 || off >= from.sampleLen[k] + 16) continue;   // guard bytes belong to the slot too
    const int32_t n = to.sampleLen[k];
    if (off < 0 || off >= n) { g = Segment(); return; }
    g.ptr = to.sampleStart[k] + off;
    if (g.len > n - off) g.len = n - off;   // forward: bytes left in the slot
    if (g.len < -(off + 1)) g.len = -(off + 1);   // reverse: bytes back to the slot start
    return;
  }
  g = Segment();
}
EMSCRIPTEN_KEEPALIVE int voices8_set_song(const uint8_t* data, int size) {
  if (!g_play) return 0;
  Song next;
  if (!load(data, size, next) || next.pat.size() < g_play->s.pat.size()) return 0;
  for (Voice* set : { g_play->v, g_play->pre })
    for (int c = 0; c < CHANNELS; c++) { remapSegment(set[c].cur, g_play->s, next); remapSegment(set[c].queued, g_play->s, next); }
  g_play->s = std::move(next);
  // The current tick was mixed from the old bytes and is still being sent: mix it again from the
  // voices as it started, so the samples left in this tick are the new song's too.
  if (g_made < TICK_SAMPLES) { memcpy(g_play->v, g_play->pre, sizeof g_play->v); g_play->mix(); }
  return 1;
}

// ---- grid (editor build) ---------------------------------------------------------------
// Cell ints: note, instrument, volume, effTyp, eff, effTyp2, eff2. Note 1 (period 856, C-1)
// = tracker note 13; instrument = slot + 1; effect bytes are the editor's own numbers
// (0x0D d, 0x0F f, 0x1B r, 0x1C s, 0x1E u), shown as tracker letters D F R S U.
static Song g_grid;
static int32_t g_gridOut[ROWS * CHANNELS * 7];

EMSCRIPTEN_KEEPALIVE int voices8_grid_open(const uint8_t* data, int size) { return load(data, size, g_grid) ? 1 : 0; }
EMSCRIPTEN_KEEPALIVE int voices8_grid_speed(void) { return g_grid.speed; }
EMSCRIPTEN_KEEPALIVE int voices8_grid_order_length(void) { return g_grid.length; }
EMSCRIPTEN_KEEPALIVE int voices8_grid_order(int k) { return k >= 0 && k < 128 ? g_grid.order[k] : 0; }
EMSCRIPTEN_KEEPALIVE int voices8_grid_patterns(void) { return g_grid.patterns; }
EMSCRIPTEN_KEEPALIVE int voices8_grid_sample_length(int i) { return i >= 0 && i < SLOTS ? g_grid.sampleLen[i] : 0; }
EMSCRIPTEN_KEEPALIVE const char* voices8_grid_sample_name(int i) {
  static char name[21];
  memset(name, 0, sizeof name);
  if (i >= 0 && i < SLOTS && !g_grid.head.empty()) memcpy(name, &g_grid.head[i * 32], 20);
  return name;
}
EMSCRIPTEN_KEEPALIVE const int32_t* voices8_grid_pattern(int p) {
  memset(g_gridOut, 0, sizeof g_gridOut);
  if (p < 0 || p >= g_grid.patterns) return g_gridOut;
  for (int r = 0; r < ROWS; r++) for (int c = 0; c < CHANNELS; c++) {
    const uint8_t* x = &g_grid.pat[(size_t)p * PAT_SIZE + r * 0x20 + c * 4];
    int32_t* o = &g_gridOut[(r * CHANNELS + c) * 7];
    o[0] = x[0] >= 1 && x[0] <= 36 ? x[0] + 12 : 0;
    o[1] = x[0] ? x[1] + 1 : 0;
    o[3] = x[2];
    o[4] = x[2] ? x[3] : 0;
  }
  return g_gridOut;
}
EMSCRIPTEN_KEEPALIVE void voices8_grid_close(void) { g_grid = Song(); }
// Sample i as 8-bit signed PCM for the instrument list: the editor's 7-bit unsigned byte u
// (centre 0x40) is (u - 0x40) * 2, so the inverse below gives the stored bytes back exactly.
static std::vector<uint8_t> g_saved;
EMSCRIPTEN_KEEPALIVE void voices8_grid_sample_pcm(int i, int8_t* out) {
  if (i < 0 || i >= SLOTS || !out) return;
  for (int k = 0; k < g_grid.sampleLen[i]; k++) out[k] = (int8_t)((g_grid.mem[g_grid.sampleStart[i] + k] - 0x40) * 2);
}
// An instrument edit: name (NUL-ended, 20 bytes stored) and 8-bit signed PCM written into slot i.
// Returns 1 when the slot changed, 0 when name and bytes equal what the song holds (an unedited
// song is then exported as loaded, byte for byte).
EMSCRIPTEN_KEEPALIVE int voices8_grid_set_sample(int i, const char* name, const int8_t* pcm, int len) {
  if (i < 0 || i >= SLOTS || g_grid.head.empty() || len < 0 || len > 0x100000) return 0;
  uint8_t nm[20] = {};
  if (name) for (int k = 0; k < 20 && name[k]; k++) nm[k] = (uint8_t)name[k];
  std::vector<uint8_t> data((size_t)len);
  for (int k = 0; k < len; k++) { int u = (pcm[k] >> 1) + 0x40; data[k] = (uint8_t)(u < 0 ? 0 : u > 0x7F ? 0x7F : u); }
  uint8_t* h = &g_grid.head[i * 32];
  // The list shows names trimmed: trailing spaces/NULs in the file are the same name.
  int a = 20, b = 20;
  while (a > 0 && (h[a - 1] == 0 || h[a - 1] == ' ')) a--;
  while (b > 0 && nm[b - 1] == 0) b--;
  const bool sameName = a == b && memcmp(h, nm, a) == 0;
  const bool sameData = len == g_grid.sampleLen[i] && (len == 0 || memcmp(&g_grid.mem[g_grid.sampleStart[i]], data.data(), len) == 0);
  if (sameName && sameData) return 0;
  if (!sameName) memcpy(h, nm, 20);
  if (sameData) return 1;
  h[0x14] = (uint8_t)(len >> 24); h[0x15] = (uint8_t)(len >> 16); h[0x16] = (uint8_t)(len >> 8); h[0x17] = (uint8_t)len;
  // Rebuild the sample memory with slot i replaced (same guards as load).
  std::vector<uint8_t> mem(16, 0x40);
  int32_t start[SLOTS];
  for (int k = 0; k < SLOTS; k++) {
    start[k] = (int32_t)mem.size();
    if (k == i) mem.insert(mem.end(), data.begin(), data.end());
    else mem.insert(mem.end(), g_grid.mem.begin() + g_grid.sampleStart[k], g_grid.mem.begin() + g_grid.sampleStart[k] + g_grid.sampleLen[k]);
    mem.insert(mem.end(), 16, 0x40);
  }
  g_grid.mem.swap(mem);
  memcpy(g_grid.sampleStart, start, sizeof start);
  g_grid.sampleLen[i] = len;
  return 1;
}
// The song file written from the grid copy: header, every pattern, then each slot's bytes in order.
EMSCRIPTEN_KEEPALIVE int voices8_grid_save(void) {
  g_saved.assign(g_grid.head.begin(), g_grid.head.end());
  g_saved.insert(g_saved.end(), g_grid.pat.begin(), g_grid.pat.end());
  for (int k = 0; k < SLOTS; k++)
    g_saved.insert(g_saved.end(), g_grid.mem.begin() + g_grid.sampleStart[k], g_grid.mem.begin() + g_grid.sampleStart[k] + g_grid.sampleLen[k]);
  return (int)g_saved.size();
}
EMSCRIPTEN_KEEPALIVE const uint8_t* voices8_grid_saved(void) { return g_saved.data(); }
// File offset of the 4-byte cell (pattern p, row r, channel c); -1 out of range.
EMSCRIPTEN_KEEPALIVE int voices8_cell_offset(int p, int r, int c) {
  if (p < 0 || p > 255 || r < 0 || r >= ROWS || c < 0 || c >= CHANNELS) return -1;
  return PAT_AT + p * PAT_SIZE + r * 0x20 + c * 4;
}
// The inverse of voices8_grid_pattern: a grid cell to its 4 stored bytes [note, sample, effect,
// param]. Notes outside the editor's 36 (tracker 13..48) and note-off store no note; the sample
// byte is only kept with a note; effects other than D F R S U store none.
EMSCRIPTEN_KEEPALIVE void voices8_encode_cell(int note, int instrument, int effTyp, int eff, uint8_t* out) {
  const bool hasNote = note >= 13 && note <= 48;
  out[0] = hasNote ? (uint8_t)(note - 12) : 0;
  out[1] = hasNote && instrument >= 1 && instrument <= SLOTS ? (uint8_t)(instrument - 1) : 0;
  const bool fx = effTyp == 0x0D || effTyp == 0x0F || effTyp == 0x1B || effTyp == 0x1C || effTyp == 0x1E;
  out[2] = fx ? (uint8_t)effTyp : 0;
  out[3] = fx ? (uint8_t)(eff & 0xFF) : 0;
}

}  // extern "C"
