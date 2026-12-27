/* up_rough_ting_play.c - plays the kit of up-rough-ting/core in the browser: the 68k core on Musashi, one block at a time,
 * and Paula's two 14-bit channel pairs as one stereo signal. Paula holds each sample until the next one; render averages
 * that staircase over each output sample. */
#include <string.h>

#include "amiga_host.h"
#include "m68kcpu.h"
#include "hy_core_bin.h"
#include "ur_kit.h"

#define RETURN_ADDR 0x400u
#define CORE 0x1000u
#define KIT 0x40000u
#define STACK_TOP (AH_RAM_SIZE - 16)
#define STACK_SIZE 0x1000u
#define PERIOD 124
#define BLOCK 32          /* 1.1 ms: a note waits at most that long, and the core moves its envelopes this often */
#define SLICE_CYCLES 4000
#define MAX_SLICES 100000 /* far more than the dearest block: the core does not come back */

static ur_kit g_kit;
static float g_now[BLOCK][2];
static double g_phase, g_step; /* where in the block, and the way of one output sample */
static int g_made, g_runs;     /* samples in the block */

static ur_u32 call68k(void *host, int entry, const ur_u32 a[5], const ur_u32 d[3]) {
  int i;
  (void)host;
  if (!g_runs) return 0;
  for (i = 0; i < 5; i++) m68k_set_reg((m68k_register_t)(M68K_REG_A0 + i), a[i]);
  for (i = 0; i < 3; i++) m68k_set_reg((m68k_register_t)(M68K_REG_D0 + i), d[i]);
  ah_wr32(STACK_TOP - 4, RETURN_ADDR);
  m68k_set_reg(M68K_REG_SP, STACK_TOP - 4);
  m68ki_cpu.stopped = 0;
  m68k_set_reg(M68K_REG_PC, CORE + (uint32_t)entry);
  for (i = 0; i < MAX_SLICES; i++) {
    m68k_execute(SLICE_CYCLES);
    if (m68ki_cpu.stopped) return m68k_get_reg(NULL, M68K_REG_D0);
  }
  g_runs = 0; /* the core hangs: silence, not a frozen audio thread */
  return 0;
}

int ur_wasm_start(int rate) {
  if (rate < 8000) return 0;
  ah_reset(rate);
  memcpy(ah_ram + CORE, g_hy_core, sizeof g_hy_core);
  ah_wr16(RETURN_ADDR, 0x4E72); /* stop #$2700 */
  ah_wr16(RETURN_ADDR + 2, 0x2700);
  g_runs = 1;
  g_step = AH_PAULA_HZ / PERIOD / rate;
  g_phase = g_made = 0;
  return ur_init(&g_kit, ah_ram, KIT, STACK_TOP - STACK_SIZE, BLOCK, call68k, 0) && g_runs;
}

static void take_block(void) {
  int i;
  const ur_u32 out = ur_render(&g_kit);
  g_made = g_kit.made;
  if (!g_runs) { memset(g_now, 0, sizeof g_now); return; }
  for (i = 0; i < g_made; i++) {
    const int8_t *s = (const int8_t *)ah_ram + out + i;
    g_now[i][0] = (float)(s[0] * 64 + s[3 * BLOCK]) / 8192.0f; /* full scale = 1 */
    g_now[i][1] = (float)(s[BLOCK] * 64 + s[2 * BLOCK]) / 8192.0f;
  }
}

void ur_wasm_render(float *left, float *right, int frames) {
  int i;
  for (i = 0; i < frames; i++) {
    double l = 0, r = 0, need = g_step;
    while (need > 1e-9) {
      double part;
      if (g_phase >= g_made) { g_phase -= g_made; take_block(); }
      const int at = (int)g_phase;
      part = at + 1 - g_phase;
      if (part > need) part = need;
      l += g_now[at][0] * part;
      r += g_now[at][1] * part;
      g_phase += part;
      need -= part;
    }
    left[i] = (float)(l / g_step);
    right[i] = (float)(r / g_step);
  }
}

void ur_wasm_set(int block, int index, int id, int value) { ur_set(&g_kit, block, index, id, value); }
int ur_wasm_load(int sound, const short *pcm, int frames, int channels, int rate) {
  return frames > 0 && ur_load_sample(&g_kit, sound, pcm, (ur_u32)frames, channels, rate);
}
void ur_wasm_clear(void) { ur_clear_samples(&g_kit); }
void ur_wasm_note_on(int pad, int velocity) { ur_note_on(&g_kit, pad, velocity); }
void ur_wasm_note_off(int pad) { ur_note_off(&g_kit, pad); }
void ur_wasm_song_on(int pad, int velocity) { ur_song_on(&g_kit, pad, velocity); }
void ur_wasm_song_key_on(int pad, int note, int velocity) { ur_song_key_on(&g_kit, pad, note, velocity); }
int ur_wasm_sounding(int first) { return ur_sounding(&g_kit, first); }
void ur_wasm_key_on(int pad, int note, int velocity) { ur_key_on(&g_kit, pad, note, velocity); }
void ur_wasm_key_off(int pad, int note) { ur_key_off(&g_kit, pad, note); }
/* The song is `beat` beats into its bar, `late` seconds ago. The kit is ahead of the output by what is left of the block. */
void ur_wasm_clock(double beat, double bpm, int beats, int sure, double late) {
  if (beats < 1 || beats > 16 || !(bpm >= 1 && bpm <= 1000) || !(beat >= 0 && beat < beats) || !(late >= 0 && late < 10)) return;
  beat += (late + (g_made - g_phase) * PERIOD / AH_PAULA_HZ) * bpm / 60;
  ur_clock(&g_kit, (ur_beats)(beat * (double)UR_BEAT), (int)(bpm * 100 + 0.5), beats, sure);
}
void ur_wasm_song_stop(void) { ur_song_stop(&g_kit); }
int ur_wasm_waiting(int first) { return ur_waiting(&g_kit, first); }
void ur_wasm_all_off(void) { ur_all_off(&g_kit); }

void ur_wasm_punch(int punch, int pressure) { ur_punch(&g_kit, punch, pressure); }
void ur_wasm_live(int state) { ur_live(&g_kit, state); }
void ur_wasm_live_window(int size, int start) { ur_live_window(&g_kit, size, start); }
int ur_wasm_live_state(void) { return g_kit.live.wait ? 3 : g_kit.live.state; } /* 3: waits for a full bar */
void ur_wasm_pressure(int pad, int value) { ur_pressure(&g_kit, pad, value); }
void ur_wasm_modulation(int group, int value) { ur_modulation(&g_kit, group, value); }
void ur_wasm_bend(int value) { ur_bend(&g_kit, value); }
void ur_wasm_sustain(int on) { ur_sustain(&g_kit, on); }
