/* up_rough_ting_voice.c - the voice section of up-rough-ting/core/ur_voice.c for the page: a chain of effects behind the
 * microphone, and four sample slots. The page writes the whole state into a table of numbers and calls apply. */
#include <stdlib.h>
#include <string.h>

#include "up_rough_ting_feed.h"
#include "ur_voice.h"

#define ROW_NUMBERS (2 + UR_VALUES) /* effect, bus, the values */
enum { T_TARGETS = UR_VOICE_ROWS * ROW_NUMBERS, T_LFO = T_TARGETS + 12, T_TRIGGER = T_LFO + 3, T_HANDLE, T_SHAKE, T_SIZE };
#define CHUNK 128

static ur_voice g_voice;
static void *g_memory;
static short *g_pcm[UR_SLOTS];
static int g_table[T_SIZE];

int ur_wasm_voice_start(int rate) {
  const int bytes = UR_VOICE_MEMORY(rate, UR_VOICE_ROWS);
  free(g_memory);
  if (!(g_memory = malloc((size_t)bytes))) return 0;
  ur_voice_init(&g_voice, g_memory, bytes, rate);
  return 1;
}

/* T_SIZE numbers: UR_VOICE_ROWS times effect, bus and 8 values; handle, shake and LFO as row, parameter, depth, to-the-LFO;
 * shape, speed, phase; the row of the sample (UR_NONE = the first); handle and shake position. */
int *ur_wasm_voice_table(void) { return g_table; }

/* Takes the table. A new list of effects or buses makes a new chain, anything else only moves values, so a held
 * echo lives on while a knob turns. 0 = memory was too small for a row, which lets the sound pass. */
int ur_wasm_voice_apply(int rows) {
  int effects[UR_VOICE_ROWS], buses[UR_VOICE_ROWS], i, k, same, whole = 1, trigger = g_table[T_TRIGGER];
  if (!g_memory) return 0;
  rows = rows < 0 ? 0 : rows > UR_VOICE_ROWS ? UR_VOICE_ROWS : rows;
  same = rows == g_voice.rows;
  for (i = 0; i < rows; i++) {
    const int *t = g_table + i * ROW_NUMBERS;
    effects[i] = t[0] > 0 && t[0] < UR_VOICE_EFFECTS ? t[0] : UR_E_UNKNOWN;
    buses[i] = t[1] == 1 || t[1] == 2 ? t[1] : 0;
    same &= g_voice.row[i].effect == effects[i] && g_voice.row[i].bus == buses[i];
  }
  if (!same) whole = ur_voice_chain(&g_voice, rows, effects, buses);
  for (i = 0; i < rows; i++) for (k = 0; k < UR_VALUES; k++) ur_voice_set(&g_voice, i, k, g_table[i * ROW_NUMBERS + 2 + k]);
  for (i = 0; i < 3; i++) {
    const int *t = g_table + T_TARGETS + i * 4;
    ur_voice_target(&g_voice, i, t[0], t[1], t[2], t[3]);
  }
  ur_voice_lfo(&g_voice, g_table[T_LFO], g_table[T_LFO + 1], g_table[T_LFO + 2]);
  if (trigger < 0 || trigger >= rows || effects[trigger] != UR_E_SAMPLE) {
    trigger = UR_NONE;
    for (i = rows - 1; i >= 0; i--) if (effects[i] == UR_E_SAMPLE) trigger = i;
  }
  g_voice.trigger = trigger;
  ur_voice_handle(&g_voice, g_table[T_HANDLE]);
  ur_voice_shake(&g_voice, g_table[T_SHAKE]);
  return whole;
}

/* A sound into a slot; the frames are copied. pcm 0 with frames > 0 keeps the sound and takes the new settings; frames 0 empties it. */
int ur_wasm_voice_sample(int slot, const short *pcm, int frames, int channels, int rate, int mode, int loop, int duck) {
  short *mine = 0;
  if (slot < 0 || slot >= UR_SLOTS || !g_memory) return 0;
  if (frames > 0 && !pcm) {
    const ur_voice_slot *s = g_voice.slot + slot;
    if (!s->pcm) return 0;
    ur_voice_sample(&g_voice, slot, s->pcm, s->frames, s->channels, s->rate, mode, loop, duck);
    return 1;
  }
  if (frames > 0) {
    const size_t bytes = (size_t)frames * (size_t)(channels == 2 ? 2 : 1) * sizeof(short);
    if (!(mine = malloc(bytes))) return 0;
    memcpy(mine, pcm, bytes);
  }
  ur_voice_sample(&g_voice, slot, mine, frames, channels == 2 ? 2 : 1, rate, mode, loop, duck);
  free(g_pcm[slot]);
  g_pcm[slot] = mine;
  return 1;
}

void ur_wasm_voice_trigger(int slot, int on) { ur_voice_trigger(&g_voice, slot, on); }

/* The slot that plays, 1 to 4; 0 = none. */
int ur_wasm_voice_playing(void) { return g_voice.playing ? g_voice.slot_now + 1 : 0; }

/* Adds the voice section to out. in_left and in_right: the microphone, or 0. Without a chain the section is off and silent.
 * send, 0 to 1: how much of it goes to the main effect of the kit as well; the voice itself stays as loud. */
void ur_wasm_voice_render(const float *in_left, const float *in_right, float *out_left, float *out_right, int frames, float gain, float level, float send) {
  static short in[2][CHUNK], out[2][CHUNK];
  if (!g_memory || !g_voice.rows) { ur_feed(0, 0, frames, 0); return; }
  if (!in_right) in_right = in_left;
  while (frames > 0) {
    const int n = frames < CHUNK ? frames : CHUNK;
    int i, c;
    for (c = 0; c < 2; c++) {
      const float *from = c ? in_right : in_left;
      for (i = 0; from && i < n; i++) {
        const float x = from[i] * gain * 32767.0f;
        in[c][i] = (short)(x > 32767.0f ? 32767 : x < -32768.0f ? -32768 : (int)x);
      }
    }
    ur_voice_render(&g_voice, in_left ? in[0] : 0, in_right ? in[1] : 0, out[0], out[1], n);
    ur_feed(send > 0 ? out[0] : 0, out[1], n, level * send);
    for (i = 0; i < n; i++) {
      out_left[i] += (float)out[0][i] * level / 32768.0f;
      out_right[i] += (float)out[1][i] * level / 32768.0f;
    }
    if (in_left) { in_left += n; in_right += n; }
    out_left += n; out_right += n;
    frames -= n;
  }
}
