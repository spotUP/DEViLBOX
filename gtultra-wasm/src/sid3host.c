/*
 * sid3host - SID register shadow -> Furnace SID3 core. See sid3host.h.
 * The mapping follows thoughts/shared/plans/2026-12-15-sid3-engine-for-sid303.md
 * section 2. Constants marked "measured" come from gtultra-wasm/test/sid3host_test.cpp.
 */
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include "sid3.h"
#include "devilsid/devilsid.h"
#include "sid3host.h"

#define NCHIPS 2
#define NSIDREGS 0x19

/* SID ADSR nibble -> SID3 rate (measured: same attack time to peak and same
 * decay/release time to -20 dB as reSID's envelope at the PAL clock). */
static const unsigned char attackRate[16] = {
  5, 9, 13, 16, 20, 24, 26, 28, 32, 50, 71, 89, 101, 166, 197, 255
};
static const unsigned char decayRate[16] = {
  5, 10, 14, 17, 21, 26, 28, 31, 34, 53, 75, 94, 104, 168, 195, 207
};
/* shortcut: SID3's envelope speed is an integer, so nibbles 13-15 land on
 * coarse steps (decay 13 and 14 both ~5.1 s, attack 15 is 9.5 s for 8 s);
 * upgrade only if a song needs exact long envelopes. */
/* SID3 cutoff register units per Hz (measured), and output scale so one
 * full-volume voice lands near reSID's one-voice level (measured). */
static const double cutoffUnitsPerHz = 5.0; /* measured: 0.2 Hz per unit at -3 dB */
#define OUT_SHIFT 2

/* Engine 1 runs Furnace's SID3 core, engine 2 the DevilSID fork (sid3host_set_core). Same register layout, so one
 * translation feeds either; each core is created on first use. */
static SID3 *core = 0;
static DSID *dcore = 0;
static int devil = 0;
static int ext = 1; /* engine 2 extensions (sid3host_set_extensions); off = SID3-identical output */
static uint32_t coreClock = 0;
static unsigned char shadow[NCHIPS][NSIDREGS];
static int shadowValid[NCHIPS];
static double freqScale = 1.0; /* SID freq -> SID3 24-bit freq */
static float cutHz[256];
static int cutCurveSet = 0;
/* SID 303 knobs under SID3 (sid3host_set_live_filter), per SID3 channel: continuous cutoff shift, resonance
 * nibble offset, resonance override and drive. Each voice has its own SID3 filter, so each voice its own knobs. */
static int liveCentiOct[NCHIPS * 3], liveResOff[NCHIPS * 3], liveRes[NCHIPS * 3] = { -1, -1, -1, -1, -1, -1 }, liveDrive[NCHIPS * 3];
#define LIVE_FLOOR_HZ 314.0
static short *tapBuf = 0, *stemBuf = 0;
static int tapCap = 0, stemCap = 0, tapPos = 0, stemPos = 0;

/* Phase 2 303 hardware: a song-level patch of DevilSID extension writes (.sng block 0x9e) sent on every full resend,
 * and a per-instrument note flag table the player hook turns into NOTE_FLAGS writes. */
#define PATCH_MAX 1024
static unsigned short patchAddr[PATCH_MAX];
static unsigned char patchVal[PATCH_MAX];
static int patchCount = 0;
static unsigned char instrFlags[64]; /* bit0 accent, bit1 slide, bit7 the instrument is a 303 slot */

/* Filter type the song patch sets on a voice's first filter (0x9e block); 1 (non-linear state variable) if none.
 * 0 is a real type (standard SID3 filter), so a patched 0 is returned as 0, not taken as "none". */
