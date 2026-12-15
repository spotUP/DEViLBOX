/*
 * DevilSID Phase 3 checks (thoughts/shared/plans/2026-12-15-devilsid.md section 5, "Ladder filters"):
 * 1. Type 2 (transistor ladder) at resonance 0 falls 24 dB per octave within 2 dB between two and three octaves
 *    above the cutoff (type 3 printed for information).
 * 2. Types 2 and 3 at full resonance (RES_EXT 255) self-oscillate after one impulse within 2 % of the cutoff,
 *    at 100 Hz, 1 kHz and 8 kHz.
 * 3. Full drive (RES_EXT 255, DRIVE_IN 255) over a full cutoff sweep with a loud saw stays finite and bounded.
 * 4. Information: CPU of three 303 voices (diode ladder, mod envelope running) against three SID3 voices.
 */
#include <stdio.h>
#include <math.h>
#include <time.h>
#include "sid3.h"
#include "devilsid/devilsid.h"

#define CLOCK 960000 /* the host's 48 kHz x 20 */
#define FS (CLOCK / 2) /* the filter runs every second clock */
#define L 39767.0
#define VP(o) (DSID_EXT_VOICE_BASE + (o))
static int fails = 0;
static void check(int ok, const char *what) { printf("%s %s\n", ok ? "[OK]" : "[ERROR]", what); if (!ok) fails++; }

/* Voice 0 through filter 1 of the given type; waveform 0 = the filter hears only what the test puts in. */
static DSID *core(double hz, int type, int res, int resExt, int drive, int wave)
{
  DSID *d = dsid_create();
  dsid_set_clock_rate(d, CLOCK);
  dsid_reset(d);
  unsigned cut = (unsigned)(hz * 5);
  dsid_write(d, DSID_REGISTER_FILT_MODE, DSID_FILTER_ENABLE | DSID_FILTER_CHANNEL_INPUT | DSID_FILTER_OUTPUT | DSID_FILTER_LP);
  dsid_write(d, DSID_REGISTER_FILT_CUTOFF_HIGH, cut >> 8);
  dsid_write(d, DSID_REGISTER_FILT_CUTOFF_HIGH + 1, cut & 255);
  dsid_write(d, DSID_REGISTER_FILT_RESONANCE, res);
  dsid_write(d, DSID_REGISTER_FILT_OUTPUT_VOLUME, 255);
  dsid_write(d, DSID_REGISTER_ADSR_S, 255);
  dsid_write(d, DSID_REGISTER_ADSR_VOL, 255);
  dsid_write(d, DSID_REGISTER_WAVEFORM, wave);
  dsid_write(d, DSID_REGISTER_FREQ_MID, 0x40);
  dsid_write(d, DSID_REGISTER_FLAGS, DSID_CHAN_ENABLE_GATE);
  dsid_write(d, DSID_EXT_MASTER, 1);
  dsid_write(d, VP(DSID_EXT_FILT_TYPE), type);
  dsid_write(d, VP(DSID_EXT_FILT_RES_EXT), resExt);
  dsid_write(d, VP(DSID_EXT_FILT_DRIVE_IN), drive);
  for (int k = 0; k < 1000; k++) dsid_clock(d); /* envelope open */
  return d;
}

/* Steady sine amplitude through the filter alone, one step per filter clock. */
static double gainAt(int type, double hz)
{
  DSID *d = core(1000, type, 0, 0, 0, 0);
  dsid_filter *f = &d->chan[0].filt.filt[0];
  double peak = 0;
  for (long n = 0; n < FS / 5; n++)
  {
    dsid_filter_run(f, (float)(1000.0 * sin(2 * M_PI * hz * n / FS)));
    if (n > FS / 10 && fabs(f->Vlp) > peak) peak = fabs(f->Vlp);
  }
  dsid_free(d);
  return peak / 1000.0;
}

static void slope(int type)
{
  double db = 20 * log10(gainAt(type, 4000) / gainAt(type, 8000));
  char what[160];
  snprintf(what, sizeof what, "type %d slope 4 kHz -> 8 kHz (cutoff 1 kHz): %.2f dB per octave", type, db);
  if (type == 2) check(fabs(db - 24) <= 2, what); else printf("[INFO] %s\n", what);
}

static void selfOscillation(int type, double hz)
{
  DSID *d = core(hz, type, 64, 255, 0, 0);
  dsid_filter *f = &d->chan[0].filt.filt[0];
  for (int i = 0; i < 4; i++) f->lad[i] = 1000.0f; /* the impulse */
  const int settle = CLOCK / 5, span = CLOCK;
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
  double measured = crossings ? crossings * (double)CLOCK / (last - first) : 0;
  char what[160];
  snprintf(what, sizeof what, "type %d self-oscillation at %.0f Hz: %.2f Hz (%+.3f%%), peak %.0f", type, hz, measured, (measured / hz - 1) * 100, peak);
  check(peak > 1000 && fabs(measured / hz - 1) < 0.02, what);
  dsid_free(d);
}

