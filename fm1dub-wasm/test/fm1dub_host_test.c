/* Native host test for DUB-1: output level per voice, for volumeNormalization ('Fm1Dub' in volumeNormalization.ts).
 * Build + run (from fm1dub-wasm/):
 *   cc -O2 -std=gnu99 -ffp-contract=off -DEN_HOST -Isrc -Iupstream test/fm1dub_host_test.c -lm -o <scratch>/ft && <scratch>/ft
 * Engine defaults, 48 kHz, velocity 100, one note per voice (chord/ping at C4/C5, bass C2, kick and drums at their
 * own pitch). Peak and RMS (dBFS, stereo summed power per channel) over the first 0.40 s after note on, the window
 * braids_host_test.cc uses. */
#include <math.h>
#include <stdio.h>
#include "../src/fm1dub_shim.c"

int main(void)
{
    static const int note[VO_N] = { 60, 72, 72, 72, 72, 36, 36, 60, 60, 60, 60, 36 };
    enum { SR = 48000, NS = SR * 4 / 10 };
    static float l[NS], r[NS];
    int v, i;
    for (v = 0; v < VO_N; v++) {
        double sq = 0, pk = 0;
        fm1dub_create((float)SR);
        fm1dub_note_on(v, note[v], 100);
        fm1dub_process(l, r, NS);
        for (i = 0; i < NS; i++) {
            sq += (double)l[i] * l[i] + (double)r[i] * r[i];
            if (fabs(l[i]) > pk) pk = fabs(l[i]);
            if (fabs(r[i]) > pk) pk = fabs(r[i]);
        }
        printf("voice %2d  peak %6.1f dBFS  rms %6.1f dBFS\n", v, 20 * log10(pk + 1e-12), 10 * log10(sq / (2.0 * NS) + 1e-24));
        fm1dub_destroy();
    }
    return 0;
}
