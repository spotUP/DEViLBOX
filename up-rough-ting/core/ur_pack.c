/* ur_pack.c - see ur_pack.h. The file comes from the user's disk and may be anything: every length is checked. */
#include <stdarg.h>
#include <stdlib.h>
#include <string.h>

#include "ur_pack.h"
#define TINFL_HEADER_FILE_ONLY
#include "tinfl.c"

#define HEAD 4096u          /* of a WAV: enough for its chunks in front of the sound */
#define BIGGEST 0x10000000u /* 256 MB unpacked: no entry of a pack comes near */

struct ur_entry { const char *name; int name_length; const ur_u8 *data; ur_u32 packed, size, crc; int deflated, checked; };

#define ANY 2000000000
const ur_effect ur_effects[UR_EFFECTS] = {
  {"", {{0, 0, 0}}},
  {"HIGHPASS", {{"cutoff", 0, UR_ONE}}},
  {"LOWPASS", {{"cutoff", 0, UR_ONE}}},
  {"DIST", {{"amount", 0, 40 * UR_ONE}, {"lowpass-cutoff", 0, UR_ONE}, {"highpass-cutoff", 0, UR_ONE}, {"mix", 0, UR_ONE}}},
  {"SSB", {{"frequency", -20000 * UR_ONE, 20000 * UR_ONE}}},
  {"RING", {{"frequency", 0, 20000 * UR_ONE}, {"mix", 0, UR_ONE}}},
  {"REVERB", {{"dry-level", 0, UR_ONE}, {"wet-level", 0, UR_ONE}, {"time", 0, UR_ONE}, {"spring-mix", 0, UR_ONE}, {"highpass-cutoff", 0, UR_ONE}}},
  {"HARMONY", {{"dry-level", 0, UR_ONE}, {"pitch", UR_ONE / 2, 2 * UR_ONE}}},
  {"DELAY", {{"time", 0, 11 * UR_ONE / 10}, {"lowpass-cutoff", 0, UR_ONE}, {"highpass-cutoff", 0, UR_ONE}, {"wet-level", 0, UR_ONE},
    {"dry-level", 0, UR_ONE}, {"echo", 0, UR_ONE}, {"cross-feed", 0, UR_ONE}, {"balance", 0, UR_ONE}}},
  {"BALANCE", {{"balance", -ANY, ANY}}}, /* no range is published */
  {"SAMPLE", {{"speed", 0, 4 * UR_ONE}, {"pitch", -24 * UR_ONE, 24 * UR_ONE}, {"level", 0, UR_ONE}, {"balance", 0, UR_ONE}}},
};
static const ur_effect lfo_params = {"LFO", {{"depth", -ANY, ANY}, {"speed", 0, ANY}, {"phase", -ANY, ANY}}};

/* ---- notices ---- */

/* Strings up to a null pointer, as one line. A line that is there already is not written again. */
static void say(ur_pack *p, ...) {
  va_list list;
  const char *s;
  int start = p->notice_length, n = start, i, length;
  va_start(list, p);
  while ((s = va_arg(list, const char *)) != 0) {
    int more = (int)strlen(s);
    if (n + more + 2 > p->notice_room) {
      int room = (n + more + 2) * 2;
      char *bigger = (char *)realloc(p->notices, (size_t)room);
      if (!bigger) { p->failed = 1; break; }
      p->notices = bigger;
      p->notice_room = room;
    }
    memcpy(p->notices + n, s, (size_t)more);
    n += more;
  }
  va_end(list);
  if (!p->notices) return;
  if (p->failed) { p->notices[start] = 0; return; }
  for (i = start; i < n; i++) if ((ur_u8)p->notices[i] < 32) p->notices[i] = ' ';
  length = n - start;
  for (i = 0; i + length < start; i++)
    if ((i == 0 || p->notices[i - 1] == '\n') && p->notices[i + length] == '\n' && !memcmp(p->notices + i, p->notices + start, (size_t)length)) {
      p->notices[start] = 0;
      return;
    }
  p->notices[n++] = '\n';
  p->notices[n] = 0;
  p->notice_length = n;
}

/* A number as text; four can be in use at once. */
static const char *text(int value) {
  static char ring[4][12];
  static int at;
  char *s = ring[at = (at + 1) & 3] + 11;
  ur_u32 v = value < 0 ? 0u - (ur_u32)value : (ur_u32)value;
  *s = 0;
  do *--s = (char)('0' + v % 10); while (v /= 10);
  if (value < 0) *--s = '-';
  return s;
}

/* ---- JSON ---- */

typedef struct { const ur_u8 *at, *end; int bad; } json;

static int peek(json *j) {
  while (j->at < j->end && (*j->at == ' ' || *j->at == '\t' || *j->at == '\n' || *j->at == '\r')) j->at++;
  return j->at < j->end && !j->bad ? *j->at : -1;
}

static int take(json *j, int c) {
  if (peek(j) != c) return 0;
  j->at++;
  return 1;
}

/* A string as UTF-8, cut to `room`. */
static int string(json *j, char *out, int room) {
  int n = 0;
  if (!take(j, '"')) { j->bad = 1; return 0; }
  while (j->at < j->end && *j->at != '"') {
    ur_u8 made[4];
    int count = 1, i;
    made[0] = *j->at++;
    if (made[0] == '\\') {
      if (j->at >= j->end) break;
      made[0] = *j->at++;
      switch (made[0]) {
        case 'n': case 'r': case 't': case 'b': case 'f': made[0] = ' '; break;
        case 'u': {
          ur_u32 code = 0;
          for (i = 0; i < 4; i++) {
            int c = j->at < j->end ? *j->at++ : 'x';
            c = c >= '0' && c <= '9' ? c - '0' : (c | 32) >= 'a' && (c | 32) <= 'f' ? (c | 32) - 'a' + 10 : -1;
            if (c < 0) { j->bad = 1; return 0; }
            code = code << 4 | (ur_u32)c;
          }
          if (code >= 0xD800 && code < 0xE000) code = '?'; /* shortcut: no characters past 0xFFFF; only names and comments can hold them */
          if (code < 0x80) made[0] = (ur_u8)code;
          else if (code < 0x800) { made[0] = (ur_u8)(0xC0 | code >> 6); made[1] = (ur_u8)(0x80 | (code & 63)); count = 2; }
          else { made[0] = (ur_u8)(0xE0 | code >> 12); made[1] = (ur_u8)(0x80 | (code >> 6 & 63)); made[2] = (ur_u8)(0x80 | (code & 63)); count = 3; }
          break;
        }
        default: break;
      }
    }
    for (i = 0; i < count; i++) if (n + 1 < room) out[n++] = (char)made[i];
  }
  if (n + 1 >= room) while (n && ((ur_u8)out[n - 1] & 0xC0) == 0x80) n--; /* no half character at the cut */
  if (n && (ur_u8)out[n - 1] >= 0xC0) n--;
  if (room) out[n] = 0;
  if (!take(j, '"')) { j->bad = 1; return 0; }
  return 1;
}

