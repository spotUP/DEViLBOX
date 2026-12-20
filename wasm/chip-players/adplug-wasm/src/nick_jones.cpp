// DEViLBOX: Nick Jones' PC Ad Lib driver as an AdPlug player. See nick_jones.h.
//
// The driver keeps its variables inside its own image, so this port runs on a copy of the file:
// every address below is an address in the driver. Names in brackets are record offsets.
#include "nick_jones.h"

#include <algorithm>
#include <cstdint>
#include <functional>
#include <numeric>
#include <string>
#include <unordered_map>

#include "player.h"
#include "silentopl.h"

namespace {

enum : uint16_t {
  kChannel = 0x25, kActive = 0x26, kTempo = 0x27, kSeed = 0x28, kOperator = 0x2a,
  kBeatReload = 0x2b, kBeatCount = 0x2c, kBeatAccumulator = 0x2d, kBeat = 0x2e, kBeatFlag = 0x2f,
  kRecordPointers = 0x2ca, kOperators = 0x2de, kFrequencies = 0x2e7,
  kData = 0xd0d,
  kNoEffect = 0xbe3, kVibrato = 0xbe4, kSlide = 0xc31
};
const int kControl = 9;           // the tenth record: a stream that steers the nine voices
const double kRate = 1193182.0 / 0x5d38;
const long long kMostTicks = 60 * 60 * 50;

uint16_t word(const uint8_t* p) { return static_cast<uint16_t>(p[0] | p[1] << 8); }

class Driver {
 public:
  using Event = std::function<void(int channel, bool rest, bool tie)>;

  Driver(const std::vector<uint8_t>& file, Copl& opl) : opl_(opl), m_(0x10000, 0) {
    std::copy(file.begin(), file.end(), m_.begin());
  }

  void reset() {  // 0x4ac
    m_[kActive] = 0;
    set(kSeed, 0x1234);
    out(0x01, 0x20);
    out(0x08, 0x00);
    out(0xbd, 0xc0);
    for (int ch = 9; ch >= 0; ch--) {
      if (ch != kControl) {
        out(0x40 + op(ch), 0x3f);
        out(0x43 + op(ch), 0x3f);
      }
      clear(record(ch));
    }
  }

  // 0x507, 0x83f: a sound takes its channel when its priority number is not above the running one's
  void start(int sound) {
    const uint16_t at = soundAt(sound);
    const int ch = m_[at];
    const uint16_t di = record(ch);
    if (m_[at + 1] > m_[di + 8]) return;
    clear(di);
    m_[di + 0x20] = static_cast<uint8_t>(sound);
    m_[di + 8] = m_[at + 1];
    set(di + 0x3e, at);
    set(di + 4, at + 2);
    m_[di + 3] = 1;
    m_[kActive] = 1;
    if (ch == kControl) return;
    out(0x60 + op(ch), 0xff);  // 0xba4
    out(0x63 + op(ch), 0xff);
    out(0x80 + op(ch), 0xff);
    out(0x83 + op(ch), 0xff);
    out(0xb0 + ch, 0x00);
    out(0xb0 + ch, 0x20);
  }

  // 0x55f. The channels that took a step (not only an effect), one bit each.
  int tick() {
    stepped_ = 0;
    if (!m_[kActive]) return 0;
    for (int ch = 9; ch >= 0; ch--) {
      m_[kChannel] = static_cast<uint8_t>(ch);
      if (m_[record(ch) + 3]) channel(ch, record(ch));
    }
    m_[kChannel] = 0xff;
    return stepped_;
  }

  uint16_t soundAt(int sound) const {
    return static_cast<uint16_t>(kData + word(&m_[kData + 6]) + word(&m_[kData + word(&m_[kData]) + 2 * sound]));
  }
  uint16_t record(int ch) const { return word(&m_[kRecordPointers + 2 * (ch & 0x7f)]); }
  int voices() const {
    int n = 0;
    for (int ch = 0; ch < kControl; ch++) n += m_[record(ch) + 3] != 0;
    return n;
  }
  // Where a voice stands in its stream: steps left, pointer, loop count, transpose, tempo, returns.
  std::string position(int ch) const {
    const uint8_t* r = &m_[record(ch)];
    std::string s;
    for (int f : {3, 4, 5, 6, 9, 0x12, 0x25}) s += static_cast<char>(r[f]);
    s.append(reinterpret_cast<const char*>(r + 0x0a), 2 * std::min<int>(r[9], 4));
    return s;
  }
  uint8_t at(int ch, int field) const { return m_[record(ch) + field]; }
  uint16_t wordAt(int ch, int field) const { return word(&m_[record(ch) + field]); }
  uint16_t frequency(int note) const {  // the F-number and block of a note byte with no transpose
    return static_cast<uint16_t>(word(&m_[kFrequencies + 2 * (note % 12)]) | (((note / 12 - 1) & 7) << 10));
  }

