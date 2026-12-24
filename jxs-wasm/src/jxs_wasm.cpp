/* SPDX-License-Identifier: GPL-3.0-or-later
 *
 * WebAssembly front for jxs_engine.cpp (JayTrax replayer, clean-room by creep; DEViLBOX adds
 * per-voice outputs, isolation and a note-start log for the channel meters).
 * The engine is included so its State is visible: the bar and step the replayer is on are
 * read from it for the position display. */
#include "jxs_engine.cpp"

#include <emscripten.h>

static synth_info g_info;
static int g_open = 0;

extern "C" {

/* 1 when the song is ready to play. `track` is the subsong. */
EMSCRIPTEN_KEEPALIVE int jxs_open(const uint8_t* data, int size, int track) {
  std::memset(&g_info, 0, sizeof(g_info));
  g_open = synthw_jxs_open("/song.jxs", data, (size_t)size, track, &g_info);
  return g_open;
}

EMSCRIPTEN_KEEPALIVE const char* jxs_error(void) { return g_info.error; }
EMSCRIPTEN_KEEPALIVE int jxs_rate(void) { return g_info.rate; }
EMSCRIPTEN_KEEPALIVE int jxs_tracks(void) { return g_info.tracks; }
EMSCRIPTEN_KEEPALIVE int jxs_duration_ms(void) { return (int)g_info.duration_ms; }
/* The bar and step (0..63) the replayer last entered. */
EMSCRIPTEN_KEEPALIVE int jxs_bar(void) { return g_open && g ? g->gbar : 0; }
EMSCRIPTEN_KEEPALIVE int jxs_step(void) { return g_open && g ? g->gstep : 0; }

/* Play on silently, whole ticks at a time, until the replayer enters row `target` (bar * 64 + step),
 * so the next jxs_render starts on that row's first frame. Call it right after jxs_open.
 * Returns the frames played; it stops early (and says how far it got) when the song ends or loops. */
EMSCRIPTEN_KEEPALIVE int jxs_seek(int target) {
  if (!g_open || !g) return 0;
  State& s = *g;
  int frames = 0;
  int last = s.gbar * 64 + s.gstep;
  while (last < target && !s.ended && s.C > 0) {
    // One request up to the tick edge leaves C at 0; the tick then runs here, as request() runs it
    // when the edge falls inside a longer request.
    for (int left = s.C; left > 0;) {
      const int n = request(s, s.buf, std::min(left, kPlayRequest));
      if (n <= 0) return frames;
      frames += n;
      left -= n;
    }
    s.C = s.T;
    piece_settings(s);
    lookahead(s);
    s.tick_at = 0;
    tick(s);
    s.tick_at = -1;
    const int now = s.gbar * 64 + s.gstep;
    if (now < last) break;   // looped back
    last = now;
  }
  s.nstrikes = s.sdone = 0;
  s.buf_n = s.buf_pos = 0;
  return frames;
}

/* Stereo float frames; returns how many were written, fewer than asked at the end. */
EMSCRIPTEN_KEEPALIVE int jxs_render(float* out, int frames) {
  return g_open ? synthw_jxs_render(out, frames) : 0;
}

/* Voices in the song (1..16). */
EMSCRIPTEN_KEEPALIVE int jxs_voices(void) { return g_open && g ? g->N : 0; }
/* Voice c's mono frames from the last jxs_render call (the first `frames` of them are valid). */
EMSCRIPTEN_KEEPALIVE const float* jxs_voice(int c) { return g_open && g && c >= 0 && c < 16 ? g->vout[c] : nullptr; }
/* Where voice c sits in the stereo field: 0 hard left, 1 hard right (its pan, as the main mix applies it). */
EMSCRIPTEN_KEEPALIVE float jxs_voice_side(int c) { return g_open && g && c >= 0 && c < 16 ? g->vside[c] : 0.5f; }
/* How many notes voice c has started up to the last frame jxs_render returned (for the channel meters). */
EMSCRIPTEN_KEEPALIVE unsigned jxs_note_starts(int c) { return g_open && g && c >= 0 && c < 16 ? g->starts[c] : 0u; }
/* Voices an isolation slot carries (bit c): left out of the main mix. */
EMSCRIPTEN_KEEPALIVE void jxs_set_isolated(unsigned mask) { if (g_open && g) g->isomask = mask; }
/* Muted voices (bit c): silent everywhere, their per-voice frames included. */
EMSCRIPTEN_KEEPALIVE void jxs_set_muted(unsigned mask) { if (g_open && g) g->mutemask = mask; }

EMSCRIPTEN_KEEPALIVE void jxs_close(void) {
  synthw_jxs_close();
  g_open = 0;
}

/* ---- keyboard preview: a second copy of the module that plays single notes on voice 0, apart from the
 * song's own State. The song is frozen (no rows advance); the replayer's own strike, instrument update and
 * effects run, so a key sounds as the song plays that instrument. ---- */
static State* g_pv = nullptr;
static int g_key[16];            // the key each voice holds: its instrument, 0 = none
static unsigned g_key_age[16], g_key_count;

/* 1 when the preview copy is ready. Replaces any earlier copy. */
EMSCRIPTEN_KEEPALIVE int jxs_preview_open(const uint8_t* data, int size) {
  delete g_pv;
  g_pv = new (std::nothrow) State();
  if (!g_pv) return 0;
  synth_info info;
  std::memset(&info, 0, sizeof(info));
  if (!open_song(*g_pv, data, (size_t)size, 0, &info)) {
    delete g_pv;
    g_pv = nullptr;
    return 0;
  }
  for (int c = 0; c < 16; ++c) {
    g_pv->ch[c].instr = 0;
    g_pv->echoamt[c] = g_pv->echoamt[0];   // an instrument sounds the same on every keyed voice
    g_key[c] = 0;
    g_key_age[c] = 0;
  }
  g_pv->frozen = true;
  return 1;
}

/* Play `note` (the grid's note number) of instrument `instrument` (1..I) on a voice of its own: the one the
 * instrument holds, else a free one, else the oldest. */
EMSCRIPTEN_KEEPALIVE void jxs_preview_note(int instrument, int note) {
  if (!g_pv || instrument < 1 || instrument > g_pv->song.I) return;
  int own = -1, free_voice = -1, oldest = 0;
  for (int c = 0; c < g_pv->N; ++c) {
    if (g_key[c] == instrument) own = c;
    if (free_voice < 0 && !g_key[c]) free_voice = c;
    if (g_key_age[c] < g_key_age[oldest]) oldest = c;
  }
  const int voice = own >= 0 ? own : free_voice >= 0 ? free_voice : oldest;
  g_key[voice] = instrument;
  g_key_age[voice] = ++g_key_count;
  Channel& h = g_pv->ch[voice];
  h.instr = 0;
  h.sample = nullptr;
  strike(*g_pv, h, note, instrument);
}

/* Release the key of `instrument` (1..I), every key when it is 0. 1 while another key is held. */
EMSCRIPTEN_KEEPALIVE int jxs_preview_stop(int instrument) {
  int held = 0;
  for (int c = 0; g_pv && c < 16; ++c) {
    if (!g_key[c]) continue;
    if (instrument && g_key[c] != instrument) { held = 1; continue; }
    g_pv->ch[c].instr = 0;
    g_key[c] = 0;
  }
  return held;
}

/* Stereo float frames of the preview (silence while no note sounds). */
EMSCRIPTEN_KEEPALIVE int jxs_preview_render(float* out, int frames) {
  if (!g_pv) return 0;
  return request(*g_pv, out, frames);
}

EMSCRIPTEN_KEEPALIVE void jxs_preview_close(void) {
  delete g_pv;
  g_pv = nullptr;
}

}
