// license:BSD-3-Clause
// copyright-holders:m1macrophage, Derrick Renaud, Couriersud, Dirk Best, Vas Crabb
/**
 * dmx_machine.h - the DMX around its voice cards: processor board, switch board and mixer.
 *
 * A port of dmx_state in MAME (src/mame/oberheim/dmx.cpp at b0e3e305f499) with filter_rc_device (flt_rc.cpp), the audio
 * taper of rescap.h and the DL1414 character memory (dl1416.cpp). The firmware runs on z80_core.c and is the user's own
 * ROM; without it the voice cards still play what the tracker sends, and the drum buttons reach the cards directly.
 */
#pragma once
#include <cmath>
#include <cstdint>
#include <cstring>
#include "voice_card.h"
#include "z80_core.h"

namespace dmx {

constexpr int METRONOME = CARDS, MIXED = CARDS + 1, FADERS = 10, PORTS = 6;
constexpr int MAX_BLOCK = 128, MAX_OVER = 4;

/** Rows of the parameter table (src/packages/oberheim-dmx/machine.ts, same order) */
enum Row {
  FADER_1 = 0,          // bass, snare, hi-hat, tom 1, tom 2, cymbal, perc 1, perc 2, metronome, volume: 0 to 100
  TUNE_1 = 10,          // the same eight cards: 0 to 100
  STEREO = 18, PROTECT, CASSETTE, SYNC_IN, CLOCK_IN,
  VELOCITY,             // read by the page, not by the machine
  BUTTON_1 = 24,        // the six ports of the switch board, bit by bit
  FOOT_START = BUTTON_1 + 8 * PORTS, FOOT_NEXT,
  TRIGGER_1,            // the eight trigger inputs, bit by bit
  ROWS = TRIGGER_1 + 8,
};

/** Fader and trimmer of each card, and of the metronome (VOICE_TO_FADER_MAP) */
constexpr int FADER_OF[MIXED] = { 0, 1, 2, 3, 4, 6, 7, 5, 8 };
/** Mixing resistors to the left and right bus: the fixed panorama and level of each voice (MIX_RESISTORS) */
constexpr double MIX_RESISTORS[MIXED][2] = {
  { RES_K(10), RES_K(10) }, { RES_K(8.2), RES_K(20) }, { RES_K(20), RES_K(8.2) }, { RES_K(6.8), RES_K(100) }, { RES_K(100), RES_K(6.8) },
  { RES_K(6.8), RES_K(100) }, { RES_K(100), RES_K(6.8) }, { RES_K(8.2), RES_K(20) }, { RES_K(10), RES_K(10) },
};
/** Card of each drum button column: bass, snare, hi-hat, tom, tom, cymbal, perc 1, perc 2 */
constexpr int CARD_OF_COLUMN[8] = { BASS, SNARE, HIHAT, SMALL_TOMS, LARGE_TOMS, CYMBAL, PERC1, PERC2 };

/** RES_AUDIO_POT_LAW: an ideal logarithmic pot with 10 % at its middle */
inline double audioTaper(double x) { return (std::pow(81.0, x) - 1.0) / 80.0; }

class Machine {
public:
  static constexpr double CPU_CLOCK = 4915200.0 / 2;
  static constexpr int TIMER_DIVIDER = 256;  // U34

  uint8_t rom[0x11000]{};  // firmware 0x2000, seven sample ROMs of 0x1000, cymbal 0x8000 (romFiles.ts)

  void init(double rate) {
    m_rate = rate;
    m_over = rate > 50000 ? 2 : 4;
    const double fast = rate * m_over;
    const uint8_t* samples = rom + 0x2000;
    for (int c = 0; c < CARDS; c++) m_cards[c].init(CARD_CONFIGS[c], samples + c * 0x1000, fast);
    m_params[STEREO] = 1;
    for (int k = 0; k < FADERS; k++) m_params[FADER_1 + k] = 100;
    for (int k = 0; k < CARDS; k++) m_params[TUNE_1 + k] = 50;
    for (float& l : m_noteLevel) l = 1;
    for (int v = 0; v < MIXED; v++) updateMix(v);
    for (int v = 0; v < MIXED; v++) { m_gain[v][0] = m_goal[v][0]; m_gain[v][1] = m_goal[v][1]; }
    m_glide = float(1.0 - std::exp(-1.0 / (0.003 * rate)));
    buildDecimator();
    std::memset(m_display, ' ', sizeof m_display);
    reset();
  }

