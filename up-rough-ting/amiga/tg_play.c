/* tg_play.c - see tg_play.h. No library but memcpy and memset.
 * HS_VOICES and HV_SIZE: offsets of hy_core.s, read out of it by tools/up-rough-ting-amiga.py. */
#include <string.h>

#include "tg_play.h"

enum { TEST_DRY = 24, TEST_SENT = 36 }; /* first pads of group C (no send) and D (send), both with twelve loops */
enum { ROW_BLOCKS = 6, ROWS = 16, SONG_BARS = 4, TEMPO = 12502 }; /* a row of 6 blocks is a sixteenth at 125.02 BPM */

/* The song: a lane plays one pad on the rows of `rows` (bit 15 = the first) in the bars of `bars` (bit 3 = the first).
 * note 0: the pad as it is. length in rows, 0 = the pad ends by itself. */
static const struct { ur_u8 pad, note, velocity, length, bars; unsigned short rows; } song[] = {
  {0, 0, 120, 0, 15, 0x8888}, {1, 0, 110, 0, 15, 0x0808}, {2, 0, 80, 0, 15, 0xAAAA}, {2, 0, 50, 0, 15, 0x5555},
  {3, 0, 90, 0, 15, 0x2222}, {4, 0, 90, 0, 5, 0x0009}, {7, 0, 80, 0, 1, 0x000F}, {8, 0, 70, 0, 2, 0x1240},
  {12, 36, 115, 2, 12, 0x9200}, {12, 39, 110, 1, 12, 0x0024}, {12, 32, 115, 2, 2, 0x9200}, {12, 34, 115, 2, 1, 0x9224},
  {18, 60, 90, 2, 12, 0x2020}, {18, 63, 90, 2, 12, 0x2020}, {18, 67, 90, 2, 12, 0x2020},
  {18, 56, 90, 2, 2, 0x2020}, {18, 60, 90, 2, 2, 0x2020}, {18, 63, 90, 2, 2, 0x2020},
  {18, 58, 90, 2, 1, 0x2020}, {18, 62, 90, 2, 1, 0x2020}, {18, 65, 90, 2, 1, 0x2020},
};

/* The controls of the keypad, in its order. */
static const struct { const char *name; ur_u8 id, step; } knobs[] = {
  {"Tempo (1/100 BPM)", UR_MASTER_TEMPO, 100}, {"Volume", UR_MASTER_VOLUME, 8},
  {"Delay Time", UR_MASTER_DELAY_TIME, 8}, {"Delay Feedback", UR_MASTER_DELAY_FEEDBACK, 8},
  {"Reverb Size", UR_MASTER_REVERB_SIZE, 8}, {"Reverb Colour", UR_MASTER_REVERB_COLOUR, 8},
  {"Distortion Drive", UR_MASTER_DISTORTION_DRIVE, 8}, {"Distortion Colour", UR_MASTER_DISTORTION_COLOUR, 8},
  {"Chorus Rate", UR_MASTER_CHORUS_RATE, 8}, {"Chorus Feedback", UR_MASTER_CHORUS_FEEDBACK, 8},
  {"Filter Cutoff", UR_MASTER_FILTER_CUTOFF, 8}, {"Filter Resonance", UR_MASTER_FILTER_RESONANCE, 8},
  {"Compressor Drive", UR_MASTER_COMPRESSOR_DRIVE, 8}, {"Compressor Speed", UR_MASTER_COMPRESSOR_SPEED, 8},
  {"Phaser Rate", UR_MASTER_PHASER_RATE, 8}, {"Phaser Feedback", UR_MASTER_PHASER_FEEDBACK, 8},
};
enum { KNOBS = sizeof knobs / sizeof *knobs, BUILT_IN = sizeof song / sizeof *song };

static ur_u32 r16(const ur_u8 *at) { return (ur_u32)at[0] << 8 | at[1]; }
static ur_u32 r32(const ur_u8 *at) { return r16(at) << 16 | r16(at + 2); }

/* The file, big endian: "URTK", controls (u16), sounds (u16); a control is block, index, id, 0 (bytes) and its value (i32); a sound is
 * number (u16), rate (u16), frames (u32) and its 8-bit samples, filled up to a multiple of 4. A song may follow: "SONG", bars (u16),
 * lanes (u16); a lane is pad, note, velocity, length (bytes, as in `song`) and for each bar its rows (u16, bit 15 = the first). */