static void skip(json *j, int depth) {
  char dummy[2];
  int c = peek(j), close = c == '{' ? '}' : ']';
  if (depth > 32) { j->bad = 1; return; }
  if (c == '"') { string(j, dummy, 2); return; }
  if (c == '{' || c == '[') {
    j->at++;
    if (take(j, close)) return;
    do {
      if (c == '{') { string(j, dummy, 2); if (!take(j, ':')) j->bad = 1; }
      skip(j, depth + 1);
    } while (!j->bad && take(j, ','));
    if (!take(j, close)) j->bad = 1;
    return;
  }
  { const ur_u8 *start = j->at;
    while (j->at < j->end && ((*j->at >= '0' && *j->at <= '9') || (*j->at >= 'a' && *j->at <= 'z') || *j->at == '-' || *j->at == '+' || *j->at == '.' || *j->at == 'E')) j->at++;
    if (j->at == start) j->bad = 1; }
}

/* A number times 10000, rounded to that; 0 when the value is something else, which is passed. */
static int number(json *j, int *out) {
  unsigned long long v = 0;
  int minus = 0, exponent = 4, digits = 0, seen = 0, c = peek(j), wide = 0;
  if (c != '-' && (c < '0' || c > '9')) { skip(j, 0); return 0; }
  if (c == '-') { minus = 1; j->at++; }
  for (; j->at < j->end; j->at++) {
    c = *j->at;
    if (c == '.' && !seen) { seen = 1; continue; }
    if (c < '0' || c > '9') break;
    digits++;
    if (v < 100000000000000ULL) { v = v * 10 + (unsigned)(c - '0'); if (seen) exponent--; }
    else if (!seen) exponent++;
  }
  if (!digits) { j->bad = 1; return 0; }
  if (j->at < j->end && (*j->at | 32) == 'e') {
    int sign = 1, e = 0;
    j->at++;
    if (j->at < j->end && (*j->at == '-' || *j->at == '+')) { if (*j->at == '-') sign = -1; j->at++; }
    for (; j->at < j->end && *j->at >= '0' && *j->at <= '9'; j->at++) if (e < 1000) e = e * 10 + *j->at - '0';
    exponent += sign * e;
  }
  for (; exponent > 0 && v; exponent--) { v *= 10; if (v > ANY) { wide = 1; break; } }
  for (; exponent < -1 && v; exponent++) v /= 10;
  if (exponent == -1) v = (v + 5) / 10;
  if (wide || v > ANY) v = ANY;
  *out = minus ? -(int)v : (int)v;
  return 1;
}

/* The next key of the object whose { is taken; 0 at its end. `first` starts at 1. */
static int key(json *j, char *out, int room, int *first) {
  if (*first) { *first = 0; if (take(j, '}')) return 0; }
  else if (!take(j, ',')) { if (!take(j, '}')) j->bad = 1; return 0; }
  if (!string(j, out, room) || !take(j, ':')) { j->bad = 1; return 0; }
  return 1;
}

static int item(json *j, int *first) {
  if (*first) { *first = 0; return !take(j, ']') && !j->bad; }
  if (take(j, ',')) return 1;
  if (!take(j, ']')) j->bad = 1;
  return 0;
}

static int same(const char *a, const char *b, int n) { /* case ignored */
  int i;
  for (i = 0; i < n; i++) {
    int x = (ur_u8)a[i], y = (ur_u8)b[i];
    if (x >= 'A' && x <= 'Z') x |= 32;
    if (y >= 'A' && y <= 'Z') y |= 32;
    if (x != y) return 0;
  }
  return 1;
}
static int equal(const char *a, const char *b) { return strlen(a) == strlen(b) && same(a, b, (int)strlen(a)); }

/* ---- zip ---- */

static ur_u32 le16(const ur_u8 *p) { return p[0] | (ur_u32)p[1] << 8; }
static ur_u32 le32(const ur_u8 *p) { return le16(p) | le16(p + 2) << 16; }

static ur_u32 crc32_of(const ur_u8 *p, ur_u32 n) {
  static ur_u32 table[256];
  ur_u32 i, c = 0xFFFFFFFFu;
  if (!table[1])
    for (i = 0; i < 256; i++) {
      ur_u32 v = i;
      int k;
      for (k = 0; k < 8; k++) v = v & 1 ? v >> 1 ^ 0xEDB88320u : v >> 1;
      table[i] = v;
    }
  for (i = 0; i < n; i++) c = table[(c ^ p[i]) & 255] ^ c >> 8;
  return ~c;
}

/* The first `want` bytes of an entry, to be freed; 0 when it is damaged. A whole entry is checked. */
static ur_u8 *unpack(const struct ur_entry *e, ur_u32 want) {
  ur_u32 n = want < e->size ? want : e->size;
  ur_u8 *out = (ur_u8 *)malloc((size_t)n + 1);
  if (!out) return 0;
  if (!e->deflated) memcpy(out, e->data, n);
  else {
    tinfl_decompressor *d = (tinfl_decompressor *)malloc(sizeof *d);
    size_t in = e->packed, made = n;
    int status;
    if (!d) { free(out); return 0; }
    tinfl_init(d);
    status = tinfl_decompress(d, e->data, &in, out, out, &made, TINFL_FLAG_USING_NON_WRAPPING_OUTPUT_BUF);
    free(d);
    if (made != n || (status != TINFL_STATUS_DONE && (n == e->size ? n != 0 : status != TINFL_STATUS_HAS_MORE_OUTPUT))) { free(out); return 0; }
  }
  if (n == e->size && e->checked && crc32_of(out, n) != e->crc) { free(out); return 0; }
  out[n] = 0;
  return out;
}

static void entry_name(const struct ur_entry *e, char *out, int room, int whole) {
  int start = 0, i, n;
  if (!whole) for (i = 0; i < e->name_length; i++) if (e->name[i] == '/') start = i + 1;
  n = e->name_length - start;
  if (n > room - 1) n = room - 1;
  memcpy(out, e->name + start, (size_t)n);
  out[n] = 0;
}

static int ends(const struct ur_entry *e, const char *tail) {
  int n = (int)strlen(tail);
  return e->name_length >= n && same(e->name + e->name_length - n, tail, n);
}

/* Folders, and the side files macOS puts in a zip, are no part of a pack. */
static int aside(const struct ur_entry *e) {
  char base[4];
  if (!e->name_length || e->name[e->name_length - 1] == '/') return 1;
  if (e->name_length > 9 && !memcmp(e->name, "__MACOSX/", 9)) return 1;
  entry_name(e, base, 4, 0);
  return (base[0] == '.' && base[1] == '_') || ends(e, ".DS_Store");
}