static int patchExt(int ch, int off, int none)
{
  int a = DSID_EXT_VOICE_BASE + ch * DSID_REGISTERS_PER_CHANNEL + off;
  for (int i = 0; i < patchCount; i++) if (patchAddr[i] == a) return patchVal[i];
  return none;
}
static int patchFiltType(int ch) { return patchExt(ch, DSID_EXT_FILT_TYPE, 1); }
void sid3host_patch_clear(void) { patchCount = 0; memset(instrFlags, 0, sizeof(instrFlags)); }
int sid3host_patch_set(int addr, int value)
{
  if (addr < DSID_EXT_BASE || addr >= DSID_EXT_END) return 0;
  for (int i = 0; i < patchCount; i++)
    if (patchAddr[i] == addr) { patchVal[i] = (unsigned char)value; goto sent; }
  if (patchCount >= PATCH_MAX) return 0;
  patchAddr[patchCount] = (unsigned short)addr; patchVal[patchCount++] = (unsigned char)value;
sent:
  if (devil && ext && dcore) dsid_write(dcore, (uint16_t)addr, (uint8_t)value);
  return 1;
}
int sid3host_patch_count(void) { return patchCount; }
int sid3host_patch_addr(int i) { return i >= 0 && i < patchCount ? patchAddr[i] : 0; }
int sid3host_patch_value(int i) { return i >= 0 && i < patchCount ? patchVal[i] : 0; }
void sid3host_set_instr_flags(int instr, int flags) { if (instr >= 0 && instr < 64) instrFlags[instr] = (unsigned char)flags; }
int sid3host_get_instr_flags(int instr) { return instr >= 0 && instr < 64 ? instrFlags[instr] : 0; }

/* Player hook: a new (not tone-portamento) note starts on SID voice v of chip. 303 slots strobe the chip trigger
 * with their accent / slide bits; the LMan gate stays up between notes, so this is the only note edge the chip sees. */
void sid3host_note(int chip, int v, int instr)
{
  if (!devil || !ext || !dcore || chip < 0 || chip >= NCHIPS || v < 0 || v > 2) return;
  int f = sid3host_get_instr_flags(instr);
  if (!(f & 0x80)) return;
  dsid_write(dcore, (uint16_t)(DSID_EXT_VOICE_BASE + (chip * 3 + v) * DSID_REGISTERS_PER_CHANNEL + DSID_EXT_NOTE_FLAGS),
             (uint8_t)((f & (DSID_NOTE_ACCENT | DSID_NOTE_SLIDE)) | DSID_NOTE_TRIGGER));
}

static void w(int ch, int reg, int v)
{
  if (devil) dsid_write(dcore, (uint16_t)(ch * DSID_REGISTERS_PER_CHANNEL + reg), (uint8_t)v);
  else sid3_write(core, (uint16_t)(ch * SID3_REGISTERS_PER_CHANNEL + reg), (uint8_t)v);
}

static int fcToHz(int fc11)
{
  int hi = fc11 >> 3, lo = fc11 & 7;
  if (!cutCurveSet) return (int)(30.0 + fc11 * 5.8); /* 8580-like straight line */
  float a = cutHz[hi], b = cutHz[hi < 255 ? hi + 1 : 255];
  return (int)(a + (b - a) * lo / 8.0f);
}

static void updateFreq(int chip, int v)
{
  const unsigned char *s = shadow[chip];
  int ch = chip * 3 + v;
  unsigned f = (unsigned)(s[v * 7] | (s[v * 7 + 1] << 8));
  unsigned f3 = (s[v * 7 + 4] & 0x08) ? 0 : (unsigned)(f * freqScale + 0.5);
  if (f3 > 0xffffff) f3 = 0xffffff;
  unsigned nf = f3 >> 2;
  w(ch, SID3_REGISTER_FREQ_HIGH, f3 >> 16); w(ch, SID3_REGISTER_FREQ_MID, f3 >> 8); w(ch, SID3_REGISTER_FREQ_LOW, f3);
  w(ch, SID3_REGISTER_NOISE_FREQ_HIGH, nf >> 16); w(ch, SID3_REGISTER_NOISE_FREQ_HIGH + 1, nf >> 8); w(ch, SID3_REGISTER_NOISE_FREQ_HIGH + 2, nf);
}

static void updatePw(int chip, int v)
{
  const unsigned char *s = shadow[chip];
  unsigned pw = ((s[v * 7 + 2] | ((s[v * 7 + 3] & 0x0f) << 8)) << 4) & 0xffff;
  w(chip * 3 + v, SID3_REGISTER_PW_HIGH, pw >> 8); w(chip * 3 + v, SID3_REGISTER_PW_LOW, pw);
}

