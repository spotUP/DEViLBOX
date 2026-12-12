/* Offline proof for the plugin core: module -> fc_instrument_blob -> fc_synth voice -> PCM.
 * Usage: fc-render-test <module.fc> <instrument 0-based> <midi note> <frames> <out prefix>
 * Writes <prefix>.blob (fed to FC.wasm by compare-wasm.mjs) and <prefix>.f32 (left channel, float32). */
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include "fc_synth.h"
// futurecomposer.c is built with fc_render=fc_song_render: both cores name their render fc_render.
#define fc_render fc_song_render
#include "futurecomposer.h"
#undef fc_render

int main(int argc, char** argv) {
  if (argc < 6) { fprintf(stderr, "usage: %s module inst note frames prefix\n", argv[0]); return 2; }
  FILE* f = fopen(argv[1], "rb");
  if (!f) { perror(argv[1]); return 1; }
  static uint8_t mod[1 << 20], blob[1 << 20];
  size_t modLen = fread(mod, 1, sizeof mod, f);
  fclose(f);
  int inst = atoi(argv[2]), note = atoi(argv[3]), frames = atoi(argv[4]);
  FcModule* m = fc_create(mod, modLen, 48000.0f);
  if (!m) { fprintf(stderr, "[ERROR] module rejected\n"); return 1; }
  size_t n = fc_instrument_blob(m, inst, blob, sizeof blob);
  printf("instruments=%d blob=%zu bytes\n", fc_get_instrument_count(m), n);
  fc_destroy(m);
  if (!n) return 1;

  void* ctx = fc_init(48000);
  int h = fc_create_player(ctx);
  if (fc_load_instrument(ctx, h, blob, (int)n) != 0) { fprintf(stderr, "[ERROR] blob rejected\n"); return 1; }
  fc_note_on(ctx, h, note, 100);
  float* L = malloc(sizeof(float) * frames);
  float* R = malloc(sizeof(float) * frames);
  for (int at = 0; at < frames; at += 128) fc_render(ctx, h, L + at, R + at, frames - at < 128 ? frames - at : 128);
  double peak = 0, sum = 0;
  int nonzero = 0;
  for (int i = 0; i < frames; i++) { double a = fabs(L[i]); if (a > peak) peak = a; sum += L[i] * L[i]; nonzero += L[i] != 0; }
  printf("frames=%d nonzero=%d peak=%.4f rms=%.4f\n", frames, nonzero, peak, sqrt(sum / frames));

  char path[1024];
  snprintf(path, sizeof path, "%s.blob", argv[5]);
  f = fopen(path, "wb"); fwrite(blob, 1, n, f); fclose(f);
  snprintf(path, sizeof path, "%s.f32", argv[5]);
  f = fopen(path, "wb"); fwrite(L, sizeof(float), frames, f); fclose(f);
  fc_dispose(ctx);
  return nonzero > 0 ? 0 : 3;
}