  /** The ROM image has changed. `firmware`: the user's image holds one. */
  void romsChanged(bool samples, bool firmware) {
    m_hasSamples = samples;
    m_hasFirmware = firmware;
    if (firmware) std::memcpy(dmx_mem, rom, 0x2000);
    reset();
  }

  /** Power on. The RAM keeps its contents (battery). */
  void reset() {
    z80_reset();
    for (VoiceCard& c : m_cards) c.reset();
    for (double& h : m_highpass) h = 0;
    std::memset(m_display, ' ', sizeof m_display);
    m_timerPreset = 0xff; m_timerEnabled = true; m_timerValue = 0xff; m_timerOut = 1;
    m_flipflopClock = false;
    m_metronomeOn = m_metronomeMix = m_metronomeHigh = false;
    m_cpuOwed = 0; m_timerCycles = 0;
    m_displayChanged = true;
  }

  void setParam(int row, double v) {
    if (row < 0 || row >= ROWS || v != v) return;
    const double before = m_params[row];
    m_params[row] = v;
    if (row < TUNE_1) {
      for (int k = 0; k < MIXED; k++) if (row == FADER_1 + 9 || FADER_OF[k] == row) updateMix(k);
    } else if (row < STEREO) {
      // "100 -" so that larger values raise the pitch (update_pitch_adj)
      for (int k = 0; k < CARDS; k++) if (FADER_OF[k] == row - TUNE_1) m_cards[k].setPitchTrim(100 - v);
    } else if (row == STEREO) {
      for (int k = 0; k < MIXED; k++) updateMix(k);
    } else if (row == CLOCK_IN) {
      m_clockPhase = 0;
      m_clockLevel = false;
      refreshFlipflop();
    } else if (row >= BUTTON_1) {
      const bool down = v > 0.5;
      if (down && before <= 0.5) press(row - BUTTON_1);
      m_held[row - BUTTON_1] = down;
    }
  }

  /** A note of the tracker: the card's trigger lines, past the firmware. `level` stands behind the card. */
  void note(int card, int variation, float level) {
    if (card < 0 || card >= CARDS || variation < 1 || variation > 3) return;
    m_noteLevel[card] = level;
    updateMix(card);
    trigger(card, variation & 1, variation & 2);
  }
  void noteLevel(int card, float level) {
    if (card < 0 || card >= CARDS) return;
    m_noteLevel[card] = level;
    updateMix(card);
  }

  /** The song: the clock at the CLK IN jack counts while it plays */
  void transport(double bpm, bool playing) {
    if (playing && !m_playing) m_clockPhase = 1;  // the first pulse comes with the start
    m_bpm = bpm;
    m_playing = playing;
  }

  void process(float* left, float* right, int n) {
    if (n > MAX_BLOCK) n = MAX_BLOCK;
    m_done = 0;
    for (m_now = 0; m_now < n; m_now++) {
      stepClockIn();
      if (!m_hasFirmware) continue;
      m_cpuOwed += CPU_CLOCK / m_rate;
      while (m_cpuOwed > 0) {
        const int cycles = z80_step();
        m_cpuOwed -= cycles;
        m_timerCycles += cycles;
        while (m_timerCycles >= TIMER_DIVIDER) { m_timerCycles -= TIMER_DIVIDER; timerTick(); }
      }
    }
    advance();
    m_done = m_now = 0;
    decimate(left, right, n);
    for (int k = 0; k < BUTTONS; k++) if (m_down[k] > 0) m_down[k] = m_down[k] > n ? m_down[k] - n : 0;
  }

  /** 16 characters, left to right */
  const uint8_t* display() const { return m_display; }
  bool takeDisplayChange() { const bool c = m_displayChanged; m_displayChanged = false; return c; }

