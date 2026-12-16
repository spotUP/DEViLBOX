/* Native host test for AMB-1: every piece plays, never clips, and the 44.1 -> 48 kHz resampler leaves little energy
 * above the engine's Nyquist. Levels feed 'Fm1Amb' in volumeNormalization.ts.
 * Build + run (from fm1amb-wasm/):
 *   cc -O2 -std=gnu99 -ffp-contract=off -DEN_HOST -Isrc -Iupstream -I../fm1-common test/fm1amb_host_test.c -lm -o <scratch>/at && <scratch>/at
 * Per piece: its parameters, note-on C4 at velocity 100, 20 s at 48 kHz. Peak and RMS (dBFS) over seconds 2..20.
 * Aliasing: power of 22.05..24 kHz against the whole band, by DFT over a 4096-sample window at 10 s. Exits 1 on
 * silence (RMS under -70 dBFS), clipping (peak at or over 0 dBFS) or aliasing above -50 dB. */
#include <math.h>
#include <stdio.h>
#include "../src/fm1amb_shim.c"

enum { SR = 48000, NS = SR * 20, WIN = 4096 };
static float l[NS], r[NS];

static double band_power(const float *x, double f0, double f1)
{
    double p = 0;
    int k, n;
    for (k = (int)(f0 * WIN / SR); k <= (int)(f1 * WIN / SR) && k <= WIN / 2; k++) {
        double re = 0, im = 0;
        for (n = 0; n < WIN; n++) {
            double w = 0.5 - 0.5 * cos(2 * M_PI * n / (WIN - 1)), a = 2 * M_PI * k * n / WIN;
            re += w * x[n] * cos(a);
            im -= w * x[n] * sin(a);
        }
        p += re * re + im * im;
    }
    return p;
}

int main(void)
{
    int p, i, fail = 0;
    for (p = 0; p < fm1amb_num_pieces(); p++) {
        double sq = 0, pk = 0, alias;
        fm1amb_create((float)SR);
        for (i = 0; i < P_NPARAMS; i++) fm1amb_set_param(i, fm1amb_piece_param(p, i));
        fm1amb_note_on(60, 100);
        fm1amb_process(l, r, NS);
        for (i = 2 * SR; i < NS; i++) {
            sq += (double)l[i] * l[i] + (double)r[i] * r[i];
            if (fabs(l[i]) > pk) pk = fabs(l[i]);
            if (fabs(r[i]) > pk) pk = fabs(r[i]);
        }
        sq /= 2.0 * (NS - 2 * SR);
        alias = 10 * log10(band_power(l + 10 * SR, 22050, 24000) / (band_power(l + 10 * SR, 0, 24000) + 1e-30) + 1e-30);
        printf("%-12s peak %6.1f dBFS  rms %6.1f dBFS  alias %6.1f dB\n", fm1amb_piece_name(p), 20 * log10(pk + 1e-12),
               10 * log10(sq + 1e-24), alias);
        if (10 * log10(sq + 1e-24) < -70 || pk >= 1.0 || alias > -50) fail = 1;
        fm1amb_destroy();
    }
    printf(fail ? "FAIL\n" : "PASS\n");
    return fail;
}
