/* ur_song_kit.c - see ur_song_kit.h.
 *
 * The player has lanes: one pad, note, velocity and length, and the sixteenths it plays on. A tracker channel is a row of notes that
 * end each other. So each note gets the length up to the next event of its channel, and notes that are alike share a lane.
 * How a channel plays is TrackerReplayer.processHybridRow; how a lane plays is go_song of tg_play.c. */
#include <stdlib.h>
#include <string.h>

#include "ur_song_kit.h"

enum { BAR = 16, LANES = 128, FIRST_NOTE = 36 }; /* LANES: TG_LANES of tg_play.h */
enum { FX_JUMP = 0x0B, FX_VOLUME = 0x0C, FX_BREAK = 0x0D, FX_EXTENDED = 0x0E, FX_SPEED = 0x0F, FX_KEY = 0x640 }; /* FX_KEY: TING_FX.key */

typedef struct { int channel, row, pad, key, velocity; } event; /* pad -1: only ends the note before it. key -1: the pad's own */
typedef struct { int pad, note, velocity, length, channel; } lane; /* channel -1: a lane that only ends notes, before all others */
typedef struct { int instrument, volume, tie; } channel_state;
typedef struct { int off_grid, late, other_notes, muted, column, flags, chance, commands, special, outside; } tally;
typedef struct { int mode, root, heeds; } pad_info; /* heeds: the end of a note is heard */

static void say_text(char *to, int room, const char *s) {
  size_t n = strlen(to), more = strlen(s);
  if (n + more + 1 <= (size_t)room) memcpy(to + n, s, more + 1);
}

/* "3 notes" and the rest of the sentence, when there are any. */
static void say_count(char *to, int room, int n, const char *one, const char *many, const char *rest) {
  char b[12], *s = b + 11;
  int v = n;
  if (n < 1) return;
  *s = 0;
  do *--s = (char)('0' + v % 10); while (v /= 10);
  say_text(to, room, s);
  say_text(to, room, n == 1 ? one : many);
  say_text(to, room, rest);
}

static ur_u8 *w16be(ur_u8 *at, ur_u32 v) { at[0] = (ur_u8)(v >> 8); at[1] = (ur_u8)v; return at + 2; }
static ur_u8 *w32be(ur_u8 *at, ur_u32 v) { return w16be(w16be(at, v >> 16), v & 65535); }

/* The events of one pass of the song, channel after channel. `state` goes in and out: the loop carries it. */
static int walk(const int *in, const int *muted, const int *rows, const pad_info *pads, channel_state *state, event *out, tally *t) {
  const int channels = in[UR_KIT_CHANNELS], beat = in[UR_KIT_BEAT];
  int c, r, i, n = 0;
  for (c = 0; c < channels; c++) {
    channel_state *s = state + c;
    const int first = n;
    for (r = 0; r < in[UR_KIT_ROWS]; r++) {
      const int *row = rows + r * (2 + channels * UR_KIT_CELL), *cell = row + 2 + c * UR_KIT_CELL;
      const int place = row[0] * 4, exact = place % beat == 0, sixteenth = (place + beat - 1) / beat;
      const int tied = s->tie, note = tied ? 0 : cell[0], pitched = note > 0 && note < UR_KIT_NOTE_OFF; /* a tie: the note of the next row sounds on */
      int key = -1, volume = -1, starts;
      event e = {0, 0, -1, -1, 0};
      for (i = 0; i < 8; i++) {
        const int type = cell[5 + 2 * i], value = cell[6 + 2 * i];
        if (type == FX_KEY) { if (key < 0) key = value > 127 ? 127 : value; }
        else if (type == FX_VOLUME) volume = value > 64 ? 64 : value;
        else if ((type || value) && type != FX_JUMP && type != FX_BREAK && type != FX_SPEED && !(type == FX_EXTENDED && (value >> 4 == 6 || value >> 4 == 14))) t->commands++;
      }
      s->tie = cell[2] >> 2 & 1;
      if (cell[4] > UR_KIT_COLUMN_FULL) t->column++;
      if (note == UR_KIT_NOTE_OTHER) t->special++;
      if (cell[2] & 1) continue; /* the mute flag: nothing of the row plays, the note before it goes on */
      if (cell[1]) s->instrument = cell[1];
      if (note != UR_KIT_NOTE_OFF) {
        if (pitched && cell[1]) s->volume = in[UR_KIT_VOLUME];
        /* The replayer reads the volume of a synth only on the row of a note or behind a tie: command C, then the column. */
        if ((tied || note) && volume >= 0) s->volume = volume;
        if ((tied || note) && s->instrument == 1 && cell[4] && cell[4] <= UR_KIT_COLUMN_FULL) s->volume = cell[4] - 1;
        if (!pitched || !s->instrument) continue;
      }
      starts = pitched && s->instrument == 1 && note - 1 >= FIRST_NOTE && note - 1 < FIRST_NOTE + UR_PADS;
      if (pitched && s->instrument == 2) t->other_notes++;
      if (pitched && s->instrument == 1 && !starts) t->outside++;
      if (starts && muted[c]) { t->muted++; continue; }
      if (starts) {
        if (cell[2] & 2) t->flags++;
        if (cell[3] > 0 && cell[3] < 100) t->chance++;
        if (!exact) t->off_grid++;
      }
      if (starts && exact) {
        e.pad = note - 1 - FIRST_NOTE;
        e.key = key;
        e.velocity = (s->volume * 127 + 32) / 64;
        if (e.velocity < 1) e.velocity = 1;
      } else if (!exact && n > first && out[n - 1].pad >= 0 && pads[out[n - 1].pad].heeds) t->late++;
      e.channel = c;
      e.row = sixteenth;
      out[n++] = e;
    }
  }
  return n;
}