static int load(tg_play *t, const ur_u8 *file, ur_u32 length) {
  ur_kit *k = &t->kit;
  ur_u32 at = 8, i, n, frames;
  if (length < at || r32(file) != 0x5552544B) return 0;
  n = r16(file + 4);
  if (n * 8 > length - at) return 0;
  for (i = 0; i < n; i++, at += 8) ur_set(k, file[at], file[at + 1], file[at + 2], (int)r32(file + at + 4));
  for (n = r16(file + 6); n; n--) {
    short *wide;
    if (length - at < 8) return 0;
    frames = r32(file + at + 4);
    if (frames > length - at - 8 || k->end - k->free < 16 || frames > (k->end - k->free - 16) / 3) return 0;
    wide = (short *)(void *)(k->ram + ((k->end - 2 * frames) & ~3u)); /* the core takes 16 bits: made in the free end of its memory */
    for (i = 0; i < frames; i++) wide[i] = (short)((signed char)file[at + 8 + i] * 256);
    if (!ur_load_sample(k, (int)r16(file + at), wide, frames, 1, (int)r16(file + at + 2))) return 0;
    at += 8 + ((frames + 3) & ~3u);
    if (at > length) return 0;
  }
  t->bars = SONG_BARS;
  t->lane_count = BUILT_IN;
  if (length - at < 8 || r32(file + at) != 0x534F4E47) return 1;
  t->bars = (int)r16(file + at + 4);
  t->lane_count = (int)r16(file + at + 6);
  t->lanes = file + (at += 8);
  if (!t->bars || t->lane_count > TG_LANES || (ur_u32)t->lane_count * (4 + 2 * (ur_u32)t->bars) > length - at) return 0;
  for (i = 0; i < (ur_u32)t->lane_count; i++, at += 4 + 2 * (ur_u32)t->bars) if (file[at] >= UR_PADS || file[at + 1] > 127) return 0;
  return 1;
}

int tg_init(tg_play *t, ur_u8 *ram, ur_u32 base, ur_u32 end, ur_call *call, void *host, const ur_u8 *file, ur_u32 length) {
  memset(t, 0, sizeof *t);
  return ur_init(&t->kit, ram, base, end, TG_BLOCK, call, host) && load(t, file, length);
}

static void set_test(tg_play *t) {
  int i;
  for (i = 0; i < TG_TEST_VOICES; i++) {
    const int pad = i >= t->voices ? 0 : 1 + i + (i < t->sent ? TEST_SENT : TEST_DRY);
    if (pad == t->test[i]) continue;
    if (t->test[i]) ur_note_off(&t->kit, t->test[i] - 1);
    if (pad) ur_song_on(&t->kit, pad - 1, 100);
    t->test[i] = (ur_u8)pad;
  }
}

/* Four rows of twelve keys are the groups A to D. */
static int pad_of(int raw) {
  if (raw >= 0x01 && raw <= 0x0C) return raw - 0x01;      /* 1 to the one before Backslash */
  if (raw >= 0x10 && raw <= 0x1B) return raw - 0x10 + 12; /* Q to ] */
  if (raw >= 0x20 && raw <= 0x2A) return raw - 0x20 + 24; /* A to ', then Return */
  if (raw >= 0x31 && raw <= 0x3A) return raw - 0x31 + 36; /* Z to /, then Space and the right Shift */
  return raw == 0x44 ? 35 : raw == 0x40 ? 46 : raw == 0x61 ? 47 : -1;
}

static void run_effects(tg_play *t) { ur_set(&t->kit, UR_BLOCK_MASTER, 0, UR_MASTER_EFFECTS, t->effects & ~t->stopped); }

static void set_effects(tg_play *t, int effects) {
  int i;
  for (i = 0; i < 7; i++) if (effects & ~t->effects & 1 << i) t->turn[i] = ++t->turns;
  t->effects = effects;
  t->stopped &= effects;
  run_effects(t);
}

const char *tg_knob_at(const tg_play *t, int index, int *value) {
  *value = t->kit.master[knobs[index % KNOBS].id];
  return knobs[index % KNOBS].name;
}

