/* tg_check.c - the browser's side of the check in tools/up-rough-ting-amiga.py: tg_play.c on the browser's own 68k host, in the
 * blocks of the Amiga. The page itself renders blocks of 32 samples and mixes the four channels to one signal. */
#include "../../up-rough-ting-wasm/src/up_rough_ting_play.c"
#include "tg_play.h"

static tg_play g_play;

int tg_check_init(const ur_u8 *file, int length) {
  return ur_wasm_start(44100) && tg_init(&g_play, ah_ram, KIT, STACK_TOP - STACK_SIZE, call68k, 0, file, (ur_u32)length);
}
void tg_check_key(int raw) { tg_key(&g_play, raw); }
void tg_check_block(ur_u8 *out) { tg_block(&g_play, out); }
int tg_check_sounding(void) { return tg_sounding(&g_play); }