/* Another channel plays the pad (in Key mode: that key of it) before the note is over: then its voice is that channel's, and the end
 * of this note does nothing. Inside a row the channels go in order. */
static int taken(const event *list, int count, const event *e, int length, int total, const pad_info *pads, int note) {
  int i;
  for (i = 0; i < count; i++) {
    const event *o = list + i;
    int after;
    if (o->pad != e->pad || o->channel == e->channel) continue;
    if (pads[e->pad].mode == UR_PLAY_KEY && (o->key >= 0 ? o->key : pads[e->pad].root) != note) continue;
    after = (o->row - e->row + total) % total;
    if (!after && o->channel < e->channel) after = total;
    if (after < length || (after == length && o->channel < e->channel)) return 1;
  }
  return 0;
}

/* The number of the lane, a new one when there is none like it; -1 = no memory. */
static int lane_of(lane **lanes, int *count, int *room, lane like) {
  int i;
  for (i = 0; i < *count; i++) if (!memcmp(*lanes + i, &like, sizeof like)) return i;
  if (*count == *room) {
    lane *more = (lane *)realloc(*lanes, (size_t)(*room + 256) * sizeof like);
    if (!more) return -1;
    *lanes = more;
    *room += 256;
  }
  (*lanes)[*count] = like;
  return (*count)++;
}

