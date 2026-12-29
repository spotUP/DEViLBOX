// license:BSD-3-Clause
// copyright-holders:m1macrophage, Dirk Best, K.Wilkins, Couriersud, Derrick Renaud, Frank Palazzolo, Jonathan Gevaryahu
/**
 * voice_card.h - one DMX voice card: 555 clock, sample counter, companding DAC, volume envelope and reconstruction filter.
 *
 * A port of dmx_voice_card_device in MAME (src/mame/oberheim/dmx.cpp at b0e3e305f499), with the parts it uses: dac76.cpp,
 * va_rc_eg_device of va_eg.cpp and opamp_sk_lowpass_setup of flt_biquad.cpp. Component values, equations and jumper
 * settings are the driver's; its comments on where they come from hold here too.
 *
 * What differs is the sampling only. MAME samples the DAC at eight times the output rate and filters at the output rate.
 * Here the DAC (a staircase whose steps fall between samples) is averaged over each sample of a rate of about 192 kHz and
 * the three filters run at that rate, so their roll-off is not bent by the bilinear transform. The machine brings
 * the mix down to the output rate.
 */
#pragma once
#include <cmath>
#include <cstdint>

namespace dmx {

constexpr double PI = 3.14159265358979323846;
constexpr double VCC = 5;
constexpr double RES_K(double r) { return r * 1e3; }
constexpr double RES_M(double r) { return r * 1e6; }
constexpr double CAP_U(double c) { return c * 1e-6; }
constexpr double CAP_P(double c) { return c * 1e-12; }
constexpr double parallel(double a, double b) { return a * b / (a + b); }
constexpr double parallel(double a, double b, double c) { return 1.0 / (1.0 / a + 1.0 / b + 1.0 / c); }
constexpr double divider(double r1, double r2) { return r2 / (r1 + r2); }

struct FilterParts { double r15, r14, c5, c4, r13, r18, c6, c7, r19, r20, c8, c9; };

enum class Decay : int8_t { DISABLED, ENABLED, ENABLED_ON_TR12 };
enum class EarlyDecay : int8_t { ENABLED, ENABLED_ON_TR1 };

struct CardConfig {
  double c2;  // pitch capacitor
  double c3;  // envelope capacitor, 0 if unused
  double r12, r17;
  bool splitRom;
  bool multiRom;
  bool pitchControl;
  Decay decay;
  EarlyDecay earlyDecay;
  FilterParts filter;
};

constexpr FilterParts FILTER_LOW = {
  RES_K(6.8), RES_K(6.2), CAP_U(0.01), CAP_U(0.0047), RES_K(9.1), RES_K(9.1), CAP_U(0.01), CAP_P(560),
  RES_K(5.1), RES_K(5.1), CAP_U(0.047), CAP_P(200),
};
constexpr FilterParts FILTER_HIGH = {
  RES_K(4.7), RES_K(4.7), CAP_U(0.01), CAP_U(0.0047), RES_K(5.6), RES_K(5.6), CAP_U(0.01), CAP_P(560),
  RES_K(3.3), RES_K(3.3), CAP_U(0.047), CAP_P(200),
};

/** voice_card_indices of the driver */
enum { BASS, SNARE, HIHAT, SMALL_TOMS, LARGE_TOMS, PERC1, PERC2, CYMBAL, CARDS };

constexpr CardConfig CARD_CONFIGS[CARDS] = {
  { CAP_U(0.0033), CAP_U(3.3), 750, 47, false, false, false, Decay::ENABLED, EarlyDecay::ENABLED, FILTER_LOW },
  { CAP_U(0.0022), 0, RES_K(1.5), 15, false, false, false, Decay::DISABLED, EarlyDecay::ENABLED_ON_TR1, FILTER_HIGH },
  { CAP_U(0.0033), CAP_U(2.2), RES_K(6.8), RES_M(100), false, false, false, Decay::ENABLED_ON_TR12, EarlyDecay::ENABLED_ON_TR1, FILTER_HIGH },
  { CAP_U(0.0033), CAP_U(6.8), RES_K(33), RES_K(18), false, false, true, Decay::ENABLED, EarlyDecay::ENABLED, FILTER_LOW },
  { CAP_U(0.0033), CAP_U(6.8), RES_K(33), RES_K(18), false, false, true, Decay::ENABLED, EarlyDecay::ENABLED, FILTER_LOW },
  { CAP_U(0.0033), 0, RES_K(1.5), 30, true, false, false, Decay::DISABLED, EarlyDecay::ENABLED_ON_TR1, FILTER_HIGH },
  { CAP_U(0.0047), 0, RES_K(1.5), 30, true, false, false, Decay::DISABLED, EarlyDecay::ENABLED_ON_TR1, FILTER_LOW },
  { CAP_U(0.0033), 0, 680, 100, true, true, false, Decay::DISABLED, EarlyDecay::ENABLED_ON_TR1, FILTER_HIGH },
};

/** One Sallen-Key low-pass at unity gain (flt_biquad.cpp opamp_sk_lphp_calc and recalc) */
struct SallenKey {
  float b0 = 0, b1 = 0, a1 = 0, a2 = 0, z1 = 0, z2 = 0;
  void setup(double r1, double r2, double c1, double c2, double rate) {
    const double root = std::sqrt(r1 * r2 * c1 * c2);
    const double fc = 1.0 / (2 * PI * root), q = root / (r1 * c2 + r2 * c2);
    const double k = std::tan(PI * fc / rate), norm = 1.0 / (1.0 + k / q + k * k);
    b0 = float(k * k * norm);
    b1 = 2 * b0;
    a1 = float(2.0 * (k * k - 1.0) * norm);
    a2 = float((1.0 - k / q + k * k) * norm);
  }
  float step(float x) {
    const float y = b0 * x + z1;
    z1 = b1 * x - a1 * y + z2;
    z2 = b0 * x - a2 * y;
    return y;
  }
  void clear() { z1 = z2 = 0; }
};

class VoiceCard {
public:
  void init(const CardConfig& config, const uint8_t* rom, double rate) {
    m_config = config;
    m_rom = rom;
    m_rate = rate;
    initPitch();
    initGainAndDecay();
    const FilterParts& p = config.filter;
    m_filters[0].setup(p.r15, p.r14, p.c5, p.c4, rate);
    m_filters[1].setup(p.r13, p.r18, p.c6, p.c7, rate);
    m_filters[2].setup(p.r19, p.r20, p.c8, p.c9, rate);
    reset();
  }