  Event onEvent;

 private:
  void out(int reg, int value) { opl_.write(reg & 0xff, value & 0xff); }
  void set(uint16_t a, uint16_t v) {
    m_[a] = static_cast<uint8_t>(v);
    m_[a + 1] = static_cast<uint8_t>(v >> 8);
  }
  uint8_t op(int ch) const { return m_[kOperators + ch]; }
  void event(int ch, bool rest, bool tie) {
    if (onEvent) onEvent(ch, rest, tie);
  }

  void clear(uint16_t di) {  // 0xaec: [0], the transpose set from outside, stays
    std::fill(m_.begin() + di + 1, m_.begin() + di + 0x40, 0);
    m_[di + 0x25] = m_[di + 0x26] = m_[di + 0x3b] = m_[di + 8] = 0xff;
    set(di + 0x29, kNoEffect);
  }

  uint16_t random() {  // 0xcb5
    uint16_t v = static_cast<uint16_t>(word(&m_[kSeed]) + 0x9248);
    v = static_cast<uint16_t>(v >> 3 | v << 13);
    set(kSeed, v);
    return v;
  }

  static uint8_t clampLevel(uint8_t v) { return v <= 0x3f ? v : v & 0x80 ? 0 : 0x3f; }
  uint8_t carrierLevel(uint16_t di) const {  // 0xaa2
    return clampLevel(static_cast<uint8_t>((m_[di + 0x2f] & 0x3f) + m_[di + 1] + m_[di + 0x30])) |
           (m_[di + 0x2f] & 0xc0);
  }
  uint8_t modulatorLevel(uint16_t di) const {  // 0xac4
    uint8_t v = m_[di + 0x2e] & 0x3f;
    if (m_[di + 0x31]) v = static_cast<uint8_t>(v + m_[di + 1] + m_[di + 0x30]);
    return clampLevel(v) | (m_[di + 0x2e] & 0xc0);
  }
  void levels(int ch, uint16_t di) {  // 0xa6d
    out(0x43 + op(ch), carrierLevel(di));
    if (m_[di + 0x31]) out(0x40 + op(ch), modulatorLevel(di));
  }

  void pitch(int ch, uint16_t di, uint8_t note) {  // 0x964
    m_[di + 0x1e] = note;
    const uint8_t n = static_cast<uint8_t>(note + m_[di + 0x12] + m_[di + 7] + m_[di]);
    m_[di + 2] = n;
    const uint16_t f = static_cast<uint16_t>(word(&m_[kFrequencies + 2 * (n % 12)]) + m_[di + 0x24]);
    m_[di + 0x27] = static_cast<uint8_t>(f);
    m_[di + 0x28] = static_cast<uint8_t>((((n / 12 - 1) << 2) & 0x1c) | f >> 8 | (m_[di + 0x28] & 0x20));
    writeFrequency(ch, di);
  }
  void writeFrequency(int ch, uint16_t di) {
    out(0xa0 + ch, m_[di + 0x27]);
    out(0xb0 + ch, m_[di + 0x28]);
  }
  void keyOn(int ch, uint16_t di) {  // 0x9c8
    m_[di + 0x28] |= 0x20;
    out(0xb0 + ch, m_[di + 0x28]);
    const int shift = (9 - m_[di + 0x19]) & 0x1f;
    set(di + 0x17, static_cast<uint8_t>((word(&m_[di + 0x27]) & 0x3ff) >> shift));
    m_[di + 0x1d] = m_[di + 0x1c];
  }
  void keyOff(int ch, uint16_t di) {  // 0x9f8
    if (ch == kControl) return;
    m_[di + 0x28] &= 0xdf;
    out(0xb0 + ch, m_[di + 0x28]);
  }
  void duration(uint16_t di, uint8_t steps) {  // 0xa11
    if (m_[di + 0x36]) steps = static_cast<uint8_t>(steps + (random() & m_[di + 0x36]));
    m_[di + 3] = steps;
  }

