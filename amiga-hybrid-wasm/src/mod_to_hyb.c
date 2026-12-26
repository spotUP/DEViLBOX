/*
 * mod_to_hyb.c - a ProTracker module as an Amiga hybrid song (.hyb)
 *
 * Included by amiga_hybrid_wasm.c. The player has a command of its own for each
 * ProTracker effect it knows (docs/formats/amiga-hybrid-effects.md); every other cell that would not sound
 * the same is written to the report, never guessed. The rules are those of
 * pt2-replayer-wasm/src/pt2_replayer.c (PT 2.3D) and its module loader.
 *
 * Some cells depend on what played before them (9xx memory, a sample start that
 * 9xx moved, a cut note), so the song is walked in play order for two laps.
 */
#include "hy_periods.h"

#define MOD_ROWS 64
#define MOD_HEADER 1084ul
#define MOD_SAMPLES 31
#define MOD_PATTERNS 100
#define MOD_CELLS (MOD_PATTERNS * MOD_ROWS * 4)
#define MOD_NOTE 37 /* the note of period 856 */
#define MOD_MAX_ROWS 131072ul

/* Report kinds; the texts are in src/lib/import/formats/amigaHybridWasm.ts */
enum { MR_EFFECT, MR_ARPEGGIO, MR_ARPEGGIO_HIGH, MR_INSTRUMENT, MR_CUT, MR_DELAY, MR_OFFSET, MR_START, MR_PERIOD, MR_TEMPO, MR_HELD, MR_LOOP,
  MR_CONTEXT, MR_SAMPLE, MR_SLIDE, MR_TARGET, MR_WAVE, MR_KINDS };
#define MOD_REPORT 6 /* bytes: kind, pattern (or instrument), row, channel, command, parameter */

typedef struct { unsigned long at, have, length, start, loop; unsigned char volume, fine; } mod_sample;
typedef struct {
  int sample, note, volume; /* sample 0: none yet; note -1: none yet */
  unsigned long start, length; /* where a note without an instrument number starts, and what is left behind it */
  unsigned char memory, live, cut, bent, past;
  int mark, count; /* E6x */
  unsigned char apart, astray; /* the pitch, and the target of the glide, are not ProTracker's after a reported cell */
  unsigned char waved, wave; /* a vibrato ran since the last note; its place in the wave is not ProTracker's */
} mod_channel;

static mod_sample g_mod_samples[MOD_SAMPLES + 1];
static unsigned char g_mod_in[MOD_CELLS][4]; /* period high, period low, sample, command */
static unsigned char g_mod_param[MOD_CELLS];
static unsigned char g_mod_cells[MOD_CELLS][6];
static unsigned char g_mod_seen[MOD_CELLS];
static unsigned g_mod_kinds[MOD_CELLS];

static int mod_note(unsigned period) {
  int i = 0;
  while (i < 36 && period < hy_periods[0][i]) i++;
  return i;
}

/* 9xx moves the start of the sample for every later note without an instrument number. */
static void mod_offset(mod_channel *c) {
  const unsigned long by = c->memory * 256ul;
  if (c->past) return;
  if (by < c->length) {
    c->start += by;
    c->length -= by;
  } else {
    c->past = 1;
  }
}