  // The I/O ports (io_map). A7 to A15 are not decoded.
  unsigned in(int port) {
    port &= 7;
    if (port < PORTS) {
      // The keys pull a line low and the 80C98 buffers invert it: 1 is pressed
      unsigned v = 0;
      for (int b = 0; b < 8; b++) if (down(port * 8 + b)) v |= 1u << b;
      return v;
    }
    if (port == 6) {
      unsigned v = 0;
      for (int b = 0; b < 8; b++) if (down(TRIGGER_1 - BUTTON_1 + b)) v |= 1u << b;
      return ~v & 0xff;
    }
    // CD0 to CD2 come from the cassette circuit, which the driver does not emulate: 0. The switches are active low.
    return (on(CASSETTE) ? 0 : 0x08) | (down(FOOT_START - BUTTON_1) ? 0 : 0x10) | (down(FOOT_NEXT - BUTTON_1) ? 0 : 0x20)
      | (on(SYNC_IN) ? 0 : 0x40) | (on(PROTECT) ? 0 : 0x80);
  }
  void out(int port, int v) {
    port &= 0x7f;
    switch (port >> 4) {
      case 0: {  // DL1414 x 4, addressed from right to left, seven data bits
        const uint8_t c = uint8_t(v & 0x7f);
        uint8_t& digit = m_display[15 - port];
        if (digit != c) { digit = c; m_displayChanged = true; }
        break;
      }
      case 1: genTrigger(0, v); break;
      case 2: genTrigger(1, v); break;
      case 3: m_timerPreset = uint8_t(v); break;
      case 4: advance(); m_metronomeOn = true; m_metronomeLeft = 0.001 * m_rate * m_over; break;  // a pulse of 1 ms (R62, C32)
      case 5:  // latch U20: D2 enables the interval timer, D4 is the click level; tape and CLK OUT ring are not wired here
        m_timerEnabled = v & 0x04;
        advance();
        m_metronomeHigh = v & 0x10;
        break;
      case 6: advance(); m_metronomeMix = v & 0x01; break;
      default: break;
    }
  }

private:
  static constexpr int BUTTONS = ROWS - BUTTON_1;

  bool on(int row) const { return m_params[row] > 0.5; }
  bool down(int button) const { return m_held[button] || m_down[button] > 0; }

  /** A key stays down for 30 ms at least, so that a tap between two scans of the firmware is seen */
  void press(int button) {
    m_down[button] = int(0.03 * m_rate);
    if (m_hasFirmware || button < 24 || button >= 48) return;
    // Without a firmware the drum buttons work the trigger lines themselves; port 5 is the top row
    const int variation = 3 - (button - 24) / 8, column = button % 8, card = CARD_OF_COLUMN[column];
    note(card, variation, 1);
  }

  void trigger(int card, bool tr0, bool tr1) {
    if (m_hasSamples) m_cards[card].trigger(tr0, tr1);
  }

  /** GEN0 and GEN1: a write holds the trigger lines of four cards high for its own duration */
  void genTrigger(int group, int data) {
    static constexpr int MAP[2][8] = { { 0, 2, 4, 6, 1, 3, 5, 7 }, { 8, 14, 10, 12, 9, 15, 11, 13 } };
    unsigned lines = 0;
    for (int b = 0; b < 8; b++) if ((data >> b) & 1) lines |= 1u << MAP[group][b];
    if (!lines) return;
    advance();
    for (int c = 0; c < CARDS; c++, lines >>= 2) {
      if (!(lines & 3)) continue;
      noteLevel(c, 1);  // the firmware knows no level but the variation
      trigger(c, lines & 1, lines & 2);
    }
  }

  // Interval timer U11 (40103), clocked at CPU clock / 256, and the interrupt flip-flop U23B
  void timerTick() {
    if (!m_timerEnabled) return;
    if (m_timerValue <= 0) {
      m_timerValue = m_timerPreset == 0 ? 256 : m_timerPreset;
      m_timerOut = 1;
      refreshFlipflop();
      return;
    }
    if (--m_timerValue <= 0) {
      m_timerOut = 0;
      refreshFlipflop();
    }
  }
  void refreshFlipflop() {
    const bool clock = m_params[CLOCK_IN] > 0.5 ? m_clockLevel : !m_timerOut;
    if (!m_flipflopClock && clock) z80_request_interrupt();
    m_flipflopClock = clock;
  }