  void instrument(int ch, uint16_t di, uint8_t number) {  // 0xb1c
    const uint8_t o = op(ch);
    const uint8_t* b = &m_[kData + word(&m_[kData + 4]) + 16 * number];
    out(0x20 + o, b[0]);
    out(0x23 + o, b[1]);
    out(0xc0 + ch, b[2]);
    m_[di + 0x31] = b[2] & 1;
    out(0xe0 + o, b[3]);
    out(0xe3 + o, b[4]);
    m_[di + 0x2e] = b[5];
    out(0x40 + o, modulatorLevel(di));
    m_[di + 0x2f] = b[6];
    out(0x43 + o, carrierLevel(di));
    out(0x60 + o, b[7]);
    out(0x63 + o, b[8]);
    out(0x80 + o, b[9]);
    out(0x83 + o, b[10]);
    m_[di + 7] = b[11];
  }

  void effect(int ch, uint16_t di) {
    const uint16_t which = word(&m_[di + 0x29]);
    const uint16_t f = word(&m_[di + 0x27]);
    if (which == kVibrato) {  // 0xbe4
      if (m_[di + 0x1d]) {
        m_[di + 0x1d]--;
        return;
      }
      uint16_t delta = word(&m_[di + 0x17]);
      if (--m_[di + 0x1a] == 0) {
        delta = static_cast<uint16_t>(-delta);
        set(di + 0x17, delta);
        m_[di + 0x1a] = m_[di + 0x1b];
      }
      const uint16_t moved = static_cast<uint16_t>((f & 0x3ff) + delta);
      m_[di + 0x27] = static_cast<uint8_t>(moved);
      m_[di + 0x28] = static_cast<uint8_t>((m_[di + 0x28] & 0xfc) | moved >> 8);
      writeFrequency(ch, di);
    } else if (which == kSlide) {  // 0xc31
      const int sum = m_[di + 0x14] + m_[di + 0x13];
      m_[di + 0x14] = static_cast<uint8_t>(sum);
      if (sum < 0x100) return;
      int block = m_[di + 0x28] & 0x1c;
      const int16_t delta = static_cast<int16_t>(word(&m_[di + 0x15]));
      int moved = static_cast<int16_t>((f & 0x3ff) + delta);
      if (delta >= 0 && moved >= 0x2de) {
        moved = static_cast<uint16_t>(moved) >> 1;
        block = (block + 4) & 0x1c;
      } else if (delta < 0 && moved <= 0x184) {
        moved = static_cast<uint16_t>(moved) << 1;
        block = (block - 4) & 0x1c;
      }
      moved &= 0x3ff;
      m_[di + 0x27] = static_cast<uint8_t>(moved);
      m_[di + 0x28] = static_cast<uint8_t>(moved >> 8 | block | (m_[di + 0x28] & 0x20));
      writeFrequency(ch, di);
    }
  }

  void channel(int ch, uint16_t di) {
    m_[kOperator] = op(ch);
    if (m_[di + 0x39]) m_[di + 0x25] = m_[kTempo];
    const int sum = m_[di + 0x26] + m_[di + 0x25];
    m_[di + 0x26] = static_cast<uint8_t>(sum);
    if (sum < 0x100) return effect(ch, di);
    stepped_ |= 1 << ch;
    if (--m_[di + 3]) {
      if (ch == kControl) return;
      if (m_[di + 3] == m_[di + 0x35]) {
        keyOff(ch, di);
        event(ch, true, false);
      }
      return effect(ch, di);
    }
    uint16_t si = word(&m_[di + 4]);
    if (commands(ch, di, si)) {
      set(di + 4, si);
      effect(ch, di);
    }
  }

