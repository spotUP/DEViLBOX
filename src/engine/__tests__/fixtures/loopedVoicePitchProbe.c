/* One looped 32-sample saw on voice 0 of a song replayer: prints its pitch error against Paula in cents.
   Built by loopedSongVoiceKeepsItsPitchAtAnyDeviceRate.test.ts with the replayer's source and names in -D flags. */
#include SRC
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#ifndef SETUP
#define SETUP
#endif
#ifndef F
#define F(name) name /* the voice's field name */
#endif
#ifndef MULTI_REST
#define MULTI_REST /* outputs of voices 5 to 8 */
#endif
#ifndef VOICE
#define VOICE
#endif
#ifndef FREQ_IS_HZ
#define FREQ_IS_HZ 0
#endif
static float a[960000 * 2], b[4][960000];
static double cents(const float* x, int stride, int n, int rate, double want) {
    int first = -1, last = 0, k = 0;
    float peak = 0;
    for (int i = 0; i < n; i++) if (x[i * stride] > peak) peak = x[i * stride];
    for (int i = 1; i < n; i++) if (x[i * stride] < x[(i - 1) * stride] - peak) {
        if (first < 0) first = i; else k++;
        last = i;
    }
    return k ? 1200.0 * log2((double)k * rate / (last - first) / want) : 9999.0;
}
static MOD* fresh(int rate, int period) {
    static int8_t wave[64];
    MOD* m = calloc(1, sizeof(MOD));
    for (int i = 0; i < 32; i++) wave[i] = (int8_t)(i * 8 - 128);
    m->sample_rate = (float)rate;
    m->ticks_per_frame = 1e30f; /* no song ticks: the voice alone */
    SETUP
    __typeof__(m->CH[0])* c = &m->CH[0];
    c->active = true; c->F(period) = FREQ_IS_HZ ? 3546895 / period : period; c->F(volume) = 64;
    c->F(sample_data) = wave; c->F(sample_length) = 32; c->F(loop_start) = 0; c->F(loop_length) = 32;
    VOICE
    return m;
}
int main(void) {
    const int rates[] = {44100, 48000, 96000}, periods[] = {428, 214, 113};
    for (int r = 0; r < 3; r++) for (int p = 0; p < 3; p++) {
        int rate = rates[r], n = rate * 10;
        double want = (FREQ_IS_HZ ? (double)(3546895 / periods[p]) : 3546895.0 / periods[p]) / 32;
        RENDER(fresh(rate, periods[p]), a, n);
        MULTI(fresh(rate, periods[p]), b[0], b[1], b[2], b[3] MULTI_REST, n);
        printf("%d %d %.2f %.2f\n", rate, periods[p], cents(a, 2, n, rate, want), cents(b[0], 1, n, rate, want));
    }
}
