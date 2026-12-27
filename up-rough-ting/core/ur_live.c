/* ur_live.c - see ur_live.h. */
#include <string.h>

#include "ur_live.h"

enum { WHOLE = 256, CROSS = 64, NEAR = 8 }; /* samples of a crossfade; how far the clock may slip and still be the same music; WHOLE: level 1 */

static int limit(int v, int low, int high) { return v < low ? low : v > high ? high : v; }
static short sound(int v) { return (short)limit(v, -8191, 8191); }
/* The tape holds the sound before the master volume, which can be above 14 bit. */
static short kept(int v) { return (short)limit(v, -32767, 32767); }

void ur_live_init(ur_live_stage *l, void *memory) {
  memset(l, 0, sizeof *l);
  l->tape = (short *)memory;
  memset(memory, 0, UR_LIVE_MEMORY);
  l->heard = UR_LIVE_FRAMES + CROSS; /* before the first sound there was silence: that is a full bar */
}

void ur_live_set(ur_live_stage *l, int state) {
  const int waited = l->wait;
  l->wait = 0;
  if (state == UR_LIVE_LEAVE && !l->state) return;
  if (state == UR_LIVE_ON && !l->state) {
    if (!waited) l->size = l->start = 0; /* a new loop is the whole bar */
    l->wait = !l->loop && l->heard < l->length + CROSS;
    if (l->wait) return;
  }
  l->state = limit(state, UR_LIVE_OFF, UR_LIVE_LEAVE);
}

void ur_live_piece(ur_live_stage *l, int size, int start) {
  l->size = limit(size, 0, 4);
  l->start = limit(start, 0, 255);
}

/* The recording has two takes side by side here: leads the first into the second. */
static void mend(ur_live_stage *l, int to) {
  const short *before = l->tape + 2 * (to ? to - 1 : l->length - 1);
  const int step[2] = {before[0] - l->tape[2 * to], before[1] - l->tape[2 * to + 1]};
  int i;
  for (i = 0; i < CROSS; i++) {
    short *t = l->tape + 2 * ((to + i) % l->length);
    t[0] = kept(t[0] + step[0] * (CROSS - i) / CROSS);
    t[1] = kept(t[1] + step[1] * (CROSS - i) / CROSS);
  }
}

static void measure(ur_live_stage *l, unsigned long long bar, unsigned long long pace) {
  const int was = l->length;
  int length;
  l->bar = l->part = bar; l->pace = pace;
  while (l->part / pace >= UR_LIVE_FRAMES) l->part /= 2;
  length = (int)((l->part + pace / 2) / pace);
  if (length == was) return;
  /* shortcut: for one bar after a slower tempo the end of the bar can still hold older music; clear it if that is ever heard */
  l->length = length;
  if (l->at >= length) l->at = 0;
  if (was && was < length) mend(l, was);
  l->bent = 1;
}

/* The place of the clock in the bar, and how far the recording is from it. */
static int place(const ur_live_stage *l, unsigned long long phase, int *way) {
  const int here = (int)(phase % l->part / l->pace) % l->length;
  *way = here - l->at;
  if (*way > l->length / 2) *way -= l->length;
  if (*way < -l->length / 2) *way += l->length;
  return here;
}

static void record(ur_live_stage *l, const short *left, const short *right, int n, unsigned long long phase) {
  int i, way;
  const int here = place(l, phase, &way);
  if (l->stale || way > NEAR || way < -NEAR) { /* the song started, or a loop has ended */
    const short *before = l->tape + 2 * (here ? here - 1 : l->length - 1);
    if (!l->stale) mend(l, l->at); /* first: it can change what `before` points to */
    l->lift[0] = before[0] - kept(left[0] * l->back / WHOLE); l->lift[1] = before[1] - kept(right[0] * l->back / WHOLE);
    l->lifts = CROSS;
    if (l->heard < l->length + CROSS) l->heard = 0;
    l->stale = 0;
    l->at = here;
  } else if (way < -1) l->at = here;
  else if (way > 1) while (l->at != here) { /* no older sound may stay in between */
    l->tape[2 * l->at] = kept(left[0] * l->back / WHOLE); l->tape[2 * l->at + 1] = kept(right[0] * l->back / WHOLE);
    if (++l->at == l->length) l->at = 0;
  }
  for (i = 0; i < n; i++) {
    short *t = l->tape + 2 * l->at;
    t[0] = kept(left[i] * l->back / WHOLE); t[1] = kept(right[i] * l->back / WHOLE);
    if (l->lifts) {
      t[0] = kept(t[0] + l->lift[0] * l->lifts / CROSS); t[1] = kept(t[1] + l->lift[1] * l->lifts / CROSS);
      l->lifts--;
    }
    if (++l->at == l->length) l->at = l->bent = 0;
  }
  if (l->heard < l->length + CROSS) l->heard += n;
  if (l->wait && l->heard >= l->length + CROSS) { l->wait = 0; l->state = UR_LIVE_ON; }
}