static int flagsOf(unsigned char ctrl)
{
  return ((ctrl & 0x01) ? SID3_CHAN_ENABLE_GATE : 0) | ((ctrl & 0x02) ? SID3_CHAN_ENABLE_HARD_SYNC : 0) |
         ((ctrl & 0x04) ? SID3_CHAN_ENABLE_RING_MOD : 0);
}

static void updateCtrl(int chip, int v, unsigned char prev)
{
  unsigned char c = shadow[chip][v * 7 + 4];
  int ch = chip * 3 + v, src = chip * 3 + (v + 2) % 3;
  w(ch, SID3_REGISTER_WAVEFORM, (c >> 4) & 0x0f);
  w(ch, SID3_REGISTER_RING_MOD_SRC, src);
  w(ch, SID3_REGISTER_SYNC_SRC, src);
  /* Test bit: oscillator held at zero (frequency 0) and reset on the rising edge. */
  w(ch, SID3_REGISTER_FLAGS, flagsOf(c) | (((c & 0x08) && !(prev & 0x08)) ? SID3_CHAN_PHASE_RESET : 0));
  if ((c ^ prev) & 0x08) updateFreq(chip, v);
}

static void updateAdsr(int chip, int v)
{
  const unsigned char *s = shadow[chip];
  int ch = chip * 3 + v;
  unsigned char ad = s[v * 7 + 5], sr = s[v * 7 + 6];
  w(ch, SID3_REGISTER_ADSR_A, attackRate[ad >> 4]);
  w(ch, SID3_REGISTER_ADSR_D, decayRate[ad & 15]);
  /* SID sustain is a linear level; SID3 compares it in its exponential counter domain. */
  w(ch, SID3_REGISTER_ADSR_S, (devil ? dcore->exponential_output_to_envelope_counter : core->exponential_output_to_envelope_counter)[(sr >> 4) * 17 * 256] >> 16);
  w(ch, SID3_REGISTER_ADSR_SR, 0);
  w(ch, SID3_REGISTER_ADSR_R, decayRate[sr & 15]);
}

static void updateFilter(int chip)
{
  const unsigned char *s = shadow[chip];
  int fc = (s[0x15] & 7) | (s[0x16] << 3);
  double songHz = fcToHz(fc);
  int modes = ((s[0x18] & 0x10) ? SID3_FILTER_LP : 0) | ((s[0x18] & 0x20) ? SID3_FILTER_BP : 0) |
              ((s[0x18] & 0x40) ? SID3_FILTER_HP : 0);
  for (int v = 0; v < 3; v++)
  {
    int ch = chip * 3 + v, routed = s[0x17] & (1 << v);
    double hz = songHz;
    if (liveCentiOct[ch])
    {
      double shifted = hz * pow(2.0, liveCentiOct[ch] / 100.0);
      /* same floor rule as the SID map: turning down never goes below ~314 Hz (or the song's own value if lower) */
      double floorHz = hz < LIVE_FLOOR_HZ ? hz : LIVE_FLOOR_HZ;
      hz = (liveCentiOct[ch] < 0 && shifted < floorHz) ? floorHz : shifted;
    }
    double units = hz * cutoffUnitsPerHz;
    unsigned cut = units < 0 ? 0 : units > 65535 ? 65535 : (unsigned)units;
    int nib = (s[0x17] >> 4) + liveResOff[ch];
    int res = liveRes[ch] >= 0 ? liveRes[ch] : (nib < 0 ? 0 : nib > 15 ? 15 : nib) * 64 / 15;
    w(ch, SID3_REGISTER_FILT_MODE, routed ? (SID3_FILTER_ENABLE | SID3_FILTER_CHANNEL_INPUT | SID3_FILTER_OUTPUT | modes) : 0);
    w(ch, SID3_REGISTER_FILT_CUTOFF_HIGH, cut >> 8);
    w(ch, SID3_REGISTER_FILT_CUTOFF_LOW, cut);
    w(ch, SID3_REGISTER_FILT_RESONANCE, res);
    if (devil && ext)
    {
      /* Engine 2: the knob's drive zone first opens RES_EXT (self-oscillation), then the input drive, on the
         song's filter type (type 1 unless the patch sets one); SID3's own distortion stays off. */
      int d2 = liveDrive[ch] * 2, page = DSID_EXT_VOICE_BASE + ch * DSID_REGISTERS_PER_CHANNEL;
      w(ch, SID3_REGISTER_FILT_DISTORTION, 0);
      dsid_write(dcore, page + DSID_EXT_FILT_TYPE, routed ? patchFiltType(ch) : 0);
      dsid_write(dcore, page + DSID_EXT_FILT_RES_EXT, d2 > 255 ? 255 : d2);
      /* the set's own input drive (SID 303 panel Filter Drive, patch) is the floor the live drive zone climbs from */
      int din = d2 > 255 ? d2 - 255 : 0, pdin = patchExt(ch, DSID_EXT_FILT_DRIVE_IN, 0);
      dsid_write(dcore, page + DSID_EXT_FILT_DRIVE_IN, din > pdin ? din : pdin);
    }
    else
      w(ch, SID3_REGISTER_FILT_DISTORTION, liveDrive[ch]);
    w(ch, SID3_REGISTER_FILT_CONNECTION, 0);
    w(ch, SID3_REGISTER_FILT_OUTPUT_VOLUME, 0xff);
    w(ch, SID3_REGISTER_ADSR_VOL, (s[0x18] & 15) * 17);
    w(ch, SID3_REGISTER_MIXMODE, 0);
  }
}

