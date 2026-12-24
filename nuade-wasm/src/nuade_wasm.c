/*
 * nuade_wasm.c - the C exports the Nuade worklet and the node tests call.
 *
 * One playing song per instance, plus the next song an edit swaps in (nw_next_*). The pristine upstream tree is third-party/nuade; this file is only ours.
 * Plan: thoughts/shared/plans/2026-10-13-nuade-engine.md (D3).
 *
 * Voice mask: bit N set = voice N audible (same sense as the EaglePlayer mask). A muted voice is taken out of the
 * stereo mix here; its voice buffer is still filled, so isolation and the per-voice scopes keep their signal.
 *
 * Edit slot: nw_caps() is a bitmask. At the pinned upstream only NW_CAP_STATE_READ can be set. nw_cell_write and
 * nw_instrument_write return -ENOSYS until upstream publishes a write API; they then forward to it and set the bit.
 */
#include <emscripten/emscripten.h>
#include <errno.h>
#include <malloc.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>

#include "nuade/nuade.h"

/* ---- the loop song's arena (nuade_arena.c) ----
 * Every nuade call on a song that lives in an arena allocates there, so the arena holds the player's whole state.
 * The wrappers below select the song's arena for the call and the normal heap again afterwards; glue memory
 * (scratch buffers, the file table) stays on the normal heap. */
int nw_arena_reset(int i, size_t cap);
int nw_arena_use(int i);
int nw_arena_save(int i);
int nw_arena_restore(int i);
int nw_arena_saved(int i);
static NuadeSong *s_arena_song[2];
static int arena_enter(const NuadeSong *song) {
  int i = -1;
  if (song) for (int k = 0; k < 2; k++) if (s_arena_song[k] == song) i = k;
  return nw_arena_use(i);
}
static void arena_leave(int *prev) { nw_arena_use(*prev); }
#define NW_IN(song, expr) ({ int nw_prev_ __attribute__((cleanup(arena_leave))) = arena_enter(song); expr; })
#define nuade_close(s) NW_IN(s, ((nuade_close)(s), s_arena_song[0] == (s) ? (void)(s_arena_song[0] = NULL) : s_arena_song[1] == (s) ? (void)(s_arena_song[1] = NULL) : (void)0))
#define nuade_info(s) NW_IN(s, (nuade_info)(s))
#define nuade_player(s) NW_IN(s, (nuade_player)(s))
#define nuade_player_data(s) NW_IN(s, (nuade_player_data)(s))
#define nuade_start(s, ...) NW_IN(s, (nuade_start)(s, __VA_ARGS__))
#define nuade_render(s, ...) NW_IN(s, (nuade_render)(s, __VA_ARGS__))
#define nuade_position(s) NW_IN(s, (nuade_position)(s))
#define nuade_seek(s, ...) NW_IN(s, (nuade_seek)(s, __VA_ARGS__))
#define nuade_duration(s, ...) NW_IN(s, (nuade_duration)(s, __VA_ARGS__))
#define nuade_scan(s, ...) NW_IN(s, (nuade_scan)(s, __VA_ARGS__))
#define nuade_snapshot(s, ...) NW_IN(s, (nuade_snapshot)(s, __VA_ARGS__))
#define nuade_events(s, ...) NW_IN(s, (nuade_events)(s, __VA_ARGS__))
#define nuade_tracker_info(s, ...) NW_IN(s, (nuade_tracker_info)(s, __VA_ARGS__))
#define nuade_tracker_cells(s, ...) NW_IN(s, (nuade_tracker_cells)(s, __VA_ARGS__))
#define nuade_vu(s, ...) NW_IN(s, (nuade_vu)(s, __VA_ARGS__))
#define nuade_scope(s, ...) NW_IN(s, (nuade_scope)(s, __VA_ARGS__))
#define nuade_set_repeat_count(s, ...) NW_IN(s, (nuade_set_repeat_count)(s, __VA_ARGS__))
#define nuade_set_stereo_separation(s, ...) NW_IN(s, (nuade_set_stereo_separation)(s, __VA_ARGS__))
#define nuade_mute_voice(s, ...) NW_IN(s, (nuade_mute_voice)(s, __VA_ARGS__))
#define nuade_mute_instrument(s, ...) NW_IN(s, (nuade_mute_instrument)(s, __VA_ARGS__))
#define nuade_mute_clear(s) NW_IN(s, (nuade_mute_clear)(s))
#define nuade_meta(s, ...) NW_IN(s, (nuade_meta)(s, __VA_ARGS__))
#define nuade_instrument_count(s) NW_IN(s, (nuade_instrument_count)(s))
#define nuade_instrument_name(s, ...) NW_IN(s, (nuade_instrument_name)(s, __VA_ARGS__))
#define nuade_sample_count(s) NW_IN(s, (nuade_sample_count)(s))
#define nuade_sample_get(s, ...) NW_IN(s, (nuade_sample_get)(s, __VA_ARGS__))
static int s_open_arena = -1; /* the arena nw_loop_open opens its song in, -1 the normal heap */
/* room for the module's own copies of its data plus the player's tables and buffers */
static size_t loop_arena_cap(int len) { return (size_t)8 * 1024 * 1024 + (size_t)4 * (size_t)(len > 0 ? len : 0); }
#include "nuade/players/medley.h"
#include "nuade/players/aprosys.h"
#include "nuade/players/syntracker.h"
#include "nuade/players/legglessmusiceditor.h"
#include "nuade/players/gluemon.h"
#include "nuade/players/seanconran.h"
#include "nuade/players/bendaglishsid.h"
#include "nuade/players/dariuszendeh.h"
#include "nuade/players/fredgray.h"
#include "nuade/players/fcbsi.h"
#include "nuade/players/majortom.h"
#include "nuade/players/tomytracker.h"
#include "nuade/players/fashiontracker.h"
#include "nuade/players/dsc.h"
#include "nuade/players/earache.h"
#include "nuade/players/fred_np.h"
#include "nuade/players/ashleyhogg.h"
#include "nuade/players/dynamicsynthesizer.h"
#include "nuade/players/desire.h"
#include "nuade/players/davidhanney.h"
#include "nuade/players/synthpack.h"
#include "nuade/players/maniacsofnoise.h"
#include "nuade/players/markii.h"
#include "nuade/players/markcooksey.h"
#include "nuade/players/coredesign.h"
#include "nuade/players/andersoland.h"
#include "nuade/players/sonix.h"
#include "nuade/players/richardjoseph.h"
#include "nuade/players/scottjohnston.h"
#include "nuade/players/specialfx.h"
#include "nuade/players/maximumeffect.h"
#include "nuade/players/pierreadane.h"
#include "nuade/players/mmdc.h"
#include "nuade/players/infogrames.h"
#include "nuade/players/riffraff.h"
#include "nuade/players/synthdream.h"
#include "nuade/players/mcmd.h"
#include "nuade/players/thomashermann.h"
#include "nuade/players/ems.h"
#include "nuade/players/speedysystem.h"
#include "nuade/players/paulshields.h"
#include "nuade/players/musicmaker.h"
#include "nuade/players/speedya1system.h"
#include "nuade/players/quartet.h"
#include "nuade/players/jamcracker.h"
#include "nuade/players/markcooksey_old.h"
#include "nuade/players/pumatracker.h"
#include "nuade/players/paulrobotham.h"
#include "nuade/players/beathoven.h"
#include "nuade/players/howiedavies.h"
#include "nuade/players/mikedavies.h"
#include "nuade/players/musicalenlightenment.h"
#include "nuade/players/paulsummers.h"
#include "nuade/players/professionalsoundartists.h"
#include "nuade/players/stevebarrett.h"
#include "nuade/players/wallybeben.h"
/* the readers of the step table and the pattern stream are not in the public header */
#include "../../third-party/nuade/players/suntronic/sun_internal.h"

#define NW_MAX_VOICES 64
#define NW_SNAPSHOT_MAX_VOICES 32
#define NW_FILES_MAX 1024 /* the song plus a full sample directory (ZoundMonitor Samples/ holds 577 files) */

#define NW_CAP_STATE_READ 1
#define NW_CAP_CELL_WRITE 2
#define NW_CAP_INSTRUMENT_WRITE 4
#define NW_CAP_MODULE_WRITE 8

static uint32_t s_rate = 48000;
static NuadeSong* s_song = NULL;
static NuadeSong* s_next = NULL; /* the song an edit swaps in, see nw_next_open */
static char s_error[160] = "";
static uint32_t s_flags = 0;
static uint32_t s_mask = 0xFFFFFFFFu;
static float s_separation = 1.0f;
static int s_repeat = -1; /* nw_set_repeat value, -1 = never set (nuade default) */
static uint32_t s_subsong_count = 0, s_default_subsong = 0, s_voice_count = 0;
static const uint8_t *s_voice_tracks = NULL; /* NuadeSongInfo.voice_tracks of s_song, NULL = voice v is track v */

/* ---- companion files in memory (the NuadeIo the player reads samples / instruments through) ---- */
typedef struct {
  char name[256];
  uint8_t *data;
  size_t len;
} NwFile;
static NwFile s_files[NW_FILES_MAX];
static int s_file_count = 0;

