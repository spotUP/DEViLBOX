/* SPDX-License-Identifier: MIT */
/* Native host test: A4 (MIDI 69) must sound at 440 Hz. Pass: pluck and vosim within 1 % at 44.1 and 48 kHz.
 * Build + run: cc -std=c99 -O2 -I../src braids_host_test.c -lm -o /tmp/bt && /tmp/bt
 * Pitch: the autocorrelation peak of 8192 samples taken 0.1 s after the note, refined by a parabola. */
#include <stdio.h>
#include "../src/braids_synth.c"

static const char *NAMES[BRAIDS_NMODELS] = {"pluck", "bow", "reed", "flute", "bell", "drum",
                                            "vosim", "vowel", "choir", "whisper"};

static float measure(int model, float sr)
{
    enum { W = 8192, LAG_MAX = 400 };
    static float x[W + LAG_MAX], l[256], r[256];
    void *h = braids_create(sr);
    int i, got = 0, skip = (int)(0.1f * sr), lag, best = 0;
    double bc = -1e30, c[LAG_MAX + 2];
    braids_set_param(h, BP_MODEL, (float)model);
    braids_set_param(h, BP_SUSTAIN, 1.0f);
    braids_set_param(h, BP_DAMP, 0.3f);
    braids_note_on(h, 69, 100);
    while (got < skip + W + LAG_MAX) {
        braids_process(h, l, r, 128);
        for (i = 0; i < 128; i++, got++)
            if (got >= skip && got - skip < W + LAG_MAX) x[got - skip] = l[i];
    }
    braids_destroy(h);
    for (lag = 0; lag <= LAG_MAX + 1 && lag < LAG_MAX + 2; lag++) {
        double a = 0;
        for (i = 0; i < W; i++) a += (double)x[i] * x[i + (lag < LAG_MAX ? lag : LAG_MAX - 1)];
        c[lag] = a;
    }
    /* first peak past the first zero crossing of the autocorrelation */
    for (lag = 1; lag < LAG_MAX && c[lag] > 0; lag++) {}
    for (; lag < LAG_MAX - 1; lag++)
        if (c[lag] > bc) { bc = c[lag]; best = lag; }
    if (best <= 1 || best >= LAG_MAX - 2) return 0.0f;
    {   /* the fundamental: the earliest lag whose peak reaches 90 % of the best */
        int l2;
        for (l2 = 2; l2 < best; l2++)
            if (c[l2] > 0.9 * bc && c[l2] >= c[l2 - 1] && c[l2] >= c[l2 + 1]) { best = l2; break; }
    }
    {
        double a = c[best - 1], b = c[best], d = c[best + 1], den = a - 2 * b + d;
        double off = den != 0 ? 0.5 * (a - d) / den : 0;
        return (float)(sr / (best + off));
    }
}

int main(void)
{
    static const float SR[2] = {44100.0f, 48000.0f};
    int s, m, fail = 0;
    for (s = 0; s < 2; s++)
        for (m = 0; m < BRAIDS_NMODELS; m++) {
            float f = measure(m, SR[s]);
            int gate = m == 0 || m == 6;
            int ok = f > 440.0f * 0.99f && f < 440.0f * 1.01f;
            printf("%s %5.0f Hz %-8s %7.2f Hz%s\n", gate ? (ok ? "[OK]   " : "[FAIL] ") : "[INFO] ",
                   SR[s], NAMES[m], f, gate ? "" : " (not gated)");
            if (gate && !ok) fail = 1;
        }
    return fail;
}