  // Reads the stream up to the next event. False: the next channel follows without an effect.
  bool commands(int ch, uint16_t di, uint16_t& si) {
    // shortcut: a stream that never reaches an event hangs the driver; here it ends after 4096 commands
    for (int guard = 0; guard < 4096; guard++) {
      const uint8_t code = m_[si++];
      const uint8_t p = m_[si++];
      if (code < 0x80) {
        if (!m_[di + 0x35]) keyOff(ch, di);
        pitch(ch, di, code);
        keyOn(ch, di);
        duration(di, p);
        if (m_[di + 0x32] || m_[di + 0x33] || m_[di + 0x34]) {  // two overlapping word compares
          m_[di + 0x34] = m_[si++];
          out(0x43 + m_[kOperator], carrierLevel(di));
          out(0x40 + m_[kOperator], modulatorLevel(di));
        }
        event(ch, false, false);
        return true;
      }
      switch (code & 0x7f) {
        case 0x00:
          if (p != m_[di + 0x3b]) {
            m_[di + 0x3b] = p;
            instrument(ch, di, p);
          }
          break;
        case 0x01:
          duration(di, p);
          keyOff(ch, di);
          event(ch, true, false);
          return true;
        case 0x02: {  // call a pattern
          const int depth = m_[di + 9]++;
          set(di + 0x0a + 2 * depth, si);
          m_[di + 0x23] = p;
          si = static_cast<uint16_t>(kData + word(&m_[kData + 8]) + word(&m_[kData + word(&m_[kData + 2]) + 2 * p]));
          break;
        }
        case 0x03:
          si = word(&m_[di + 0x0a + 2 * --m_[di + 9]]);
          break;
        case 0x04:  // loop: the first time through sets it up
          if (!m_[di + 6]) {
            m_[di + 6] = p;
            set(di + 0x3c, si);
          } else if (--m_[di + 6]) {
            si = word(&m_[di + 0x3c]);
          }
          break;
        case 0x05: si = static_cast<uint16_t>(word(&m_[di + 0x3e]) + p); break;
        // 07, 0e, 0f and 19 read their operands after the byte every command has; that byte is unused.
        case 0x07:  // tied: a new pitch on the running note
          pitch(ch, di, m_[si++]);
          duration(di, m_[si++]);
          event(ch, false, true);
          return true;
        case 0x08: duration(di, p); return true;
        case 0x09:
          duration(di, p);
          keyOn(ch, di);
          event(ch, false, false);
          return true;
        case 0x0a: m_[di + 0x35] = p; break;
        case 0x0b: m_[di + 0x30] = p ^ 0x3f; levels(ch, di); break;
        case 0x0c: m_[di + 1] = (p >> 1) ^ 0x3f; levels(ch, di); break;
        case 0x0d: m_[di + 1] = clampLevel(static_cast<uint8_t>(m_[di + 1] - p)); levels(ch, di); break;
        case 0x0e:
        case 0x0f: {  // another channel's volume
          const int other = m_[si++];
          const uint8_t v = m_[si++];
          const uint16_t r = record(other);
          m_[r + 0x30] = (code & 1) ? clampLevel(static_cast<uint8_t>(m_[r + 0x30] - v)) : v ^ 0x3f;
          levels(other, r);
          break;
        }
        case 0x10: m_[kTempo] = p; break;
        case 0x11: m_[di + 0x25] = p; break;
        case 0x12: m_[di + 0x25] = m_[kTempo]; break;
        case 0x13: {
          const int t = p + m_[di + 0x25];
          if (p < 0x80) m_[di + 0x25] = static_cast<uint8_t>(std::min(t, 0xff));
          else m_[di + 0x25] = (t & 0xff) < m_[di + 0x25] ? static_cast<uint8_t>(t) : 1;
          break;
        }
        case 0x14: m_[di + 0x39] = p; break;
        case 0x15:
          m_[di + 0x13] = p;
          m_[di + 0x16] = m_[si++];
          m_[di + 0x15] = m_[si++];
          set(di + 0x29, kSlide);
          m_[di + 0x14] = 0xff;
          break;
        case 0x16: set(di + 0x29, kNoEffect); set(di + 0x15, 0); break;
        case 0x17: m_[di + 0x24] = p; break;
        case 0x18: m_[di + 0x12] = p; break;
        case 0x19: {  // a random frequency on top of the note's, not kept
          const uint16_t mask = word(&m_[si]);
          si += 2;
          const uint8_t hi = m_[di + 0x28];
          const uint16_t f = static_cast<uint16_t>((m_[di + 0x27] | (hi & 0x1f) << 8) + (random() & mask));
          out(0xa0 + ch, f);
          out(0xb0 + ch, f >> 8 | (hi & 0x20));
          break;
        }
        case 0x1a: m_[di + 0x36] = p; break;
        case 0x1b: start(p); break;
        case 0x1c: {  // stop a channel
          const uint16_t r = record(p);
          m_[r + 3] = 0;
          m_[r + 8] = 0xff;
          set(r + 4, 0);
          if (p != kControl) {
            out(0xc0 + p, 0);
            out(0x43 + op(p), 0x3f);
            out(0x83 + op(p), 0xff);
            out(0xb0 + p, 0);
          }
          break;
        }
        case 0x1d: m_[di + 8] = p; break;
        case 0x1e:
          m_[kBeatReload] = m_[kBeatCount] = p >> 1;
          m_[kBeatAccumulator] = 0xff;
          m_[kBeat] = m_[kBeatFlag] = 0;
          break;
        case 0x1f: {  // wait for the beat counter (nothing in this driver advances it)
          const uint8_t hit = p & m_[kBeat];
          if (m_[kBeatFlag] && hit) {
            m_[kBeatFlag] = 0;
            break;
          }
          if (!m_[kBeatFlag] && !hit) m_[kBeatFlag]++;
          m_[di + 3] = 1;
          set(di + 4, static_cast<uint16_t>(si - 2));
          return false;
        }
        case 0x20: m_[di + 0x32] = p; m_[di + 0x33] = m_[si++]; break;
        case 0x21: {
          m_[di + 0x19] = p;
          const uint8_t half = m_[si++];
          m_[di + 0x1a] = half + 1;
          m_[di + 0x1b] = static_cast<uint8_t>(half << 1);
          m_[di + 0x1c] = m_[si++];
          set(di + 0x29, kVibrato);
          break;
        }
        default:  // 06, 22, 23 and everything above: the stream ends
          m_[di + 8] = 0xff;
          set(di + 4, 0);
          keyOff(ch, di);
          event(ch, true, false);
          return false;
      }
    }
    m_[di + 3] = 0;
    return false;
  }