static int read_zip(ur_pack *p) {
  const ur_u8 *f = p->file;
  ur_u32 n = p->length, end, at, i, count;
  char name[UR_NAME];
  if (n < 22) return 0;
  for (end = n - 22;; end--) {
    if (le32(f + end) == 0x06054b50u) break;
    if (!end || n - end > 22 + 65535) return 0;
  }
  count = le16(f + end + 10);
  at = le32(f + end + 16);
  if (count == 0xFFFF || at == 0xFFFFFFFFu) { say(p, "This zip is of the 64-bit kind, which is not read.", (char *)0); return 1; }
  p->entry = (struct ur_entry *)calloc(count + 1, sizeof *p->entry);
  if (!p->entry) { p->failed = 1; return 1; }
  for (i = 0; i < count; i++) {
    struct ur_entry *e = p->entry + p->entries;
    ur_u32 names, method, flags, local, data;
    if (at > end || end - at < 46 || le32(f + at) != 0x02014b50u) break;
    names = le16(f + at + 28);
    if (end - at - 46 < names) break;
    flags = le16(f + at + 8);
    method = le16(f + at + 10);
    e->crc = le32(f + at + 16);
    e->packed = le32(f + at + 20);
    e->size = le32(f + at + 24);
    e->name = (const char *)f + at + 46;
    e->name_length = (int)names;
    local = le32(f + at + 42);
    at += 46 + names + le16(f + at + 30) + le16(f + at + 32);
    if (aside(e)) continue;
    entry_name(e, name, UR_NAME, 0);
    if (flags & 1) { say(p, name, ": locked with a password, not read.", (char *)0); continue; }
    if (method != 0 && method != 8) { say(p, name, ": packed with method ", text((int)method), ", which is not read.", (char *)0); continue; }
    if (local > n || n - local < 30 || le32(f + local) != 0x04034b50u) { say(p, name, ": damaged in the zip, not read.", (char *)0); continue; }
    data = 30 + le16(f + local + 26) + le16(f + local + 28);
    if (n - local < data || n - local - data < e->packed || e->size > BIGGEST || (method == 0 && e->size != e->packed)) {
      say(p, name, ": damaged in the zip, not read.", (char *)0);
      continue;
    }
    e->data = f + local + data;
    e->deflated = method == 8;
    e->checked = 1;
    p->entries++;
  }
  if (i < count) say(p, "The list of files in the zip is damaged; files are missing.", (char *)0);
  return 1;
}

/* ---- WAV ---- */

typedef struct { ur_u32 data, length; int format; } wav;

/* A whole number out of `v` times 10000, or `none` with a notice. */
static int whole(ur_pack *p, const char *who, const char *what, int v, int low, int high, int none) {
  if (v % UR_ONE || v / UR_ONE < low || v / UR_ONE > high) {
    say(p, who, ": ", what, " is not a whole number from ", text(low), " to ", text(high), ", left out.", (char *)0);
    return none;
  }
  return v / UR_ONE;
}

static void read_region(ur_pack *p, json *j, ur_sound *s) {
  static const char *const names[] = {"sample.start", "sample.end", "sample.lokey", "sample.hikey", "sound.rootnote", "sound.loopstart", "sound.loopend"};
  char k[UR_NAME];
  int first = 1, v, i, value[7] = {0, 0, 0, 127, 60, 0, 0}, have = 0;
  if (!take(j, '{')) { skip(j, 0); return; }
  while (key(j, k, UR_NAME, &first)) {
    for (i = 0; i < 7 && strcmp(k, names[i]); i++) {}
    if (i == 7) { say(p, s->name, ": unknown entry \"", k, "\" of a key zone, left out.", (char *)0); skip(j, 0); continue; }
    /* frames times 10000 can pass an int: read as text of digits */
    { ur_u32 n = 0; int digits = 0; peek(j);
      if (i > 4 && j->end - j->at > 2 && j->at[0] == '-' && j->at[1] == '1' && (j->at[2] == ',' || j->at[2] == '}')) { j->at += 2; continue; } /* -1: no loop */
      while (j->at < j->end && *j->at >= '0' && *j->at <= '9' && n < 100000000u) { n = n * 10 + *j->at++ - '0'; digits++; }
      if (!digits || (j->at < j->end && *j->at != ',' && *j->at != '}' && *j->at != ' ')) { number(j, &v); say(p, s->name, ": ", k, " of a key zone is not a whole number, left out.", (char *)0); continue; }
      value[i] = (int)n; have |= 1 << i; }
  }
  if (j->bad) return;
  if ((have & 31) != 31 || value[0] >= value[1] || value[1] > s->frames || value[2] > value[3] || value[3] > 127 || value[4] > 127) {
    say(p, s->name, ": a key zone is not complete or outside the sound, left out.", (char *)0);
    return;
  }
  if (s->regions == UR_REGIONS) { say(p, s->name, ": more than ", text(UR_REGIONS), " key zones, the rest is left out.", (char *)0); return; }
  if (value[5] >= value[6] || value[5] < value[0] || value[6] > value[1]) value[5] = value[6] = 0;
  memcpy(&s->region[s->regions++], value, sizeof value);
}

/* The readable settings a .pak keeps in its WAVs. */
static void read_settings(ur_pack *p, json *j, ur_sound *s) {
  char k[UR_NAME], t[UR_NAME];
  int first = 1, v;
  if (!take(j, '{')) { j->bad = 1; return; }
  while (key(j, k, UR_NAME, &first)) {
    if (!strcmp(k, "regions")) {
      int one = 1;
      if (!take(j, '[')) { skip(j, 0); continue; }
      while (item(j, &one)) read_region(p, j, s);
    } else if (!strcmp(k, "sound.playmode") || !strcmp(k, "time.mode") || !strcmp(k, "sample.mode")) {
      if (peek(j) != '"') { skip(j, 0); t[0] = 0; } else string(j, t, UR_NAME);
      if (k[1] == 'o') {
        s->mode = !strcmp(t, "oneshot") ? UR_MODE_ONESHOT : !strcmp(t, "key") ? UR_MODE_KEY : !strcmp(t, "legato") ? UR_MODE_LEGATO : !strcmp(t, "loop") ? UR_MODE_LOOP : UR_NONE;
        if (s->mode != UR_NONE) continue;
      } else if (k[0] == 't') {
        s->timed = !strcmp(t, "bpm");
        if (s->timed || !strcmp(t, "off")) continue;
      } else if (!strcmp(t, "single") || !strcmp(t, "multi")) continue;
      say(p, s->name, ": ", k, " \"", t, "\" is not known, left out.", (char *)0);
    } else {
      int *to = 0, low = 0, high = 255;
      if (!strcmp(k, "sound.rootnote")) { to = &s->root; high = 127; }
      else if (!strcmp(k, "sound.amplitude")) { to = &s->amplitude; high = 200; }
      else if (!strcmp(k, "envelope.attack")) to = &s->attack;
      else if (!strcmp(k, "envelope.release")) to = &s->release;
      else if (!strcmp(k, "sound.slices")) { to = &s->slices; high = 64; } /* our own, not of the box */
      else if (!strcmp(k, "sound.pan")) { low = -16; high = 16; }
      else if (strcmp(k, "sound.pitch") && strcmp(k, "sound.bpm")) { say(p, "Settings of a sound: \"", k, "\" is not known, left out.", (char *)0); skip(j, 0); continue; }
      if (!number(j, &v)) { say(p, s->name, ": ", k, " is not a number, left out.", (char *)0); continue; }
      if (to) *to = whole(p, s->name, k, v, low, high, *to);
      else if (!strcmp(k, "sound.pan")) { s->pan = whole(p, s->name, k, v, low, high, 0); s->has_pan = 1; }
      else if (!strcmp(k, "sound.bpm")) {
        if (v < UR_ONE || v > 1000 * UR_ONE) say(p, s->name, ": a tempo outside 1 to 1000 is left out.", (char *)0);
        else s->tempo = (v + 50) / 100;
      } else if (v < -12 * UR_ONE || v > 12 * UR_ONE) say(p, s->name, ": sound.pitch outside -12 to 12 is left out.", (char *)0);
      else { s->pitch = v / 100; s->has_pitch = 1; } /* cents */
    }
  }
}