int sid3host_init(void)
{
  if (devil ? dcore != 0 : core != 0) return 1;
  if (devil)
  {
    if (!(dcore = dsid_create())) return 0;
    dsid_reset(dcore);
    if (coreClock) dsid_set_clock_rate(dcore, coreClock);
  }
  else
  {
    if (!(core = sid3_create())) return 0;
    sid3_reset(core);
    if (coreClock) sid3_set_clock_rate(core, coreClock);
  }
  memset(shadowValid, 0, sizeof(shadowValid));
  return 1;
}

void sid3host_set_core(int devilsid)
{
  devilsid = devilsid ? 1 : 0;
  if (devilsid == devil) return;
  devil = devilsid;
  memset(shadowValid, 0, sizeof(shadowValid)); /* the other core has its own registers: resend everything */
}

void sid3host_set_extensions(int on)
{
  ext = on ? 1 : 0;
  if (dcore && !ext) dsid_write(dcore, DSID_EXT_MASTER, 0);
  memset(shadowValid, 0, sizeof(shadowValid));
}

void sid3host_free(void)
{
  if (core) sid3_free(core);
  if (dcore) dsid_free(dcore);
  core = 0;
  dcore = 0;
}

void sid3host_set_clock(int sampleRate, int c64Clock)
{
  if (sampleRate <= 0) return;
  double clock3 = (double)sampleRate * SID3HOST_OVERSAMPLE;
  coreClock = (uint32_t)clock3;
  if (core) sid3_set_clock_rate(core, coreClock);
  if (dcore) dsid_set_clock_rate(dcore, coreClock);
  /* Hz = F*c64/2^24 and F3 = Hz*2^30/clock3. */
  freqScale = (double)c64Clock * 64.0 / clock3;
  memset(shadowValid, 0, sizeof(shadowValid)); /* rates depend on the clock: resend everything */
}

void sid3host_set_cutoff_curve(const float *hz256)
{
  memcpy(cutHz, hz256, sizeof(cutHz));
  cutCurveSet = 1;
  memset(shadowValid, 0, sizeof(shadowValid));
}