/* One cell as `out`, with what it does to the channel; returns the kinds of its report. */
static unsigned mod_cell(const unsigned char *in, unsigned param, mod_channel *c, int speed, unsigned char *out) {
  const unsigned period = in[0] << 8 | in[1], command = in[3], high = param >> 4, low = param & 15;
  const int sample = in[2], glide = command == 3 || command == 5, note = period ? mod_note(period) : -1;
  const int delay = command == 14 && high == 13 && note >= 0 ? (int)low : 0;
  const int plays = note >= 0 && note < 36 && !glide, waits = delay > 0, never = delay >= speed;
  const int before = c->volume;
  unsigned kinds = 0;
  memset(out, 0, 6);

  if (note == 36 || (note >= 0 && glide && (note == 36 || hy_periods[0][note] != period))) kinds |= 1u << MR_PERIOD;
  if (c->live && c->bent && (note < 0 || waits) && (command == 9 || command >= 11)) kinds |= 1u << MR_HELD;
  if (sample) {
    const mod_sample *s = g_mod_samples + sample;
    if (c->live && c->sample != sample && !plays) kinds |= 1u << MR_INSTRUMENT;
    if (c->live && c->cut && !plays && s->volume && command != 12) kinds |= 1u << MR_CUT;
    if (c->live && waits && (c->sample != sample || before != s->volume)) kinds |= 1u << MR_DELAY;
    c->sample = sample;
    c->volume = s->volume;
    c->start = c->past = 0;
    c->length = s->start ? s->start + s->loop : s->length;
    out[1] = (unsigned char)sample;
    if (s->volume != 64) out[2] = (unsigned char)(s->volume + 1); /* the player starts at 64 */
  }
  if (command == 12) {
    c->volume = param > 64 ? 64 : (int)param;
    out[2] = (unsigned char)(c->volume + 1);
    if (c->live && c->cut && !plays && c->volume) kinds |= 1u << MR_CUT;
  }
  if (note >= 0 && note < 36) {
    out[0] = (unsigned char)(note + MOD_NOTE);
    c->note = note;
  }
  if (never) kinds |= 1u << MR_DELAY;
  if (note >= 0 && !never) {
    const int odd = (kinds & (1u << MR_INSTRUMENT | 1u << MR_PERIOD)) != 0;
    if (glide) c->astray = c->apart || odd;
    if (!glide || odd) c->apart = (unsigned char)odd;
  }
  if (glide && c->live && (c->apart || c->astray) && !(kinds & (1u << MR_INSTRUMENT | 1u << MR_PERIOD))) {
    kinds |= 1u << MR_TARGET;
    c->apart = 1;
  }
  /* A note of ProTracker starts the vibrato wave again, but not one with EDx; here every note does. */
  if (note >= 0 && !never) {
    if (glide ? (kinds & 1u << MR_INSTRUMENT) != 0 : command == 14 && high == 13) c->wave |= c->waved;
    else if (!glide) c->wave = c->waved = 0;
  }
  if (command == 4 || command == 6) {
    if (c->live && c->wave) kinds |= 1u << MR_WAVE;
    c->waved = 1;
  }

  switch (command) {
    case 0:
      if (!param) break;
      out[3] = 0x05;
      out[4] = (unsigned char)high;
      out[5] = (unsigned char)low;
      kinds |= 1u << MR_ARPEGGIO;
      if (c->note + (int)(high > low ? high : low) > 35) kinds |= 1u << MR_ARPEGGIO_HIGH;
      break;
    case 1: case 2: case 10: /* 100 and 200 still hold the period inside 113 to 856 */
      if (!param && command == 10) break;
      out[3] = command == 1 ? 0x13 : command == 2 ? 0x14 : 0x17;
      out[5] = (unsigned char)param;
      if (command == 1 && param > 113) {
        kinds |= 1u << MR_SLIDE;
        c->apart = 1;
      }
      break;
    case 3: out[3] = 0x15; out[5] = (unsigned char)param; break;
    case 4: out[3] = 0x16; out[5] = (unsigned char)param; break;
    case 5: out[3] = 0x18; out[5] = (unsigned char)param; break;
    case 6: out[3] = 0x19; out[5] = (unsigned char)param; break;
    case 7: kinds |= 1u << MR_EFFECT; break;
    case 9:
      if (param) c->memory = (unsigned char)param;
      mod_offset(c); /* with a note once before it starts, and once more after it */
      break;
    case 14:
      switch (high) {
        case 0: if (!(low & 1)) kinds |= 1u << MR_EFFECT; break; /* E01: the filter is off already */
        case 5: if (!c->sample || low != g_mod_samples[c->sample].fine) kinds |= 1u << MR_EFFECT; break;
        case 6: out[3] = 0x1A; out[5] = (unsigned char)low; break;
        case 7: break; /* the waveform of 7xy, which is in the report itself */
        case 12: out[3] = 0x08; out[5] = (unsigned char)low; break;
        case 13:
          if (!waits) break;
          out[3] = 0x09;
          out[5] = (unsigned char)low;
          break;
        case 10: case 11:
          c->volume += high == 10 ? (int)low : -(int)low;
          /* fall through */
        default: if (low) kinds |= 1u << MR_EFFECT;
      }
      break;
    case 15:
      if (!param) {
        kinds |= 1u << MR_EFFECT;
      } else if (param < 32) {
        out[3] = 0x0D;
        out[5] = (unsigned char)param;
      } else { /* 28604 samples a second, 0.4 ticks a beat */
        const unsigned samples = (71511u + param / 2) / param;
        out[3] = 0x0E;
        out[4] = (unsigned char)(samples >> 8);
        out[5] = (unsigned char)samples;
        kinds |= 1u << MR_TEMPO;
      }
      break;
    default: break; /* 8xx does nothing; Bxx and Dxx are the row's */
  }

  if (plays && !never) {
    if (c->past) kinds |= 1u << MR_OFFSET;
    if (c->start || c->past) {
      const unsigned long at = c->past ? 0xFFFF : c->start / 256;
      if (out[3] || command == 11 || command == 13) {
        kinds |= 1u << MR_START;
      } else {
        out[3] = 0x0A;
        out[4] = (unsigned char)(at >> 8);
        out[5] = (unsigned char)at;
      }
    }
    if (command == 9) mod_offset(c);
    if (c->cut && !sample && command != 12) out[2] = (unsigned char)((c->volume < 0 ? 0 : c->volume > 64 ? 64 : c->volume) + 1); /* ECx left it at 0 */
    c->live = c->sample && g_mod_samples[c->sample].length;
    c->cut = 0;
  }
  if (command == 10 || command == 5 || command == 6) {
    if (c->live && c->cut && high) kinds |= 1u << MR_CUT;
    c->volume += (high ? (int)high : -(int)low) * (speed - 1);
  }
  if (command == 14 && high == 12 && (int)low < speed) {
    c->volume = 0;
    c->cut = 1;
  }
  c->volume = c->volume < 0 ? 0 : c->volume > 64 ? 64 : c->volume;
  if (command == 0) c->bent = (speed - 1) % 3 == 1 ? high != 0 : (speed - 1) % 3 == 2 && low;
  else c->bent = command == 4 || command == 6 || (c->bent && command == 14 && note < 0);
  return kinds;
}