/* The single float of an acid chunk, as hundredths; 0 when it is no usable tempo. */
static int tempo_of(const ur_u8 *b) {
  ur_u32 v = le32(b), mantissa = (v & 0x7FFFFF) | 0x800000;
  int shift = 150 - (int)(v >> 23 & 255);
  if (v >> 31 || shift < 14 || shift > 23) return 0; /* 1 to 1023 */
  return (int)(((unsigned long long)mantissa * 100 + (1u << (shift - 1))) >> shift);
}

/* Walks the chunks of `have` bytes of a WAV of `size` bytes: 1 read, 0 no usable WAV (why in `notices`), -1 needs the whole file. */
static int walk(ur_pack *p, const ur_u8 *b, ur_u32 have, ur_u32 size, ur_sound *s, wav *w) {
  ur_u32 at = 12, align = 0;
  const ur_u8 *settings = 0, *smpl = 0, *acid = 0;
  ur_u32 settings_length = 0, smpl_length = 0;
  memset(w, 0, sizeof *w);
  if (have < 12 || memcmp(b, "RIFF", 4) || memcmp(b + 8, "WAVE", 4)) {
    if (s) say(p, s->name, ": not a WAV file, not read.", (char *)0);
    return 0;
  }
  while (size - at >= 8 && at < size) {
    ur_u32 n, room;
    const ur_u8 *c = b + at + 8;
    if (have < at + 8) return -1;
    n = le32(b + at + 4);
    room = size - at - 8;
    if (!memcmp(b + at, "data", 4)) {
      if (!w->data) {
        w->data = at + 8;
        w->length = n < room ? n : room;
        if (n > room && s) say(p, s->name, ": the file is cut short, the sound ends early.", (char *)0);
      }
      if (n >= room) break;
    } else {
      if (n > room) n = room;
      if (have < at + 8 + n) return -1;
      if (!memcmp(b + at, "fmt ", 4) && n >= 16 && !w->format) {
        w->format = (int)le16(c);
        if (w->format == 0xFFFE && n >= 26) w->format = (int)le16(c + 24);
        align = le16(c + 12);
        if (s) {
          s->channels = (int)le16(c + 2);
          s->rate = (int)(le32(c + 4) & 0x7FFFFFFF);
          s->bits = (int)le16(c + 14);
          s->is_float = w->format == 3;
        }
      } else if (!memcmp(b + at, "smpl", 4)) { smpl = c; smpl_length = n; }
      else if (!memcmp(b + at, "acid", 4) && n >= 24) acid = c;
      else if (!memcmp(b + at, "LIST", 4) && n >= 4 && !memcmp(c, "INFO", 4)) {
        ur_u32 q = 4;
        while (n - q >= 8 && q < n) {
          ur_u32 m = le32(c + q + 4);
          if (m > n - q - 8) m = n - q - 8;
          if (!memcmp(c + q, "TNGE", 4)) { settings = c + q + 8; settings_length = m; }
          q += 8 + m + (m & 1);
        }
      }
    }
    if (n >= room) break;
    at += 8 + n + (n & 1);
  }
  if (!s) return 1;
  if (!w->format || !w->data) { say(p, s->name, ": a WAV without sound, not read.", (char *)0); return 0; }
  if (!((w->format == 1 && (s->bits == 8 || s->bits == 16 || s->bits == 24 || s->bits == 32)) || (w->format == 3 && s->bits == 32))
      || s->channels < 1 || s->channels > 2 || s->rate < 1000 || s->rate > 192000 || align != (ur_u32)(s->channels * s->bits / 8)) {
    say(p, s->name, ": a kind of WAV that is not read (format ", text(w->format), ", ", text(s->bits), " bit, ", text(s->channels), " channels).", (char *)0);
    return 0;
  }
  s->frames = (int)(w->length / align);
  if (!s->frames) { say(p, s->name, ": a WAV without sound, not read.", (char *)0); return 0; }
  if (smpl && smpl_length >= 36 && le32(smpl + 12) < 128) {
    s->root = (int)le32(smpl + 12);
    if (le32(smpl + 28) && smpl_length >= 60) {
      ur_u32 from = le32(smpl + 44), to = le32(smpl + 48);
      if (from < to && to < (ur_u32)s->frames) { s->loopstart = (int)from; s->loopend = (int)to + 1; }
    }
  }
  if (acid) s->tempo = tempo_of(acid + 20);
  if (settings) {
    json j;
    j.at = settings; j.end = settings + settings_length; j.bad = 0;
    read_settings(p, &j, s);
    if (j.bad) say(p, s->name, ": its settings are damaged; what could be read is used.", (char *)0);
  }
  return 1;
}

static ur_sound *add_sound(ur_pack *p, int entry) {
  const struct ur_entry *e = p->entry + entry;
  ur_sound *s = p->sound + p->sounds;
  ur_u32 have = e->size < HEAD ? e->size : HEAD;
  ur_u8 *b = 0;
  int ok = -1, notices = p->notice_length;
  wav w;
  for (;;) {
    memset(s, 0, sizeof *s);
    entry_name(e, s->name, UR_NAME, 0);
    s->entry = entry;
    s->slot = s->number = s->slices = s->mode = s->root = s->amplitude = s->attack = s->release = UR_NONE;
    b = unpack(e, have);
    if (!b) break;
    ok = walk(p, b, have, e->size, s, &w);
    free(b);
    if (ok >= 0 || have == e->size) break;
    p->notice_length = notices; /* said again by the second look */
    if (p->notices) p->notices[notices] = 0;
    have = e->size;
  }
  if (!b) say(p, s->name, ": damaged in the zip, not read.", (char *)0);
  if (!b || ok != 1) return 0;
  p->sounds++;
  return s;
}