void sid3host_set_live_filter(int ch, int centiOct, int resOffset, int res, int drive)
{
  if (ch < 0 || ch >= NCHIPS * 3) return;
  liveCentiOct[ch] = centiOct;
  liveResOff[ch] = resOffset;
  liveRes[ch] = res < 0 ? -1 : res > 255 ? 255 : res;
  liveDrive[ch] = drive < 0 ? 0 : drive > 255 ? 255 : drive;
  /* Resend only the filter: invalidating the shadow resyncs the whole chip and retriggers every gate. */
  if (shadowValid[ch / 3] && (devil ? (void *)dcore : (void *)core)) updateFilter(ch / 3);
}

void sid3host_set_taps(short *tap, int cap) { tapBuf = tap; tapCap = tap ? cap : 0; tapPos = 0; }
void sid3host_set_stems(short *stem, int cap) { stemBuf = stem; stemCap = stem ? cap : 0; stemPos = 0; }
int sid3host_tap_count(int chip) { return (chip >= 0 && chip < NCHIPS) ? tapPos : 0; }

void sid3host_write_chip(int chip, int reg, unsigned char value)
{
  if (!(devil ? (void *)dcore : (void *)core) || chip < 0 || chip >= NCHIPS || reg < 0 || reg >= NSIDREGS) return;
  if (!shadowValid[chip])
  {
    /* First write after (re)start: send the whole chip state once. */
    memset(shadow[chip], 0, NSIDREGS);
    shadow[chip][reg] = value;
    shadowValid[chip] = 1;
    for (int v = 0; v < 3; v++) { updateFreq(chip, v); updatePw(chip, v); updateCtrl(chip, v, 0); updateAdsr(chip, v); }
    if (devil && ext)
    {
      dsid_write(dcore, DSID_EXT_MASTER, 1);
      dsid_write(dcore, DSID_EXT_DECIMATOR, 1);
      for (int i = 0; i < patchCount; i++) dsid_write(dcore, patchAddr[i], patchVal[i]);
    }
    updateFilter(chip);
    return;
  }
  unsigned char prev = shadow[chip][reg];
  if (prev == value) return;
  shadow[chip][reg] = value;
  if (reg >= 0x15) { updateFilter(chip); return; }
  int v = reg / 7;
  switch (reg % 7)
  {
    case 0: case 1: updateFreq(chip, v); break;
    case 2: case 3: updatePw(chip, v); break;
    case 4: updateCtrl(chip, v, prev); break;
    default: updateAdsr(chip, v); break;
  }
}

/* Engine 2 decimator, 960 kHz to 48 kHz in two windowed-sinc stages. It replaces the box average, whose first
 * null sits at 48 kHz and lets 25..40 kHz fold back almost unattenuated. Stage 1 divides by 4 with a short FIR
 * (only 0..30 kHz must survive; everything folding into it lies above 210 kHz). Stage 2 divides by 5 with an
 * 81-tap Hamming low-pass at 24 kHz (passes 19 kHz, about -50 dB from 29 kHz). Each stage computes only the
 * samples it keeps. */
#define DEC1 4
#define DEC1_TAPS 19
#define DEC2_TAPS 81
#define DEC_RING 128 /* power of two above DEC2_TAPS */
static float dec1[DEC1_TAPS], dec2[DEC2_TAPS];
static float ring1[NCHIPS * 3][DEC_RING], ring2[NCHIPS * 3][DEC_RING];
static unsigned pos1, pos2;
static int decReady = 0;
static float dcX[NCHIPS], dcY[NCHIPS];

static void designLowpass(float *h, int n, double fc)
{
  double sum = 0;
  for (int k = 0; k < n; k++)
  {
    double m = k - (n - 1) / 2.0, x = 2 * fc * (m == 0 ? 1 : sin(2 * M_PI * fc * m) / (2 * M_PI * fc * m));
    h[k] = (float)(x * (0.54 - 0.46 * cos(2 * M_PI * k / (n - 1))));
    sum += h[k];
  }
  for (int k = 0; k < n; k++) h[k] = (float)(h[k] / sum);
}

static float fir(const float *ring, unsigned end, const float *h, int n)
{
  float y = 0;
  for (int k = 0; k < n; k++) y += h[k] * ring[(end - k) & (DEC_RING - 1)];
  return y;
}

static short clip(int x) { return (short)(x > 32767 ? 32767 : x < -32768 ? -32768 : x); }

