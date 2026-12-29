/* up_rough_ting_wasm.c - what the page calls: the pack reader of up-rough-ting/core, its answer as JSON text. */
#include <stdlib.h>
#include <string.h>

#include "ur_song_kit.h"
#include "ur_voice.h"

static ur_pack *g_pack;
static char *g_text;
static int g_length, g_room;

static void raw(const char *s, int n) {
  if (g_length + n + 1 > g_room) {
    int room = (g_length + n + 1) * 2;
    char *bigger = realloc(g_text, (size_t)room);
    if (!bigger) abort();
    g_text = bigger;
    g_room = room;
  }
  memcpy(g_text + g_length, s, (size_t)n);
  g_length += n;
  g_text[g_length] = 0;
}
static void put(const char *s) { raw(s, (int)strlen(s)); }

static void digits(long long v) {
  char b[24], *s = b + 23;
  unsigned long long u = v < 0 ? -(unsigned long long)v : (unsigned long long)v;
  *s = 0;
  do *--s = (char)('0' + u % 10); while (u /= 10);
  if (v < 0) *--s = '-';
  put(s); put(",");
}
static void number(const char *key, long long v) { put("\""); put(key); put("\":"); digits(v); }

static void string(const char *key, const char *s) {
  put("\""); put(key); put("\":\"");
  for (; *s; s++) {
    if (*s == '"' || *s == '\\') raw("\\", 1);
    if (*s == '\n') put("\\n");
    else if ((unsigned char)*s < 32) put(" ");
    else raw(s, 1);
  }
  put("\",");
}
/* Closes a list or object behind its last comma. */
static void close(const char *with) {
  if (g_text[g_length - 1] == ',') g_length--;
  put(with);
}

static void target(const char *key, const ur_target *t, const ur_preset *p) {
  static const char *const lfo[] = {"depth", "speed", "phase"};
  if (t->param < 0) return;
  put("\""); put(key); put("\":{");
  if (!t->lfo) number("row", t->row);
  string("param", t->lfo ? lfo[t->param] : ur_voice_effects[p->row[t->row].effect].params[t->param].key);
  number("depth", t->depth);
  if (t->lfo) string("target", "lfo");
  close("},");
}

/* The names are those of ur_voice_effects[]: the list of the packs, and EQUALIZER behind it for our own presets. */
static void presets(const ur_preset *list) {
  static const char *const shapes[] = {"sine", "square", "sawtooth", "random"};
  int i, n, v;
  put("\"presets\":[");
  for (i = 0; i < UR_PRESETS; i++) {
    const ur_preset *p = list + i;
    if (!p->used) continue;
    put("{");
    number("position", i);
    string("name", p->name);
    string("comment", p->comment);
    put("\"rows\":[");
    for (n = 0; n < p->rows; n++) {
      const ur_row *r = p->row + n;
      put("{");
      string("effect", ur_voice_effects[r->effect].name);
      if (r->bus) number("bus", r->bus);
      put("\"values\":{");
      for (v = 0; v < UR_VALUES; v++) if (r->given & 1 << v) number(ur_voice_effects[r->effect].params[v].key, r->values[v]);
      close("}},");
    }
    close("],");
    target("handle", &p->handle, p);
    target("shake", &p->shake, p);
    if (p->wobble.param >= 0) {
      target("lfo", &p->wobble, p);
      string("shape", shapes[p->shape]);
      number("speed", p->speed);
      number("phase", p->phase);
    }
    if (p->trigger >= 0) number("trigger", p->trigger);
    close("},");
  }
  close("],");
}

/* The patterns, scenes and song of a project; what the file does not hold has no key. */
static void song(const ur_project *j) {
  int i, n;
  if (j->patterns) {
    put("\"patterns\":[");
    for (i = 0; i < j->patterns; i++) {
      const ur_pattern *t = j->pattern + i;
      put("{"); number("group", t->group); number("number", t->number); number("bars", t->bars);
      put("\"notes\":[");
      for (n = 0; n < t->notes; n++) {
        const ur_pattern_note *o = j->note + t->note + n;
        put("{"); number("tick", o->tick); number("pad", o->pad); number("key", o->key); number("velocity", o->velocity); number("length", o->length);
        close("},");
      }
      close("],");
      close("},");
    }
    close("],");
  }
  if (!j->has_scenes) return;
  put("\"scenes\":[");
  for (i = 0; i < UR_SCENES; i++) {
    const ur_u8 *s = j->scene[i];
    if (!s[0] && !s[1] && !s[2] && !s[3]) continue;
    put("{"); number("number", i + 1);
    put("\"patterns\":["); for (n = 0; n < 4; n++) digits(s[n]);
    close("],");
    close("},");
  }
  close("],");
  if (j->selected) number("scene", j->selected);
  if (j->song_length) {
    put("\"song\":["); for (i = 0; i < j->song_length; i++) digits(j->song[i]);
    close("],");
  }
}

