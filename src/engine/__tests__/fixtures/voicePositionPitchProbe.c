/* One 32-byte saw on one voice of Music Assembler (-DMA) or SidMON 2, at every note of the player's own period table:
   prints "rate looped period cents", the pitch error against Paula. Built by
   lowNotesKeepTheirPitchAtAnyDeviceRate.test.ts with the player's source in SRC. */
#include SRC
#include <math.h>
#include <stdio.h>
#define LONG_BYTES 131040 /* a multiple of 32, within 65535 words */
static int8_t wave[LONG_BYTES];
static float out[192000 * 4 * 2];

static double cents(int channel, int n, int rate, double want) {
    int first = -1, last = 0, k = 0;
    float peak = 0;
    for (int i = 0; i < n; i++) if (out[i * 2 + channel] > peak) peak = out[i * 2 + channel];
    for (int i = 1; i < n; i++) if (out[i * 2 + channel] < out[(i - 1) * 2 + channel] - peak) {
        if (first < 0) first = i; else k++;
        last = i;
    }
    return k ? 1200.0 * log2((double)k * rate / (last - first) / want) : 9999.0;
}

int main(void) {
    const int rates[] = {44100, 48000, 96000, 192000};
    for (int i = 0; i < LONG_BYTES; i++) wave[i] = (int8_t)((i % 32) * 8 - 128);
    for (int r = 0; r < 4; r++) for (int looped = 0; looped < 2; looped++) {
        int rate = rates[r];
#ifdef MA
        for (int note = 0; note < 48; note++) {
            uint16_t period = s_periods[note] < 127 ? 127 : s_periods[note];
            Sample sample = {0};
            Instrument instrument = {0};
            MaPlayer player = {0};
            MaModule module = {0};
            sample.sample_data = wave;
            sample.length = looped ? 16 : LONG_BYTES / 2; /* words */
            sample.loop_length = 16;
            module.samples = &sample; module.sample_count = 1;
            module.instruments = &instrument; module.instrument_count = 1;
            module.player = &player; player.module = &module; player.config.sample_rate = rate;
#else
        for (int note = 1; note < (int)PERIODS_COUNT; note++) {
            uint16_t period = s_periods[note];
            static Sd2Module mod;
            memset(&mod, 0, sizeof(mod));
#endif
            double hz = 3546895.0 / period;
            double seconds = LONG_BYTES / hz * 0.95; /* one-shot: stay inside the sample */
            int n = (int)((seconds < 4 ? seconds : 4) * rate);
            memset(out, 0, sizeof(out));
#ifdef MA
            ma_note_on(&module, 0, note, 64);
            ma_render_preview(&module, out, n);
#else
            mod.channel_mask = 1;
            VoiceRender* v = &mod.voice_render[0];
            voice_render_play_sample(v, wave, 0, looped ? 32 : LONG_BYTES);
            if (looped) voice_render_set_loop(v, wave, 0, 32);
            v->volume = 256;
            update_period(v, period, (float)rate);
            mix_voices(&mod, out, n);
#endif
            printf("%d %d %d %.3f\n", rate, looped, period, cents(0, n, rate, hz / 32));
        }
    }
}