static const char *base_name(const char *url) {
  const char *b = url;
  for (const char *p = url; *p; p++)
    if (*p == '/' || *p == '\\') b = p + 1;
  return b;
}
static NwFile *find_file(const char *url) {
  const char *b = base_name(url);
  for (int i = 0; i < s_file_count; i++)
    if (strcasecmp(s_files[i].name, b) == 0) return &s_files[i];
  return NULL;
}
static bool io_exists(struct NuadeIoPrivate *self, const char *url) {
  (void)self;
  return find_file(url) != NULL;
}
static NuadeIoReadResult io_read(struct NuadeIoPrivate *self, const char *url) {
  (void)self;
  NuadeIoReadResult r = {0, 0};
  NwFile *f = find_file(url);
  if (!f) return r;
  uint8_t *copy = (uint8_t *)malloc(f->len ? f->len : 1);
  if (!copy) return r;
  memcpy(copy, f->data, f->len);
  r.data = copy;
  r.size = f->len;
  return r;
}
static void io_free(struct NuadeIoPrivate *self, void *memory) {
  (void)self;
  free(memory);
}
static bool io_list(struct NuadeIoPrivate *self, const char *url, NuadeIoDirVisitor visit, void *ctx) {
  (void)self;
  (void)url;
  for (int i = 0; i < s_file_count; i++) visit(s_files[i].name, false, ctx);
  return true;
}
static const NuadeIo s_io = {NUADE_IO_API_VERSION, NULL, io_exists, io_read, io_free, io_list};

EMSCRIPTEN_KEEPALIVE void nw_init(int sampleRate) {
  if (sampleRate > 0) s_rate = (uint32_t)sampleRate;
}

EMSCRIPTEN_KEEPALIVE int nw_add_file(const char *name, const uint8_t *data, int len) {
  if (!name || len < 0 || s_file_count >= NW_FILES_MAX) return -1;
  NwFile *f = find_file(name);
  if (f) {
    free(f->data);
  } else {
    f = &s_files[s_file_count++];
  }
  strncpy(f->name, base_name(name), sizeof f->name - 1);
  f->name[sizeof f->name - 1] = 0;
  f->data = (uint8_t *)malloc(len ? (size_t)len : 1);
  if (!f->data) return -1;
  memcpy(f->data, data, (size_t)len);
  f->len = (size_t)len;
  return 0;
}

EMSCRIPTEN_KEEPALIVE void nw_clear_files(void) {
  for (int i = 0; i < s_file_count; i++) free(s_files[i].data);
  s_file_count = 0;
}

static NuadeSong* s_key = NULL; /* keyboard voice song (nw_key_*), see below */
void nw_key_close(void); /* defined (and exported) below */

EMSCRIPTEN_KEEPALIVE void nw_close(void) {
  nw_key_close();
  if (s_next) nuade_close(s_next);
  s_next = NULL;
  if (s_song) nuade_close(s_song);
  s_song = NULL;
  s_voice_count = s_subsong_count = s_default_subsong = 0;
  s_voice_tracks = NULL;
}

EMSCRIPTEN_KEEPALIVE const char *nw_last_error(void) { return s_error; }

/* Opens `data` into `*slot` (which must be empty). 0 ok, -1 bad arguments, -2 open failed (nw_last_error). */
static int open_into(NuadeSong **slot, const uint8_t *data, int len, const char *name, const char *playerId) {
  s_error[0] = 0;
  if (!data || len <= 0) {
    strcpy(s_error, "empty module");
    return -1;
  }
  const NuadePlayer *forced = NULL;
  if (playerId && playerId[0]) {
    forced = nuade_player_find(playerId);
    if (!forced) {
      snprintf(s_error, sizeof s_error, "unknown player %s", playerId);
      return -2;
    }
  }
  /* The song is also a file of its own: players derive companion names from it. */
  const char *path = (name && name[0]) ? name : "song";
  nw_add_file(path, data, len);
  NuadeOpenParams p;
  memset(&p, 0, sizeof p);
  p.path = path;
  p.data = data;
  p.size = (size_t)len;
  p.io = &s_io;
  p.player = forced;
  const int arena_prev = nw_arena_use(s_open_arena);
  NuadeSongResult r = nuade_open_ex(&p);
  nw_arena_use(arena_prev);
  if (r.song && s_open_arena >= 0) s_arena_song[s_open_arena] = r.song;
  if (!r.song) {
    snprintf(s_error, sizeof s_error, "%s", r.error.message[0] ? r.error.message : "nuade open failed");
    return -2;
  }
  *slot = r.song;
  nuade_set_stereo_separation(r.song, s_separation);
  return 0;
}

static void adopt_info(void) {
  const NuadeSongInfo *info = nuade_info(s_song);
  s_voice_count = info->voice_count > NW_MAX_VOICES ? NW_MAX_VOICES : info->voice_count;
  s_subsong_count = info->subsong_count;
  s_default_subsong = info->default_subsong;
  s_voice_tracks = info->voice_tracks;
}

/* 0 ok, -1 bad arguments, -2 open failed (nw_last_error). `playerId` forces one player ("" or NULL probes all). */
EMSCRIPTEN_KEEPALIVE int nw_open(const uint8_t *data, int len, const char *name, const char *playerId) {
  nw_close();
  s_repeat = -1; /* a new song starts on nuade's default repeat count */
  /* The playing song lives in arena 0, so its own state can be saved at a loop start (nw_song_save); without room it
   * opens on the normal heap and the loop copy renders from the song start instead. */
  s_open_arena = nw_arena_reset(0, loop_arena_cap(len)) ? 0 : -1;
  const int r = open_into(&s_song, data, len, name, playerId);
  s_open_arena = -1;
  if (r == 0) adopt_info();
  return r;
}

/* ---- the next song: an edited module caught up to the playing one's position while that one keeps playing ----
 * nuade has no copy of a player's state, so the only way to a position is to render forward to it (nuade_seek, about
 * 1 ms per second of song). A host that must not block its audio thread opens the edited module here, advances it a
 * bounded number of frames per render call (nw_next_advance) until it stands at the playing song's position, then
 * hands over (nw_next_commit): the next nw_render continues from the same frame on the new module. The playing song
 * and every nw_* call on it are untouched until the commit. The next song shares the file table and the settings. */
EMSCRIPTEN_KEEPALIVE void nw_next_close(void) {
  if (s_next) nuade_close(s_next);
  s_next = NULL;
}

/* Opens the next song and starts `subsong` on it. 0 ok, -1 bad arguments, -2 open failed, -3 start failed. */
EMSCRIPTEN_KEEPALIVE int nw_next_open(const uint8_t *data, int len, const char *name, const char *playerId, int subsong) {
  nw_next_close();
  const int r = open_into(&s_next, data, len, name, playerId);
  if (r != 0) return r;
  if (s_repeat >= 0) nuade_set_repeat_count(s_next, (uint32_t)s_repeat); /* as the playing song */
  if (!nuade_start(s_next, (uint32_t)subsong, s_rate)) {
    snprintf(s_error, sizeof s_error, "start failed for subsong %d", subsong);
    nw_next_close();
    return -3;
  }
  return 0;
}

/* Restart the next song on `subsong` (the playing song changed subsong or rewound). 1 ok. */
EMSCRIPTEN_KEEPALIVE int nw_next_start(int subsong) {
  return s_next && nuade_start(s_next, (uint32_t)subsong, s_rate) ? 1 : 0;
}

/* Render the next song forward toward `target` without output, at most `maxFrames` frames (a target behind it
 * restarts it first). Returns its position afterwards, -1 without a next song. */
EMSCRIPTEN_KEEPALIVE double nw_next_advance(double target, int maxFrames) {
  if (!s_next) return -1.0;
  uint64_t to = (uint64_t)target;
  const uint64_t at = nuade_position(s_next);
  if (to > at && maxFrames > 0 && to - at > (uint64_t)maxFrames) to = at + (uint64_t)maxFrames;
  nuade_seek(s_next, to);
  return (double)nuade_position(s_next);
}

EMSCRIPTEN_KEEPALIVE double nw_next_position(void) { return s_next ? (double)nuade_position(s_next) : -1.0; }

/* The next song becomes the playing one (the playing one is closed). 1 ok, 0 without a next song. */
EMSCRIPTEN_KEEPALIVE int nw_next_commit(void) {
  if (!s_next) return 0;
  if (s_song) nuade_close(s_song);
  s_song = s_next;
  s_next = NULL;
  adopt_info();
  return 1;
}

/* ---- the loop copy: a next song in an arena, so its state at the loop start can be saved and put back ----
 * Opened like nw_next_open (advance it with nw_next_advance), into the arena the playing song does not use. */
EMSCRIPTEN_KEEPALIVE int nw_loop_open(const uint8_t *data, int len, const char *name, const char *playerId, int subsong) {
  nw_next_close();
  const int a = (s_song && s_arena_song[0] == s_song) ? 1 : 0;
  if (s_arena_song[a]) nuade_close(s_arena_song[a]); /* cannot happen: an arena song is either s_song or s_next */
  if (!nw_arena_reset(a, loop_arena_cap(len))) return nw_next_open(data, len, name, playerId, subsong);
  s_open_arena = a;
  const int r = nw_next_open(data, len, name, playerId, subsong);
  s_open_arena = -1;
  return r;
}

/* Save the loop copy's state as it stands (at the loop start). 1 saved, 0 not (no arena song, or its arena ran
 * full: the host then renders forward to the loop start each pass, as before). */
EMSCRIPTEN_KEEPALIVE int nw_loop_save(void) {
  for (int k = 0; k < 2; k++) if (s_next && s_arena_song[k] == s_next) return nw_arena_save(k);
  return 0;
}

/* Save the playing song's own state as it stands (the host calls it when the song stands at the loop start, so the
 * first pass needs no loop copy). 1 saved, 0 not (the song is on the normal heap, or its arena ran full). */
EMSCRIPTEN_KEEPALIVE int nw_song_save(void) {
  for (int k = 0; k < 2; k++) if (s_song && s_arena_song[k] == s_song) return nw_arena_save(k);
  return 0;
}

