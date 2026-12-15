/*
 * DevilSID Phase 1 checks (thoughts/shared/plans/2026-12-15-devilsid.md section 5):
 * 1. Filter type 1 at full resonance (RES_EXT 255) self-oscillates after one impulse within 1% of the cutoff,
 *    at 100 Hz, 1 kHz and 8 kHz.
 * 2. Full drive (RES_EXT 255, DRIVE_IN 255) over a full cutoff sweep with a loud saw stays finite and bounded.
 * 3. A 15 kHz saw through the engine 2 decimator has its strongest alias at least 20 dB lower than through the
 *    box average.
 * The host source is included so the test can poke the core past the SID register range (15 kHz is above the
 * SID's 3.8 kHz top note).
 */
#include <stdio.h>
#include <math.h>
#include <time.h>
#include "../src/sid3host.c"

#define SR 48000
#define PAL 985248
static int fails = 0;
static void check(int ok, const char *what) { printf("%s %s\n", ok ? "[OK]" : "[ERROR]", what); if (!ok) fails++; }

static DSID *oscCore(double hz)
{
  DSID *d = dsid_create();
  dsid_set_clock_rate(d, SR * SID3HOST_OVERSAMPLE);
  dsid_reset(d);
  unsigned cut = (unsigned)(hz * 5);
  dsid_write(d, DSID_REGISTER_FILT_MODE, DSID_FILTER_ENABLE | DSID_FILTER_CHANNEL_INPUT | DSID_FILTER_OUTPUT | DSID_FILTER_LP);
  dsid_write(d, DSID_REGISTER_FILT_CUTOFF_HIGH, cut >> 8);
  dsid_write(d, DSID_REGISTER_FILT_CUTOFF_HIGH + 1, cut & 255);
  dsid_write(d, DSID_REGISTER_FILT_RESONANCE, 255);
  dsid_write(d, DSID_REGISTER_FILT_OUTPUT_VOLUME, 255);
  dsid_write(d, DSID_EXT_VOICE_BASE + DSID_EXT_FILT_TYPE, 1);
  dsid_write(d, DSID_EXT_VOICE_BASE + DSID_EXT_FILT_RES_EXT, 255);
  dsid_write(d, DSID_REGISTER_ADSR_S, 255);
  dsid_write(d, DSID_REGISTER_ADSR_VOL, 255);
  dsid_write(d, DSID_REGISTER_FLAGS, DSID_CHAN_ENABLE_GATE); /* no waveform: the filter hears only the impulse */
  dsid_write(d, DSID_EXT_MASTER, 1);
  for (int k = 0; k < 1000; k++) dsid_clock(d); /* envelope open */
  return d;
}

static void selfOscillation(double hz)
{
  DSID *d = oscCore(hz);
  dsid_filter *f = &d->chan[0].filt.filt[0];
  f->ic1 = 1000.0f; /* the impulse */
  const int settle = SR * SID3HOST_OVERSAMPLE / 5, span = SR * SID3HOST_OVERSAMPLE;
  double first = -1, last = -1, prev = f->Vlp, peak = 0;
  int crossings = 0;
  for (int k = 0; k < settle + span; k++)
  {
    dsid_clock(d);
    double v = f->Vlp;
    if (k >= settle)
    {
      if (fabs(v) > peak) peak = fabs(v);
      if (prev < 0 && v >= 0)
      {
        double at = k - 1 + (-prev) / (v - prev);
        if (first < 0) first = at; else crossings++;
        last = at;
      }
    }
    prev = v;
  }
  double measured = crossings ? crossings * (double)SR * SID3HOST_OVERSAMPLE / (last - first) : 0;
  char what[160];
  snprintf(what, sizeof what, "self-oscillation at %.0f Hz: %.2f Hz (%+.3f%%), peak %.0f", hz, measured, (measured / hz - 1) * 100, peak);
  check(peak > 1000 && fabs(measured / hz - 1) < 0.01, what);
  dsid_free(d);
}

static void hostSawRegs(int routed);
/* Host on engine 2, voice 0 a saw at full volume. */
static void hostSaw(int extensions, int routed)
{
  sid3host_free();
  sid3host_set_core(1);
  sid3host_set_extensions(extensions);
  sid3host_init();
  sid3host_set_clock(SR, PAL);
  hostSawRegs(routed);
}

