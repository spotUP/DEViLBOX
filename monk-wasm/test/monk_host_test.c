/* SPDX-License-Identifier: MIT */
/* Host level + spectrum test for the Monk wrapper: every singer preset plays a held note through monk_shim.c at
 * 48 kHz. Checks: sound (RMS > -60 dBFS), no clipping (peak < 1.0), no NaN, silence after release, and that energy
 * above 20 kHz stays small next to the total (no aliasing hash). Prints peak / RMS per preset for the
 * volumeNormalization trim.
 * Build: cc -O2 -Iupstream/dsp test/monk_host_test.c src/monk_shim.c upstream/dsp/synth.c upstream/dsp/voice.c
 *        upstream/dsp/delay.c -lm -o build-host/monk_host_test */
#include <math.h>
#include <stdio.h>
#include <string.h>

int monk_create(float sr);
void monk_destroy(void);
void monk_set_param(int i, int v);
void monk_note_on(int note, int vel);
void monk_note_off(int note);
void monk_all_notes_off(void);
void monk_process(float *l, float *r, int n);

#define SR 48000
#define N_PARAM 16
static const char *NAMES[12] = { "Jerry", "Guppo", "Philip", "Suze", "Gerald", "Bess", "EeOo", "Snider", "Fipsy",
                                 "Peppo", "Marley", "Razor" };
/* same data and order as src/engine/monk/monkPresets.ts */
static const float P[12][N_PARAM] = {
    { 0.5f, 0.5f, 0.5f, 0, 0.5f, 0.5f, 0, 0, 1, 0, 0, 0, 0, 0.8f, 0.5f, 1 },
    { 0.5f, 0.7f, 0.5f, 0, 0.5f, 0.05f, 0, 0.05f, 0.7f, 0.02f, 0, 0, 0, 0.95f, 0.75f, 1 },
    { 0.5f, 0.6f, 0.5f, 0.35f, 0.2f, 0.4f, 0.05f, 0.1f, 0.8f, 0.55f, 0.9f, 0.6f, 0.7f, 0.9f, 0.6f, 1 },
    { 0.5f, 0.92f, 0.5f, 0.15f, 0.85f, 0.25f, 0, 0, 1, 0.05f, 0, 0, 0, 0.8f, 0.5f, 1 },
    { 0.5f, 0.12f, 0.75f, 0.55f, 0.12f, 0.85f, 0.12f, 0.1f, 0.85f, 0.3f, 0, 0, 0, 0.8f, 0.5f, 1 },
    { 0.5f, 0.08f, 0.9f, 0, 0.5f, 0.3f, 0.08f, 0.1f, 0.9f, 0.6f, 0, 0, 0, 0.5f, 0.5f, 1 },
    { 0.5f, 0, 0.4f, 0, 0.5f, 0.5f, 0, 0, 1, 0, 0, 0, 0, 0.3f, 0.5f, 1 },
    { 0.5f, 0.75f, 0.5f, 0, 0.5f, 0.5f, 0, 0, 1, 0, 0, 0, 0, 0, 0.5f, 1 },
    { 0.445f, 0, 0.4f, 0.094f, 0.5f, 0.034f, 0.11f, 0, 1, 0.041f, 0.265f, 0.466f, 0.178f, 0.3f, 0.336f, 1 },
    { 0.5f, 0.25f, 0.8f, 0, 0.5f, 0.5f, 0, 0, 1, 0, 0, 0, 0, 0.6f, 0.5f, 1 },
    { 0.5f, 0.5f, 0.5f, 0, 0.5f, 0.5f, 0, 0, 1, 0, 0, 0, 0, 0.8f, 0.5f, 1 },
    { 0.5f, 1, 1, 0, 0.5f, 0.5f, 0, 0, 1, 0, 0, 0, 0, 0.9f, 0.5f, 1 },
};

#define HOLD (SR)          /* 1 s held */
#define TAIL (SR * 12)     /* release up to 5 s plus the delay's feedback tail */
#define FFT_N 8192
static float L[HOLD], R[HOLD], tl[256], tr[256];

/* energy above 20 kHz / total, by a plain DFT over a Hann window (FFT_N points, bins above 20 kHz only) */
static double hf_ratio(const float *x)
{
    double tot = 0, hf = 0;
    int k, n, k0 = (int)(20000.0 * FFT_N / SR);
    for (n = 0; n < FFT_N; n++) { double w = 0.5 - 0.5 * cos(2 * M_PI * n / FFT_N); tot += (x[n] * w) * (x[n] * w); }
    for (k = k0; k < FFT_N / 2; k++) {
        double re = 0, im = 0;
        for (n = 0; n < FFT_N; n++) {
            double w = (0.5 - 0.5 * cos(2 * M_PI * n / FFT_N)) * x[n];
            re += w * cos(2 * M_PI * k * n / FFT_N);
            im -= w * sin(2 * M_PI * k * n / FFT_N);
        }
        hf += 2 * (re * re + im * im) / FFT_N;
    }
    return tot > 0 ? hf / tot : 0;
}

int main(void)
{
    int p, i, j, fail = 0;
    for (p = 0; p < 12; p++) {
        double peak = 0, sum = 0, tailpeak = 0, hf;
        int nan = 0;
        if (monk_create(SR) != 0) { printf("[ERROR] create\n"); return 1; }
        for (i = 0; i < N_PARAM; i++)  /* the same conversion as monkPresets.ts */
            monk_set_param(i, i == 10 ? (int)(P[p][i] * 9.0f + 1.5f) : (int)lroundf(P[p][i] * 10000.0f));
        monk_note_on(57, 100);                                  /* A3, 220 Hz */
        for (i = 0; i < HOLD; i += 128) monk_process(L + i, R + i, 128);
        for (i = 0; i < HOLD; i++) {
            double a = fabs(L[i]) > fabs(R[i]) ? fabs(L[i]) : fabs(R[i]);
            if (L[i] != L[i] || R[i] != R[i]) nan = 1;
            if (a > peak) peak = a;
            if (i >= HOLD / 2) sum += 0.5 * (L[i] * L[i] + R[i] * R[i]);
        }
        hf = hf_ratio(L + HOLD - FFT_N);
        monk_note_off(57);
        for (i = 0; i < TAIL; i += 256) {
            monk_process(tl, tr, 256);
            if (i >= TAIL - SR) for (j = 0; j < 256; j++) if (fabs(tl[j]) > tailpeak) tailpeak = fabs(tl[j]);
        }
        monk_destroy();
        {
            double rms = sqrt(sum / (HOLD / 2));
            double rmsdb = 20 * log10(rms + 1e-12), pkdb = 20 * log10(peak + 1e-12);
            int ok = !nan && rmsdb > -60 && peak < 1.0 && tailpeak < 1e-3 && hf < 1e-3;
            printf("[%s] %-7s peak %6.1f dBFS  rms %6.1f dBFS  hf>20k %.2e  tail %.1e\n", ok ? "OK" : "ERROR",
                   NAMES[p], pkdb, rmsdb, hf, tailpeak);
            if (!ok) fail++;
        }
    }
    printf("%s: %d of 12 presets failed\n", fail ? "FAIL" : "PASS", fail);
    return fail ? 1 : 0;
}