/* Put the playing song's own saved state back; a next song is left alone (an edited module catching up while the playing
 * one loops). 1 the song stands where nw_song_save or nw_loop_save saved it, 0 it has no saved state. */
EMSCRIPTEN_KEEPALIVE int nw_song_restore(void) {
  for (int k = 0; k < 2; k++) {
    if (s_song && s_arena_song[k] == s_song && nw_arena_restore(k)) {
      /* settings changed since the save are the glue's, apply them again */
      nuade_set_stereo_separation(s_song, s_separation);
      if (s_repeat >= 0) nuade_set_repeat_count(s_song, (uint32_t)s_repeat);
      return 1;
    }
  }
  return 0;
}

/* The loop end: 2 the playing song now stands at the loop start again (the saved loop copy was committed or put
 * back in place), 1 the loop copy was committed without a saved state, 0 nothing to wrap to. An open loop copy wins
 * over a state the playing song saved earlier (that one may stand at another frame). */
EMSCRIPTEN_KEEPALIVE int nw_loop_wrap(void) {
  for (int k = 0; k < 2; k++) {
    if (s_next && s_arena_song[k] == s_next) {
      const int saved = nw_arena_saved(k);
      nw_next_commit();
      return saved ? 2 : 1;
    }
  }
  return nw_song_restore() ? 2 : 0;
}

/* An edited module that keeps the size and layout goes into the playing song's module memory and is heard at the next
 * tick. 0, with nothing changed, when it does not fit or the player has no in-place edit (then: nw_loop_open).
 * Only players whose sources were read for every value they copy out of the module are here:
 * SynTracker (voices copy the synth parameters; stk_replace_module parses them again), AProSys (copies nothing), and
 * patch 0020: TomyTracker, FashionTracker, DSC, EarAche (parsed values must stay the same) and Fred (parsed again, so it
 * allocates: in the song's own arena). Patch 0022: Anders Oland, Core Design, Mark Cooksey, Mark II, Leggless, Maniacs
 * of Noise and Synth Pack (read again to check them, so they allocate), and David Hanney, Desire, Dynamic Synthesizer
 * and Ashley Hogg. Patch 0023: Sonix, SunTronic, Richard Joseph, Scott Johnston, Special FX and Maximum Effect; where
 * a pattern is a stream of commands, an edit that would move a later command is refused as well.
 * Patch 0024: Pierre Adane, OctaMED MMDC, Infogrames, Riff Raff, Synth Dream (all of them check in allocated memory)
 * and MCMD; the same holds for their patterns. Patch 0026: Thomas Hermann (builds the edited module to check it).
 * Patch 0027: EMS, Speedy System and Music Maker (they decode the patterns anew at every row), Medley and Paul Shields
 * (they check in allocated memory).
 * Patch 0028: Future Composer BSI, GlueMon, Speedy A1 System, Quartet, JamCracker and PumaTracker, and Mark Cooksey Old
 * and Paul Robotham (streams of commands, checked in allocated memory).
 * Patch 0029: Professional Sound Artists and The Musical Enlightenment (rows of one size), and Beathoven, Howie Davies,
 * Mike Davies, Paul Summers, Steve Barrett and Wally Beben (streams: every command must start where it did). All of
 * them build the edited module to check it.
 * They all read the song from the module on every tick and refuse a moved table. */
EMSCRIPTEN_KEEPALIVE int nw_module_replace(const uint8_t *data, int len) {
  if (!s_song || !data || len <= 0) return 0;
  StkPlayer *stk = stk_from_nuade(s_song);
  if (stk) return stk_replace_module(stk, data, (size_t)len) ? 1 : 0;
  ApsPlayer *aps = aps_from_nuade(s_song);
  if (aps) return aps_replace_module(aps, data, (size_t)len) ? 1 : 0;
  TmyPlayer *tmy = tmy_from_nuade(s_song);
  if (tmy) return tmy_replace_module(tmy, data, (size_t)len) ? 1 : 0;
  FtPlayer *ft = ft_from_nuade(s_song);
  if (ft) return ft_replace_module(ft, data, (size_t)len) ? 1 : 0;
  DscPlayer *dsc = dsc_from_nuade(s_song);
  if (dsc) return dsc_replace_module(dsc, data, (size_t)len) ? 1 : 0;
  EaPlayer *ea = ea_from_nuade(s_song);
  if (ea) return NW_IN(s_song, ea_replace_module(ea, data, (size_t)len)) ? 1 : 0;
  AoPlayer *ao = ao_from_nuade(s_song);
  if (ao) return NW_IN(s_song, ao_replace_module(ao, data, (size_t)len)) ? 1 : 0;
  CdPlayer *cd = cd_from_nuade(s_song);
  if (cd) return NW_IN(s_song, cd_replace_module(cd, data, (size_t)len)) ? 1 : 0;
  McPlayer *mc = mc_from_nuade(s_song);
  if (mc) return NW_IN(s_song, mc_replace_module(mc, data, (size_t)len)) ? 1 : 0;
  Mk2Player *mk2 = mk2_from_nuade(s_song);
  if (mk2) return NW_IN(s_song, mk2_replace_module(mk2, data, (size_t)len)) ? 1 : 0;
  LmePlayer *lme = lme_from_nuade(s_song);
  if (lme) return NW_IN(s_song, lme_replace_module(lme, data, (size_t)len)) ? 1 : 0;
  MonPlayer *mon = mon_from_nuade(s_song);
  if (mon) return NW_IN(s_song, mon_replace_module(mon, data, (size_t)len)) ? 1 : 0;
  SpPlayer *sp = sp_from_nuade(s_song);
  if (sp) return NW_IN(s_song, sp_replace_module(sp, data, (size_t)len)) ? 1 : 0;
  DhPlayer *dh = dh_from_nuade(s_song);
  if (dh) return dh_replace_module(dh, data, (size_t)len) ? 1 : 0;
  DsrPlayer *dsr = dsr_from_nuade(s_song);
  if (dsr) return dsr_replace_module(dsr, data, (size_t)len) ? 1 : 0;
  DnsPlayer *dns = dns_from_nuade(s_song);
  if (dns) return dns_replace_module(dns, data, (size_t)len) ? 1 : 0;
  AhPlayer *ah = ah_from_nuade(s_song);
  if (ah) return ah_replace_module(ah, data, (size_t)len) ? 1 : 0;
  SonixSong *sonix = sonix_from_nuade(s_song);
  if (sonix) return NW_IN(s_song, sonix_replace_module(sonix, data, (size_t)len)) ? 1 : 0;
  SunPlayer *sun = sun_from_nuade(s_song);
  if (sun) return NW_IN(s_song, sun_replace_module(sun, data, (size_t)len)) ? 1 : 0;
  RjpPlayer *rjp = rjp_from_nuade(s_song);
  if (rjp) return NW_IN(s_song, rjp_replace_module(rjp, data, (size_t)len)) ? 1 : 0;
  SjPlayer *sj = sj_from_nuade(s_song);
  if (sj) return sj_replace_module(sj, data, (size_t)len) ? 1 : 0;
  JdPlayer *jd = jd_from_nuade(s_song);
  if (jd) return NW_IN(s_song, jd_replace_module(jd, data, (size_t)len)) ? 1 : 0;
  MxePlayer *mxe = mxe_from_nuade(s_song);
  if (mxe) return NW_IN(s_song, mxe_replace_module(mxe, data, (size_t)len)) ? 1 : 0;
  PaPlayer *pa = pa_from_nuade(s_song);
  if (pa) return NW_IN(s_song, pa_replace_module(pa, data, (size_t)len)) ? 1 : 0;
  MmdcPlayer *mmdc = mmdc_from_nuade(s_song);
  if (mmdc) return NW_IN(s_song, mmdc_replace_module(mmdc, data, (size_t)len)) ? 1 : 0;
  IgPlayer *ig = ig_from_nuade(s_song);
  if (ig) return NW_IN(s_song, ig_replace_module(ig, data, (size_t)len)) ? 1 : 0;
  RrPlayer *rr = rr_from_nuade(s_song);
  if (rr) return NW_IN(s_song, rr_replace_module(rr, data, (size_t)len)) ? 1 : 0;
  SdrPlayer *sdr = sdr_from_nuade(s_song);
  if (sdr) return NW_IN(s_song, sdr_replace_module(sdr, data, (size_t)len)) ? 1 : 0;
  McmdPlayer *mcmd = mcmd_from_nuade(s_song);
  if (mcmd) return mcmd_replace_module(mcmd, data, (size_t)len) ? 1 : 0;
  ThmPlayer *thm = thm_from_nuade(s_song);
  if (thm) return NW_IN(s_song, thm_replace_module(thm, data, (size_t)len)) ? 1 : 0;
  EmsPlayer *ems = ems_from_nuade(s_song);
  if (ems) return ems_replace_module(ems, data, (size_t)len) ? 1 : 0;
  SsPlayer *ss = ss_from_nuade(s_song);
  if (ss) return ss_replace_module(ss, data, (size_t)len) ? 1 : 0;
  MdlPlayer *mdl = mdl_from_nuade(s_song);
  if (mdl) return NW_IN(s_song, mdl_replace_module(mdl, data, (size_t)len)) ? 1 : 0;
  PshPlayer *psh = psh_from_nuade(s_song);
  if (psh) return NW_IN(s_song, psh_replace_module(psh, data, (size_t)len)) ? 1 : 0;
  MmPlayer *mm = mm_from_nuade(s_song);
  if (mm) return mm_replace_module(mm, data, (size_t)len) ? 1 : 0;
  FcBsiPlayer *fcbsi = fcbsi_from_nuade(s_song);
  if (fcbsi) return fcbsi_replace_module(fcbsi, data, (size_t)len) ? 1 : 0;
  GmPlayer *gm = gm_from_nuade(s_song);
  if (gm) return gm_replace_module(gm, data, (size_t)len) ? 1 : 0;
  Sa1Player *sa1 = sa1_from_nuade(s_song);
  if (sa1) return sa1_replace_module(sa1, data, (size_t)len) ? 1 : 0;
  QtPlayer *qt = qt_from_nuade(s_song);
  if (qt) return qt_replace_module(qt, data, (size_t)len) ? 1 : 0;
  JcPlayer *jc = jc_from_nuade(s_song);
  if (jc) return jc_replace_module(jc, data, (size_t)len) ? 1 : 0;
  McoPlayer *mco = mco_from_nuade(s_song);
  if (mco) return NW_IN(s_song, mco_replace_module(mco, data, (size_t)len)) ? 1 : 0;
  PumaPlayer *puma = puma_from_nuade(s_song);
  if (puma) return puma_replace_module(puma, data, (size_t)len) ? 1 : 0;
  PrPlayer *pr = pr_from_nuade(s_song);
  if (pr) return NW_IN(s_song, pr_replace_module(pr, data, (size_t)len)) ? 1 : 0;
  BthPlayer *bth = bth_from_nuade(s_song);
  if (bth) return NW_IN(s_song, bth_replace_module(bth, data, (size_t)len)) ? 1 : 0;
  HdPlayer *hd = hd_from_nuade(s_song);
  if (hd) return NW_IN(s_song, hd_replace_module(hd, data, (size_t)len)) ? 1 : 0;
  MdPlayer *md = md_from_nuade(s_song);
  if (md) return NW_IN(s_song, md_replace_module(md, data, (size_t)len)) ? 1 : 0;
  TmePlayer *tme = tme_from_nuade(s_song);
  if (tme) return NW_IN(s_song, tme_replace_module(tme, data, (size_t)len)) ? 1 : 0;
  PsPlayer *ps = ps_from_nuade(s_song);
  if (ps) return NW_IN(s_song, ps_replace_module(ps, data, (size_t)len)) ? 1 : 0;
  PsaPlayer *psa = psa_from_nuade(s_song);
  if (psa) return NW_IN(s_song, psa_replace_module(psa, data, (size_t)len)) ? 1 : 0;
  SbrPlayer *sbr = sbr_from_nuade(s_song);
  if (sbr) return NW_IN(s_song, sbr_replace_module(sbr, data, (size_t)len)) ? 1 : 0;
  WbPlayer *wb = wb_from_nuade(s_song);
  if (wb) return NW_IN(s_song, wb_replace_module(wb, data, (size_t)len)) ? 1 : 0;
  FredModule *fred = fred_from_nuade(s_song);
  if (!fred || (size_t)len != fred->original_size) return 0;
  return NW_IN(s_song, fred_replace_module(fred, data, (size_t)len)) ? 1 : 0;
}