/* OUT_DRIVE: gain 1 + d/32 into the same rational soft clip as the filter drive, scaled to full scale. */
static short outStage(float x, int drive)
{
  if (!drive) return clip((int)lrintf(x));
  float t = x * (1.0f + drive / 32.0f) / 32768.0f;
  t = t > 3 ? 3 : t < -3 ? -3 : t;
  return clip((int)lrintf(32767.0f * t * (27 + t * t) / (27 + 9 * t * t)));
}

int sid3host_render(short *l, short *r, int samples)
{
  if (!(devil ? (void *)dcore : (void *)core)) return 0;
  short *out[NCHIPS] = { l, r };
  const uint8_t *xr = devil ? dcore->ext_regs : 0;
  int decim = devil && ext && xr[DSID_EXT_MASTER - DSID_EXT_BASE] && xr[DSID_EXT_DECIMATOR - DSID_EXT_BASE];
  if (decim && !decReady)
  {
    designLowpass(dec1, DEC1_TAPS, 0.125 /* 120 kHz at 960 kHz */);
    designLowpass(dec2, DEC2_TAPS, 0.1);
    memset(ring1, 0, sizeof(ring1)); memset(ring2, 0, sizeof(ring2));
    memset(dcX, 0, sizeof(dcX)); memset(dcY, 0, sizeof(dcY));
    decReady = 1;
  }
  if (!decim) decReady = 0;
  for (int n = 0; n < samples; n++)
  {
    long acc[NCHIPS * 3] = { 0 };
    float y[NCHIPS * 3];
    for (int t = 0; t < SID3HOST_OVERSAMPLE; t++)
    {
      if (devil) dsid_clock(dcore); else sid3_clock(core);
      const int32_t *o = devil ? dcore->channel_output : core->channel_output;
      if (!decim) { for (int ch = 0; ch < NCHIPS * 3; ch++) acc[ch] += o[ch]; continue; }
      pos1++;
      for (int ch = 0; ch < NCHIPS * 3; ch++) ring1[ch][pos1 & (DEC_RING - 1)] = (float)o[ch];
      if (pos1 % DEC1) continue;
      pos2++;
      for (int ch = 0; ch < NCHIPS * 3; ch++) ring2[ch][pos2 & (DEC_RING - 1)] = fir(ring1[ch], pos1, dec1, DEC1_TAPS);
    }
    for (int ch = 0; ch < NCHIPS * 3; ch++)
      y[ch] = decim ? fir(ring2[ch], pos2, dec2, DEC2_TAPS) / (1 << OUT_SHIFT)
                    : (float)((int)(acc[ch] / SID3HOST_OVERSAMPLE) >> OUT_SHIFT);
    for (int c = 0; c < NCHIPS; c++)
    {
      const unsigned char *s = shadow[c];
      float sum = 0;
      for (int v = 0; v < 3; v++)
      {
        float x = y[c * 3 + v];
        if (tapBuf && tapPos < tapCap) tapBuf[(c * 3 + v) * tapCap + tapPos] = clip((int)lrintf(x));
        if (stemBuf && stemPos < stemCap) stemBuf[(c * 3 + v) * stemCap + stemPos] = clip((int)lrintf(x));
        /* 3OFF mutes voice 3 unless it goes through the filter. */
        if (v == 2 && (s[0x18] & 0x80) && !(s[0x17] & 4)) continue;
        sum += x;
      }
      if (!out[c]) continue;
      if (!decim) { out[c][n] = clip((int)sum); continue; }
      /* DC blocker, pole 0.9995 (about 4 Hz at 48 kHz): drive and asymmetric resonance leave an offset. */
      dcY[c] = sum - dcX[c] + 0.9995f * dcY[c];
      dcX[c] = sum;
      out[c][n] = outStage(dcY[c], xr[DSID_EXT_OUT_DRIVE - DSID_EXT_BASE]);
    }
    if (tapBuf && tapPos < tapCap) tapPos++;
    if (stemBuf && stemPos < stemCap) stemPos++;
  }
  return samples;
}