int ur_pack_read(const ur_pack *p, int sound, short *out) {
  const ur_sound *s;
  ur_u8 *b;
  const ur_u8 *q;
  wav w;
  int i, n;
  if (!p || sound < 0 || sound >= p->sounds) return 0;
  s = p->sound + sound;
  b = unpack(p->entry + s->entry, 0xFFFFFFFFu);
  if (!b) return 0;
  walk(0, b, p->entry[s->entry].size, p->entry[s->entry].size, 0, &w);
  q = b + w.data;
  n = s->frames * s->channels;
  for (i = 0; i < n; i++) {
    if (s->is_float) {
      ur_u32 v = le32(q);
      int shift = 135 - (int)(v >> 23 & 255), m; /* 1.0 is 32768 */
      m = shift > 24 ? 0 : shift < 9 ? 32768 : (int)(((v & 0x7FFFFF) | 0x800000) >> shift);
      if ((v & 0x7FFFFFFF) > 0x7F800000) m = 0; /* not a number */
      out[i] = (short)(v >> 31 ? -m : m > 32767 ? 32767 : m);
    } else if (s->bits == 8) out[i] = (short)((*q - 128) * 256);
    else out[i] = (short)le16(q + s->bits / 8 - 2);
    q += s->bits / 8;
  }
  free(b);
  return 1;
}

/* ---- config.json ---- */

typedef struct { int row, depth, seen, lfo; char param[UR_NAME]; } aim;

/* Reads the parts of handle, shake and lfo; the row is looked up when the whole preset is read. */
static void read_aim(ur_pack *p, json *j, const char *who, const char *what, aim *a, ur_preset *lfo) {
  char k[UR_NAME], t[UR_NAME];
  int first = 1, v;
  a->row = UR_NONE; a->depth = 0; a->seen = 1; a->lfo = 0; a->param[0] = 0;
  if (!take(j, '{')) { say(p, who, ": ", what, " is not readable, left out.", (char *)0); skip(j, 0); a->seen = 0; return; }
  while (key(j, k, UR_NAME, &first)) {
    int text_value = peek(j) == '"';
    if (text_value) string(j, t, UR_NAME);
    if (!strcmp(k, "param") && text_value) strcpy(a->param, t);
    else if (!lfo && !strcmp(k, "target") && text_value && !strcmp(t, "lfo")) a->lfo = 1;
    else if (lfo && !strcmp(k, "shape") && text_value) {
      lfo->shape = !strcmp(t, "sine") ? UR_SHAPE_SINE : !strcmp(t, "square") ? UR_SHAPE_SQUARE : !strcmp(t, "sawtooth") ? UR_SHAPE_SAWTOOTH : !strcmp(t, "random") ? UR_SHAPE_RANDOM : UR_NONE;
      if (lfo->shape == UR_NONE) { say(p, who, ": LFO shape \"", t, "\" is not known, the LFO is left out.", (char *)0); a->seen = 0; }
    } else if (text_value) say(p, who, ": ", what, " has an unknown entry \"", k, "\", left out.", (char *)0);
    else if (!strcmp(k, "row") || !strcmp(k, "depth") || (lfo && (!strcmp(k, "speed") || !strcmp(k, "phase")))) {
      if (!number(j, &v)) say(p, who, ": ", k, " of ", what, " is not a number, left out.", (char *)0);
      else if (k[0] == 'r') a->row = whole(p, who, k, v, 0, 1000, UR_NONE);
      else if (k[0] == 'd') a->depth = v;
      else if (k[0] == 's') lfo->speed = v;
      else lfo->phase = v;
    } else { say(p, who, ": ", what, " has an unknown entry \"", k, "\", left out.", (char *)0); skip(j, 0); }
  }
}

static int find_param(const ur_effect *e, const char *name) {
  int i;
  for (i = 0; i < UR_VALUES && e->params[i].key; i++) if (!strcmp(e->params[i].key, name)) return i;
  return UR_NONE;
}

static void set_target(ur_pack *p, const char *who, const char *what, const aim *a, const ur_preset *preset, ur_target *t) {
  const ur_effect *e;
  t->row = t->param = UR_NONE; t->depth = 0; t->lfo = 0;
  if (!a->seen) return;
  if (a->lfo) e = &lfo_params;
  else if (a->row < 0 || a->row >= preset->rows) { say(p, who, ": ", what, " names a row that is not there, left out.", (char *)0); return; }
  else if (!preset->row[a->row].effect) { say(p, who, ": ", what, " moves an effect that is not known, left out.", (char *)0); return; }
  else e = ur_effects + preset->row[a->row].effect;
  t->param = find_param(e, a->param);
  if (t->param == UR_NONE) { say(p, who, ": ", what, " moves \"", a->param, "\", which ", e->name, " does not have, left out.", (char *)0); return; }
  t->row = a->lfo ? UR_NONE : a->row;
  t->depth = a->depth;
  t->lfo = a->lfo;
}

static void read_row(ur_pack *p, json *j, const char *who, ur_preset *preset) {
  /* The effect may stand behind its values: a first look finds it. */
  json look = *j;
  char k[UR_NAME], name[UR_NAME] = "";
  int first = 1, v, i;
  ur_row *r;
  const char *line = text(preset->rows + 1);
  if (preset->rows == UR_ROWS) { say(p, who, ": more than ", text(UR_ROWS), " effects, the rest is left out.", (char *)0); skip(j, 0); return; }
  r = preset->row + preset->rows++;
  memset(r, 0, sizeof *r);
  if (!take(&look, '{')) { say(p, who, ": row ", line, " is not readable, left out.", (char *)0); skip(j, 0); return; }
  while (key(&look, k, UR_NAME, &first)) {
    if (!strcmp(k, "effect") && peek(&look) == '"') string(&look, name, UR_NAME);
    else skip(&look, 0);
  }
  for (i = 1; i < UR_EFFECTS; i++) if (equal(name, ur_effects[i].name)) r->effect = i;
  if (!r->effect) { say(p, who, ": effect \"", name, "\" is not known, left out.", (char *)0); skip(j, 0); return; }
  take(j, '{');
  first = 1;
  while (key(j, k, UR_NAME, &first)) {
    const ur_effect *e = ur_effects + r->effect;
    if (!strcmp(k, "effect")) { skip(j, 0); continue; }
    i = find_param(e, k);
    if (i == UR_NONE && strcmp(k, "BUS")) { say(p, who, ": ", e->name, " has \"", k, "\", which is not known, left out.", (char *)0); skip(j, 0); continue; }
    if (!number(j, &v)) { say(p, who, ": ", e->name, " ", k, " is not a number, left out.", (char *)0); continue; }
    if (i == UR_NONE) { r->bus = whole(p, who, k, v, 1, 2, 0); continue; }
    if (v < e->params[i].low || v > e->params[i].high) {
      v = v < e->params[i].low ? e->params[i].low : e->params[i].high;
      say(p, who, ": ", e->name, " ", k, " is outside its range and is limited.", (char *)0);
    }
    r->values[i] = v;
    r->given |= 1 << i;
  }
}