/* The four cells of a row: Bxx clears the row of a Dxx in an earlier channel. */
static void mod_row(int at, mod_channel *c, int speed, int orders) {
  int i, j, loop = 0, jump = 0;
  for (i = 0; i < 4; i++) {
    const unsigned command = g_mod_in[at + i][3], param = g_mod_param[at + i];
    unsigned char cell[6];
    unsigned kinds = mod_cell(g_mod_in[at + i], param, c + i, speed, cell);
    if (command == 11) {
      cell[3] = 0x0B;
      cell[5] = (unsigned char)((int)(param & 127) < orders ? param & 127 : 0);
    } else if (command == 13) {
      unsigned row = (param >> 4) * 10 + (param & 15);
      for (j = i + 1; j < 4; j++) if (g_mod_in[at + j][3] == 11) row = 0;
      cell[3] = 0x0C;
      cell[5] = (unsigned char)(row < MOD_ROWS ? row : 0);
    }
    jump |= command == 11 || command == 13;
    if (command == 14 && param >> 4 == 6 && param & 15) loop |= 1 << i;
    if (!g_mod_seen[at + i]) memcpy(g_mod_cells[at + i], cell, 6);
    else if (memcmp(g_mod_cells[at + i], cell, 6)) kinds |= 1u << MR_CONTEXT;
    g_mod_seen[at + i] = 1;
    g_mod_kinds[at + i] |= kinds;
  }
  for (i = 0; jump && i < 4; i++) if (loop >> i & 1) g_mod_kinds[at + i] |= 1u << MR_LOOP;
}