  /** A plug in CLK IN replaces the timer. Its signal is the song: 24, 48 or 96 pulses to the beat. */
  void stepClockIn() {
    const int choice = int(m_params[CLOCK_IN] + 0.5);
    if (choice < 1) return;
    if (m_playing) {
      m_clockPhase += m_bpm / 60 * (12 << choice) / m_rate;
      if (m_clockPhase >= 1) {
        m_clockPhase -= std::floor(m_clockPhase);
        m_clockLevel = true;
        refreshFlipflop();
        return;
      }
    }
    if (m_clockLevel && (m_clockPhase >= 0.5 || !m_playing)) { m_clockLevel = false; refreshFlipflop(); }
  }

  /** Gain to both buses and the high-pass behind the card for one fader (update_mix_level, update_master_volume) */
  void updateMix(int voice) {
    constexpr double P_MAX = RES_K(10), VC_R21 = 47, VC_C10 = CAP_U(33), PB_C24 = CAP_U(6.8), R_FEEDBACK = RES_K(27);
    constexpr double VOLTAGE_TO_SOUND = 0.04;
    const double bottom = P_MAX * audioTaper(m_params[FADER_1 + FADER_OF[voice]] / 100);
    const double top = P_MAX - bottom, left = MIX_RESISTORS[voice][0], right = MIX_RESISTORS[voice][1];
    // A closed fader shorts the wiper to ground (the driver divides by a pot of 0 ohm)
    const double gnd = bottom > 0 ? parallel(bottom, left, right) : 0;
    const double extra = voice == METRONOME ? 0 : VC_R21;
    const double pot = divider(top + extra, gnd);
    const double master = VOLTAGE_TO_SOUND * audioTaper(m_params[FADER_1 + 9] / 100) * (voice < CARDS ? m_noteLevel[voice] : 1);
    // The summing amplifiers invert
    const double l = -pot * R_FEEDBACK / left * master, r = -pot * R_FEEDBACK / right * master;
    const bool stereo = on(STEREO);
    m_goal[voice][0] = float(stereo ? l : 0.5 * (l + r));
    m_goal[voice][1] = float(stereo ? r : 0.5 * (l + r));
    m_highpassK[voice] = 1.0 - std::exp(-1.0 / ((extra + top + gnd) * (voice == METRONOME ? PB_C24 : VC_C10)) / (m_rate * m_over));
  }

  /** Render what lies before the sample the machine stands at: called before anything that is heard changes */
  void advance() { render(m_done, m_now); m_done = m_now; }

  /** Samples `from` to `to` of this block, at the fast rate, onto the two buses */
  void render(int from, int to) {
    const int n = (to - from) * m_over;
    if (n <= 0) return;
    float* const busL = m_bus[0] + TAPS - 1 + from * m_over;
    float* const busR = m_bus[1] + TAPS - 1 + from * m_over;
    std::memset(busL, 0, n * sizeof(float));
    std::memset(busR, 0, n * sizeof(float));
    for (int v = 0; v < MIXED; v++) {
      if (v < CARDS ? m_cards[v].quiet() && std::fabs(m_cards[v].held() - m_highpass[v]) < 1e-5 : !m_metronomeOn && std::fabs(m_highpass[v]) < 1e-5) {
        if (v < CARDS) m_cards[v].idle(n);
        m_gain[v][0] = m_goal[v][0]; m_gain[v][1] = m_goal[v][1];
        continue;
      }
      m_ringing = TAPS + MAX_BLOCK * MAX_OVER;
      if (v < CARDS) m_cards[v].render(m_voice, n);
      else renderMetronome(m_voice, n);
      double memory = m_highpass[v];
      const double k = m_highpassK[v];
      float gl = m_gain[v][0], gr = m_gain[v][1];
      const float goalL = m_goal[v][0], goalR = m_goal[v][1], glide = m_glide;
      for (int i = 0; i < n; i++) {
        const float y = float(m_voice[i] - memory);
        memory += (m_voice[i] - memory) * k;
        if (i % m_over == 0) { gl += (goalL - gl) * glide; gr += (goalR - gr) * glide; }
        busL[i] += y * gl;
        busR[i] += y * gr;
      }
      m_highpass[v] = memory;
      m_gain[v][0] = gl; m_gain[v][1] = gr;
    }
  }