EMSCRIPTEN_KEEPALIVE int nw_start(int subsong) {
  if (!s_song) return 0;
  return nuade_start(s_song, (uint32_t)subsong, s_rate) ? 1 : 0;
}

EMSCRIPTEN_KEEPALIVE int nw_voice_count(void) { return (int)s_voice_count; }
EMSCRIPTEN_KEEPALIVE int nw_subsong_count(void) { return (int)s_subsong_count; }
EMSCRIPTEN_KEEPALIVE int nw_default_subsong(void) { return (int)s_default_subsong; }
EMSCRIPTEN_KEEPALIVE int nw_last_flags(void) { return (int)s_flags; }
EMSCRIPTEN_KEEPALIVE double nw_position(void) { return s_song ? (double)nuade_position(s_song) : 0.0; }
EMSCRIPTEN_KEEPALIVE int nw_seek(double frame) { return s_song && nuade_seek(s_song, (uint64_t)frame) ? 1 : 0; }

EMSCRIPTEN_KEEPALIVE void nw_set_repeat(int n) {
  s_repeat = n < 0 ? 0 : n;
  if (s_song) nuade_set_repeat_count(s_song, (uint32_t)s_repeat);
}
EMSCRIPTEN_KEEPALIVE int nw_set_separation(float x) {
  if (x < 0.0f || x > 1.0f) return 0;
  s_separation = x;
  return s_song ? (nuade_set_stereo_separation(s_song, x) ? 1 : 0) : 1;
}
EMSCRIPTEN_KEEPALIVE void nw_set_mute_mask(int mask) { s_mask = (uint32_t)mask; }

/* The app numbers voices by the song's own track (the tracker column). A player whose mixer voices, voice info,
 * snapshots and meters follow the hardware channel instead (SoundMon) maps each voice to its track in
 * NuadeSongInfo.voice_tracks (patch 0005). Every per-voice export below goes through this. */
static uint32_t column_of(uint32_t v) {
  return s_voice_tracks && v < s_voice_count ? s_voice_tracks[v] : v;
}

/* The pan each voice has in the stereo mix right now (-1 left .. 1 right, separation applied). A tick player's mixer
 * pans each voice with the pan its snapshot reports; a self-rendering player has no per-voice pan to read, so the
 * Amiga's L R R L is assumed. */
static void current_pans(float *out, uint32_t count) {
  NuadeVoiceView views[NW_SNAPSHOT_MAX_VOICES];
  memset(views, 0, sizeof views);
  const NuadePlayer *pl = nuade_player(s_song);
  const bool ticked = pl && pl->tick != NULL;
  NuadeSnapshotResult snap;
  memset(&snap, 0, sizeof snap);
  if (ticked) snap = nuade_snapshot(s_song, nuade_position(s_song), views, NW_SNAPSHOT_MAX_VOICES);
  for (uint32_t v = 0; v < count; v++) {
    float pan = (v == 0 || v == 3) ? -1.0f : 1.0f;
    if (ticked && snap.valid && v < NW_SNAPSHOT_MAX_VOICES) pan = views[v].pan;
    if (pan < -1.0f) pan = -1.0f;
    if (pan > 1.0f) pan = 1.0f;
    out[v] = pan * s_separation;
  }
}

EMSCRIPTEN_KEEPALIVE int nw_pans(float *out, int cap) {
  if (!s_song || !out || cap <= 0) return 0;
  uint32_t n = s_voice_count < (uint32_t)cap ? s_voice_count : (uint32_t)cap;
  float pans[NW_MAX_VOICES];
  current_pans(pans, s_voice_count);
  for (uint32_t v = 0; v < s_voice_count; v++) { const uint32_t c = column_of(v); if (c < n) out[c] = pans[v]; }
  return (int)n;
}

/* Take the muted voices' contribution out of the stereo mix. */
static void remove_muted(float *stereo, float *const *voices, uint32_t frames) {
  float pans[NW_MAX_VOICES];
  current_pans(pans, s_voice_count);
  for (uint32_t v = 0; v < s_voice_count; v++) {
    if (column_of(v) < 32 && (s_mask >> column_of(v)) & 1u) continue;
    const float gl = 0.5f * (1.0f - pans[v]), gr = 0.5f * (1.0f + pans[v]);
    const float *src = voices[v];
    for (uint32_t i = 0; i < frames; i++) {
      stereo[i * 2] -= src[i] * gl;
      stereo[i * 2 + 1] -= src[i] * gr;
    }
  }
}

static float *s_scratch = NULL;
static uint32_t s_scratch_frames = 0;

/* Renders `frames` stereo frames into `stereo` (interleaved). `voices` is NULL or voice_count planar mono buffers
 * `stride` floats apart. Returns frames written; nw_last_flags() has the NuadeRenderFlags (1 looped, 2 ended). */
EMSCRIPTEN_KEEPALIVE int nw_render(float *stereo, float *voices, int frames, int stride) {
  if (!s_song || !stereo || frames <= 0) return 0;
  const uint32_t n = (uint32_t)frames;
  const uint32_t full = s_voice_count >= 32 ? 0xFFFFFFFFu : ((1u << s_voice_count) - 1u);
  const bool muting = (s_mask & full) != full;
  float *ptrs[NW_MAX_VOICES];
  float *base = voices;
  uint32_t st = (uint32_t)(stride < frames ? frames : stride);
  if (!base && muting) {
    if (s_scratch_frames < n) {
      free(s_scratch);
      s_scratch = (float *)malloc((size_t)NW_MAX_VOICES * n * sizeof(float));
      s_scratch_frames = s_scratch ? n : 0;
      if (!s_scratch) return 0;
    }
    base = s_scratch;
    st = n;
  }
  if (base)
    for (uint32_t v = 0; v < s_voice_count; v++) ptrs[v] = base + (size_t)column_of(v) * st;
  NuadeRenderResult r = nuade_render(s_song, stereo, base ? ptrs : NULL, n);
  s_flags = r.flags;
  if (muting && base && r.frames) remove_muted(stereo, ptrs, r.frames);
  return (int)r.frames;
}

/* 10 int32 header [valid, order, pattern, row, tick, speed, tempo, voices, mode, rows], then per voice 5 words:
 * note, instrument, volume (float bits), pan (float bits), active. Returns valid (0/1). */