/* Two laps of the song in play order: the second one starts with what the first one left behind. */
static void mod_walk(const unsigned char *order, int orders) {
  static unsigned char seen[128 * MOD_ROWS];
  mod_channel channels[4];
  unsigned long rows;
  int position = 0, row = 0, speed = 6, laps = 0, i;
  memset(channels, 0, sizeof channels);
  memset(seen, 0, sizeof seen);
  for (i = 0; i < 4; i++) channels[i].note = -1;
  for (rows = 0; rows < MOD_MAX_ROWS; rows++) {
    const int at = (order[position] * MOD_ROWS + row) * 4;
    int target = 0, next = position + 1, leave = 0, back = -1;
    if (seen[position * MOD_ROWS + row] && !(channels[0].count | channels[1].count | channels[2].count | channels[3].count)) {
      if (++laps == 2) return;
      memset(seen, 0, sizeof seen);
    }
    seen[position * MOD_ROWS + row] = 1;
    for (i = 0; i < 4; i++) /* the last speed of the row holds for all of it */
      if (g_mod_in[at + i][3] == 15 && g_mod_param[at + i] && g_mod_param[at + i] < 32) speed = g_mod_param[at + i];
    mod_row(at, channels, speed, orders);
    for (i = 0; i < 4; i++) {
      const int command = g_mod_in[at + i][3], param = g_mod_param[at + i];
      mod_channel *c = channels + i;
      if (command == 11) {
        next = g_mod_cells[at + i][5];
        target = 0;
        leave = 1;
      } else if (command == 13) {
        target = g_mod_cells[at + i][5];
        leave = 1;
      } else if (command == 14 && param >> 4 == 6) {
        if (!(param & 15)) c->mark = row;
        else if (!c->count) { c->count = param & 15; back = c->mark; }
        else if (--c->count) back = c->mark;
      }
    }
    row = back >= 0 && !leave ? back : row + 1;
    if (leave || row >= MOD_ROWS) {
      position = next < orders ? next : 0;
      row = leave ? target : 0;
    }
  }
}

