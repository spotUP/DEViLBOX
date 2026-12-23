/*
 * Stereo convolution for the reverb effect: two independent channels, each
 * its own response (what a ConvolverNode does with a two-channel response).
 *
 * Three uniform partition sizes share the response. The first works on the
 * audio block itself, so nothing is delayed. A larger partition P starts
 * 2P-256 samples into the response: that is exactly the time its result is
 * first heard after its input block is complete, so its transforms and
 * products are spread evenly over the P/128 audio blocks in between and no
 * block carries a peak. Each input block is transformed once per size and
 * every partition of a size is summed in the frequency domain, so a size
 * costs two transforms per block however long the response is.
 */
#include <stdlib.h>
#include <string.h>
#include "pffft.h"

#define QUANTUM 128
#define STAGES 3
/* A transform counts as this many partition products when work is spread. */
#define FFT_WEIGHT 6

static const int PARTITION[STAGES] = { 128, 1024, 8192 };

typedef struct {
  int P, N, q, K, start, prepared, W;
  PFFFT_Setup *fft;
  float *H[2], *X[2], *in[2], *pend[2], *acc[2], *ovl[2], *ready[2], *next[2];
  int head, fill, slot, unit, rpos;
} Stage;

typedef struct {
  int length, stages, prepStage, prepPart, prepCh;
  float *h[2];
  float *work, *tmp;
  Stage st[STAGES];
} Conv;

static PFFFT_Setup *setups[STAGES];

static float *zeros(int count) {
  float *p = (float *)pffft_aligned_malloc((size_t)count * sizeof(float));
  memset(p, 0, (size_t)count * sizeof(float));
  return p;
}

/* Transform one channel of one partition of the response; 0 when all are done. */
static int prepare_step(Conv *c) {
  if (c->prepStage >= c->stages) return 0;
  Stage *s = &c->st[c->prepStage];
  int ch = c->prepCh, from = s->start + c->prepPart * s->P;
  int count = c->length - from < s->P ? c->length - from : s->P;
  memset(c->tmp, 0, (size_t)s->N * sizeof(float));
  memcpy(c->tmp, c->h[ch] + from, (size_t)count * sizeof(float));
  pffft_transform(s->fft, c->tmp, s->H[ch] + c->prepPart * s->N, c->work, PFFFT_FORWARD);
  if (++c->prepCh == 2) {
    c->prepCh = 0;
    s->prepared = ++c->prepPart;
    if (c->prepPart == s->K) { c->prepPart = 0; c->prepStage++; }
  }
  return 1;
}

/* `id` shifts where the large blocks begin, so several reverbs do not transform in the same audio block. */
Conv *conv_create(int length, int id) {
  Conv *c = (Conv *)calloc(1, sizeof(Conv));
  if (length < 1) length = 1;
  c->length = length;
  c->h[0] = zeros(length);
  c->h[1] = zeros(length);
  c->work = zeros(2 * PARTITION[STAGES - 1]);
  c->tmp = zeros(2 * PARTITION[STAGES - 1]);
  for (int i = 0; i < STAGES; i++) {
    int P = PARTITION[i];
    int start = i == 0 ? 0 : 2 * P - 2 * QUANTUM;
    int end = i + 1 < STAGES ? 2 * PARTITION[i + 1] - 2 * QUANTUM : length;
    if (end > length) end = length;
    if (start >= length) break;
    Stage *s = &c->st[c->stages++];
    s->P = P; s->N = 2 * P; s->q = P / QUANTUM; s->start = start;
    s->K = (end - start + P - 1) / P;
    s->W = 2 * (2 * FFT_WEIGHT + s->K);
    if (!setups[i]) setups[i] = pffft_new_setup(s->N, PFFFT_REAL);
    s->fft = setups[i];
    for (int ch = 0; ch < 2; ch++) {
      s->H[ch] = zeros(s->K * s->N);
      s->X[ch] = zeros(s->K * s->N);
      s->in[ch] = zeros(P);
      s->pend[ch] = zeros(s->N);
      s->acc[ch] = zeros(s->N);
      s->ovl[ch] = zeros(P);
      s->ready[ch] = zeros(P);
      s->next[ch] = zeros(P);
    }
    s->slot = -1;
    s->rpos = P;
    s->fill = ((id * (i == 1 ? 3 : 37)) % s->q) * QUANTUM;
  }
  return c;
}

