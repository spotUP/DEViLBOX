// Native harness for sid3host (SID register shadow -> Furnace SID3 core).
// Build + run: gtultra-wasm/test/run_sid3host_test.sh <output dir>
//
// Checks: pitch by zero crossings, filtered level falls with cutoff, one-voice
// level. Measures: SID3 cutoff units per Hz (-3 dB point), and the SID ADSR
// nibble -> SID3 rate tables against reSID's envelope (the constants in
// sid3host.c come from this output).
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include <stdint.h>
extern "C" {
#include "sid3.h"
#include "sid3host.h"
int32_t sid3_adsr_output(SID3 *sid3, sid3_channel_adsr *adsr, int32_t input);
}
#include "resid/envelope.h"

static const int SR = 44100, PAL = 985248;
static int failures = 0;
static void check(bool ok, const char *what) { printf("[%s] %s\n", ok ? "OK" : "ERROR", what); if (!ok) failures++; }

static void reg(int r, int v) { sid3host_write_chip(0, r, (unsigned char)v); }

// Starts a saw note on voice 1 of chip 0. route=1 sends it through the LP filter.
static void note(double hz, int fc11, int route, int res)
{
  int f = (int)(hz * 16777216.0 / PAL + 0.5);
  reg(0, f & 255); reg(1, f >> 8); reg(2, 0); reg(3, 8);
  reg(5, 0x00); reg(6, 0xf0);
  reg(0x15, fc11 & 7); reg(0x16, fc11 >> 3); reg(0x17, (res << 4) | (route ? 1 : 0)); reg(0x18, 0x1f);
  reg(4, 0x21);
}

static double rms(const short *b, int n)
{
  double m = 0, s = 0;
  for (int i = 0; i < n; i++) m += b[i];
  m /= n;
  for (int i = 0; i < n; i++) s += (b[i] - m) * (b[i] - m);
  return sqrt(s / n);
}

static void hostTests()
{
  static short l[SR], r[SR];
  sid3host_init();
  sid3host_set_clock(SR, PAL);
  for (int i = 0; i < 0x19; i++) reg(i, 0);

  // Pitch.
  note(440.0, 2047, 0, 0);
  sid3host_render(l, r, SR / 10); // settle
  sid3host_render(l, r, SR);
  double m = 0; int peak = 0;
  for (int i = 0; i < SR; i++) { m += l[i]; if (abs(l[i]) > peak) peak = abs(l[i]); }
  m /= SR;
  int cross = 0;
  for (int i = 1; i < SR; i++) if (l[i - 1] < m && l[i] >= m) cross++;
  printf("pitch: 440 Hz saw -> %d rising crossings in 1 s\n", cross);
  check(abs(cross - 440) <= 2, "pitch 440 Hz within 2 Hz");
  printf("level: one full voice peak %d, rms %.0f\n", peak, rms(l, SR));
  check(peak > 4000 && peak < 32767, "one-voice level between 4000 and clipping");

  // Filtered level falls with cutoff.
  double prev = 1e9, first = 0; bool falls = true;
  for (int fc = 2047; fc >= 63; fc /= 2)
  {
    reg(0x15, fc & 7); reg(0x16, fc >> 3); reg(0x17, 1);
    sid3host_render(l, r, SR / 10);
    sid3host_render(l, r, SR / 4);
    double v = rms(l, SR / 4);
    printf("filter: fc11 %4d rms %.0f\n", fc, v);
    if (first == 0) first = v;
    if (v > prev * 1.02) falls = false;
    prev = v;
  }
  check(falls, "LP level falls as cutoff falls");
  check(prev < 0.6 * first, "cutoff near the note attenuates it");

  // Test bit silences the oscillator.
  reg(4, 0x29);
  sid3host_render(l, r, SR / 10);
  sid3host_render(l, r, SR / 10);
  check(rms(l, SR / 10) < 50, "test bit silences voice");
  reg(4, 0x20);
}

static SID3 *core;
static void cw(int reg, int v) { sid3_write(core, (uint16_t)reg, (uint8_t)v); }

// Gain of SID3 LP at `units` cutoff for a triangle at f0 (mostly fundamental).
static double lpGain(double f0, int units)
{
  const int clock3 = SR * SID3HOST_OVERSAMPLE;
  double rmsOut[2];
  for (int pass = 0; pass < 2; pass++)
  {
    sid3_reset(core);
    sid3_set_clock_rate(core, clock3);
    unsigned f3 = (unsigned)(f0 * 1073741824.0 / clock3);
    cw(SID3_REGISTER_FREQ_HIGH, f3 >> 16); cw(SID3_REGISTER_FREQ_MID, f3 >> 8); cw(SID3_REGISTER_FREQ_LOW, f3);
    cw(SID3_REGISTER_WAVEFORM, SID3_WAVE_TRIANGLE);
    cw(SID3_REGISTER_ADSR_VOL, 255); cw(SID3_REGISTER_ADSR_S, 255); cw(SID3_REGISTER_ADSR_A, 0);
    cw(SID3_REGISTER_FILT_MODE, pass ? (SID3_FILTER_ENABLE | SID3_FILTER_CHANNEL_INPUT | SID3_FILTER_OUTPUT | SID3_FILTER_LP) : 0);
    cw(SID3_REGISTER_FILT_CUTOFF_HIGH, units >> 8); cw(SID3_REGISTER_FILT_CUTOFF_LOW, units);
    cw(SID3_REGISTER_FILT_RESONANCE, 0); cw(SID3_REGISTER_FILT_OUTPUT_VOLUME, 255);
    cw(SID3_REGISTER_FLAGS, SID3_CHAN_ENABLE_GATE);
    static double buf[SR / 4];
    for (int i = 0; i < SR / 8; i++) for (int k = 0; k < SID3HOST_OVERSAMPLE; k++) sid3_clock(core); // settle
    for (int i = 0; i < SR / 4; i++)
    {
      double a = 0;
      for (int k = 0; k < SID3HOST_OVERSAMPLE; k++) { sid3_clock(core); a += core->channel_output[0]; }
      buf[i] = a / SID3HOST_OVERSAMPLE;
    }
    int n = SR / 4; double m = 0, s = 0;
    for (int i = 0; i < n; i++) m += buf[i];
    m /= n;
    for (int i = 0; i < n; i++) s += (buf[i] - m) * (buf[i] - m);
    rmsOut[pass] = sqrt(s / n);
  }
  return rmsOut[1] / rmsOut[0];
}