  void reset() {
    m_mode = 0;
    m_decaying = m_counting = false;
    m_counter = 0;
    m_dac = m_hold = 0;
    m_level = hasDecay() ? 0 : float(m_iref[0]);
    m_fall = 1;
    for (SallenKey& s : m_filters) s.clear();
    m_quiet = true;
    computePitches();
    m_next = m_period = m_periods[0];
  }

  /** tr0 alone is variation 1, tr1 alone variation 2, both together variation 3 */
  void trigger(bool tr0, bool tr1) {
    if (!tr0 && !tr1) return;
    m_mode = tr0 && tr1 ? 3 : tr1 ? 2 : 1;
    m_counter = 0;
    m_counting = true;
    m_decaying = false;
    if (m_config.pitchControl) selectPitch();
    m_level = float(m_config.pitchControl ? m_iref[0] : m_iref[m_mode]);
    m_fall = 1;
    m_quiet = false;
  }

  /** The trimmer T1, 0 to 100 percent of its 10K */
  void setPitchTrim(double percent) {
    m_trim = percent;
    computePitches();
    selectPitch();
  }

  /** The card is at rest: nothing counts and its output stands still */
  bool quiet() const { return m_quiet; }
  float held() const { return m_hold; }
  /** Let `n` samples pass at rest. The 555 runs on; only where it stands at the next trigger matters. */
  void idle(int n) {
    m_next -= n;
    if (m_next <= 0) m_next += m_period * std::ceil(-m_next / m_period + 1e-9);
  }

  /** The voltage at the output of the card, `n` samples at the card's rate */
  void render(float* out, int n) {
    if (m_quiet) {
      idle(n);
      for (int i = 0; i < n; i++) out[i] = m_hold;
      return;
    }
    float peak = 0;
    for (int i = 0; i < n; i++) {
      float x;
      if (m_next >= 1) {
        m_next -= 1;
        x = m_dac;
      } else {
        // The staircase steps inside this sample: its mean
        double at = m_next, from = 0, sum = 0;
        while (at < 1) {
          sum += m_dac * (at - from);
          from = at;
          clock();
          at += m_period;
        }
        sum += m_dac * (1 - from);
        m_next = at - 1;
        x = float(sum);
      }
      float y = x * m_level;
      m_level *= m_fall;
      for (SallenKey& s : m_filters) y = s.step(y);
      out[i] = y;
      peak = std::fmax(peak, std::fabs(y - m_dac * m_level));
    }
    // Behind the last step the output settles on what the DAC holds; the capacitor behind the card takes that away
    if (!m_counting && peak < 1e-5f && (!m_decaying || std::fabs(m_dac * m_level) < 1e-6f)) {
      m_hold = m_dac * m_level;
      m_quiet = true;
    }
  }

private:
  bool hasDecay() const { return m_config.decay != Decay::DISABLED && m_config.c3 > 0; }