static void read_preset(ur_pack *p, json *j, int index) {
  ur_preset made;
  aim handle, shake, lfo, trigger;
  char k[UR_NAME], who[UR_NAME + 16];
  json look = *j;
  int first = 1, pos = index, v;
  memset(&made, 0, sizeof made);
  handle.seen = shake.seen = lfo.seen = trigger.seen = 0;
  made.shape = UR_SHAPE_SINE;
  made.trigger = UR_NONE;
  strcpy(who, "Preset ");
  strcat(who, text(index + 1));
  if (!take(&look, '{')) { say(p, who, " is not readable, left out.", (char *)0); skip(j, 0); return; }
  while (key(&look, k, UR_NAME, &first)) { /* the name first: the notices use it */
    if (!strcmp(k, "name") && peek(&look) == '"') string(&look, made.name, UR_NAME);
    else skip(&look, 0);
  }
  if (made.name[0]) { strcat(who, " "); strncat(who, made.name, UR_NAME - 9); }
  take(j, '{');
  first = 1;
  while (key(j, k, UR_NAME, &first)) {
    if (!strcmp(k, "name")) skip(j, 0);
    else if (!strcmp(k, "comment") && peek(j) == '"') string(j, made.comment, UR_COMMENT);
    else if (!strcmp(k, "pos")) { if (number(j, &v)) pos = whole(p, who, "pos", v, 0, UR_PRESETS - 1, UR_NONE); }
    else if (!strcmp(k, "list")) {
      int one = 1;
      if (!take(j, '[')) { say(p, who, ": its list is not readable.", (char *)0); skip(j, 0); continue; }
      while (item(j, &one)) read_row(p, j, who, &made);
    } else if (!strcmp(k, "handle")) read_aim(p, j, who, "handle", &handle, 0);
    else if (!strcmp(k, "shake")) read_aim(p, j, who, "shake", &shake, 0);
    else if (!strcmp(k, "lfo")) read_aim(p, j, who, "lfo", &lfo, &made);
    else if (!strcmp(k, "trigger")) read_aim(p, j, who, "trigger", &trigger, 0);
    else { say(p, who, ": \"", k, "\" is not known, left out.", (char *)0); skip(j, 0); }
  }
  if (j->bad) return;
  if (pos < 0 || pos >= UR_PRESETS) { say(p, who, ": there are four preset positions; this one is left out.", (char *)0); return; }
  set_target(p, who, "handle", &handle, &made, &made.handle);
  set_target(p, who, "shake", &shake, &made, &made.shake);
  set_target(p, who, "lfo", &lfo, &made, &made.wobble);
  if (trigger.seen) {
    if (trigger.row >= 0 && trigger.row < made.rows && made.row[trigger.row].effect == UR_E_SAMPLE) made.trigger = trigger.row;
    else say(p, who, ": trigger does not name a SAMPLE row, left out.", (char *)0);
  }
  if (p->preset[pos].used) say(p, who, ": takes the position of an earlier preset.", (char *)0);
  made.used = 1;
  p->preset[pos] = made;
  p->kind |= UR_HAS_EFFECTS;
}

/* One entry of a samples list. `folder` is that of the config, `taken` marks the entries with a slot. */
static void read_listed(ur_pack *p, json *j, int index, const char *folder, int folder_length, ur_u8 *taken) {
  char k[UR_NAME], t[UR_NAME], file[UR_NAME * 4] = "", who[24];
  int first = 1, mode = UR_NONE, i;
  ur_sound *s;
  strcpy(who, "Sample ");
  strcat(who, text(index + 1));
  if (!take(j, '{')) { say(p, who, " is not readable, left out.", (char *)0); skip(j, 0); return; }
  while (key(j, k, UR_NAME, &first)) {
    if (!strcmp(k, "file") && peek(j) == '"') string(j, file, (int)sizeof file);
    else if (!strcmp(k, "playmode") && peek(j) == '"') {
      string(j, t, UR_NAME);
      mode = !strcmp(t, "oneshot") ? UR_MODE_ONESHOT : !strcmp(t, "hold") ? UR_MODE_HOLD : !strcmp(t, "startstop") ? UR_MODE_STARTSTOP : UR_NONE;
      if (mode == UR_NONE) say(p, who, ": play mode \"", t, "\" is not known, left out.", (char *)0);
    } else { say(p, who, ": \"", k, "\" is not known, left out.", (char *)0); skip(j, 0); }
  }
  if (j->bad) return;
  p->kind |= UR_HAS_LIST;
  for (i = 0; i < p->entries; i++) {
    const struct ur_entry *e = p->entry + i;
    int n = (int)strlen(file);
    if (n && e->name_length == folder_length + n && !memcmp(e->name, folder, (size_t)folder_length) && same(e->name + folder_length, file, n)) break;
  }
  if (i == p->entries) { say(p, who, ": the file \"", file, "\" is not in the pack.", (char *)0); return; }
  if (taken[i]) { say(p, who, ": the file \"", file, "\" is in the list twice; the first one counts.", (char *)0); return; }
  taken[i] = 1;
  s = add_sound(p, i);
  if (!s) return;
  s->mode = mode;
  if (index < UR_SLOTS) s->slot = index;
  else say(p, who, ": there are four voice slots; this one has none.", (char *)0);
}

static void read_config(ur_pack *p, int entry, ur_u8 *taken) {
  const struct ur_entry *e = p->entry + entry;
  ur_u8 *b = e->size > 0x100000u ? 0 : unpack(e, 0xFFFFFFFFu);
  json j;
  char k[UR_NAME];
  int first = 1, folder = e->name_length - 11;
  if (!b) { say(p, "config.json is damaged or too long, not read.", (char *)0); return; }
  j.at = b; j.end = b + e->size; j.bad = 0;
  if (e->size >= 3 && b[0] == 0xEF && b[1] == 0xBB && b[2] == 0xBF) j.at += 3;
  if (!take(&j, '{')) j.bad = 1;
  while (!j.bad && key(&j, k, UR_NAME, &first)) {
    int one = 1, n = 0;
    if (!strcmp(k, "name") && peek(&j) == '"') string(&j, p->name, UR_NAME);
    else if (!strcmp(k, "presets") && take(&j, '[')) while (item(&j, &one)) read_preset(p, &j, n++);
    else if (!strcmp(k, "samples") && take(&j, '[')) while (item(&j, &one)) read_listed(p, &j, n++, e->name, folder < 0 ? 0 : folder, taken);
    else { say(p, "config.json: \"", k, "\" is not known, left out.", (char *)0); skip(&j, 0); }
  }
  if (j.bad) say(p, "config.json is damaged after ", text((int)(j.at - b)), " characters; what stands before is used.", (char *)0);
  free(b);
}

/* meta.json of a .pak; 1 when it is one. */
static int read_meta(ur_pack *p, int entry) {
  const struct ur_entry *e = p->entry + entry;
  ur_u8 *b = e->size > 0x100000u ? 0 : unpack(e, 0xFFFFFFFFu);
  json j;
  char k[UR_NAME];
  int first = 1, version = 0, v;
  if (!b) return 0;
  j.at = b; j.end = b + e->size; j.bad = 0;
  if (take(&j, '{'))
    while (key(&j, k, UR_NAME, &first)) {
      if (!strcmp(k, "pak_version") && number(&j, &v)) version = v;
      else if (strcmp(k, "pak_version")) skip(&j, 0);
    }
  free(b);
  if (version && version != UR_ONE) say(p, "This .pak has version ", text(version / UR_ONE), "; only version 1 was studied.", (char *)0);
  return version != 0;
}