  Copl& opl_;
  std::vector<uint8_t> m_;
  int stepped_ = 0;
};

class CnickJonesPlayer : public CPlayer {
 public:
  explicit CnickJonesPlayer(Copl* newopl) : CPlayer(newopl) {}
  ~CnickJonesPlayer() override { delete song_; }

  bool load(const std::string& filename, const CFileProvider& fp) override {
    file_ = bbmpReadAll(fp, filename);
    // This build of the driver: its entry table, and a data block that ends with the file.
    static const uint32_t kEntries[] = {0x367, 0x3eb, 0x423, 0x444, 0x465, 0x486, 0x3bd, 0x340};
    if (file_.size() < kData + 12 || file_.size() > 0xffff) return false;
    for (int i = 0; i < 8; i++)
      if (word(&file_[4 * i]) != kEntries[i] || word(&file_[4 * i + 2])) return false;
    const uint8_t* head = &file_[kData];
    if (static_cast<size_t>(kData + word(head + 10)) != file_.size()) return false;
    for (int i = 0; i < 10; i += 2)
      if (word(head + i) >= word(head + i + 2)) return false;

    // The pieces are the control-channel sounds that start several voices; the rest are effects.
    const int sounds = (word(head + 2) - word(head)) / 2;
    for (int s = 0; s < sounds && s < 256; s++) {
      CSilentopl probe;
      Driver d(file_, probe);
      const size_t at = d.soundAt(s);
      if (at + 2 > file_.size() || file_[at] != kControl) continue;
      d.reset();
      d.start(s);
      int stepped = d.tick();
      if (d.voices() < 2) continue;
      // The voices loop separately, some with another length than the rest, so the whole piece may
      // not come round for hours. It lasts until its longest loop has, or its last voice stopped.
      std::unordered_map<std::string, long long> seen[kControl];
      long long longest = 0, loopEnd = 0, stop = 0;
      int open = (1 << kControl) - 1;
      for (long long t = 1; open && t <= kMostTicks; stepped = d.tick(), t++)
        for (int ch = 0; ch < kControl; ch++) {
          if (!(open >> ch & 1)) continue;
          if (!d.at(ch, 3)) {
            open &= ~(1 << ch);
            if (!seen[ch].empty()) stop = t;
          } else if (stepped >> ch & 1) {
            const auto first = seen[ch].emplace(d.position(ch), t);
            if (first.second) continue;
            open &= ~(1 << ch);
            if (t - first.first->second > longest) {
              longest = t - first.first->second;
              loopEnd = t - 1;
            }
          }
        }
      pieces_.push_back({s, std::max({loopEnd, stop, 1LL})});
    }
    if (pieces_.empty()) return false;
    rewind(0);
    return true;
  }