  /** Voltages at pin 5 of the 555 (init_pitch): variation 3 and an unwired card run at the chip's own 2/3 VCC */
  void initPitch() {
    constexpr double VD = 0.48, R_555 = RES_K(5), R5 = RES_K(3.3);
    m_cv[0] = m_cv[1] = m_cv[2] = m_cv[3] = VCC * 2 / 3;
    if (!m_config.pitchControl) return;
    const double r12 = m_config.r12, alpha = 1.0 + r12 / m_config.r17;
    m_cv[1] = (alpha * R5 + r12) * (2 * VCC - 3 * VD) / (3 * alpha * R5 + 3 * r12 + 2 * alpha * R_555) + VD;
    m_cv[2] = (R5 + r12) * (2 * VCC - 3 * VD) / (3 * R5 + 3 * r12 + 2 * R_555) + VD;
  }

  /** Periods of the 555 in samples (compute_pitch_variations) */
  void computePitches() {
    constexpr double R3 = RES_K(1), R4 = RES_K(10), T1_MAX = RES_K(10);
    const double rCharge = m_trim * T1_MAX / 100 + R4;
    const double rcCharge = rCharge * m_config.c2;
    const double rcDischarge = parallel(rCharge, R3) * m_config.c2;
    const double veDischarge = VCC * divider(rCharge, R3);
    for (int k = 0; k < 4; k++) {
      const double cv = m_cv[k], half = 0.5 * cv;
      const double high = -rcCharge * std::log((VCC - cv) / (VCC - half));
      const double low = -rcDischarge * std::log((veDischarge - half) / (veDischarge - cv));
      m_periods[k] = (high + low) * m_rate;
    }
  }

  void selectPitch() {
    const double period = m_periods[m_config.pitchControl ? m_mode : 0];
    if (period == m_period) return;
    m_next = m_period = period;
  }

  /** DAC reference currents and discharge resistances of the variations (init_gain_and_decay_variations) */
  void initGainAndDecay() {
    constexpr double VD = 0.6, R8 = RES_K(2.7), R9 = RES_K(5.6);
    const double r12 = m_config.r12, r17 = m_config.r17;
    for (int k = 0; k < 4; k++) { m_iref[k] = VCC / (R8 + R9); m_decayR[k] = R8 + R9; }
    if (m_config.pitchControl) return;
    m_iref[1] = (r12 * r17 * VCC + R8 * r12 * VD + R8 * r17 * VD) / (R8 * r12 * r17 + r12 * r17 * R9 + R8 * r17 * R9 + R8 * r12 * R9);
    m_iref[2] = (r12 * VCC + R8 * VD) / (r12 * R8 + R8 * R9 + r12 * R9);
    m_decayR[1] = R8 + parallel(R9, r12, r17);
    m_decayR[2] = R8 + parallel(R9, r12);
  }

  bool decayEnabled() const {
    return m_config.decay == Decay::ENABLED || (m_config.decay == Decay::ENABLED_ON_TR12 && (m_mode == 1 || m_mode == 2));
  }
  bool earlyDecayEnabled() const { return m_config.earlyDecay == EarlyDecay::ENABLED || m_mode == 1; }

  /** One pulse of the 555 (clock_callback): the counter steps and the DAC takes the next byte */
  void clock() {
    if (!m_counting) return;
    ++m_counter;
    const int romSize = m_config.multiRom ? 8 * 0x1000 : 0x1000;
    const int maxCount = m_config.splitRom ? romSize / 2 : romSize;
    if (m_counter >= maxCount) {
      m_counter = 0;
      m_counting = false;
    }
    const int offset = m_config.splitRom && m_mode != 3 ? maxCount : 0;
    m_dac = dac(m_rom[m_counter + offset]);
    if (!m_decaying && hasDecay() && decayEnabled() && ((earlyDecayEnabled() && m_counter >= 1 << 6) || m_counter >= 1 << 10)) {
      m_decaying = true;
      m_fall = float(std::exp(-1.0 / (m_rate * m_decayR[m_mode] * m_config.c3)));
    }
  }

  /** AM6070 / DAC-76 into R16 and R11 of 2.4K: volts per ampere of reference current (dac76.cpp) */
  static float dac(uint8_t sample) {
    static constexpr int LEVEL[8] = { 0, 33, 99, 231, 495, 1023, 2079, 4191 };
    const int chord = (sample >> 4) & 7;
    const int v = LEVEL[chord] + (sample & 15) * (2 << chord);
    return float((sample & 0x80 ? v : -v) * (1.0 / 8031.0) * RES_K(2.4) * 3.8);
  }

  CardConfig m_config{};
  const uint8_t* m_rom = nullptr;
  double m_rate = 0;
  double m_cv[4]{}, m_periods[4]{}, m_iref[4]{}, m_decayR[4]{};
  double m_trim = 50;
  double m_next = 1, m_period = 1;  // samples until the next pulse of the 555, and between pulses
  SallenKey m_filters[3];
  float m_dac = 0, m_level = 0, m_fall = 1, m_hold = 0;
  int m_counter = 0, m_mode = 0;
  bool m_counting = false, m_decaying = false, m_quiet = true;
};

}  // namespace dmx
