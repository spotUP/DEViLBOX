/*
 * CPU cost of the SID3 and DevilSID cores, the baseline every DevilSID phase reports against
 * (plan thoughts/shared/plans/2026-12-15-devilsid.md section 1). Prints CPU seconds per audio second
 * (0.09 = 9 % of one core). Build + run: gtultra-wasm/test/run_devilsid_test.sh <output dir>
 */
#include <stdio.h>
#include <time.h>
#include "sid3.h"
#include "devilsid/devilsid.h"

/* One run function per core: same register layout, so the SID3_ register names serve both. */
#define BENCH(NAME, T, P)                                                                                        \
  static double NAME(int clk, int nch, int nfilt, int dist)                                                    \
  {                                                                                                            \
    T *s = P##_create(); P##_set_clock_rate(s, clk); P##_reset(s);                                             \
    for (int c = 0; c < nch; c++)                                                                              \
    {                                                                                                          \
      int b = c * 64;                                                                                          \
      P##_write(s, b + SID3_REGISTER_ADSR_S, 255); P##_write(s, b + SID3_REGISTER_ADSR_VOL, 255);              \
      P##_write(s, b + SID3_REGISTER_WAVEFORM, SID3_WAVE_SAW);                                                 \
      P##_write(s, b + SID3_REGISTER_FREQ_MID, 0x40 + c);                                                      \
      P##_write(s, b + SID3_REGISTER_PAN_LEFT, 255); P##_write(s, b + SID3_REGISTER_PAN_RIGHT, 255);           \
      for (int f = 0; f < nfilt; f++)                                                                          \
      {                                                                                                        \
        int fb = b + SID3_REGISTER_FILT_BASE + f * 8;                                                          \
        P##_write(s, fb + 1, 0x10); P##_write(s, fb + 3, 200); P##_write(s, fb + 4, dist);                     \
        P##_write(s, fb + 6, 255);                                                                             \
        P##_write(s, fb + 0, SID3_FILTER_ENABLE | SID3_FILTER_CHANNEL_INPUT | SID3_FILTER_OUTPUT | SID3_FILTER_LP); \
      }                                                                                                        \
      P##_write(s, b + SID3_REGISTER_FLAGS, SID3_CHAN_ENABLE_GATE);                                            \
    }                                                                                                          \
    long acc = 0;                                                                                              \
    clock_t t = clock();                                                                                       \
    for (int i = 0; i < clk * 2; i++) { P##_clock(s); acc += s->output_l; }                                    \
    double d = (double)(clock() - t) / CLOCKS_PER_SEC / 2.0;                                                   \
    P##_free(s);                                                                                               \
    if (acc == 42) puts("");                                                                                   \
    return d;                                                                                                  \
  }
BENCH(runSid3, SID3, sid3)
BENCH(runDsid, DSID, dsid)

int main(void)
{
  /* 960 kHz = the host's 48 kHz x 20 oversample */
  int cl[2] = { 960000, 240000 };
  for (int k = 0; k < 2; k++)
    for (int core = 0; core < 2; core++)
    {
      double (*run)(int, int, int, int) = core ? runDsid : runSid3;
      printf("%-8s clock %d: 6ch dry %.3f | 6ch 1 filt %.3f | 6ch 1 filt+dist %.3f | 6ch 4 filt+dist %.3f | 1ch 1 filt %.3f (cpu s per audio s)\n",
             core ? "DevilSID" : "SID3", cl[k], run(cl[k], 6, 0, 0), run(cl[k], 6, 1, 0), run(cl[k], 6, 1, 128), run(cl[k], 6, 4, 128), run(cl[k], 1, 1, 0));
    }
  return 0;
}