EMSCRIPTEN_KEEPALIVE int nw_snapshot(double frame, int32_t *out) {
  if (!s_song || !out) return 0;
  NuadeVoiceView views[NW_SNAPSHOT_MAX_VOICES];
  memset(views, 0, sizeof views);
  NuadeSnapshotResult r = nuade_snapshot(s_song, (uint64_t)frame, views, NW_SNAPSHOT_MAX_VOICES);
  memset(out, 0, 10 * sizeof(int32_t));
  if (!r.valid) return 0;
  uint32_t nv = r.snapshot.voice_count > NW_SNAPSHOT_MAX_VOICES ? NW_SNAPSHOT_MAX_VOICES : r.snapshot.voice_count;
  const NuadePosition *p = &r.snapshot.position;
  out[0] = 1;
  out[1] = (int32_t)p->order;
  out[2] = (int32_t)p->pattern;
  out[3] = (int32_t)p->row;
  out[4] = (int32_t)p->tick;
  out[5] = (int32_t)p->speed;
  out[6] = (int32_t)p->tempo;
  out[7] = (int32_t)nv;
  out[8] = (int32_t)p->mode;
  out[9] = (int32_t)p->rows;
  for (uint32_t v = 0; v < nv; v++) {
    int32_t *w = out + 10 + column_of(v) * 5;
    w[0] = views[v].info.note;
    w[1] = views[v].info.instrument;
    memcpy(&w[2], &views[v].volume, 4);
    memcpy(&w[3], &views[v].pan, 4);
    w[4] = views[v].active ? 1 : 0;
  }
  return 1;
}

EMSCRIPTEN_KEEPALIVE int nw_vu(float *out, int cap) {
  if (!s_song || !out || cap <= 0) return 0;
  float raw[NW_MAX_VOICES];
  const uint32_t n = nuade_vu(s_song, raw, NW_MAX_VOICES);
  uint32_t wrote = 0;
  for (uint32_t v = 0; v < n; v++) { const uint32_t c = column_of(v); if (c < (uint32_t)cap) { out[c] = raw[v]; if (c + 1 > wrote) wrote = c + 1; } }
  return (int)wrote;
}

EMSCRIPTEN_KEEPALIVE const char *nw_meta(const char *key) {
  const char *v = s_song ? nuade_meta(s_song, key) : NULL;
  return v ? v : "";
}
EMSCRIPTEN_KEEPALIVE int nw_instrument_count(void) { return s_song ? (int)nuade_instrument_count(s_song) : 0; }
EMSCRIPTEN_KEEPALIVE const char *nw_instrument_name(int n) {
  uint32_t idx = 0;
  const char *s = s_song ? nuade_instrument_name(s_song, (uint32_t)n, &idx) : NULL;
  return s ? s : "";
}
EMSCRIPTEN_KEEPALIVE int nw_instrument_index(int n) {
  uint32_t idx = 0;
  if (s_song && nuade_instrument_name(s_song, (uint32_t)n, &idx)) return (int)idx;
  return -1;
}

EMSCRIPTEN_KEEPALIVE const char *nw_player_id(void) {
  const NuadePlayer *p = s_song ? nuade_player(s_song) : NULL;
  return p ? p->id : "";
}
EMSCRIPTEN_KEEPALIVE const char *nw_player_name(void) {
  const NuadePlayer *p = s_song ? nuade_player(s_song) : NULL;
  return p ? p->name : "";
}
EMSCRIPTEN_KEEPALIVE int nw_player_count(void) { return (int)nuade_player_count(); }
EMSCRIPTEN_KEEPALIVE const char *nw_player_id_at(int i) {
  const NuadePlayer *p = nuade_player_get((uint32_t)i);
  return p ? p->id : "";
}

/* The id of the first compiled-in player whose probe says Supported for these bytes, "" if none. */
EMSCRIPTEN_KEEPALIVE const char *nw_probe(const uint8_t *data, int len, const char *name) {
  if (!data || len <= 0) return "";
  for (uint32_t i = 0; i < nuade_player_count(); i++) {
    const NuadePlayer *p = nuade_player_get(i);
    if (p && p->probe && p->probe(data, (size_t)len, name) == NuadeProbe_Supported) return p->id;
  }
  return "";
}

/* One named player's probe: 0 supported, 1 unsupported, 2 unsure, -1 no such player. */
EMSCRIPTEN_KEEPALIVE int nw_probe_with(const char *playerId, const uint8_t *data, int len, const char *name) {
  const NuadePlayer *p = playerId ? nuade_player_find(playerId) : NULL;
  if (!p || !p->probe || !data || len <= 0) return -1;
  return (int)p->probe(data, (size_t)len, name);
}

/* ---- edit slot ---- */
static void *state_ptr(void) { return s_song ? nuade_player_data(s_song) : NULL; }

EMSCRIPTEN_KEEPALIVE int nw_caps(void) {
  /* The typed <id>_from_nuade state exists in every player at the pin. No write API is published yet. */
  return state_ptr() ? NW_CAP_STATE_READ : 0;
}
/* Bytes the player's state allocation holds (all players calloc one struct), 0 if none. */
EMSCRIPTEN_KEEPALIVE int nw_state_size(void) {
  void *p = state_ptr();
  return p ? (int)malloc_usable_size(p) : 0;
}
/* Copies len bytes at offset of the player's state struct into out. Bounded by the allocation. -1 out of range. */
EMSCRIPTEN_KEEPALIVE int nw_state_read(int offset, int len, uint8_t *out) {
  void *p = state_ptr();
  if (!p || !out || offset < 0 || len < 0) return -1;
  if ((size_t)offset + (size_t)len > malloc_usable_size(p)) return -1;
  memcpy(out, (const uint8_t *)p + offset, (size_t)len);
  return len;
}
EMSCRIPTEN_KEEPALIVE int nw_cell_write(int pattern, int row, int channel, const int32_t *cellValues, int count) {
  (void)pattern; (void)row; (void)channel; (void)cellValues; (void)count;
  return -ENOSYS;
}
EMSCRIPTEN_KEEPALIVE int nw_instrument_write(int instrument, int param, int value) {
  (void)instrument; (void)param; (void)value;
  return -ENOSYS;
}

/* ---- keyboard voice: single notes of one song instrument through the format's own replayer ----
 * A second song opened on the same module and parked: its player keeps ticking, no track runs, and a key starts the
 * replayer's own note start (Medley: mdl_key_on, nuade-wasm/patches/0002; AProSys: aps_key_on, 0009; SynTracker:
 * stk_key_on, 0010; Leggless Music Editor: lme_key_on, 0011; GlueMon: gm_key_on, 0012; Major Tom: mt_key_on, 0019).
 * Rendered apart from the playing song and added to the output by the worklet, so a key sounds while the song plays or is stopped. */
#define NW_KEY_VOICE 0
/* The Paula voice a key sounds on: GlueMon's percussion is bound to its fourth. */
static uint32_t key_voice(void) {
  return gm_from_nuade(s_key) ? GM_VOICES - 1 : NW_KEY_VOICE;
}
static float *s_key_voices = NULL;
static uint32_t s_key_frames = 0;
static uint32_t s_key_subsong = 0;

EMSCRIPTEN_KEEPALIVE void nw_key_close(void) {
  if (s_key) nuade_close(s_key);
  s_key = NULL;
}

static int key_park(void) {
  if (!s_key || !nuade_start(s_key, s_key_subsong, s_rate)) return 0;
  MdlPlayer *mdl = mdl_from_nuade(s_key);
  ApsPlayer *aps = aps_from_nuade(s_key);
  if (mdl) mdl_key_park(mdl);
  else if (aps) aps_key_park(aps);
  else if (stk_from_nuade(s_key)) stk_key_park(stk_from_nuade(s_key));
  else if (lme_from_nuade(s_key)) lme_key_park(lme_from_nuade(s_key));
  else if (gm_from_nuade(s_key)) gm_key_park(gm_from_nuade(s_key));
  else if (mt_from_nuade(s_key)) mt_key_park(mt_from_nuade(s_key));
  else return 0;
  return 1;
}

/* Opens the keyboard song. 0 ok, -2 open failed, -3 start failed, -4 the player has no keyboard voice. */
EMSCRIPTEN_KEEPALIVE int nw_key_open(const uint8_t *data, int len, const char *name, const char *playerId, int subsong) {
  nw_key_close();
  const int r = open_into(&s_key, data, len, name, playerId);
  if (r != 0) return r;
  nuade_set_stereo_separation(s_key, 0.0f);
  s_key_subsong = subsong < 0 ? 0u : (uint32_t)subsong;
  if (!mdl_from_nuade(s_key) && !aps_from_nuade(s_key) && !stk_from_nuade(s_key) && !lme_from_nuade(s_key)
      && !gm_from_nuade(s_key) && !mt_from_nuade(s_key)) {
    snprintf(s_error, sizeof s_error, "no keyboard voice for this player");
    nw_key_close();
    return -4;
  }
  if (!key_park()) {
    snprintf(s_error, sizeof s_error, "keyboard start failed");
    nw_key_close();
    return -3;
  }
  return 0;
}

/* Key down: `instrument` is the replayer's instrument number, `sounding` the note value its pitch code works on. */
EMSCRIPTEN_KEEPALIVE int nw_key_on(int instrument, int sounding) {
  if (!s_key) return 0;
  ApsPlayer *aps = aps_from_nuade(s_key);
  if (aps) return (!aps->ended || key_park()) && aps_key_on(aps, NW_KEY_VOICE, instrument, sounding) ? 1 : 0;
  StkPlayer *stk = stk_from_nuade(s_key);
  if (stk) return stk_key_on(stk, NW_KEY_VOICE, instrument, sounding) ? 1 : 0;
  LmePlayer *lme = lme_from_nuade(s_key);
  if (lme) return instrument >= 0 && sounding >= 0 && lme_key_on(lme, NW_KEY_VOICE, (uint32_t)instrument, (uint32_t)sounding) ? 1 : 0;
  GmPlayer *gm = gm_from_nuade(s_key);
  if (gm) return gm_key_on(gm, instrument, sounding) ? 1 : 0;
  MtPlayer *mt = mt_from_nuade(s_key);
  if (mt) return (!mt->ended || key_park()) && mt_key_on(mt, NW_KEY_VOICE, instrument, sounding) ? 1 : 0;
  MdlPlayer *mdl = mdl_from_nuade(s_key);
  if (!mdl) return 0;
  if (mdl->ended && !key_park()) return 0;
  return mdl_key_on(mdl, NW_KEY_VOICE, (uint8_t)instrument, (uint8_t)sounding) ? 1 : 0;
}