static void hostSawRegs(int routed)
{
  unsigned char r[25] = { 0 };
  r[0] = 0x00; r[1] = 0x40; /* about 1 kHz */
  r[4] = 0x21; r[5] = 0x00; r[6] = 0xF0;
  r[0x16] = 0x80; r[0x17] = (unsigned char)(0xF0 | (routed ? 1 : 0)); r[0x18] = 0x1F;
  for (int k = 0; k < 25; k++) if (k != 4) sid3host_write_chip(0, k, r[k]);
  sid3host_write_chip(0, 4, r[4]); /* gate after the envelope settings */
}

static void driveSweep(void)
{
  hostSaw(1, 1);
  sid3host_set_live_filter(0, 0, 0, 255, 255);
  hostSawRegs(1); /* like sid_fillbuffer: the next writes resend the chip with the live drive */
  dsid_filter *f = &dcore->chan[0].filt.filt[0];
  short buf[SR / 100];
  double maxState = 0; int finite = 1, maxOut = 0;
  for (int step = 0; step < 256; step++)
  {
    w(0, SID3_REGISTER_FILT_CUTOFF_HIGH, step); /* full 16-bit cutoff range, past what the host maps */
    w(0, SID3_REGISTER_FILT_CUTOFF_LOW, 0);
    sid3host_render(buf, 0, SR / 100);
    if (!isfinite(f->ic1) || !isfinite(f->ic2) || !isfinite(f->Vlp)) finite = 0;
    double m = fmax(fabs(f->ic1), fabs(f->ic2));
    if (m > maxState) maxState = m;
    for (int k = 0; k < SR / 100; k++) if (abs(buf[k]) > maxOut) maxOut = abs(buf[k]);
  }
  char what[160];
  snprintf(what, sizeof what, "full drive cutoff sweep: finite %d, max filter state %.0f, max output %d", finite, maxState, maxOut);
  check(finite && maxState < 20 * 39767.0 && maxOut > 1000, what);
  check(f->type == 1 && f->res_ext == 255 && f->drive_in == 255, "knob drive 255 maps to RES_EXT 255 and DRIVE_IN 255 on type 1");
}

/* Strongest component away from the fundamental, in dB below it (Hann window, 25 Hz steps). */
static double aliasDb(int extensions, double hz)
{
  hostSaw(extensions, 0);
  unsigned f3 = (unsigned)(hz * 16777216.0 / PAL * freqScale + 0.5);
  if (f3 > 0xffffff) f3 = 0xffffff; /* 15 kHz is exactly 2^24 at 960 kHz: the top of the 24-bit register */
  w(0, SID3_REGISTER_FREQ_HIGH, f3 >> 16); w(0, SID3_REGISTER_FREQ_MID, f3 >> 8); w(0, SID3_REGISTER_FREQ_LOW, f3);
  static short buf[SR + SR / 4];
  sid3host_render(buf, 0, SR / 4); /* settle */
  sid3host_render(buf, 0, SR);
  double fund = 0, alias = 0;
  for (double f = 50; f < SR / 2 - 50; f += 25)
  {
    double re = 0, im = 0, wstep = 2 * M_PI * f / SR;
    for (int k = 0; k < SR; k++)
    {
      double win = 0.5 - 0.5 * cos(2 * M_PI * k / SR);
      re += buf[k] * win * cos(wstep * k); im += buf[k] * win * sin(wstep * k);
    }
    double mag = sqrt(re * re + im * im);
    if (fabs(f - hz) < 100) { if (mag > fund) fund = mag; }
    else if (mag > alias) alias = mag;
  }
  return 20 * log10(alias / fund);
}

int main(void)
{
  selfOscillation(100); selfOscillation(1000); selfOscillation(8000);
  driveSweep();
  double box = aliasDb(0, 15000), dec = aliasDb(1, 15000);
  char what[160];
  snprintf(what, sizeof what, "15 kHz saw strongest alias: box %.1f dB, decimator %.1f dB (%.1f dB better)", box, dec, box - dec);
  check(box - dec >= 20, what);
  /* host cost per audio second, box average against decimator + DC blocker (both chips rendered) */
  double cost[2];
  for (int e = 0; e < 2; e++)
  {
    static short l[SR], r[SR];
    hostSaw(e, 1);
    clock_t t0 = clock();
    for (int k = 0; k < 4; k++) sid3host_render(l, r, SR);
    cost[e] = (double)(clock() - t0) / CLOCKS_PER_SEC / 4;
  }
  printf("[INFO] host cpu s per audio s: box %.3f, decimator %.3f\n", cost[0], cost[1]);
  sid3host_free();
  printf("%s (%d failures)\n", fails ? "FAIL" : "PASS", fails);
  return fails != 0;
}