/* The piece around `place`. Each begins on its own part of the bar, to the sample, so pieces cannot drift. */
static void cut(ur_live_stage *l) {
  const int parts = 1 << l->size_now, piece = l->place * parts / l->loop;
  l->next = ((piece + 1) * l->loop + parts - 1) / parts;
  l->off = l->place - (piece * l->loop + parts - 1) / parts;
  l->first = l->size_now ? l->start_now * l->loop / 256 : 0;
}

int ur_live_render(ur_live_stage *l, short *left, short *right, int n, unsigned long long phase, unsigned long long bar,
    unsigned long long pace, int level) {
  int i, c;
  if (level != l->level) { l->level = level; l->back = level ? (WHOLE * WHOLE + level / 2) / level : 0; }
  if (!l->loop) {
    if (bar != l->bar || pace != l->pace) measure(l, bar, pace);
    if (!l->state) { record(l, left, right, n, phase); return 0; }
    i = place(l, phase, &c);
    if (c > NEAR || c < -NEAR) { mend(l, l->at); l->at = i; } /* the clock was set for this very block */
    if (l->bent) mend(l, 0);
    l->bent = 0;
    l->loop = l->length;
    l->place = l->at;
    l->read = (l->at ? l->at : l->loop) - 1;
    l->gain = l->cross = l->size_now = l->start_now = 0;
    l->seam = 1;
    cut(l);
  }
  /* Another piece is taken where its crossfade ends before any piece can begin: each begins on a sixteenth of the bar. */
  if (!l->seam && !l->cross && (l->size != l->size_now || l->start != l->start_now)
      && ((l->place * 16 / l->loop + 1) * l->loop + 15) / 16 - l->place >= CROSS) {
    l->size_now = l->size; l->start_now = l->start;
    cut(l);
  }
  for (i = 0; i < n; i++) {
    short *side[2];
    const short *now, *old;
    int read;
    if (l->place == l->next || !l->place) cut(l);
    read = l->first + l->off;
    if (read >= l->loop) read -= l->loop;
    if (++l->read == l->loop) l->read = 0;
    if (read != l->read) { l->old = l->read; l->cross = CROSS; }
    l->read = read;
    l->gain = limit(l->gain + (l->state ? 1 : -1), 0, UR_LIVE_FADE);
    side[0] = left + i; side[1] = right + i;
    now = l->tape + 2 * read; old = l->tape + 2 * l->old;
    for (c = 0; c < 2; c++) {
      int v = l->cross ? (now[c] * (CROSS - l->cross) + old[c] * l->cross) / CROSS : now[c];
      /* What is heard now joins the end of the bar to its beginning, so it is also what the recording needs here */
      if (l->seam) l->tape[2 * read + c] = kept(*side[c] * l->back / WHOLE + v * l->gain / UR_LIVE_FADE);
      *side[c] = sound(*side[c] + v * level / WHOLE * l->gain / UR_LIVE_FADE);
    }
    if (l->gain == UR_LIVE_FADE) l->seam = 0;
    if (l->cross) { l->cross--; if (++l->old == l->loop) l->old = 0; }
    l->off++;
    if (++l->place == l->loop) l->place = 0;
    if (!l->gain && !l->state) { l->loop = l->heard = 0; l->stale = 1; break; }
  }
  return 1;
}