/* What a project sets on pad n itself, a pad with a sound and a synth pad alike. */
static void pad_settings(const ur_project *j, int n) {
  if (j->level[n] >= 0) number("amplitude", j->level[n]);
  if (j->pitch[n] != UR_UNREAD) number("pitch", j->pitch[n]);
  if (j->pan[n] != UR_UNREAD) number("pan", j->pan[n]);
  if (j->attack[n] != UR_UNREAD) number("attack", j->attack[n]);
  if (j->choke[n] != UR_UNREAD) number("muteGroup", j->choke[n]);
}

/* Opens a pack; the file must stay where it is until the next call. The text says what is in it; 0 = no memory. */
const char *ur_wasm_pack_open(const ur_u8 *file, ur_u32 length, const char *name) {
  static const char *const modes[] = {"oneshot", "hold", "startstop", "key", "legato", "loop"};
  int i, n;
  ur_pack_close(g_pack);
  g_pack = ur_pack_open(file, length, name);
  if (!g_pack || g_pack->failed) return 0;
  g_length = 0;
  put("{");
  string("name", g_pack->name);
  put("\"pak\":"); put(g_pack->kind & UR_IS_PAK ? "true," : "false,");
  presets(g_pack->preset);
  put("\"sounds\":[");
  for (i = 0; i < g_pack->sounds; i++) {
    const ur_sound *s = g_pack->sound + i;
    put("{");
    string("name", s->name);
    number("rate", s->rate);
    number("channels", s->channels);
    number("bits", s->bits);
    number("frames", s->frames);
    if (s->slot >= 0) number("slot", s->slot);
    if (s->number >= 0) number("number", s->number);
    if (s->mode >= 0) string("mode", modes[s->mode]);
    if (s->root >= 0) number("root", s->root);
    if (s->has_pitch) number("pitch", s->pitch);
    if (s->has_pan) number("pan", s->pan);
    if (s->amplitude >= 0) number("amplitude", s->amplitude);
    if (s->attack >= 0) number("attack", s->attack);
    if (s->release >= 0) number("release", s->release);
    if (s->slices >= 0) number("slices", s->slices);
    if (s->tempo) number("tempo", s->tempo);
    if (s->timed) put("\"followsTempo\":true,");
    if (s->loopend) { number("loopStart", s->loopstart); number("loopEnd", s->loopend); }
    if (s->regions) {
      put("\"zones\":[");
      for (n = 0; n < s->regions; n++) {
        const ur_region *r = s->region + n;
        put("{");
        number("start", r->start); number("end", r->end);
        number("lowKey", r->lowkey); number("highKey", r->highkey); number("root", r->root);
        if (r->loopend) { number("loopStart", r->loopstart); number("loopEnd", r->loopend); }
        close("},");
      }
      close("],");
    }
    close("},");
  }
  close("],");
  put("\"projects\":[");
  for (i = 0; i < g_pack->projects; i++) {
    put("{");
    string("name", g_pack->project[i].name);
    number("other", g_pack->project[i].other);
    put("\"synths\":[");
    for (n = 0; n < UR_PROJECT_PADS; n++) if (g_pack->project[i].synth[n]) {
      put("{"); number("pad", n); number("synth", g_pack->project[i].synth[n]);
      pad_settings(g_pack->project + i, n);
      close("},");
    }
    close("],");
    if (g_pack->project[i].has_starts) {
      put("\"starts\":[");
      for (n = 0; n < UR_PROJECT_PADS; n++) if (g_pack->project[i].starts[n]) digits(n);
      close("],");
    }
    song(g_pack->project + i);
    put("\"pads\":[");
    for (n = 0; n < UR_PROJECT_PADS; n++) if (g_pack->project[i].sound[n]) {
      const ur_project *j = g_pack->project + i;
      put("{"); number("pad", n); number("sound", j->sound[n]);
      pad_settings(j, n);
      if (j->release[n] >= 0) number("release", j->release[n]);
      if (j->length[n]) { number("trimStart", j->start[n]); number("trimLength", j->length[n]); }
      close("},");
    }
    close("],");
    close("},");
  }
  close("],");
  string("notices", g_pack->notices ? g_pack->notices : "");
  close("}");
  return g_text;
}

/* The frames of a sound of the open pack into out[frames * channels]; 0 when it is damaged. */
int ur_wasm_pack_read(int sound, short *out) { return ur_pack_read(g_pack, sound, out); }

void ur_wasm_pack_close(void) {
  ur_pack_close(g_pack);
  g_pack = 0;
}

/* Our own four start presets of the voice section, as the presets of a pack: {"presets":[...]}. */
const char *ur_wasm_voice_presets(void) {
  g_length = 0;
  put("{");
  presets(ur_voice_presets);
  close("}");
  return g_text;
}

/* The project as a kit file of the Amiga player (ur_song_kit.h); 0 = no memory. The caller frees it. */
static ur_u32 g_kit_length;
static char g_kit_notices[4096];
ur_u8 *ur_wasm_kit_file(const int *project, const short *pcm) { return ur_song_kit(project, pcm, &g_kit_length, g_kit_notices, sizeof g_kit_notices); }
int ur_wasm_kit_length(void) { return (int)g_kit_length; }
const char *ur_wasm_kit_notices(void) { return g_kit_notices; }