static void driveSweep(int type)
{
  DSID *d = core(1000, type, 64, 255, 255, DSID_WAVE_SAW);
  dsid_filter *f = &d->chan[0].filt.filt[0];
  double maxState = 0, maxOut = 0;
  int finite = 1;
  for (int step = 0; step < 256; step++)
  {
    dsid_write(d, DSID_REGISTER_FILT_CUTOFF_HIGH, step);
    for (int k = 0; k < CLOCK / 100; k++)
    {
      dsid_clock(d);
      for (int i = 0; i < 4; i++) { if (!isfinite(f->lad[i])) finite = 0; if (fabs(f->lad[i]) > maxState) maxState = fabs(f->lad[i]); }
      if (!isfinite(f->Vlp)) finite = 0;
      if (fabs(f->Vlp) > maxOut) maxOut = fabs(f->Vlp);
    }
  }
  char what[160];
  snprintf(what, sizeof what, "type %d full drive cutoff sweep: finite %d, max stage state %.0f, max filter output %.0f", type, finite, maxState, maxOut);
  check(finite && maxState < 4 * L && maxOut < 4 * L && maxOut > 1000, what);
  dsid_free(d);
}

/* Three voices, saw, filter 1 low pass; DevilSID: diode ladder with the 303 mod envelope retriggered each 1/8 s. */
static double cpu(int devil)
{
  SID3 *s = devil ? 0 : sid3_create();
  DSID *d = devil ? dsid_create() : 0;
  if (devil) { dsid_set_clock_rate(d, CLOCK); dsid_reset(d); } else { sid3_set_clock_rate(s, CLOCK); sid3_reset(s); }
#define W(a, v) (devil ? dsid_write(d, (a), (v)) : sid3_write(s, (a), (v)))
  for (int c = 0; c < 3; c++)
  {
    int b = c * 64;
    W(b + SID3_REGISTER_ADSR_S, 255); W(b + SID3_REGISTER_ADSR_VOL, 255);
    W(b + SID3_REGISTER_WAVEFORM, SID3_WAVE_SAW); W(b + SID3_REGISTER_FREQ_MID, 0x20 + c);
    W(b + SID3_REGISTER_FILT_BASE + 1, 0x10); W(b + SID3_REGISTER_FILT_BASE + 3, 64); W(b + SID3_REGISTER_FILT_BASE + 6, 255);
    W(b + SID3_REGISTER_FILT_BASE, SID3_FILTER_ENABLE | SID3_FILTER_CHANNEL_INPUT | SID3_FILTER_OUTPUT | SID3_FILTER_LP);
    W(b + SID3_REGISTER_FLAGS, SID3_CHAN_ENABLE_GATE);
    if (devil)
    {
      dsid_write(d, DSID_EXT_MASTER, 1);
      dsid_write(d, DSID_EXT_VOICE_BASE + b + DSID_EXT_FILT_TYPE, 3);
      dsid_write(d, DSID_EXT_VOICE_BASE + b + DSID_EXT_ENV_DEPTH, 48);
      dsid_write(d, DSID_EXT_VOICE_BASE + b + DSID_EXT_MENV_D, 120);
    }
  }
  long acc = 0;
  clock_t t = clock();
  for (int i = 0; i < CLOCK * 2; i++)
  {
    if (devil && i % (CLOCK / 8) == 0)
      for (int c = 0; c < 3; c++) dsid_write(d, DSID_EXT_VOICE_BASE + c * 64 + DSID_EXT_NOTE_FLAGS, DSID_NOTE_TRIGGER);
    if (devil) { dsid_clock(d); acc += d->output_l; } else { sid3_clock(s); acc += s->output_l; }
  }
  double sec = (double)(clock() - t) / CLOCKS_PER_SEC / 2.0;
  if (devil) dsid_free(d); else sid3_free(s);
  if (acc == 42) puts("");
  return sec;
#undef W
}

int main(void)
{
  slope(2); slope(3);
  for (int type = 2; type <= 3; type++) { selfOscillation(type, 100); selfOscillation(type, 1000); selfOscillation(type, 8000); }
  driveSweep(2); driveSweep(3);
  double a = cpu(0), b = cpu(1);
  printf("[INFO] 3 voices at %d Hz, cpu s per audio s: SID3 %.3f, DevilSID 303 diode ladder %.3f (x%.2f)\n", CLOCK, a, b, b / a);
  return fails ? 1 : 0;
}