ur_u8 *ur_song_kit(const int *in, const short *pcm, ur_u32 *length, char *notices, int room) {
  const int channels = in[UR_KIT_CHANNELS], beat = in[UR_KIT_BEAT];
  const int *controls = in + UR_KIT_HEAD, *sounds = controls + 4 * in[UR_KIT_CONTROLS], *muted = sounds + 4 * in[UR_KIT_SOUNDS], *rows = muted + channels;
  const size_t most = (size_t)in[UR_KIT_ROWS] * (size_t)channels + 1;
  event *list = (event *)malloc(most * sizeof *list), *again = (event *)malloc(most * sizeof *again);
  channel_state *state = (channel_state *)calloc((size_t)channels + 1, sizeof *state);
  int *where = (int *)malloc(most * 2 * sizeof *where); /* the lane of each event, and the lane that ends it */
  lane *lanes = 0;
  pad_info pads[UR_PADS];
  tally t = {0}, unused = {0};
  ur_u8 *file = 0, *at, *song;
  ur_u32 size, frames, step;
  int i, b, c, count, second, total, bars, lane_count = 0, lane_room = 0, kept = 0, good = 0, uneven = 0, notes = 0, no_key = 0, no_end = 0, crowded = 0, rate, dropped = 0;

  notices[0] = 0;
  if (!list || !again || !state || !where) goto done;
  for (i = 0; i < UR_PADS; i++) { pads[i].mode = UR_PLAY_ONESHOT; pads[i].root = 60; pads[i].heeds = 0; }
  for (i = 0; i < in[UR_KIT_CONTROLS]; i++) {
    const int *p = controls + 4 * i;
    if (p[0] != UR_BLOCK_PAD || p[1] < 0 || p[1] >= UR_PADS) continue;
    if (p[2] == UR_PAD_PLAY_MODE) pads[p[1]].mode = p[3];
    if (p[2] == UR_PAD_ROOT_NOTE) pads[p[1]].root = p[3];
    if (p[2] == UR_PAD_SOURCE) pads[p[1]].heeds = p[3]; /* a synth has no end of its own */
  }
  for (i = 0; i < UR_PADS; i++) pads[i].heeds |= pads[i].mode != UR_PLAY_ONESHOT;

  bars = (in[UR_KIT_END] * 4 + beat * BAR - 1) / (beat * BAR);
  if (bars < 1) bars = 1;
  total = bars * BAR;
  for (i = 0; i < channels; i++) state[i].volume = in[UR_KIT_VOLUME];
  count = walk(in, muted, rows, pads, state, list, &t);
  second = walk(in, muted, rows, pads, state, again, &unused);

  /* The lanes that end notes come first: the player starts notes in the order of the lanes. */
  for (i = 0; i < count; i++) {
    const event *e = list + i;
    int own, until;
    lane like = {0, 0, 0, 0, 0};
    where[2 * i] = where[2 * i + 1] = -1;
    if (e->pad < 0) continue;
    notes++;
    if (i + 1 < count && list[i + 1].channel == e->channel) until = list[i + 1].row;
    else {
      for (c = i; c > 0 && list[c - 1].channel == e->channel; c--) {}
      until = list[c].row + total;
    }
    until -= e->row;
    own = e->key >= 0 ? e->key : pads[e->pad].heeds ? pads[e->pad].root : 0;
    if (!own && e->key == 0 && pads[e->pad].root) { no_key++; continue; }
    like.pad = e->pad;
    like.note = own;
    like.velocity = e->velocity;
    like.channel = e->channel;
    if (pads[e->pad].heeds && !taken(list, count, e, until, total, pads, own)) {
      if (!own) no_end++;
      else if (until <= 255) like.length = until;
      else {
        lane off = {0, 0, 0, 0, -1};
        off.pad = e->pad;
        off.note = own;
        if ((where[2 * i + 1] = lane_of(&lanes, &lane_count, &lane_room, off)) < 0) goto done;
      }
    }
    if ((where[2 * i] = lane_of(&lanes, &lane_count, &lane_room, like)) < 0) goto done;
  }
  kept = lane_count < LANES ? lane_count : LANES;

  size = 8 + 8 * (ur_u32)in[UR_KIT_CONTROLS] + 8 + (ur_u32)kept * (4 + 2 * (ur_u32)bars);
  for (i = 0; i < in[UR_KIT_SOUNDS]; i++) size += 8 + (((ur_u32)sounds[4 * i + 3] + 3) & ~3u);
  if (!(file = (ur_u8 *)calloc(size, 1))) goto done;
  memcpy(file, "URTK", 4);
  at = w16be(file + 4, (ur_u32)in[UR_KIT_CONTROLS]) + 2;
  for (i = 0; i < in[UR_KIT_CONTROLS]; i++) {
    const int *p = controls + 4 * i;
    at[0] = (ur_u8)p[0]; at[1] = (ur_u8)p[1]; at[2] = (ur_u8)p[2];
    at = w32be(at + 4, (ur_u32)p[3]);
  }
  for (i = 0; i < in[UR_KIT_SOUNDS]; i++) {
    const int *s = sounds + 4 * i;
    rate = s[1];
    frames = s[0] < 1 || s[0] >= UR_SOUNDS || s[2] < 1 || s[2] > 2 ? 0 : ur_sample_frames((ur_u32)s[3], &rate, &step);
    if (frames) {
      at = w32be(w16be(w16be(at, (ur_u32)s[0]), (ur_u32)rate), frames);
      ur_sample_bytes(pcm, frames, s[2], step, at);
      at += (frames + 3) & ~3u;
      good++;
    }
    pcm += (size_t)s[3] * (size_t)s[2];
  }
  w16be(file + 6, (ur_u32)good);

  memcpy(at, "SONG", 4);
  song = w16be(w16be(at + 4, (ur_u32)bars), (ur_u32)kept);
  /* where each kept lane goes: the ending lanes first, then the others as they came */
  {
    int *place = (int *)malloc(((size_t)lane_count + 1) * sizeof *place), next = 0;
    if (!place) { free(file); file = 0; goto done; }
    for (b = 0; b < 2; b++) for (i = 0; i < lane_count; i++) if ((lanes[i].channel >= 0) == b) {
      place[i] = next < LANES ? next : -1;
      if (next++ < LANES) {
        ur_u8 *l = song + (ur_u32)place[i] * (4 + 2 * (ur_u32)bars);
        l[0] = (ur_u8)lanes[i].pad; l[1] = (ur_u8)lanes[i].note; l[2] = (ur_u8)lanes[i].velocity; l[3] = (ur_u8)lanes[i].length;
      }
    }
    for (i = 0; i < count; i++) for (b = 0; b < 2; b++) {
      const int which = where[2 * i + b];
      int row = list[i].row, p;
      if (which < 0) continue;
      if ((p = place[which]) < 0) { crowded += !b; continue; }
      if (b) { /* the end of a note that is longer than a lane can say */
        if (i + 1 < count && list[i + 1].channel == list[i].channel) row = list[i + 1].row;
        else { for (c = i; c > 0 && list[c - 1].channel == list[i].channel; c--) {} row = list[c].row; }
      }
      row %= total;
      song[(ur_u32)p * (4 + 2 * (ur_u32)bars) + 4 + (ur_u32)(row / BAR) * 2 + (row % BAR >= 8)] |= (ur_u8)(128 >> row % 8);
    }
    free(place);
  }
  *length = (ur_u32)(song - file) + (ur_u32)kept * (4 + 2 * (ur_u32)bars);

  for (i = 1; i < in[UR_KIT_ROWS]; i++) {
    const int *row = rows + i * (2 + channels * UR_KIT_CELL);
    if (row[1] && row[0] * 4 % (beat * BAR)) uneven++;
  }
  dropped = in[UR_KIT_SOUNDS] - good;
#define SAY(n, one, many, rest) say_count(notices, room, n, one, many, rest "\n")
#define TELL(when, text) do { if (when) say_text(notices, room, text "\n"); } while (0)
  TELL(!notes, "The song has no notes for this instrument, so the file plays silence.");
  SAY(t.off_grid, " note is", " notes are", " left out: the Amiga player starts notes only on sixteenths.");
  SAY(t.late, " note ends", " notes end", " up to a sixteenth later: the Amiga player ends notes only on sixteenths.");
  SAY(crowded, " note is", " notes are", " left out: the Amiga player has 128 lanes, one for each pad, key, velocity and length.");
  SAY(no_key, " note is", " notes are", " left out: the Amiga player cannot play key 0.");
  SAY(no_end, " note does", " notes do", " not end: the Amiga player cannot end a pad whose Root Note is 0.");
  SAY(t.other_notes, " note of another instrument is", " notes of other instruments are", " left out: the Amiga player has only this one.");
  SAY(t.outside, " note is", " notes are", " outside of the 48 pads and left out: DEViLBOX does not play them either.");
  SAY(t.muted, " note is", " notes are", " left out because the channel is muted.");
  SAY(t.chance, " note has", " notes have", " a probability: on the Amiga they always play.");
  SAY(t.flags, " note has", " notes have", " accent, slide, hammer or tie: the Amiga player has none of these and plays plain notes.");
  SAY(t.commands, " effect command is", " effect commands are", " left out: the Amiga player has none in its song.");
  SAY(t.special, " special note is", " special notes are", " left out: the Amiga player knows only notes and their end.");
  SAY(t.column, " volume column effect is", " volume column effects are", " left out: the Amiga player has only the volume of a note.");
  TELL(in[UR_KIT_TEMPOS] > 1, "The song changes its tempo: the Amiga player keeps the first one.");
  TELL(in[UR_KIT_TEMPO] < 4000 || in[UR_KIT_TEMPO] > 30000, "The tempo is outside 40 to 300 BPM: the Amiga player plays at the nearest one.");
  TELL(in[UR_KIT_SWING], "Swing and groove are left out: the Amiga player plays straight sixteenths.");
  TELL(in[UR_KIT_LOOP], "The song goes back to a place inside it: the Amiga player always goes back to the beginning.");
  TELL(in[UR_KIT_END] * 4 % (beat * BAR), "The song does not fill its last bar: the Amiga player adds silence up to the bar.");
  SAY(uneven, " pattern does", " patterns do", " not start on a bar: loops that wait for the bar can start at another place on the Amiga.");
  TELL(count != second || memcmp(list, again, (size_t)count * sizeof *list), "Some notes take their volume or instrument from the end of the song when it repeats: the Amiga player always plays them as the first time.");
  SAY(dropped, " sound is", " sounds are", " left out: no samples in it that can play.");
done:
  free(list); free(again); free(state); free(where); free(lanes);
  return file;
}
