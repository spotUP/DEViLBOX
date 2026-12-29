/* tg_song_check.c - a kit file against the project it was made from. One side is tg_play.c with the file; the other is the same core
 * given the controls, the 16-bit sounds and the notes and clock that the app sends its own kit, at the rows of the player.
 * tg_song_check KIT PROJECT: every byte for Paula must be equal. Made by `up-rough-ting-amiga.py --song-check`.
 * PROJECT, whole numbers: controls, then block index id value of each; sounds, then number rate channels frames and the frames of each;
 * rows; events, then row kind a b c d of each in the order they are sent. Kinds: 0 clock (sixteenths, 1/100 BPM, beats of a bar, sure),
 * 1 note on (pad, velocity), 2 at a key (pad, key, velocity), 3 note off (pad), 4 at a key (pad, key). */
#include <stdio.h>
#include "tg_check.c"

int memcmp(const void *a, const void *b, size_t n); /* the string.h beside this file has only what the Amiga program needs */

typedef struct { int row, kind, a, b, c, d; } event;

static int next(FILE *f) {
  int v;
  if (fscanf(f, "%d", &v) != 1) { fprintf(stderr, "the project ends too early\n"); exit(2); }
  return v;
}

static void play(ur_kit *k, const event *e) {
  switch (e->kind) {
    case 0: ur_clock(k, (ur_beats)e->a * (UR_BEAT / 4), e->b, e->c, e->d); break;
    case 1: ur_song_on(k, e->a, e->b); break;
    case 2: ur_song_key_on(k, e->a, e->b, e->c); break;
    case 3: ur_note_off(k, e->a); break;
    default: ur_key_off(k, e->a, e->b);
  }
}

int main(int argc, char **argv) {
  static ur_u8 kit[1 << 20], from_kit[TG_CHANNELS * TG_BLOCK], *all;
  static ur_kit k;
  FILE *f = argc == 3 ? fopen(argv[1], "rb") : 0;
  int length, blocks, i, n, rows, events, row = 0, at = 0, tempo, loud = 0, different = 0, first = -1;
  ur_u32 wait = 0, carry = 0, done, c;
  event *list;
  if (!f) return 2;
  length = (int)fread(kit, 1, sizeof kit, f);
  fclose(f);
  if (!(f = fopen(argv[2], "r"))) return 2;

  if (!ur_wasm_start(44100) || !ur_init(&k, ah_ram, KIT, STACK_TOP - STACK_SIZE, TG_BLOCK, call68k, 0)) return 2;
  for (n = next(f); n; n--) { const int block = next(f), index = next(f), id = next(f); ur_set(&k, block, index, id, next(f)); }
  for (n = next(f); n; n--) {
    const int number = next(f), rate = next(f), channels = next(f), frames = next(f);
    short *pcm = malloc(sizeof *pcm * (size_t)(frames * channels));
    for (i = 0; i < frames * channels; i++) pcm[i] = (short)next(f);
    if (!ur_load_sample(&k, number, pcm, (ur_u32)frames, channels, rate)) { fprintf(stderr, "sound %d was refused\n", number); return 2; }
    free(pcm);
  }
  rows = next(f);
  events = next(f);
  list = malloc(sizeof *list * (size_t)(events + 1));
  for (i = 0; i < events; i++) { event *e = list + i; e->row = next(f); e->kind = next(f); e->a = next(f); e->b = next(f); e->c = next(f); e->d = next(f); }
  fclose(f);
  tempo = k.master[UR_MASTER_TEMPO];
  blocks = (int)((long long)rows * 6 * 12502 / tempo); /* a row of tg_play.c is 6 blocks at 125.02 BPM */
  all = calloc((size_t)blocks, sizeof from_kit);
  for (i = 0; i < blocks; i++) for (done = 0; done < TG_BLOCK; done += n) {
    const ur_u8 *from;
    ur_u32 line;
    if (!wait) { /* the length of a row as go_song has it */
      carry += 6u * TG_BLOCK * 12502u;
      wait = carry / ((ur_u32)tempo * 4) * 4;
      carry -= wait * (ur_u32)tempo;
      for (; at < events && list[at].row <= row; at++) play(&k, list + at);
      row++;
    }
    n = (int)(TG_BLOCK - done < wait ? TG_BLOCK - done : wait);
    k.block = n;
    line = ((ur_u32)n + 15) & ~15u;
    from = k.ram + ur_render(&k);
    n = k.made;
    wait -= (ur_u32)n;
    for (c = 0; c < TG_CHANNELS; c++) memcpy(all + (size_t)i * sizeof from_kit + c * TG_BLOCK + done, from + c * line, (size_t)n);
  }

  if (!tg_check_init(kit, length)) { fprintf(stderr, "the kit was refused\n"); return 2; }
  tg_check_key(0x58);
  for (i = 0; i < blocks; i++) {
    tg_check_block(from_kit);
    for (c = 0, n = 0; c < TG_BLOCK; c++) n |= from_kit[c] != from_kit[0];
    loud += n;
    if (memcmp(all + (size_t)i * sizeof from_kit, from_kit, sizeof from_kit)) { if (!different++) first = i; }
  }
  printf("blocks=%d heard=%d different=%d first=%d\n", blocks, loud, different, first);
  return different || loud * 8 < blocks;
}
