/*
 * DevilSID Phase 2 checks (thoughts/shared/plans/2026-12-15-devilsid.md section 5, "303 hardware"):
 * 1. The mod envelope decays to 37% (1/e) in the MENV_D time, within 5%, at three settings.
 * 2. Three accents in a row give rising accent peaks; a pause lets the accent empty, so the next peak is the first's.
 * 3. A slide reaches 63% of its pitch step (log frequency) in the GLIDE_TIME time, within 5%, without retriggering
 *    the mod envelope.
 */
#include <stdio.h>
#include <math.h>
#include "devilsid/devilsid.h"

#define CLOCK 1000000
#define VP(o) (DSID_EXT_VOICE_BASE + (o)) /* voice 0 extension page */
static int fails = 0;
static void check(int ok, const char *what) { printf("%s %s\n", ok ? "[OK]" : "[ERROR]", what); if (!ok) fails++; }
static void run(DSID *d, double sec) { for (long n = (long)(sec * CLOCK); n > 0; n--) dsid_clock(d); }
static void freq(DSID *d, unsigned f)
{
  dsid_write(d, DSID_REGISTER_FREQ_HIGH, f >> 16); dsid_write(d, DSID_REGISTER_FREQ_MID, f >> 8); dsid_write(d, DSID_REGISTER_FREQ_LOW, f);
}
static DSID *core303(void)
{
  DSID *d = dsid_create();
  dsid_set_clock_rate(d, CLOCK);
  dsid_reset(d);
  dsid_write(d, DSID_EXT_MASTER, 1);
  dsid_write(d, VP(DSID_EXT_ENV_DEPTH), 48); /* 3 octaves: makes voice 0 a 303 voice */
  return d;
}

int main(void)
{
  const unsigned char dset[3] = { 60, 140, 200 };
  for (int i = 0; i < 3; i++)
  {
    DSID *d = core303();
    dsid_write(d, VP(DSID_EXT_MENV_D), dset[i]);
    dsid_write(d, VP(DSID_EXT_NOTE_FLAGS), DSID_NOTE_TRIGGER);
    while (d->p303[0].stage != 2) dsid_clock(d);
    run(d, dsid_p303_time(dset[i]));
    double r = d->p303[0].env / exp(-1.0);
    char m[128]; snprintf(m, sizeof m, "decay D=%d (%.1f ms): env %.4f = %.3f x 1/e", dset[i], dsid_p303_time(dset[i]) * 1000, d->p303[0].env, r);
    check(fabs(r - 1.0) < 0.05, m);
    dsid_free(d);
  }

  {
    DSID *d = core303();
    dsid_write(d, VP(DSID_EXT_MENV_D), 120);
    dsid_write(d, VP(DSID_EXT_ACCENT_AMOUNT), 32);
    dsid_write(d, VP(DSID_EXT_ACCENT_DECAY), 150);
    double peak[4];
    for (int n = 0; n < 4; n++)
    {
      if (n == 3) run(d, 3.0); /* pause */
      dsid_write(d, VP(DSID_EXT_NOTE_FLAGS), DSID_NOTE_ACCENT | DSID_NOTE_TRIGGER);
      peak[n] = 0;
      for (long k = 0; k < CLOCK * 15 / 100; k++) { dsid_clock(d); if (d->p303[0].acc > peak[n]) peak[n] = d->p303[0].acc; }
    }
    char m[160]; snprintf(m, sizeof m, "accent peaks %.3f < %.3f < %.3f, after pause %.3f", peak[0], peak[1], peak[2], peak[3]);
    check(peak[0] < peak[1] && peak[1] < peak[2] && fabs(peak[3] / peak[0] - 1.0) < 0.05, m);
    dsid_free(d);
  }

  {
    DSID *d = core303();
    const unsigned char g = 160;
    const unsigned fa = 0x40000, fb = 0x80000; /* one octave up */
    dsid_write(d, VP(DSID_EXT_MENV_D), 230);
    dsid_write(d, VP(DSID_EXT_GLIDE_TIME), g);
    freq(d, fa);
    dsid_write(d, VP(DSID_EXT_NOTE_FLAGS), DSID_NOTE_TRIGGER);
    run(d, 0.05);
    float e0 = d->p303[0].env;
    dsid_write(d, VP(DSID_EXT_NOTE_FLAGS), DSID_NOTE_SLIDE);
    freq(d, fb);
    run(d, dsid_p303_time(g));
    double step = log2((double)d->chan[0].frequency / fa);
    char m[160]; snprintf(m, sizeof m, "glide %.1f ms: %.3f of the octave, env %.4f -> %.4f (no retrigger)", dsid_p303_time(g) * 1000, step, e0, d->p303[0].env);
    check(fabs(step / (1.0 - exp(-1.0)) - 1.0) < 0.05 && d->p303[0].env < e0 && d->p303[0].stage == 2, m);
    run(d, 3.0);
    check(d->chan[0].frequency == fb, "glide lands on the target frequency");
    dsid_free(d);
  }
  return fails ? 1 : 0;
}