EMSCRIPTEN_KEEPALIVE void nw_key_off(void) {
  if (!s_key) return;
  MdlPlayer *mdl = mdl_from_nuade(s_key);
  if (mdl) mdl_key_off(mdl, NW_KEY_VOICE);
  ApsPlayer *aps = aps_from_nuade(s_key);
  if (aps) aps_key_off(aps, NW_KEY_VOICE);
  StkPlayer *stk = stk_from_nuade(s_key);
  if (stk) stk_key_off(stk, NW_KEY_VOICE);
  LmePlayer *lme = lme_from_nuade(s_key);
  if (lme) lme_key_off(lme, NW_KEY_VOICE);
  GmPlayer *gm = gm_from_nuade(s_key);
  if (gm) gm_key_off(gm);
  MtPlayer *mt = mt_from_nuade(s_key);
  if (mt) mt_key_off(mt, NW_KEY_VOICE);
}

/* Renders `frames` of the keyboard voice into `stereo` (interleaved L/R, overwritten): the key's voice centred in both
 * channels, so a key is not panned hard to one side as an Amiga voice is. Returns the frames written. */
EMSCRIPTEN_KEEPALIVE int nw_key_render(float *stereo, int frames) {
  if (!s_key || !stereo || frames <= 0) return 0;
  const uint32_t n = (uint32_t)frames;
  const NuadeSongInfo *info = nuade_info(s_key);
  const uint32_t voices = info->voice_count > NW_MAX_VOICES ? NW_MAX_VOICES : info->voice_count;
  if (s_key_frames < n) {
    free(s_key_voices);
    s_key_voices = (float *)malloc((size_t)NW_MAX_VOICES * n * sizeof(float));
    s_key_frames = s_key_voices ? n : 0;
    if (!s_key_voices) return 0;
  }
  float *ptrs[NW_MAX_VOICES];
  for (uint32_t v = 0; v < voices; v++) ptrs[v] = s_key_voices + (size_t)v * n;
  NuadeRenderResult r = nuade_render(s_key, stereo, ptrs, n);
  const uint32_t voice = key_voice();
  for (uint32_t i = 0; i < r.frames; i++) {
    const float x = ptrs[voice][i];
    stereo[2 * i] = x;
    stereo[2 * i + 1] = x;
  }
  return (int)r.frames;
}

/* The PCM sounds the open song's player reads from its files, for the importer's sampler instruments. */
EMSCRIPTEN_KEEPALIVE int nw_sample_count(void) { return s_song ? (int)nuade_sample_count(s_song) : 0; }

/* The n-th sound. out: [0] data pointer (valid until nw_close), [1] frames, [2] bits, [3] loop start, [4] loop frames
 * (0 = no loop), [5] the format's number of the sound. 0 when it has no PCM. */
EMSCRIPTEN_KEEPALIVE int nw_sample(int n, int32_t *out) {
  NuadeExportSample s = {0};
  if (!s_song || n < 0 || !out || !nuade_sample_get(s_song, (uint32_t)n, &s)) return 0;
  out[0] = (int32_t)(intptr_t)s.data;
  out[1] = (int32_t)s.frames;
  out[2] = s.bits;
  out[3] = (int32_t)s.loop_start;
  out[4] = (int32_t)s.loop_frames;
  out[5] = (int32_t)s.index;
  return 1;
}

// Sean Conran: the build the module's 68000 code hash picks, for the editable grid importer. out (int32):
// [0] hash low, [1] hash high, [2] subsong count, [3] flags (1 doubled entries, 2 length ends at zero,
// 4 marker rechecked, 8 pitch index bytes, 16 start pitch shifts ascend, start pitch bias << 8), [4..7] track tables, [8..67] command letters (voice * 15 + slot), then the track list
// start of each subsong and voice at 68 + subsong * 4 + voice. Returns the ints written, -1 if refused.
EMSCRIPTEN_KEEPALIVE int nw_scr_layout(const uint8_t *data, int len, int32_t *out, int cap) {
  if (!data || len <= 0 || !out) return -1;
  ScrPlayer *player = scr_create(data, (size_t)len);
  if (!player) return -1;
  const ScrModule *m = player->module;
  const ScrBuild *b = m->build;
  int n = 68 + 4 * (int)m->subsong_count;
  if (cap < n) { scr_destroy(player); return -1; }
  out[0] = (int32_t)(uint32_t)b->code_hash;
  out[1] = (int32_t)(uint32_t)(b->code_hash >> 32);
  out[2] = (int32_t)m->subsong_count;
  out[3] = (b->track_entries_doubled ? 1 : 0) | (b->length_ends_at_zero ? 2 : 0) | (b->marker_rechecked ? 4 : 0)
           | (b->pitch_index_bytes ? 8 : 0) | (b->pitch_shifts_ascend ? 16 : 0) | (int32_t)b->start_pitch_bias << 8;
  for (int v = 0; v < SCR_VOICES; v++) {
    out[4 + v] = (int32_t)b->track_tables[v];
    for (int c = 0; c < SCR_COMMAND_SLOTS; c++) out[8 + v * SCR_COMMAND_SLOTS + c] = (uint8_t)b->commands[v][c];
  }
  for (uint32_t s = 0; s < m->subsong_count; s++) {
    for (int v = 0; v < SCR_VOICES; v++) {
      uint32_t at = b->track_lists[v];
      if (b->song_table) {
        uint32_t w = b->song_table + 8 * s + 2 * v;
        at = (uint32_t)(int32_t)(int16_t)((m->data[w] << 8) | m->data[w + 1]);
      }
      out[68 + 4 * s + v] = (int32_t)at;
    }
  }
  scr_destroy(player);
  return n;
}

/* Ben Daglish SID: the tables nuade's loader finds in the driver code (bds_module.c), for the editable grid.
 * out: [0] 1 = late revision, [1] subsong count, [2] track table (hunk offset), [3] file offset of the hunk,
 * then per subsong the three voices' order list offsets (hunk offsets). Returns the longs written, -1 when the
 * module does not load. */
static int32_t nw_be32(const uint8_t *d, uint32_t at) {
  return (int32_t)(((uint32_t)d[at] << 24) | ((uint32_t)d[at + 1] << 16) | ((uint32_t)d[at + 2] << 8) | d[at + 3]);
}

EMSCRIPTEN_KEEPALIVE int nw_bds_layout(const uint8_t *data, int len, int32_t *out, int cap) {
  if (!data || len <= 0 || !out) return -1;
  BdsCreateResult r = bds_create(data, (size_t)len);
  if (r.status != BdsStatus_Ok || !r.player) return -1;
  const BdsModule *m = &r.player->module;
  const bool late = m->revision == BdsRevision_Late;
  const int subsongs = late ? (int)m->header.subsongs : 1;
  const int n = 4 + 3 * subsongs;
  if (cap < n || (late && m->tables.subsong_orders + 12u * (uint32_t)subsongs > m->memory.size)) {
    bds_destroy(r.player);
    return -1;
  }
  out[0] = late ? 1 : 0;
  out[1] = subsongs;
  out[2] = (int32_t)m->tables.tracks;
  out[3] = 32; /* HUNK_HEADER_LONGS * 4: the hunk data follows the hunk header and the hunk's type and size */
  for (int s = 0; s < subsongs; s++) {
    for (int v = 0; v < 3; v++) {
      out[4 + 3 * s + v] = late ? nw_be32(m->memory.data, m->tables.subsong_orders + 12 * (uint32_t)s + 4 * (uint32_t)v)
                                : (int32_t)m->tables.order_lists[v];
    }
  }
  bds_destroy(r.player);
  return n;
}

/* Darius Zendeh: the tables dz_locate finds in the replayer code (dz_locate.c), for the editable grid.
 * out: [0] version (0 S, 1 '1', 2 '2'), [1] song count, [2] period table, [3] instrument table, [4] 1 = 8-byte
 * instrument entries, [5] sample base, [6] 1 = a note with bit 7 set slides, then per song: start list, loop list, pattern base, record size, voices.
 * Returns the longs written, -1 when the module does not load. */
EMSCRIPTEN_KEEPALIVE int nw_dz_layout(const uint8_t *data, int len, int32_t *out, int cap) {
  if (!data || len <= 0 || !out) return -1;
  DzPlayer *p = dz_create(data, (size_t)len);
  if (!p) return -1;
  const DzLayout *l = &p->layout;
  const int n = 7 + 5 * l->song_count;
  if (cap < n) {
    dz_destroy(p);
    return -1;
  }
  out[0] = (int32_t)l->version;
  out[1] = l->song_count;
  out[2] = (int32_t)l->period_table;
  out[3] = (int32_t)l->instrument_table;
  out[4] = l->wide_instruments ? 1 : 0;
  out[5] = (int32_t)l->sample_base;
  out[6] = l->slide ? 1 : 0;
  for (int s = 0; s < l->song_count; s++) {
    const DzSong *g = &l->songs[s];
    int32_t *o = out + 7 + 5 * s;
    o[0] = (int32_t)g->start_list;
    o[1] = (int32_t)g->loop_list;
    o[2] = (int32_t)g->pattern_base;
    o[3] = (int32_t)g->record_size;
    o[4] = g->voices;
  }
  dz_destroy(p);
  return n;
}

