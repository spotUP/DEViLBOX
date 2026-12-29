/* tg_kit_dump.c - what the player holds of a kit file, as JSON: for the test of the writer (core/ur_song_kit.c). No 68k core runs.
 *   cc -DHS_VOICES=0x834 -DHV_SIZE=352 -I../core -o tg_kit_dump tg_kit_dump.c tg_play.c ../core/ur_kit.c ../core/ur_fx.c ../core/ur_live.c ../core/ur_punch.c ../core/ur_voice.c */
#include <stdio.h>
#include <stdlib.h>
#include "tg_play.h"

static ur_u32 no_call(void *host, int entry, const ur_u32 a[5], const ur_u32 d[3]) { (void)host; (void)entry; (void)a; (void)d; return 0; }

int main(int argc, char **argv) {
  static tg_play t;
  static ur_u8 ram[32 << 20], file[16 << 20];
  FILE *f = argc > 1 ? fopen(argv[1], "rb") : 0;
  size_t n = f ? fread(file, 1, sizeof file, f) : 0;
  int i, b;
  if (!tg_init(&t, ram, 0x1000, sizeof ram, no_call, 0, file, (ur_u32)n)) { puts("refused"); return 1; }
  printf("{\"controls\":[");
  for (i = 0; i < (file[4] << 8 | file[5]); i++) {
    const ur_u8 *c = file + 8 + 8 * i;
    printf("%s[%d,%d,%d,%d]", i ? "," : "", c[0], c[1], c[2], ur_get(&t.kit, c[0], c[1], c[2]));
  }
  printf("],\"bars\":%d,\"lanes\":[", t.lanes ? t.bars : 0);
  for (i = 0; t.lanes && i < t.lane_count; i++) {
    const ur_u8 *l = t.lanes + i * (4 + 2 * t.bars);
    printf("%s[%d,%d,%d,%d", i ? "," : "", l[0], l[1], l[2], l[3]);
    for (b = 0; b < t.bars; b++) printf(",%d", l[4 + 2 * b] << 8 | l[5 + 2 * b]);
    printf("]");
  }
  printf("],\"sounds\":[");
  for (i = 1, b = 0; i < UR_SOUNDS; i++) if (t.kit.sound[i].frames) {
    ur_u32 s, sum = 0;
    for (s = 0; s < t.kit.sound[i].frames; s++) sum = sum * 31 + t.kit.ram[t.kit.sound[i].at + s];
    printf("%s[%d,%d,%u,%u]", b++ ? "," : "", i, (int)t.kit.sound[i].rate, (unsigned)t.kit.sound[i].frames, (unsigned)sum);
  }
  printf("]}\n");
  return 0;
}
