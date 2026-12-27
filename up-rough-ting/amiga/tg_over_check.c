/* tg_over_check.c - the overload rule of tg_play.c (tg_load) on the Mac, with a kit that only notes which effects it is told to run
 * and a load that is forced: voices + 200 for each running effect, of 1000 for a block.
 *   cc -Wall -Wextra -DHS_VOICES=0 -DHV_SIZE=2 -I../core -o <folder>/tg_over_check tg_over_check.c tg_play.c && <folder>/tg_over_check */
#include <stdio.h>
#include <string.h>
#include "tg_play.h"

enum { DELAY = 1, REVERB = 2, CHORUS = 8, WHOLE = 1000 };
static int running, switches, failed;

void ur_set(ur_kit *k, int block, int index, int id, int value) {
  (void)k; (void)index;
  if (block == UR_BLOCK_MASTER && id == UR_MASTER_EFFECTS && value != running) { running = value; switches++; }
}
int ur_init(ur_kit *k, ur_u8 *ram, ur_u32 base, ur_u32 end, int block, ur_call *call, void *host) { (void)k; (void)ram; (void)base; (void)end; (void)block; (void)call; (void)host; return 1; }
int ur_load_sample(ur_kit *k, int sound, const short *pcm, ur_u32 frames, int channels, int rate) { (void)k; (void)sound; (void)pcm; (void)frames; (void)channels; (void)rate; return 1; }
void ur_note_on(ur_kit *k, int pad, int velocity) { (void)k; (void)pad; (void)velocity; }
void ur_note_off(ur_kit *k, int pad) { (void)k; (void)pad; }
void ur_song_on(ur_kit *k, int pad, int velocity) { (void)k; (void)pad; (void)velocity; }
void ur_song_key_on(ur_kit *k, int pad, int note, int velocity) { (void)k; (void)pad; (void)note; (void)velocity; }
void ur_clock(ur_kit *k, ur_beats phase, int tempo, int beats, int sure) { (void)k; (void)phase; (void)tempo; (void)beats; (void)sure; }
void ur_song_stop(ur_kit *k) { (void)k; }
void ur_key_off(ur_kit *k, int pad, int note) { (void)k; (void)pad; (void)note; }
void ur_all_off(ur_kit *k) { (void)k; }
ur_u32 ur_render(ur_kit *k) { (void)k; return 0; }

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
  printf(failed ? "FAIL\n" : "PASS\n");
  return failed;
}