/* Fred Gray: the note bytes a subsong reads, for the editable grid. The notes are not code operands: the track routine
 * reads one byte per step from a table (fredgray.c track()), so the walk runs the replayer with its note hook and
 * records every table byte read, empty steps (byte 0) included.
 * out: [0] note mask, [1] 1 = bit 6 is a rest, [2] file offset of image address 0, [3] event count, then per event:
 * tick, voice, image address, byte, 1 = high nibble is the vibrato row, the track's note offset, the Paula period the
 * byte's note plays at (track() + period_of_pitch(): note, track offset, note mask, song transpose; byte 0 and a rest
 * count as note 0, so an empty step still gives the pitch a typed note lands on), 0 when it has none, the index of
 * the sound the voice holds after that tick (-1 = none). Then the sound records (see the end of nw_fg_walk).
 * Stops at the song end, at maxTicks or when out is full. Returns the longs written, -1 when the module does not load. */
typedef struct { int32_t *out; int cap, n, events; uint32_t tick; const FgPlayer *p; } NwFgWalk;

#define NW_FG_EVENT 8
#define NW_FG_SOUNDS 64
#define NW_FG_SETTLE 3

/* fredgray.c track() and period_of_pitch(), written to Paula as write_registers() does (period << 1). */
static int32_t nw_fg_period(const FgPlayer *p, uint8_t byte, const FgOp *op) {
  const FgFeatures *f = &p->layout.features;
  uint16_t note = op->nibble ? (uint16_t)(byte & 0xf) : byte;
  if (f->has_rest && !op->nibble && (note & 0x40) != 0) note = 0;
  note = (uint16_t)((note + op->offset) & f->note_mask);
  if (f->has_transpose) note = (uint16_t)(note + p->song.transpose);
  const uint16_t pitch = (uint16_t)(note << 2);
  const uint32_t at = p->layout.periods + 2u * (pitch % 48u);
  const uint32_t shift = (pitch / 48u) & 63;
  if (at + 1 >= p->work.size || shift >= 16) return 0;
  const uint16_t period = (uint16_t)(((uint16_t)p->work.image[at] << 8 | p->work.image[at + 1]) >> shift);
  return (uint16_t)(period << 1);
}

static void nw_fg_note(void *ctx, uint32_t voice, uint32_t at, uint8_t byte, const FgOp *op) {
  NwFgWalk *w = (NwFgWalk *)ctx;
  if (w->n + NW_FG_EVENT > w->cap) return;
  int32_t *o = w->out + w->n;
  o[0] = (int32_t)w->tick;
  o[1] = (int32_t)voice;
  o[2] = (int32_t)at;
  o[3] = byte;
  o[4] = op->nibble ? 1 : 0;
  o[5] = (int32_t)(int16_t)op->offset;
  o[6] = nw_fg_period(w->p, byte, op);
  o[7] = -1; /* the voice's sound, set by nw_fg_walk after the tick */
  w->n += NW_FG_EVENT;
  w->events++;
}

EMSCRIPTEN_KEEPALIVE int nw_fg_walk(const uint8_t *data, int len, int subsong, int maxTicks, int32_t *out, int cap) {
  if (!data || len <= 0 || !out || cap < 4) return -1;
  FgPlayer *p = fg_create(data, (size_t)len);
  if (!p) return -1;
  NwFgWalk w = {out, cap, 4, 0, 0, p};
  p->note_hook = nw_fg_note;
  p->note_hook_ctx = &w;
  if (!fg_start(p, subsong, NULL)) {
    fg_destroy(p);
    return -1;
  }
  /* The sounds the voices play: each distinct (lc offset into the working image, length) pair a voice holds after a
   * tick, with the image bytes NW_FG_SETTLE ticks after the first tick it holds them (the noise wave is made up again every tick, so the
   * module file does not hold its bytes). */
  int32_t snd_at[NW_FG_SOUNDS], snd_len[NW_FG_SOUNDS], snd_tick[NW_FG_SOUNDS], snd_vol[NW_FG_SOUNDS];
  int sounds = 0;
  uint8_t *snd_bytes[NW_FG_SOUNDS] = {0};
  int32_t cur[FG_VOICES];
  for (int v = 0; v < FG_VOICES; v++) cur[v] = -1;
  for (w.tick = 0; (int)w.tick < maxTicks && w.n + NW_FG_EVENT <= cap; w.tick++) {
    const int first = w.n;
    const bool looped = fg_tick(p, NULL).looped;
    for (int v = 0; v < FG_VOICES; v++) {
      const int8_t *lc = p->voices[v].paula.lc;
      const int32_t at = lc ? (int32_t)(lc - (const int8_t *)p->work.image) : -1;
      const int32_t bytes = (int32_t)p->voices[v].paula.len_words * 2;
      if (at < 0 || bytes <= 0 || (size_t)at + (size_t)bytes > p->work.size) { cur[v] = -1; continue; }
      int s = 0;
      while (s < sounds && (snd_at[s] != at || snd_len[s] != bytes)) s++;
      if (s == sounds && sounds < NW_FG_SOUNDS) {
        snd_bytes[s] = malloc((size_t)bytes);
        if (!snd_bytes[s]) { cur[v] = -1; continue; }
        memcpy(snd_bytes[s], p->work.image + at, (size_t)bytes);
        snd_at[s] = at; snd_len[s] = bytes; snd_tick[s] = (int32_t)w.tick; snd_vol[s] = 0;
        sounds++;
      }
      cur[v] = s < sounds ? s : -1;
      /* the loudest Paula volume a voice plays the sound at (its envelope's peak): the level a key on it plays at */
      if (cur[v] >= 0 && p->voices[v].paula.volume > snd_vol[s]) snd_vol[s] = p->voices[v].paula.volume;
    }
    /* A wave the player rewrites every tick (the noise wave; note starts reset its phase) is taken as it sounds
     * NW_FG_SETTLE ticks into its first note: where UADE's Paula scan reads a sample's bytes (its loop window; eco.gray
     * measured: the scan's bytes are noise phase 3, the third tick after the note start reset it). */
    for (int s = 0; s < sounds; s++) {
      if ((int32_t)w.tick == snd_tick[s] + NW_FG_SETTLE) memcpy(snd_bytes[s], p->work.image + snd_at[s], (size_t)snd_len[s]);
    }
    for (int i = first; i + NW_FG_EVENT <= w.n; i += NW_FG_EVENT) {
      const int v = out[i + 1];
      if (v >= 0 && v < FG_VOICES) out[i + 7] = cur[v];
    }
    if (looped) break;
  }
  /* After the events: the sound count, then per sound: image offset, length in bytes, first tick, peak Paula volume
   * (0..64), then the bytes
   * packed four to a long (little-endian, as the heap reads them). A sound that does not fit is left out. */
  int written = 0;
  if (w.n < cap) {
    const int count_at = w.n++;
    for (int s = 0; s < sounds; s++) {
      const int longs = 4 + (snd_len[s] + 3) / 4;
      if (w.n + longs > cap) break;
      out[w.n] = snd_at[s]; out[w.n + 1] = snd_len[s]; out[w.n + 2] = snd_tick[s]; out[w.n + 3] = snd_vol[s];
      out[w.n + longs - 1] = 0;
      memcpy(out + w.n + 4, snd_bytes[s], (size_t)snd_len[s]);
      w.n += longs;
      written++;
    }
    out[count_at] = written;
  }
  for (int s = 0; s < sounds; s++) free(snd_bytes[s]);
  out[0] = p->layout.features.note_mask;
  out[1] = p->layout.features.has_rest ? 1 : 0;
  out[2] = 0x20; /* fg_module.c FILE_CODE: the hunk data follows the hunk header and the code hunk's type and size */
  out[3] = w.events;
  fg_destroy(p);
  return w.n;
}

/* Future Composer BSI ("FUCO") walk for the editable grid: runs fcbsi.c and records, per tick:
 * - a step event (voice -1) on every tick the sequencer steps, carrying the ticks one step lasts (speed + 1);
 * - a note event per voice that started a note in that step, carrying the note byte's file offset.
 * out: [0] event count, [1] 1 = song end, 2 = every voice wrapped its sequence, 0 = maxTicks or out full,
 * [2] the first tick, [3] the instrument records after the events, then per event: tick, voice, file offset, byte,
 * transpose, instrument, the period of the note without its slide (fcbsi_periods[byte + transpose]).
 * Then per instrument 0..FC_INSTRUMENT_COUNT-1 (fcbsi_instrument_pcm): file offset of the 8-bit PCM (-1 = none),
 * length, loop start, loop length (0 = no loop), all in bytes.
 * Returns the longs written, -1 when the module does not load. */
#define NW_FCBSI_EVENT 7
#define NW_FCBSI_PATTERN_OFFSET (4 + 4 * 256)

/* nuade_mixer.h is private to the library; fcbsi_start needs a real voice set. */
NuadeVoices *nuade_mixer_create(uint32_t voice_count, uint32_t track_count, bool gates);
void nuade_mixer_destroy(NuadeVoices *mixer);