  bool update() override {
    if (tick_++ == 0) {
      song_->reset();
      song_->start(pieces_[piece_].sound);
    }
    song_->tick();
    if (tick_ % pieces_[piece_].ticks) return true;
    return false;  // once round; a looping piece plays on when asked
  }

  void rewind(int subsong) override {
    piece_ = subsong < 0 || subsong >= static_cast<int>(pieces_.size()) ? 0 : subsong;
    tick_ = 0;
    delete song_;
    song_ = new Driver(file_, *opl);
    opl->init();
  }

  void events(std::vector<BbmpD01Event>& out, std::vector<long long>& rowTicks) const {
    out.clear();
    rowTicks.clear();
    CSilentopl probe;
    Driver d(file_, probe);
    std::vector<long long> steps;
    std::vector<size_t> eventSteps;
    long long tick = 1;
    d.onEvent = [&](int ch, bool rest, bool tie) {
      if (ch == kControl) return;
      const int effect = d.wordAt(ch, 0x29);
      const int half = std::max<int>(1, d.at(ch, 0x1b) / 2);
      const int note = d.at(ch, 0x1e);
      out.push_back({tick, ch, rest, tie, note, d.frequency(note), d.at(ch, 0x3b),
                     std::min(63, (d.at(ch, 1) + d.at(ch, 0x30)) & 0xff),
                     // grid vibrato: 64 positions a cycle, a cycle here is 4 * half ticks
                     effect == kVibrato ? std::clamp(16 / half, 1, 15) << 8 | d.at(ch, 0x19) : -1,
                     effect == kSlide ? static_cast<int16_t>(d.wordAt(ch, 0x15)) : 0});
      eventSteps.push_back(steps.size());  // the step this tick is about to add
    };
    d.reset();
    d.start(pieces_[piece_].sound);
    for (; tick <= pieces_[piece_].ticks; tick++)
      if (d.tick()) steps.push_back(tick);
    size_t every = 0;  // rows that no event ever falls on are left out
    for (size_t s : eventSteps) every = std::gcd(every, s);
    for (size_t s = 0; s < steps.size(); s += std::max<size_t>(1, every)) rowTicks.push_back(steps[s]);
  }

  int instrumentCount() const { return (word(&file_[kData + 6]) - word(&file_[kData + 4])) / 16; }
  const unsigned char* instrument(int i) const {
    return i >= 0 && i < instrumentCount() ? &file_[kData + word(&file_[kData + 4]) + 16 * i] : nullptr;
  }

  float getrefresh() override { return static_cast<float>(kRate); }
  std::string gettype() override { return "Nick Jones Ad Lib driver"; }
  unsigned int getsubsongs() override { return static_cast<unsigned int>(pieces_.size()); }
  unsigned int getsubsong() override { return static_cast<unsigned int>(piece_); }

 private:
  struct Piece { int sound; long long ticks; };
  std::vector<uint8_t> file_;
  std::vector<Piece> pieces_;
  Driver* song_ = nullptr;
  int piece_ = 0;
  long long tick_ = 0;
};

}  // namespace

CPlayer* nickJonesFactory(Copl* opl) { return new CnickJonesPlayer(opl); }

bool nickJonesEvents(CPlayer* p, std::vector<BbmpD01Event>& events, std::vector<long long>& rowTicks) {
  auto* nj = dynamic_cast<CnickJonesPlayer*>(p);
  if (nj) nj->events(events, rowTicks);
  return nj != nullptr;
}
int nickJonesInstrumentCount(CPlayer* p) {
  auto* nj = dynamic_cast<CnickJonesPlayer*>(p);
  return nj ? nj->instrumentCount() : 0;
}
const unsigned char* nickJonesInstrument(CPlayer* p, int index) {
  auto* nj = dynamic_cast<CnickJonesPlayer*>(p);
  return nj ? nj->instrument(index) : nullptr;
}