/* The loader's rules: which modules, what its loops mean, which commands other trackers do not have. 0: not a module of four channels and 31 samples. */
static int mod_read(const unsigned char *mod, unsigned long length, int *orders) {
  const unsigned char *id = mod + 1080;
  int patterns = 0, stops = 0, i, noise, star, pro;
  unsigned long at;
  if (length < MOD_HEADER + 1024) return 0;
  pro = !memcmp(id, "M.K.", 4) || !memcmp(id, "M!K!", 4) || !memcmp(id, "NSMS", 4) || !memcmp(id, "LARD", 4) || !memcmp(id, "PATT", 4);
  star = !memcmp(id, "FLT4", 4);
  noise = !memcmp(id, "N.T.", 4) || !memcmp(id, "M&K!", 4) || !memcmp(id, "FEST", 4);
  if (!pro && !star && !noise && memcmp(id, "4CHN", 4)) return 0;
  *orders = mod[950] == 129 && pro ? 127 : mod[950];
  if (!*orders || *orders > 128) return 0;
  for (i = 0; i < 128; i++) if (mod[952 + i] >= patterns) patterns = mod[952 + i] + 1;
  at = MOD_HEADER + patterns * 1024ul;
  if (patterns > MOD_PATTERNS || at > length) return 0;

  memset(g_mod_samples, 0, sizeof g_mod_samples);
  for (i = 1; i <= MOD_SAMPLES; i++) {
    const unsigned char *h = mod + 20 + (i - 1) * 30 + 22;
    mod_sample *s = g_mod_samples + i;
    s->at = at;
    s->length = w16(h) * 2ul;
    s->have = length - at < s->length ? length - at : s->length;
    at += s->have;
    s->fine = h[2] & 15;
    s->volume = h[3] > 64 ? 64 : h[3];
    s->start = w16(h + 4) * 2ul;
    s->loop = w16(h + 6) * 2ul;
    if (s->loop > 2 && s->start + s->loop > s->length && s->start / 2 + s->loop <= s->length) s->start /= 2;
    if (s->loop < 2) s->loop = 2;
    if (s->start + s->loop > 131070) {
      s->start = 0;
      s->loop = 2;
    }
    if (s->length && s->loop > 2 && s->start + s->loop > s->length) s->length = s->start + s->loop;
  }

  for (i = 0; i < patterns * MOD_ROWS * 4; i++) {
    const unsigned char *p = mod + MOD_HEADER + i * 4ul;
    unsigned command = p[2] & 15, param = p[3];
    if (noise && command == 13) param = 0;
    if (noise && command == 15 && !param) command = 0;
    if (star && command == 14) command = param = 0;
    if (star && command == 15 && param > 31) param = 31;
    if (!pro && command == 14 && (param >> 4 == 8 || param >> 4 == 15)) command = param = 0;
    if (command == 15 && !param) stops++;
    g_mod_in[i][0] = p[0] & 15;
    g_mod_in[i][1] = p[1];
    g_mod_in[i][2] = ((p[0] & 0xF0) | p[2] >> 4) & 31;
    g_mod_in[i][3] = (unsigned char)command;
    g_mod_param[i] = (unsigned char)param;
  }
  for (i = 0; stops > 7 && i < patterns * MOD_ROWS * 4; i++) if (g_mod_in[i][3] == 15 && !g_mod_param[i]) g_mod_in[i][3] = 0;
  return patterns;
}

static void mod_name(unsigned char *out, const unsigned char *from, int size) {
  int i;
  while (size && !from[size - 1]) size--;
  for (i = 0; i < size; i++) out[i] = from[i] < 32 || from[i] > 126 ? ' ' : from[i];
}

/**
 * The module as a song; `out` NULL only measures. `reports`: the number of reports, `report` NULL or room for them
 * (MOD_REPORT bytes each). 0: the file is not a module of four channels and 31 samples.
 */