const char *tg_knob(const tg_play *t, int *value) { return tg_knob_at(t, t->knob, value); }

static void turn(tg_play *t, int up) {
  const int step = knobs[t->knob].step, value = t->kit.master[knobs[t->knob].id];
  ur_set(&t->kit, UR_BLOCK_MASTER, 0, knobs[t->knob].id, up ? (value / step + 1) * step : value ? (value - 1) / step * step : 0); /* it keeps to the range */
}

static int key(tg_play *t, int raw) {
  ur_kit *k = &t->kit;
  const int key = raw & 127, pad = pad_of(key);
  if (raw & 128) {
    if (pad >= 0) ur_note_off(k, pad);
    return 0;
  }
  if (pad >= 0) { ur_note_on(k, pad, 110); return 0; }
  if (key >= 0x50 && key <= 0x56) { set_effects(t, t->effects ^ 1 << (key - 0x50)); return 1; } /* F1 to F7 */
  switch (key) {
    case 0x57: set_effects(t, 0); return 1;                       /* F8 */
    case 0x58:                                                    /* F9 */
      t->song = !t->song;
      t->row = t->bar ? (t->bar - 1) * ROWS : 0;
      t->wait = t->carry = 0;
      memset(t->held, 0, sizeof t->held);
      if (!t->song) ur_song_stop(k);
      return 1;
    case 0x59: return 1;                                          /* F10 */
    case 0x3E: t->knob = (t->knob + KNOBS - 1) % KNOBS; return 0; /* keypad 8, 2: the control before, after; 4, 6: turn it down, up */
    case 0x1E: t->knob = (t->knob + 1) % KNOBS; return 0;
    case 0x2D: turn(t, 0); return 0;
    case 0x2F: turn(t, 1); return 0;
    case 0x0F: t->bar = (t->bar + 1) % (t->bars + 1); return 0;   /* keypad 0: bar 1 alone, 2, ..., the whole song */
    case 0x5F:                                                    /* Help: the overload rule off or on */
      t->keep = !t->keep;
      t->stopped = t->window = 0;
      run_effects(t);
      return 1;
    case 0x4C: if (t->voices < TG_TEST_VOICES) t->voices++; break; /* the four arrows: up, down, right, left */
    case 0x4D: if (t->voices) t->voices--; break;
    case 0x4E: if (t->sent < TG_TEST_VOICES) t->sent++; break;
    case 0x4F: if (t->sent) t->sent--; break;
    case 0x45:                                                    /* Esc */
      t->song = t->voices = 0;
      memset(t->test, 0, sizeof t->test);
      ur_song_stop(k);
      ur_all_off(k);
      return 1;
    default: return 0;
  }
  set_test(t);
  return 1;
}

int tg_key(tg_play *t, int raw) {
  const int changed = key(t, raw);
  if (changed) t->again = 0, t->calm = t->trial = 0; /* the person changed the load: the rule waits its shortest time again */
  return changed;
}

enum { HOLD = 100, WINDOW = 4, AGAIN = 5 };

void tg_load(tg_play *t, ur_u32 took, ur_u32 whole) {
  int i, pick = -1;
  if (t->keep) return;
  if (t->trial) t->trial--;
  if (t->window) { /* an effect has just stopped, and its first block still fades it out: the load before, less the load now, is its cost */
    if (--t->window < WINDOW - 1) t->after += took;
    if (t->window) return;
    t->load8 = t->after * 8 / (WINDOW - 1);
    t->cost[t->last] = t->before > t->load8 / 8 ? t->before - t->load8 / 8 : 0;
    if (t->cost[t->last] > whole / 2) t->cost[t->last] = whole / 2; /* a load that fell by itself meanwhile must not keep it off for ever: under 1/4 it is always tried */
    return;
  }
  t->load8 = t->load8 - t->load8 / 8 + took;
  if (took > whole || t->load8 > whole * 15 / 2) {
    t->calm = 0;
    for (i = 0; i < 7; i++) if ((t->effects & ~t->stopped) >> i & 1 && (pick < 0 || t->turn[i] > t->turn[pick])) pick = i;
    if (pick < 0) return; /* voices alone are too much: nothing to stop */
    t->before = t->load8 / 8;
    if (t->trial && pick == t->last) { /* it came back too early */
      if (took > t->before) t->before = took;
      if (t->again < AGAIN) t->again++;
    }
    t->stopped |= 1 << pick;
    t->ever |= 1 << pick;
    t->stops++;
    t->window = WINDOW;
    t->after = t->trial = 0;
  } else {
    for (i = 0; i < 7; i++) if (t->stopped >> i & 1 && (pick < 0 || t->turn[i] < t->turn[pick])) pick = i;
    if (pick < 0) return;
    if (t->load8 / 8 + t->cost[pick] >= whole * 3 / 4) { t->calm = 0; return; }
    if (++t->calm < (ur_u32)HOLD << t->again) return;
    t->stopped &= ~(1 << pick);
    t->calm = 0;
    t->trial = (ur_u32)HOLD << t->again;
  }
  t->last = pick;
  run_effects(t);
}

