/* SPDX-License-Identifier: MIT */
/* Native host test for every Braids model: pitch by FFT and output level.
 * Build + run (from braids-wasm/):
 *   c++ -O2 -x c++ -Isrc -Iupstream test/braids_host_test.cc src/braids_macro.cc upstream/braids/*.cc \
 *       upstream/stmlib/utils/random.cc -o <scratch>/bt && <scratch>/bt
 * A4 (MIDI 69), defaults (timbre 0.5, color 0.5, damping 0.3, sustain 1, volume 0.8), velocity 100.
 * Pitch: the strongest spectral peak between 400 and 480 Hz (16384-point Hann FFT, parabolic refinement) must be
 * within 1 % of 440 Hz and no more than 30 dB under the strongest peak of the whole spectrum. Autocorrelation is
 * not used: Bell (inharmonic partials) and Choir (sub-octave) fool it. Unpitched models print [INFO] only.
 * Buzz (model 14) is measured with color 0: its color detunes the second oscillator.
 * Level: peak and RMS (dBFS) over the first 0.40 s after note on, printed for volumeNormalization and the
 * MODEL_TRIM_DB table; then each model's worst peak over timbre x color in {0, 0.5, 1} at 48 kHz ([CLIP] above 0 dBFS). */
#include <math.h>
#include <stdio.h>
#include <string.h>
extern "C" {
#include "../src/braids_synth.c"
}

enum { N = 16384 };

static void fft(double *re, double *im, int n)
{
    for (int i = 1, j = 0; i < n; i++) {
        int bit = n >> 1;
        for (; j & bit; bit >>= 1) j ^= bit;
        j ^= bit;
        if (i < j) { double t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    for (int len = 2; len <= n; len <<= 1) {
        double a = -2 * M_PI / len;
        for (int i = 0; i < n; i += len)
            for (int k = 0; k < len / 2; k++) {
                double c = cos(a * k), s = sin(a * k);
                double xr = re[i + k + len / 2] * c - im[i + k + len / 2] * s;
                double xi = re[i + k + len / 2] * s + im[i + k + len / 2] * c;
                re[i + k + len / 2] = re[i + k] - xr; im[i + k + len / 2] = im[i + k] - xi;
                re[i + k] += xr; im[i + k] += xi;
            }
    }
}

struct result { float f, rel_db, peak_db, rms_db; };

static result measure(int model, float sr, float color, float timbre = 0.5f)
{
    static float x[N + 48000], l[128], r[128];
    static double re[N], im[N], mag[N / 2];
    result res;
    void *h = braids_create(sr);
    int skip = (int)(0.05f * sr), total = skip + (int)(0.35f * sr), got = 0;
    if (total < skip + N) total = skip + N;
    braids_set_param(h, BP_MODEL, (float)model);
    braids_set_param(h, BP_SUSTAIN, 1.0f);
    braids_set_param(h, BP_COLOR, color);
    braids_set_param(h, BP_TIMBRE, timbre);
    braids_set_param(h, BP_DAMP, 0.3f);
    braids_note_on(h, 69, 100);
    while (got < total) {
        braids_process(h, l, r, 128);
        for (int i = 0; i < 128 && got < total; i++, got++)
            x[got] = l[i];
    }
    braids_destroy(h);
    double pk = 0, sq = 0;
    int nl = total;
    for (int i = 0; i < nl; i++) { pk = fmax(pk, fabs(x[i])); sq += (double)x[i] * x[i]; }
    res.peak_db = (float)(20 * log10(pk + 1e-12));
    res.rms_db = (float)(10 * log10(sq / nl + 1e-24));
    for (int i = 0; i < N; i++) {
        re[i] = x[skip + i] * (0.5 - 0.5 * cos(2 * M_PI * i / (N - 1)));
        im[i] = 0;
    }
    fft(re, im, N);
    double gmax = 1e-30;
    for (int i = 1; i < N / 2; i++) { mag[i] = sqrt(re[i] * re[i] + im[i] * im[i]); gmax = fmax(gmax, mag[i]); }
    int lo = (int)(400.0 * N / sr), hi = (int)(480.0 * N / sr), best = lo;
    for (int i = lo; i <= hi; i++) if (mag[i] > mag[best]) best = i;
    double a = log(mag[best - 1] + 1e-30), b = log(mag[best] + 1e-30), d = log(mag[best + 1] + 1e-30);
    double den = a - 2 * b + d, off = den != 0 ? 0.5 * (a - d) / den : 0;
    res.f = (float)((best + off) * sr / N);
    res.rel_db = (float)(20 * log10(mag[best] / gmax + 1e-30));
    return res;
}

/* not gated: drum, whisper, kick, cymbal, snare, the noise family, question mark (no pitch);
 * Digital Filter High Pass (30: the filter takes the fundamental out by design) */
static int unpitched(int m)
{
    static const int u[] = {5, 9, 30, 36, 37, 38, 43, 44, 45, 46, 47, 49};
    for (unsigned i = 0; i < sizeof(u) / sizeof(u[0]); i++) if (u[i] == m) return 1;
    return 0;
}

int main(void)
{
    static const float SR[2] = {44100.0f, 48000.0f};
    int fail = 0;
    printf("models %d\n", braids_get_num_models());
    for (int s = 0; s < 2; s++)
        for (int m = 0; m < braids_get_num_models(); m++) {
            result q = measure(m, SR[s], m == 14 ? 0.0f : 0.5f);
            int ok = q.f > 440.0f * 0.99f && q.f < 440.0f * 1.01f && q.rel_db > -30.0f;
            int gate = !unpitched(m);
            printf("%s %5.0f model %2d  %7.2f Hz %6.1f dB-rel  peak %6.1f dBFS  rms %6.1f dBFS\n",
                   gate ? (ok ? "[OK]  " : "[FAIL]") : "[INFO]", SR[s], m, q.f, q.rel_db, q.peak_db, q.rms_db);
            if (gate && !ok) fail = 1;
        }
    for (int m = 0; m < braids_get_num_models(); m++) {
        float worst = -200.0f;
        for (int t = 0; t < 3; t++)
            for (int c = 0; c < 3; c++)
                worst = fmaxf(worst, measure(m, 48000.0f, c * 0.5f, t * 0.5f).peak_db);
        printf("%s model %2d worst peak %6.1f dBFS\n", worst > 0.0f ? "[CLIP]" : "[PEAK]", m, worst);
    }
    return fail;
}