unsigned long hy_wasm_from_mod(const unsigned char *mod, unsigned long length, unsigned char *out, int *reports, unsigned char *report) {
  static const unsigned char head[] = { 'H', 'Y', 'B', '1', 0, 1, 0, 5, 0, 124, 572 >> 8, 572 & 255, 2 };
  int orders = 0, count = 1, found = 0, i, k;
  const int patterns = mod_read(mod, length, &orders);
  const int cells = patterns * MOD_ROWS * 4;
  unsigned long end = HEADER, at, table;
  *reports = 0;
  if (!patterns) return 0;

  memset(g_mod_seen, 0, sizeof g_mod_seen);
  memset(g_mod_kinds, 0, sizeof g_mod_kinds);
  mod_walk(mod + 952, orders);
  for (i = 0; i < cells; i += 4) {
    mod_channel fresh[4];
    if (g_mod_seen[i]) continue;
    memset(fresh, 0, sizeof fresh); /* never played: nothing before it */
    for (k = 0; k < 4; k++) fresh[k].note = -1;
    mod_row(i, fresh, 6, orders);
  }

  for (i = 1; i <= MOD_SAMPLES; i++) {
    const mod_sample *s = g_mod_samples + i;
    if (s->length || mod[20 + (i - 1) * 30]) count = i;
    if (s->have < w16(mod + 20 + (i - 1) * 30 + 22) * 2ul) {
      if (report) {
        memset(report + found * MOD_REPORT, 0, MOD_REPORT);
        report[found * MOD_REPORT] = MR_SAMPLE;
        report[found * MOD_REPORT + 1] = (unsigned char)i;
      }
      found++;
    }
  }
  for (i = 0; i < cells; i++) {
    if (g_mod_cells[i][1] > count) count = g_mod_cells[i][1];
    for (k = 0; k < MR_KINDS; k++) {
      if (!(g_mod_kinds[i] >> k & 1)) continue;
      if (report) {
        unsigned char *r = report + found * MOD_REPORT;
        r[0] = (unsigned char)k;
        r[1] = (unsigned char)(i / (MOD_ROWS * 4));
        r[2] = (unsigned char)(i / 4 % MOD_ROWS);
        r[3] = (unsigned char)(i & 3);
        r[4] = g_mod_in[i][3];
        r[5] = g_mod_param[i];
      }
      found++;
    }
  }
  *reports = found;

  if (out) {
    memset(out, 0, HEADER);
    memcpy(out, head, sizeof head);
    out[0x10] = 4;
    out[0x11] = (unsigned char)count;
    out[0x18] = 6;
    put32(out, 0x12, (unsigned long)patterns << 16 | (unsigned long)orders);
    out[0x1A] = 572 >> 8; /* 125 beats a minute, as F7D */
    out[0x1B] = 572 & 255;
  }
  at = put(out, &end, 0, 4);
  put32(out, 0x20, at);
  for (i = 0; out && i < 4; i++) out[at + i] = (unsigned char)i;
  at = put(out, &end, 0, orders * 2ul);
  put32(out, 0x24, at);
  for (i = 0; out && i < orders; i++) out[at + i * 2 + 1] = mod[952 + i];
  table = put(out, &end, 0, count * 24ul);
  put32(out, 0x2C, table);
  for (i = 1; i <= count; i++) {
    const mod_sample *s = g_mod_samples + i;
    unsigned char *own = out ? out + table + (i - 1) * 24 : 0;
    /* A loop from the start is played behind the whole sample: ProTracker plays it all once, then the loop. */
    const unsigned long tail = !s->start && s->loop > 2 && s->loop < s->length ? s->loop : 0;
    const unsigned long size = s->start ? s->start + s->loop : s->length + tail;
    at = put(out, &end, 0, PATCH);
    put32(out, table + (i - 1) * 24 + 4, at);
    if (own) {
      own[2] = 8287 >> 8; /* note 49 is period 428 */
      own[3] = 8287 & 255;
      out[at] = out[at + 10] = out[at + 15] = out[at + 20] = 255;
      out[at + 1] = 128;
      out[at + 3] = (unsigned char)((s->fine > 7 ? s->fine - 16 : s->fine) * 8);
      out[at + 13] = 49;
    }
    if (!s->length) continue;
    at = put(out, &end, 0, size + 1);
    put32(out, table + (i - 1) * 24 + 8, at);
    if (own) {
      const unsigned long loop = s->start || s->loop > 2 ? s->loop : 0;
      memcpy(out + at, mod + s->at, s->have < size ? s->have : size);
      if (tail) memcpy(out + at + s->length, out + at, tail);
      if (loop) out[at + size] = out[at + size - loop];
      put32(own, 12, size);
      put32(own, 16, loop ? size - loop : 0);
      put32(own, 20, loop);
    }
  }
  at = put(out, &end, 0, EFFECTS);
  put32(out, 0x30, at);
  if (out) out[at + 16] = 255;
  at = put(out, &end, 0, 32 + count * 24ul);
  put32(out, 0x34, at);
  if (out) {
    mod_name(out + at, mod, 20);
    for (i = 0; i < count; i++) mod_name(out + at + 32 + i * 24, mod + 20 + i * 30, 22);
  }
  table = put(out, &end, 0, patterns * 8ul);
  put32(out, 0x28, table);
  for (i = 0; i < patterns; i++) {
    put32(out, table + i * 8, put(out, &end, g_mod_cells[i * MOD_ROWS * 4], MOD_ROWS * 4 * 6));
    put32(out, table + i * 8 + 4, (unsigned long)MOD_ROWS << 16);
  }
  put32(out, 0x38, end);
  return end;
}