/* patterns/<a-d><01-99>: a head of 4 bytes (0, bars, number of records) or of 6 (1, bars, FF FF, number of records) and 8 bytes a
 * record: tick, pad times 8, key, velocity, length, and a byte nobody knows. 0 = a layout the sources do not agree on. */
static int read_pattern(ur_pack *p, ur_project *j, const ur_u8 *n, const ur_u8 *r, ur_u32 size, int *faders, int *odd) {
  ur_pattern *t;
  ur_pattern_note *notes;
  ur_u32 head, count, i;
  if (n[9] < 'a' || n[9] > 'd' || n[10] < '0' || n[10] > '9' || n[11] < '0' || n[11] > '9' || n[12] || (n[10] == '0' && n[11] == '0')) return 0;
  if (size >= 4 && r[0] == 0) { head = 4; count = le16(r + 2); }
  else if (size >= 6 && r[0] == 1 && r[2] == 0xFF && r[3] == 0xFF) { head = 6; count = le16(r + 4); }
  else return 0;
  if (!r[1] || size != head + 8 * count) return 0;
  t = (ur_pattern *)realloc(j->pattern, (size_t)(j->patterns + 1) * sizeof *t);
  if (t) j->pattern = t;
  notes = (ur_pattern_note *)realloc(j->note, (size_t)(j->notes + (int)count + 1) * sizeof *notes);
  if (notes) j->note = notes;
  if (!t || !notes) { p->failed = 1; return 0; }
  t += j->patterns++;
  t->group = n[9] - 'a';
  t->number = (n[10] - '0') * 10 + n[11] - '0';
  t->bars = r[1];
  t->note = j->notes;
  for (i = 0, r += head; i < count; i++, r += 8) {
    ur_pattern_note *o = j->note + j->notes;
    if (r[2] == 1) { ++*faders; continue; }
    if (r[2] % 8 || r[2] > 88 || r[3] > 127 || !r[4] || r[4] > 127 || (int)le16(r) >= t->bars * UR_BAR) { ++*odd; continue; }
    o->tick = (int)le16(r);
    o->pad = (ur_u8)(r[2] / 8);
    o->key = r[3];
    o->velocity = r[4];
    o->length = (int)le16(r + 5);
    j->notes++;
  }
  t->notes = j->notes - t->note;
  return 1;
}

/* scenes: from byte 7 on 6 bytes a scene, the pattern numbers of group a to d and the time signature; 604 the selected scene; a file of
 * 712 bytes has the song too, its length at 612 and the scenes from 613 on. 0 = another layout. */
static int read_scenes(ur_pack *p, ur_project *j, const ur_u8 *r, ur_u32 size) {
  int i, odd = 0;
  if (size != 612 && size != 712) return 0;
  for (i = 0; i < UR_SCENES; i++) {
    const ur_u8 *s = r + 7 + 6 * i;
    if (!s[0] && !s[1] && !s[2] && !s[3]) continue;
    if (s[0] > 99 || s[1] > 99 || s[2] > 99 || s[3] > 99) return 0;
    if (s[4] != 4 || s[5] != 4) odd++;
    else memcpy(j->scene[i], s, 4);
  }
  j->has_scenes = 1;
  if (odd) say(p, j->name, ": ", text(odd), " scenes are not in 4/4. Where the box keeps the time signature is not confirmed, so these scenes are not read.", (char *)0);
  if (r[604] >= 1 && r[604] <= UR_SCENES) j->selected = r[604];
  else say(p, j->name, ": the selected scene is outside 1 to 99, not read.", (char *)0);
  if (size == 612) return 1;
  for (i = 0; i < r[612] && i < UR_SCENES && r[613 + i] >= 1 && r[613 + i] <= UR_SCENES; i++) {}
  if (i == r[612]) { j->song_length = i; memcpy(j->song, r + 613, (size_t)i); }
  else say(p, j->name, ": its song names a scene outside 1 to 99 or is too long, not read.", (char *)0);
  return 1;
}

/* A project is a tar of small files. Of pads/<a-d>/p<01-12>, 29 bytes, bytes 1-2 are the sound number (0 = empty, 1000 to
 * 1009 = a built-in synth) and bytes 8-11 a length that is never longer than that sound; a pad that does not fit both is
 * counted, not read. Also read: bytes 4-7 where in the sound it starts, 16 its level, 17 its pitch in whole semitones, 18 its pan,
 * 19 its attack and 22 whether it is in the choke group (any value but 0). Of a pad with a sound 20 its release. Not read: the MIDI
 * channel, the two knobs of a synth pad (27 and 28), and its pitch, which no source names. Where each comes from:
 * thoughts/shared/research/ep40-project-format-2026-12-27.md. `live` has one byte for each pad: 1 = this loop starts with the project. */