float *conv_response(Conv *c, int channel) { return c->h[channel]; }

/*
 * Call once the response is written. A partition is first needed when its own
 * block of input has passed, so only the first of the largest size is made
 * here; the others follow one per audio block, long before their turn.
 */
void conv_start(Conv *c) {
  while (c->prepStage < c->stages && (c->prepStage < STAGES - 1 || c->st[c->prepStage].prepared < 1)) prepare_step(c);
}

static void run_unit(Conv *c, Stage *s, int unit) {
  int half = s->W / 2, ch = unit / half, r = unit % half, N = s->N, P = s->P;
  if (r == 0) {
    pffft_transform(s->fft, s->pend[ch], s->X[ch] + s->head * N, c->work, PFFFT_FORWARD);
    memset(s->acc[ch], 0, (size_t)N * sizeof(float));
  } else if (r >= FFT_WEIGHT && r < FFT_WEIGHT + s->K) {
    int j = r - FFT_WEIGHT, x = s->head - j;
    if (j >= s->prepared) return;
    if (x < 0) x += s->K;
    pffft_zconvolve_accumulate(s->fft, s->X[ch] + x * N, s->H[ch] + j * N, s->acc[ch], 1.0f / (float)N);
  } else if (r == FFT_WEIGHT + s->K) {
    float *y = c->tmp, *next = s->next[ch], *ovl = s->ovl[ch];
    pffft_transform(s->fft, s->acc[ch], y, c->work, PFFFT_BACKWARD);
    for (int i = 0; i < P; i++) next[i] = y[i] + ovl[i];
    memcpy(ovl, y + P, (size_t)P * sizeof(float));
  }
}

/* `in` and `out`: left then right, QUANTUM samples each. */
void conv_process(Conv *c, const float *in, float *out) {
  memset(out, 0, 2 * QUANTUM * sizeof(float));
  for (int i = 0; i < c->stages; i++) {
    Stage *s = &c->st[i];
    for (int ch = 0; ch < 2; ch++) memcpy(s->in[ch] + s->fill, in + ch * QUANTUM, QUANTUM * sizeof(float));
    s->fill += QUANTUM;
    if (s->fill == s->P) {
      for (int ch = 0; ch < 2; ch++) memcpy(s->pend[ch], s->in[ch], (size_t)s->P * sizeof(float));
      s->head = (s->head + 1) % s->K;
      s->fill = 0; s->slot = 0; s->unit = 0;
    }
    if (s->slot >= 0) {
      int end = (int)(((long long)(s->slot + 1) * s->W) / s->q);
      while (s->unit < end) run_unit(c, s, s->unit++);
      if (++s->slot == s->q) {
        for (int ch = 0; ch < 2; ch++) { float *t = s->ready[ch]; s->ready[ch] = s->next[ch]; s->next[ch] = t; }
        s->rpos = 0; s->slot = -1;
      }
    }
    if (s->rpos < s->P) {
      for (int ch = 0; ch < 2; ch++) {
        const float *r = s->ready[ch] + s->rpos;
        float *o = out + ch * QUANTUM;
        for (int n = 0; n < QUANTUM; n++) o[n] += r[n];
      }
      s->rpos += QUANTUM;
    }
  }
  prepare_step(c);
}

void conv_destroy(Conv *c) {
  if (!c) return;
  for (int i = 0; i < c->stages; i++) {
    Stage *s = &c->st[i];
    for (int ch = 0; ch < 2; ch++) {
      pffft_aligned_free(s->H[ch]); pffft_aligned_free(s->X[ch]); pffft_aligned_free(s->in[ch]);
      pffft_aligned_free(s->pend[ch]); pffft_aligned_free(s->acc[ch]); pffft_aligned_free(s->ovl[ch]);
      pffft_aligned_free(s->ready[ch]); pffft_aligned_free(s->next[ch]);
    }
  }
  pffft_aligned_free(c->h[0]); pffft_aligned_free(c->h[1]);
  pffft_aligned_free(c->work); pffft_aligned_free(c->tmp);
  free(c);
}

int conv_simd_size(void) { return pffft_simd_size(); }