// Seconds for SID3 envelope (rate r, decay from full) to reach -20 dB, or attack to full.
static double sid3EnvTime(int r, bool attack)
{
  const int clock3 = SR * SID3HOST_OVERSAMPLE;
  sid3_reset(core);
  sid3_set_clock_rate(core, clock3);
  cw(SID3_REGISTER_ADSR_VOL, 255);
  cw(SID3_REGISTER_ADSR_A, attack ? r : 0);
  cw(SID3_REGISTER_ADSR_D, attack ? 0 : r);
  cw(SID3_REGISTER_ADSR_S, attack ? 255 : 0);
  cw(SID3_REGISTER_FLAGS, SID3_CHAN_ENABLE_GATE);
  sid3_channel_adsr *a = &core->chan[0].adsr;
  long i, start = -1;
  for (i = 0; i < (long)clock3 * 40; i++)
  {
    sid3_clock(core);
    int o = sid3_adsr_output(core, a, 0xffff);
    if (attack && o >= 0xfff0) return (double)i / clock3;
    if (!attack && start < 0 && o >= 0xfff0) start = i;
    if (!attack && start >= 0 && o <= 0xffff / 10) return (double)(i - start) / clock3;
  }
  return 1e9;
}

static double residEnvTime(int nib, bool attack)
{
  EnvelopeGenerator e;
  e.reset();
  e.writeATTACK_DECAY(attack ? (nib << 4) : nib);
  e.writeSUSTAIN_RELEASE(attack ? 0xf0 : 0x00);
  e.writeCONTROL_REG(1);
  long i, start = -1;
  for (i = 0; i < (long)PAL * 40; i++)
  {
    e.clock();
    int o = e.output();
    if (attack && o >= 255) return (double)i / PAL;
    if (!attack && start < 0 && o >= 255) start = i;
    if (!attack && start >= 0 && o <= 25) return (double)(i - start) / PAL;
  }
  return 1e9;
}

int main()
{
  hostTests();
  core = sid3_create();

  // Cutoff: find units where the LP gain of a 1 kHz triangle is -3 dB.
  int lo = 1, hi = 65535;
  while (hi - lo > 4) { int mid = (lo + hi) / 2; if (lpGain(1000.0, mid) < 0.7071) lo = mid; else hi = mid; }
  printf("cutoff: -3 dB at 1000 Hz needs %d units -> %.3f units per Hz (%.3f Hz per unit)\n", hi, hi / 1000.0, 1000.0 / hi);
  int lo2 = 1, hi2 = 65535;
  while (hi2 - lo2 > 4) { int mid = (lo2 + hi2) / 2; if (lpGain(300.0, mid) < 0.7071) lo2 = mid; else hi2 = mid; }
  printf("cutoff: -3 dB at 300 Hz needs %d units -> %.3f units per Hz\n", hi2, hi2 / 300.0);

  // ADSR: best SID3 rate per SID nibble.
  for (int pass = 0; pass < 2; pass++)
  {
    bool attack = pass == 0;
    printf("%s: nibble reSID_s sid3_rate sid3_s\n", attack ? "attack(to peak)" : "decay(to -20dB)");
    printf("TABLE %s = {", attack ? "attackRate" : "decayRate");
    char lines[16][96];
    double t16 = sid3EnvTime(16, attack);
    for (int n = 0; n < 16; n++)
    {
      double t = residEnvTime(n, attack);
      int best = 1; double bestErr = 1e9, bestT = 0;
      // SID3 time grows with r^2: estimate from r = 16, then search around it.
      double r0 = 16.0 * sqrt(t / t16);
      int c0 = (int)(r0 + 0.5);
      // Long rates are coarse (integer envelope speed): search wider there.
      int span = n >= 12 ? 48 : 3, step = n >= 12 ? 4 : 1;
      if (c0 > 255) c0 = 255;
      for (int rr = c0 - span; rr <= c0 + span; rr += step)
      {
        if (rr < 1 || rr > 255) continue;
        double t3 = sid3EnvTime(rr, attack);
        double err = fabs(log(t3 / t));
        if (err < bestErr) { bestErr = err; best = rr; bestT = t3; }
      }
      printf("%s%d", n ? ", " : " ", best);
      snprintf(lines[n], sizeof lines[n], "  %2d %8.4f %3d %8.4f", n, t, best, bestT);
    }
    printf(" }\n");
    for (int n = 0; n < 16; n++) printf("%s\n", lines[n]);
  }

  sid3_free(core);
  sid3host_free();
  printf("RESULT %s (%d failures)\n", failures ? "FAIL" : "PASS", failures);
  return failures ? 1 : 0;
}