static void read_project(ur_pack *p, int entry) {
  const struct ur_entry *e = p->entry + entry;
  ur_u8 *tar = unpack(e, e->size);
  ur_project *j = p->project + p->projects;
  ur_u32 at = 0, size;
  int i, s, number, wrong = 0, refused = 0, faders = 0, odd = 0, strange = 0;
  entry_name(e, j->name, UR_NAME, 0);
  if (!tar) { say(p, j->name, ": damaged, not read.", (char *)0); return; }
  j->name[strlen(j->name) - 4] = 0; /* .tar */
  for (i = 0; i < UR_PROJECT_PADS; i++) j->pitch[i] = j->pan[i] = j->attack[i] = j->choke[i] = UR_UNREAD;
  while (at + 512 <= e->size && tar[at]) {
    const ur_u8 *n = tar + at, *r = n + 512;
    for (size = 0, i = 124; i < 135 && n[i] >= '0' && n[i] <= '7'; i++) size = size * 8 + n[i] - '0';
    at += 512;
    if (size > e->size - at) break;
    at += (size + 511) & ~511u;
    if (!memcmp(n, "live", 5)) {
      for (i = 0; i < UR_PROJECT_PADS && size == UR_PROJECT_PADS && r[i] <= 1; i++) {}
      if (i == UR_PROJECT_PADS) { memcpy(j->starts, r, UR_PROJECT_PADS); j->has_starts = 1; }
      else say(p, j->name, ": its list of loops that start is of a kind that is not known, not read.", (char *)0);
      continue;
    }
    if (!memcmp(n, "patterns/", 9) && n[9]) {
      if (!read_pattern(p, j, n, r, size, &faders, &odd)) refused = 1;
      continue;
    }
    if (!memcmp(n, "scenes", 7)) {
      if (!read_scenes(p, j, r, size)) refused = 1;
      continue;
    }
    if (!same((const char *)n, "pads/", 5) || n[5] < 'a' || n[5] > 'd' || n[6] != '/' || n[7] != 'p' || n[8] < '0' || n[8] > '1' || n[9] < '0' || n[9] > '9' || n[10]) continue;
    i = (n[8] - '0') * 10 + n[9] - '0';
    if (i < 1 || i > 12) continue;
    i += (n[5] - 'a') * 12 - 1;
    number = size == 29 ? r[1] | r[2] << 8 : UR_NONE;
    if (!number) continue;
    if (size == 29) {
      const int pitch = (signed char)r[17], pan = (signed char)r[18], synth = number >= 1000;
      /* byte 26 is a part of a semitone in records of 27 bytes; in these it is not known */
      const int no_pitch = pitch < -12 || pitch > 12 || r[26] || (synth && pitch), no_pan = pan < -16 || pan > 16;
      if (!no_pitch && !synth) j->pitch[i] = pitch * 100;
      if (!no_pan) j->pan[i] = pan;
      strange += no_pitch || no_pan;
      j->attack[i] = r[19];
      j->choke[i] = r[22] != 0;
    }
    j->level[i] = size == 29 && r[16] <= 200 ? r[16] : UR_NONE;
    j->release[i] = size == 29 ? r[20] : UR_NONE;
    if (number >= 1000 && number <= 1009) { j->synth[i] = number - 999; continue; }
    s = p->sounds;
    if (number != UR_NONE) for (s = 0; s < p->sounds && p->sound[s].number != number; s++) {}
    if (s < p->sounds && le32(r + 8) <= (ur_u32)p->sound[s].frames && (p->sound[s].regions || le32(r + 4) <= p->sound[s].frames - le32(r + 8))) {
      j->sound[i] = p->sound[s].number;
      /* with key zones the two numbers are those of one zone: the zones say what plays */
      if (!p->sound[s].regions && (int)le32(r + 8) < p->sound[s].frames) { j->start[i] = (int)le32(r + 4); j->length[i] = (int)le32(r + 8); }
    } else j->other++;
  }
  if (refused) {
    j->patterns = j->notes = j->has_scenes = j->selected = j->song_length = 0;
    say(p, j->name, ": its patterns or scenes have a layout on which the sources do not agree, as version 2.6.1 of the box writes them. No pattern and no scene of this project is read; its sounds are.", (char *)0);
  } else {
    if (faders) say(p, j->name, ": ", text(faders), " fader movements in the patterns are not read.", (char *)0);
    if (odd) say(p, j->name, ": ", text(odd), " records in the patterns are no note that is known, left out.", (char *)0);
  }
  if (strange) say(p, j->name, ": ", text(strange), " pads have a pitch or a pan of a kind that is not known, not read.", (char *)0);
  /* Only a loop can stand in the list, and only one that was read can start. */
  for (i = 0; i < UR_PROJECT_PADS; i++) {
    if (!j->starts[i]) continue;
    for (s = 0; s < p->sounds && (!j->sound[i] || p->sound[s].number != j->sound[i]); s++) {}
    if (s == p->sounds || p->sound[s].mode != UR_MODE_LOOP) { j->starts[i] = 0; wrong++; }
  }
  if (wrong) say(p, j->name, ": ", text(wrong), " pads in its list of loops that start hold no loop of this pack, left out.", (char *)0);
  free(tar);
  p->projects++;
}

ur_pack *ur_pack_open(const ur_u8 *file, ur_u32 length, const char *name) {
  ur_pack *p = (ur_pack *)calloc(1, sizeof *p);
  ur_u8 *taken;
  int i, config = UR_NONE, meta = UR_NONE, projects = 0;
  char base[UR_NAME];
  if (!p) return 0;
  p->file = file;
  p->length = length;
  if (length < 4 || le32(file) != 0x04034b50u || !read_zip(p)) {
    const char *slash = strrchr(name, '/');
    json j;
    j.at = file; j.end = file + length; j.bad = 0;
    p->entry = (struct ur_entry *)calloc(1, sizeof *p->entry);
    if (!p->entry) { p->failed = 1; return p; }
    if (length >= 3 && file[0] == 0xEF && file[1] == 0xBB && file[2] == 0xBF) j.at += 3;
    if (length >= 4 && !memcmp(file, "RIFF", 4)) name = slash ? slash + 1 : name;
    else if (peek(&j) == '{') name = "config.json";
    else { say(p, "This file is no zip, no WAV and no config.json.", (char *)0); return p; }
    p->entry->name = name;
    p->entry->name_length = (int)strlen(name);
    p->entry->data = file;
    p->entry->packed = p->entry->size = length;
    p->entries = 1;
  }
  p->sound = (ur_sound *)calloc((size_t)p->entries + 1, sizeof *p->sound);
  taken = (ur_u8 *)calloc((size_t)p->entries + 1, 1);
  if (!p->sound || !taken) { p->failed = 1; free(taken); return p; }
  for (i = 0; i < p->entries; i++) {
    entry_name(p->entry + i, base, UR_NAME, 0);
    if (equal(base, "config.json")) {
      if (config == UR_NONE) config = i;
      else say(p, "The pack has more than one config.json; the first one is read.", (char *)0);
      taken[i] = 1;
    }
    if (equal(base, "meta.json") && meta == UR_NONE) meta = i;
  }
  if (meta != UR_NONE && read_meta(p, meta)) { p->kind |= UR_IS_PAK; taken[meta] = 1; }
  if (config != UR_NONE) read_config(p, config, taken);
  for (i = 0; i < p->entries; i++) {
    ur_sound *s;
    if (taken[i]) continue;
    if (ends(p->entry + i, ".wav")) {
      s = add_sound(p, i);
      if (s && p->kind & UR_IS_PAK && s->name[0] >= '0' && s->name[0] <= '9') {
        const char *c = s->name;
        int n = 0;
        while (*c >= '0' && *c <= '9' && n < 1000) n = n * 10 + *c++ - '0';
        if (n >= 1 && n <= 999) s->number = n;
      }
    } else if (p->kind & UR_IS_PAK && ends(p->entry + i, ".tar")) { projects++; taken[i] = 2; }
    else { entry_name(p->entry + i, base, UR_NAME, 0); say(p, base, ": not a sound and not a setting, not read.", (char *)0); }
  }
  if (projects && (p->project = (ur_project *)calloc((size_t)projects, sizeof *p->project)) != 0) {
    for (i = 0; i < p->entries; i++) if (taken[i] == 2) read_project(p, i);
    say(p, text(projects), " projects: only the sound of each pad with its level, pitch, pan, attack, release, choke and trim, the loops that start with the project, and the notes, scenes and song are read. The knobs of the synth pads, the effects, tempo and settings are not read. The last byte of a note is not known and not used. That group B stands before group C in a scene rests on one source.", (char *)0);
  }
  if (p->sounds) p->kind |= UR_HAS_SOUNDS;
  free(taken);
  return p;
}

void ur_pack_close(ur_pack *p) {
  int i;
  if (!p) return;
  for (i = 0; p->project && i < p->projects; i++) { free(p->project[i].pattern); free(p->project[i].note); }
  free(p->entry);
  free(p->sound);
  free(p->project);
  free(p->notices);
  free(p);
}