/* Lane `i`: its pad, note, velocity and length, or 0 when it does not play on this row. */
static int plays(const tg_play *t, int i, int row, ur_u8 to[4]) {
  const int bar = row / ROWS, bit = ROWS - 1 - row % ROWS;
  if (t->lanes) {
    const ur_u8 *at = t->lanes + i * (4 + 2 * t->bars);
    memcpy(to, at, 4);
    return r16(at + 4 + 2 * bar) >> bit & 1;
  }
  to[0] = song[i].pad; to[1] = song[i].note; to[2] = song[i].velocity; to[3] = song[i].length;
  return song[i].bars >> (SONG_BARS - 1 - bar) & 1 && song[i].rows >> bit & 1;
}

/* The row that is due, and how long it lasts: a multiple of 4 samples, what is left over goes to the next. */
static void go_song(tg_play *t) {
  ur_kit *k = &t->kit;
  const ur_u32 tempo = (ur_u32)k->master[UR_MASTER_TEMPO];
  ur_u8 lane[4];
  int i;
  t->carry += ROW_BLOCKS * TG_BLOCK * TEMPO;
  t->wait = t->carry / (tempo * 4) * 4;
  t->carry -= t->wait * tempo;
  ur_clock(k, (ur_beats)(t->row % ROWS) * (UR_BEAT / 4), (int)tempo, ROWS / 4, t->row % 4 == 0);
  for (i = 0; i < t->lane_count; i++) if (t->held[i] && !--t->held[i]) {
    (void)plays(t, i, t->row, lane);
    ur_key_off(k, lane[0], lane[1]);
  }
  for (i = 0; i < t->lane_count; i++) if (plays(t, i, t->row, lane)) {
    if (lane[1]) ur_song_key_on(k, lane[0], lane[1], lane[2]);
    else ur_song_on(k, lane[0], lane[2]);
    t->held[i] = lane[1] ? lane[3] : 0;
  }
  t->row = (t->row + 1) % (ROWS * t->bars);
  if (t->bar && t->row % ROWS == 0) t->row = (t->bar - 1) * ROWS;
}

void tg_block(tg_play *t, ur_u8 *out) {
  ur_kit *k = &t->kit;
  ur_u32 at, c, n, line;
  for (at = 0; at < TG_BLOCK; at += n) { /* the core stops early where a loop or a slice ends, so ask again for the rest */
    const ur_u8 *from;
    n = TG_BLOCK - at;
    if (t->song && !t->wait) go_song(t);
    if (t->song && t->wait < n) n = t->wait; /* a row may start inside a block */
    k->block = (int)n;
    line = (n + 15) & ~15u;
    from = k->ram + ur_render(k);
    n = (ur_u32)k->made;
    if (t->song) t->wait -= n;
    for (c = 0; c < TG_CHANNELS; c++) memcpy(out + c * TG_BLOCK + at, from + c * line, n);
  }
  k->block = TG_BLOCK;
}

int tg_sounding(const tg_play *t) {
  int v, n = 0;
  for (v = 0; v < UR_VOICES; v++) { /* a loop that is switched off keeps its place in the core, unheard */
    const ur_kit_voice *voice = t->kit.voice + v;
    n += (!voice->silent || voice->leave) && r16(t->kit.ram + t->kit.work + HS_VOICES + (ur_u32)v * HV_SIZE) != 0;
  }
  return n;
}
