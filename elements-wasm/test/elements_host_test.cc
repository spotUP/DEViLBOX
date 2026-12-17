/* SPDX-License-Identifier: MIT */
/* Native host test for every elements mode: level and pitch.
 * Build + run (from elements-wasm/):
 *   c++ -O2 -DTEST -include cstdio -Isrc -Iupstream test/elements_host_test.cc upstream/elements/dsp/*.cc \
 *       upstream/elements/resources.cc upstream/stmlib/dsp/*.cc upstream/stmlib/utils/*.cc -o <scratch>/t
 * A4 (MIDI 69) at velocity 100, held 0.40 s at 48 kHz, defaults otherwise (String: GEOMETRY 0.25). Prints peak and RMS (dBFS)
 * over the 0.40 s for volumeNormalization (compare with braids_host_test), and the strongest spectral
 * peak between 400 and 480 Hz (16384-point Hann FFT) relative to the strongest peak overall. */
#include <math.h>
#include <stdio.h>
#include "../src/elements_synth.cc"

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

int main()
{
    const float sr = 48000.0f;
    static float x[48000], l[128], r[128];
    static double re[N], im[N];
    int total = (int)(0.40f * sr);
    for (int mode = 0; mode < elements_get_num_engines(); ++mode) {
        void *h = elements_create(sr);
        elements_set_param(h, P_MODEL, (float)mode);
        // String model: GEOMETRY is the dispersion control (string.h set_dispersion), harmonic only in
        // its 0.24..0.26 dead zone. At the 0.4 default the partials are stretched and A4 reads 481.6 Hz.
        if (mode == 1) elements_set_param(h, P_GEOMETRY, 0.25f);
        elements_note_on(h, 69, 100);
        int got = 0;
        while (got < total) {
            elements_process(h, l, r, 128);
            for (int i = 0; i < 128 && got < total; i++, got++) x[got] = 0.5f * (l[i] + r[i]);
        }
        elements_destroy(h);
        double pk = 0, sq = 0;
        for (int i = 0; i < total; i++) { pk = fmax(pk, fabs(x[i])); sq += (double)x[i] * x[i]; }
        for (int i = 0; i < N; i++) { re[i] = (i < total ? x[i] : 0) * (0.5 - 0.5 * cos(2 * M_PI * i / (N - 1))); im[i] = 0; }
        fft(re, im, N);
        double gmax = 1e-30, bmax = 1e-30; int best = 0;
        int lo = (int)(400.0 * N / sr), hi = (int)(480.0 * N / sr);
        for (int i = 1; i < N / 2; i++) {
            double m = sqrt(re[i] * re[i] + im[i] * im[i]);
            gmax = fmax(gmax, m);
            if (i >= lo && i <= hi && m > bmax) { bmax = m; best = i; }
        }
        printf("mode %d peak %6.1f dBFS rms %6.1f dBFS a4-band %.1f Hz at %5.1f dB\n", mode,
               20 * log10(pk + 1e-12), 10 * log10(sq / total + 1e-24), best * sr / N, 20 * log10(bmax / gmax));
    }
    return 0;
}
