/* tg_over_check.c - tg_play.c on the Mac with a kit that makes no sound. The overload rule (tg_load): the kit notes which effects it is
 * told to run, the load is forced: voices + 200 for each running effect, of 1000 for a block. The song: the kit notes when a row comes,
 * how much it has made and what it is told to play.
 *   cc -Wall -Wextra -DHS_VOICES=0 -DHV_SIZE=2 -I../core -o <folder>/tg_over_check tg_over_check.c tg_play.c && <folder>/tg_over_check */
#include <stdio.h>
#include <string.h>
#include "tg_play.h"

enum { DELAY = 1, REVERB = 2, CHORUS = 8, WHOLE = 1000 };
static int running, switches, failed, rows, on, off;
static ur_u32 made, came; /* samples made; when the last row came */
static ur_u8 memory[4 * TG_BLOCK + 64];

void ur_set(ur_kit *k, int block, int index, int id, int value) {
  (void)index;
  if (block == UR_BLOCK_MASTER) k->master[id] = id == UR_MASTER_TEMPO && value < 4000 ? 4000 : value < 0 ? 0 : value;
  if (block == UR_BLOCK_MASTER && id == UR_MASTER_EFFECTS && value != running) { running = value; switches++; }
}
int ur_init(ur_kit *k, ur_u8 *ram, ur_u32 base, ur_u32 end, int block, ur_call *call, void *host) { (void)ram; (void)base; (void)end; (void)block; (void)call; (void)host; k->ram = memory; return 1; }
int ur_load_sample(ur_kit *k, int sound, const short *pcm, ur_u32 frames, int channels, int rate) { (void)k; (void)sound; (void)pcm; (void)frames; (void)channels; (void)rate; return 1; }
void ur_note_on(ur_kit *k, int pad, int velocity) { (void)k; (void)pad; (void)velocity; }
void ur_note_off(ur_kit *k, int pad) { (void)k; (void)pad; }
void ur_song_on(ur_kit *k, int pad, int velocity) { (void)k; (void)pad; (void)velocity; }
void ur_song_key_on(ur_kit *k, int pad, int note, int velocity) { (void)k; (void)velocity; on += pad == 5 && note == 60; }
void ur_clock(ur_kit *k, ur_beats phase, int tempo, int beats, int sure) { (void)k; (void)phase; (void)tempo; (void)beats; (void)sure; rows++; came = made; }
void ur_song_stop(ur_kit *k) { (void)k; }
void ur_key_off(ur_kit *k, int pad, int note) { (void)k; off += pad == 5 && note == 60; }
void ur_all_off(ur_kit *k) { (void)k; }
ur_u32 ur_render(ur_kit *k) { k->made = k->block; made += (ur_u32)k->block; return 0; }

static tg_play t;

/* `blocks` at this load -> the block after which the kit was last told something, 0 = never */
static int go(int voices, int blocks) {
  int i, at = 0;
  for (i = 1; i <= blocks; i++) {
    const int before = switches;
    tg_load(&t, (ur_u32)(voices + 200 * __builtin_popcount((unsigned)running)), WHOLE);
    if (switches != before) at = i;
  }
  return at;
}

static void expect(const char *what, int got, int want) {
  printf("%-88s %s (%d)\n", what, got == want ? "ok" : "FAILED", got);
  failed |= got != want;
}

/* Two bars, one lane: pad 5, note 60 on the first row of bar 2 for 3 rows. No controls, no sounds. */
static ur_u8 kit[] = {'U', 'R', 'T', 'K', 0, 1, 0, 0, UR_BLOCK_MASTER, 0, UR_MASTER_TEMPO, 0, 0, 0, 0x3A, 0x98, 'S', 'O', 'N', 'G', 0, 2, 0, 1, 5, 60, 100, 3, 0, 0, 0x80, 0};

static void play(int blocks) {
  static ur_u8 out[TG_CHANNELS * TG_BLOCK];
  while (blocks--) tg_block(&t, out);
}

static int start(ur_u32 length) { return tg_init(&t, memory, 0, 0, 0, 0, kit, length); }