  /** 0, 0.5 or 1: off, quiet or loud click (METRONOME_LEVELS) */
  void renderMetronome(float* out, int n) {
    for (int i = 0; i < n; i++) {
      const float level = m_metronomeMix ? (m_metronomeHigh ? 1.0f : 0.5f) : 0.0f;
      if (!m_metronomeOn) { out[i] = 0; continue; }
      out[i] = m_metronomeLeft >= 1 ? level : level * float(m_metronomeLeft);
      if ((m_metronomeLeft -= 1) <= 0) m_metronomeOn = false;
    }
  }

  static constexpr int TAPS = 32 * MAX_OVER;

  /** Kaiser window, 80 dB down from 27 kHz on (at 48 kHz): what folds back lies above 21 kHz */
  void buildDecimator() {
    const auto bessel = [](double x) { double sum = 1, term = 1; for (int k = 1; k < 40; k++) { term *= (x / (2 * k)) * (x / (2 * k)); sum += term; } return sum; };
    m_taps = 32 * m_over;
    const double fast = m_rate * m_over, cutoff = 0.48 * m_rate / fast, beta = 7.86, middle = (m_taps - 1) / 2.0;
    double sum = 0;
    for (int i = 0; i < m_taps; i++) {
      const double t = i - middle, w = t / middle;
      const double sinc = t == 0 ? 2 * cutoff : std::sin(2 * PI * cutoff * t) / (PI * t);
      const double v = sinc * bessel(beta * std::sqrt(std::fmax(0, 1 - w * w))) / bessel(beta);
      m_fir[i] = float(v);
      sum += v;
    }
    for (int i = 0; i < m_taps; i++) m_fir[i] = float(m_fir[i] / sum);
  }

  void decimate(float* left, float* right, int n) {
    float* const outs[2] = { left, right };
    const int fast = n * m_over;
    const bool silent = m_ringing <= 0;
    m_ringing = silent ? 0 : m_ringing - fast;
    for (int ch = 0; ch < 2; ch++) {
      if (silent) { std::memset(outs[ch], 0, n * sizeof(float)); continue; }
      const float* const bus = m_bus[ch];
      for (int i = 0; i < n; i++) {
#ifdef __clang__
#pragma clang fp reassociate(on)  // four products at a time
#endif
        const float* const x = bus + TAPS - m_taps + i * m_over;
        float sum = 0;
        for (int k = 0; k < m_taps; k++) sum += x[k] * m_fir[k];
        outs[ch][i] = sum;
      }
      std::memmove(m_bus[ch], m_bus[ch] + fast, (TAPS - 1) * sizeof(float));
    }
  }

  double m_rate = 48000;
  int m_over = MAX_OVER, m_taps = TAPS, m_ringing = 0;
  double m_params[ROWS]{};
  VoiceCard m_cards[CARDS];
  float m_noteLevel[CARDS]{};
  float m_gain[MIXED][2]{}, m_goal[MIXED][2]{}, m_glide = 1;
  double m_highpass[MIXED]{}, m_highpassK[MIXED]{};
  float m_fir[TAPS]{}, m_bus[2][TAPS - 1 + MAX_BLOCK * MAX_OVER]{}, m_voice[MAX_BLOCK * MAX_OVER]{};
  bool m_hasSamples = false, m_hasFirmware = false;

  bool m_held[BUTTONS]{};
  int m_down[BUTTONS]{};
  uint8_t m_display[16]{};
  bool m_displayChanged = false;
  int m_now = 0, m_done = 0;  // position in the block, and up to where it is rendered

  int m_timerPreset = 0xff, m_timerValue = 0xff, m_timerOut = 1, m_timerCycles = 0;
  bool m_timerEnabled = true, m_flipflopClock = false;
  double m_cpuOwed = 0;
  double m_bpm = 125, m_clockPhase = 0;
  bool m_playing = false, m_clockLevel = false;
  bool m_metronomeOn = false, m_metronomeMix = false, m_metronomeHigh = false;
  double m_metronomeLeft = 0;
};

}  // namespace dmx