EMSCRIPTEN_KEEPALIVE int nw_fcbsi_walk(const uint8_t *data, int len, int maxTicks, int32_t *out, int cap) {
  if (!data || len <= 0 || !out || cap < 4) return -1;
  FcBsiPlayer *p = fcbsi_create(data, (size_t)len);
  if (!p) return -1;
  NuadeVoices *mix = nuade_mixer_create(FCBSI_VOICES, FCBSI_VOICES, false);
  if (!mix || !fcbsi_start(p, mix)) {
    if (mix) nuade_mixer_destroy(mix);
    fcbsi_destroy(p);
    return -1;
  }
  int n = 4, events = 0, reason = 0;
  bool wrapped[FCBSI_VOICES] = {false};
  for (int tick = 0; tick < maxTicks; tick++) {
    if (p->stopped) { reason = 1; break; }
    if (n + NW_FCBSI_EVENT * (FCBSI_VOICES + 1) > cap) break;
    uint8_t seq[FCBSI_VOICES];
    for (int v = 0; v < FCBSI_VOICES; v++) seq[v] = p->voices[v].sequence_pos;
    const bool steps = p->speed_counter <= 0;
    fcbsi_tick(p, mix);
    if (!steps) continue;
    int32_t *o = out + n;
    o[0] = tick; o[1] = -1; o[2] = 0; o[3] = (int32_t)p->speed_counter + 1; o[4] = o[5] = o[6] = 0;
    n += NW_FCBSI_EVENT; events++;
    bool all = true;
    for (int v = 0; v < FCBSI_VOICES; v++) {
      const FcBsiVoice *fv = &p->voices[v];
      if (fv->sequence_pos < seq[v]) wrapped[v] = true;
      all = all && wrapped[v];
      if (fv->duration_counter != (int16_t)fv->default_duration) continue;
      /* fcbsi_start_note advanced pattern_pos past the note byte (a 16-bit sum, signed as an index) */
      const int16_t index = (int16_t)(uint16_t)((uint16_t)(fv->pattern_pos - 1) + (fv->pattern << 8));
      const int32_t at = NW_FCBSI_PATTERN_OFFSET + index;
      if (at < 0 || at >= len || data[at] >= 0x30) continue;
      o = out + n;
      o[0] = tick; o[1] = v; o[2] = at; o[3] = data[at]; o[4] = fv->transpose; o[5] = fv->instrument;
      o[6] = (int32_t)(uint16_t)(fv->period - fv->slide_amount);
      n += NW_FCBSI_EVENT; events++;
    }
    if (all) { reason = 2; break; }
  }
  int instruments = 0;
  if (n + 4 * FC_INSTRUMENT_COUNT <= cap) {
    for (; instruments < FC_INSTRUMENT_COUNT; instruments++) {
      const int8_t *pcm;
      uint32_t length, loop_start, loop_length;
      int32_t *o = out + n;
      n += 4;
      if (!fcbsi_instrument_pcm(p, instruments, &pcm, &length, &loop_start, &loop_length)) {
        o[0] = -1; o[1] = o[2] = o[3] = 0;
        continue;
      }
      /* fcbsi.c plays from a padded copy of the module, so the offset into the copy is the file offset */
      o[0] = (int32_t)((const uint8_t *)pcm - p->chip);
      o[1] = (int32_t)length; o[2] = (int32_t)loop_start; o[3] = (int32_t)loop_length;
    }
  }
  out[0] = events;
  out[1] = reason;
  out[2] = 0;
  out[3] = instruments;
  nuade_mixer_destroy(mix);
  fcbsi_destroy(p);
  return n;
}

/**
 * SunTronic raw rips (generations A, B, C): the score as the replayer reads it. The player runs until a step comes back,
 * so the play order, row times and pitches are its own; the pattern bytes go through its own reader (sun_read_item).
 * out[0] generation (0 A, 1 B, 2 C), [1] rows played, [2] row the song loops to (-1: maxTicks came first), [3] steps,
 * [4] periods, [5] items, [6] instruments, [7] ticks traced. Then, in this order:
 *   rows:        tick, index into steps, row in the step
 *   steps:       step number in the song's table, then per voice the transpose
 *   periods:     the module's period table, one per note index (note byte complemented)
 *   items:       index into steps, voice, row, kind (SunItemKind), file offset (-1: not in the file), value, 2 arguments
 *   instruments: file offset (-1 none), length, loop start, loop length
 *   ticks:       per voice pitch (index in the high byte), period, instrument (-1 none), pitch slide per tick
 * Returns the longs written, -1 when the module is refused or `cap` is too small.
 */
#define NW_SUN_MAX_STEPS 256
EMSCRIPTEN_KEEPALIVE int nw_sun_walk(const uint8_t *data, int len, int maxTicks, int32_t *out, int cap) {
  if (!data || len <= 0 || !out || cap < 8 || maxTicks <= 0) return -1;
  SunPlayer *p = sun_create(data, (size_t)len).player;
  if (!p) return -1;
  NuadeVoices *mix = nuade_mixer_create(SUN_VOICES, SUN_VOICES, false);
  int32_t *trace = malloc((size_t)maxTicks * SUN_VOICES * 4 * sizeof(int32_t));
  int result = -1;
  if (!mix || !trace || !sun_start(p, mix)) goto done;

  const SunMemory *mem = &p->module.memory;
  const SunGen gen = p->module.build->gen;
  int n = 8, rows = 0, loop = -1, steps = 0, ticks = 0, step = -1;
  int number[NW_SUN_MAX_STEPS], first_row[NW_SUN_MAX_STEPS];
  /* generation C starts on a step number of its own that plays step 0's patterns (reset_song) */
  const uint16_t lead_in = gen == SunGen_C ? p->step_index : 0xffff;
  for (; ticks < maxTicks; ticks++) {
    sun_tick(p, mix);
    if (p->tick_count == 0) {
      if (p->row_count == 0) {
        for (step = 0; step < steps && number[step] != p->step_index; step++) {}
        if (step < steps) { loop = first_row[step]; break; }
        if (steps == NW_SUN_MAX_STEPS) goto done;
        number[steps] = p->step_index; first_row[steps] = rows; steps++;
      }
      if (n + 3 > cap) goto done;
      out[n++] = ticks; out[n++] = step; out[n++] = p->row_count;
      rows++;
    }
    for (int v = 0; v < SUN_VOICES; v++) {
      const SunVoice *sv = &p->voices[v];
      int32_t *t = trace + (ticks * SUN_VOICES + v) * 4;
      t[0] = sv->pitch; t[1] = sv->period; t[2] = sv->instrument; t[3] = sv->pitch_slide;
    }
  }

  SunStep table[NW_SUN_MAX_STEPS];
  if (n + steps * (1 + SUN_VOICES) > cap) goto done;
  for (int s = 0; s < steps; s++) {
    bool end = false;
    const int index = number[s] == lead_in ? 0 : number[s];
    table[s] = sun_module_step(&p->module, (uint32_t)index, &end);
    out[n++] = index;
    for (int v = 0; v < SUN_VOICES; v++) out[n++] = table[s].transpose[v];
  }

  /* The table rises to its last entry; what follows it in memory is other data. */
  const uint32_t periods_at = p->module.vars + p->module.build->period_table;
  int periods = 0;
  for (int last = 0; periods < 0x80; periods++) {
    const int period = sun_mem_u16(mem, periods_at + 2 * (uint32_t)periods);
    if (period <= last) break;
    if (n >= cap) goto done;
    out[n++] = last = period;
  }

  int items = 0;
  for (int s = 0; s < steps; s++) for (int v = 0; v < SUN_VOICES; v++) {
    uint32_t at = table[s].pattern[v];
    for (int row = 0; row < SUN_ROWS_PER_STEP;) {
      const uint32_t start = at;
      const SunItem item = sun_read_item(mem, gen, &at);
      if (n + 8 > cap || at - table[s].pattern[v] > SUN_ROWS_PER_STEP * SUN_MAX_ROW_BYTES) goto done;
      int32_t *o = out + n;
      o[0] = s; o[1] = v; o[2] = row; o[3] = (int32_t)item.kind;
      o[4] = start >= SUN_MODULE_BASE && at - SUN_MODULE_BASE <= (uint32_t)len ? (int32_t)(start - SUN_MODULE_BASE) : -1;
      o[5] = item.value; o[6] = item.args[0]; o[7] = item.args[1];
      n += 8; items++;
      if (item.kind == SunItem_RowEnd) row++;
    }
  }

  const int instruments = (int)sun_instrument_count(p);
  if (n + instruments * 4 + ticks * SUN_VOICES * 4 > cap) goto done;
  for (int i = 0; i < instruments; i++) {
    const int8_t *pcm;
    uint32_t frames, loop_start, loop_frames;
    const bool has = sun_instrument_pcm(p, (uint32_t)i, &pcm, &frames, &loop_start, &loop_frames);
    const ptrdiff_t at = has ? (const uint8_t *)pcm - mem->bytes : -1;
    const bool inside = has && at >= 0 && at + (ptrdiff_t)frames <= len;
    out[n++] = inside ? (int32_t)at : -1;
    out[n++] = inside ? (int32_t)frames : 0;
    out[n++] = inside ? (int32_t)loop_start : 0;
    out[n++] = inside ? (int32_t)loop_frames : 0;
  }
  memcpy(out + n, trace, (size_t)ticks * SUN_VOICES * 4 * sizeof(int32_t));
  n += ticks * SUN_VOICES * 4;
  out[0] = (int32_t)gen; out[1] = rows; out[2] = loop; out[3] = steps;
  out[4] = periods; out[5] = items; out[6] = instruments; out[7] = ticks;
  result = n;
done:
  free(trace);
  if (mix) nuade_mixer_destroy(mix);
  sun_destroy(p);
  return result;
}