static void song(void) {
  int i;
  expect("a kit file with a song is taken", start(sizeof kit), 1);
  expect("  ... at its tempo, 150 BPM", t.kit.master[UR_MASTER_TEMPO], 15000);
  tg_key(&t, 0x58);
  play(501); /* a row is 3432 samples at 125.02 BPM, so 100 rows at 150 BPM are 286045.8 */
  expect("501 blocks at 150 BPM hold 100 rows and the start of row 101", rows, 101);
  expect("  ... which comes at sample 286045, down to a multiple of 4: nothing is lost by rounding", (int)came, 286044);
  expect("  ... the note of bar 2 played three times", on, 3);
  expect("  ... and was let go three times", off, 3);
  tg_key(&t, 0x2F);
  expect("keypad 6: 151 BPM", t.kit.master[UR_MASTER_TEMPO], 15100);
  tg_key(&t, 0x0F);
  play(100); /* the bar that plays ends */
  on = 0;
  play(500);
  expect("keypad 0: bar 1 alone, the note of bar 2 is not played", on, 0);
  tg_key(&t, 0x0F);
  play(500);
  expect("keypad 0: the last 3 rows of bar 1, then bar 2 alone: once every 16 rows", on, 7);
  expect("  ... as the figures name it", t.bar, 2);
  tg_key(&t, 0x0F);
  expect("keypad 0: all bars", t.bar, 0);
  for (i = 0; i < 200; i++) tg_key(&t, 0x2D);
  expect("keypad 4 for long: the slowest tempo of the kit", t.kit.master[UR_MASTER_TEMPO], 4000);
  expect("a song cut short is refused", start(sizeof kit - 2), 0);
  kit[24] = UR_PADS;
  expect("a song with a pad that is not there is refused", start(sizeof kit), 0);
  expect("a kit without a song plays the built-in one", start(16) && !t.lanes && t.bars == 4, 1);
}

int main(void) {
  int at;
  tg_key(&t, 0x50); tg_key(&t, 0x53); tg_key(&t, 0x51); /* F1, F4, F2: Delay, Chorus, then Reverb, the newest */
  expect("never asked: the kit runs what is set", running, DELAY | CHORUS | REVERB);
  go(100, 200);
  expect("load 70 %: nothing stops", switches, 3);
  at = go(450, 1);
  expect("a block of 105 %: at that block the kit is told", at, 1);
  expect("  ... to run all but the newest, Reverb", running, DELAY | CHORUS);
  expect("  ... which is the one shown as stopped", t.stopped, REVERB);
  expect("  ... and the person's setting stays", t.effects, DELAY | CHORUS | REVERB);
  expect("then 85 % for 100 s: no other effect stops and Reverb does not come back", go(450, 5000), 0);
  expect("the rest falls to 50 %, Reverb's cost not seen (the jump was sudden): it is tried, not before 2 s", go(100, 5000) > 100, 1);
  expect("  ... and stays, at 70 %", running, DELAY | CHORUS | REVERB);
  go(450, 5);
  expect("105 % again: Reverb stops", running, DELAY | CHORUS);
  at = go(349, 300);
  expect("the rest at 74.9 %: Reverb is tried after 2 s and stopped again at 94.9 %", running, DELAY | CHORUS);
  expect("  ... the try was made", at > 100 && t.again == 1, 1);
  expect("  ... its cost is now known: 20 % of a block", (int)t.cost[1], 200);
  expect("  ... so for 100 s no further try: no flutter", go(349, 5000), 0);
  expect("the rest at 50 %: Reverb comes back", (go(100, 5000), running), DELAY | CHORUS | REVERB);
  go(900, 4);
  expect("voices alone 90 %: after 4 blocks Reverb is off", running, DELAY | CHORUS);
  go(900, 4);
  expect("  ... after 8 Chorus, the next newest", running, DELAY);
  go(900, 4);
  expect("  ... after 12 Delay", running, 0);
  expect("  ... and all three are shown", t.stopped, DELAY | CHORUS | REVERB);
  go(900, 4);
  at = go(0, 300);
  expect("load gone: nothing comes back in under 2 s", at > 100, 1);
  expect("load gone: the one stopped last, Delay, is back first", running, DELAY);
  go(0, 5000);
  expect("  ... then the others", running, DELAY | CHORUS | REVERB);
  go(900, 1);
  tg_key(&t, 0x50); tg_key(&t, 0x53);
  go(0, 5000);
  expect("the load falls away right after a stop (the other two switched off): Reverb still comes back", running, REVERB);
  tg_key(&t, 0x5F);
  go(900, 100);
  expect("Help, the rule off: 110 % stops nothing", running, REVERB);
  tg_key(&t, 0x5F);
  go(900, 1);
  expect("Help again, the rule on: Reverb stops", t.stopped, REVERB);
  tg_key(&t, 0x51);
  expect("  ... then switched off by the person: no longer shown as stopped", t.stopped, 0);
  song();
  printf(failed ? "FAIL\n" : "PASS\n");
  return failed;
}
