/*
 * DevilSID identity harness (plan thoughts/shared/plans/2026-12-15-devilsid.md section 3, rule 2): with every
 * DevilSID extension register at 0, the DevilSID core must be sample-identical to the untouched SID3 core.
 * Build + run: gtultra-wasm/test/run_devilsid_test.sh <output dir>
 *
 * 1. Song: replays a SID register log (capture_reglog.ts, default sid303-acid-test.reglog) through sid3host,
 *    once on the SID3 core (engine 1) and once on the DevilSID core (engine 2); both outputs must be equal.
 * 2. Random: 10000 random writes over 0x000-0x7FF (SID3 channels plus the DevilSID pages, which a SID3 core drops)
 *    into a raw SID3 and a raw DevilSID core, clocked in between; every channel output and both mix outputs equal.
 */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "sid3.h"
#include "devilsid/devilsid.h"
#include "sid3host.h"

#define SR 48000
#define TICK (SR / 50)
#define PAL 985248
#define NREGS 25
#define MAXTICKS 20000

static int failures = 0;
static void check(int ok, const char *what) { printf("[%s] %s\n", ok ? "OK" : "ERROR", what); if (!ok) failures++; }

static int logTick[200000], logChip[200000], logReg[200000], logVal[200000], logN = 0, logTicks = 0;

static short *renderSong(int devil)
{
  short *out = calloc((size_t)logTicks * TICK * 2, sizeof(short));
  unsigned char regs[2][NREGS] = { { 0 } };
  sid3host_free();
  sid3host_set_core(devil);
  sid3host_set_extensions(0); /* identity: extensions off */
  sid3host_init();
  sid3host_set_clock(SR, PAL);
  int i = 0;
  for (int t = 0; t < logTicks; t++)
  {
    for (; i < logN && logTick[i] == t; i++) regs[logChip[i]][logReg[i]] = (unsigned char)logVal[i];
    /* like sid_fillbuffer: the whole shadow every buffer, the host keeps only the changes */
    for (int c = 0; c < 2; c++)
      for (int r = 0; r < NREGS; r++) sid3host_write_chip(c, r, regs[c][r]);
    sid3host_render(out + (size_t)t * TICK, out + (size_t)(logTicks + t) * TICK, TICK);
  }
  return out;
}

static unsigned rng = 12345;
static unsigned rnd(void) { rng = rng * 1103515245u + 12345u; return rng >> 8; }

int main(int argc, char **argv)
{
  const char *path = argc > 1 ? argv[1] : "sid303-acid-test.reglog";
  FILE *f = fopen(path, "r");
  if (!f) { printf("[ERROR] cannot open %s\n", path); return 1; }
  while (logN < 200000 && fscanf(f, "%d %d %d %d", &logTick[logN], &logChip[logN], &logReg[logN], &logVal[logN]) == 4)
  {
    if (logTick[logN] >= MAXTICKS || logChip[logN] < 0 || logChip[logN] > 1 || logReg[logN] < 0 || logReg[logN] >= NREGS) continue;
    if (logTick[logN] + 1 > logTicks) logTicks = logTick[logN] + 1;
    logN++;
  }
  fclose(f);

  short *a = renderSong(0), *b = renderSong(1);
  long n = (long)logTicks * TICK * 2, diff = 0, nonzero = 0;
  for (long k = 0; k < n; k++) { if (a[k] != b[k]) diff++; if (a[k]) nonzero++; }
  printf("song: %d register writes, %d ticks, %ld samples (2 chips), %ld non-zero, %ld differ\n", logN, logTicks, n, nonzero, diff);
  check(nonzero > n / 10, "song log makes sound on the SID3 core");
  check(diff == 0, "song: DevilSID engine output equals SID3 engine output");
  free(a); free(b);
  sid3host_free();

  SID3 *s = sid3_create();
  DSID *d = dsid_create();
  sid3_set_clock_rate(s, SR * SID3HOST_OVERSAMPLE); dsid_set_clock_rate(d, SR * SID3HOST_OVERSAMPLE);
  sid3_reset(s); dsid_reset(d);
  long clocks = 0, rdiff = 0, ext = 0;
  for (int w = 0; w < 10000; w++)
  {
    uint16_t addr = (uint16_t)(rnd() % 0x800);
    uint8_t val = (uint8_t)rnd();
    /* Source-select registers index channel arrays unchecked in the upstream core (ring 0..7 with 7 = self; sync and phase 0..6);
       an out-of-range value reads past the arrays, i.e. undefined behaviour, not a DevilSID difference. */
    int r = addr % SID3_REGISTERS_PER_CHANNEL;
    if (addr < DSID_EXT_BASE && (r == SID3_REGISTER_RING_MOD_SRC || r == SID3_REGISTER_SYNC_SRC || r == SID3_REGISTER_PHASE_MOD_SRC))
      val %= (r == SID3_REGISTER_RING_MOD_SRC) ? SID3_NUM_CHANNELS + 1 : SID3_NUM_CHANNELS;
    /* EXT_MASTER gates every DevilSID extension; held at 0 the other page bytes must stay inert. */
    if (addr == DSID_EXT_MASTER) val = 0;
    if (addr >= DSID_EXT_BASE) ext++;
    sid3_write(s, addr, val); dsid_write(d, addr, val);
    int steps = (int)(rnd() % 400);
    for (int k = 0; k < steps; k++, clocks++)
    {
      sid3_clock(s); dsid_clock(d);
      if (s->output_l != d->output_l || s->output_r != d->output_r ||
          memcmp(s->channel_output, d->channel_output, sizeof(s->channel_output))) rdiff++;
    }
  }
  printf("random: 10000 writes (%ld into DevilSID pages), %ld clocks compared, %ld differ\n", ext, clocks, rdiff);
  check(rdiff == 0, "random writes: DevilSID core equals SID3 core");
  dsid_write(d, 0x1C0, 0x5a); dsid_write(d, 0x7FF, 0xa5); dsid_write(d, 0x800, 0x77);
  check(d->ext_regs[0] == 0x5a && d->ext_regs[0x7FF - DSID_EXT_BASE] == 0xa5, "DevilSID pages are stored (0x1C0, 0x7FF)");
  dsid_reset(d);
  check(d->ext_regs[0] == 0 && d->ext_regs[0x7FF - DSID_EXT_BASE] == 0, "reset clears the DevilSID pages to 0");
  sid3_free(s); dsid_free(d);
  printf("%s (%d failures)\n", failures ? "FAIL" : "PASS", failures);
  return failures ? 1 : 0;
}
