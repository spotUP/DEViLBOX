// WASM shim for drophlex's DFD ACID ENGINE (upstream/dfd_acid.h, GPL-3.0, vendored verbatim).
// Mirrors the upstream glue engine/acid_engine.cpp: the engine runs at the AudioContext rate, notes use the
// engine's live-key path, the sequencer never plays. Parameters are in the engine's natural units, by P enum index.
#include <stdlib.h>
#include <new>
#include "dfd_acid.h"

using dfd::Engine;

extern "C" {

// The engine holds about 8 MB of delay/stutter lines: heap, never the stack.
Engine* dfd_acid_create(float sr) {
  void* mem = calloc(1, sizeof(Engine));
  if (!mem) return nullptr;
  Engine* e = new (mem) Engine();
  e->init(sr);
  e->midiOut = false;   // no MIDI out in the host: the tracker drives the notes
  return e;
}

void dfd_acid_destroy(Engine* e) {
  if (!e) return;
  e->~Engine();
  free(e);
}

void dfd_acid_process(Engine* e, float* l, float* r, int n) {
  if (!e) return;
  for (int done = 0; done < n;) {
    const int len = n - done < dfd::MAXBLOCK ? n - done : dfd::MAXBLOCK;
    e->process(l + done, r + done, len);
    e->nev = 0;
    done += len;
  }
}

// hammer != 0: TT-303 hammer, legato without glide (a plain legato note slides)
void dfd_acid_note_on(Engine* e, int note, int vel, int hammer) { if (e) e->liveNote(note, vel, hammer != 0); }
void dfd_acid_note_off(Engine* e, int note) { if (e) e->liveOff(note); }
void dfd_acid_all_notes_off(Engine* e) { if (e) e->releaseAll(); }
// Tracker pitch effects: the oscillator at `mul` times the note's rate (glide kept), until set back to 1. No retrigger.
void dfd_acid_set_pitch(Engine* e, float mul) { if (e && mul > 0.f) e->bend = mul; }

void dfd_acid_set_param(Engine* e, int id, float v) {
  if (!e || id == dfd::P_AUDIO) return;   // the audio switch stays on: muting is the mixer's job
  e->setParam(id, v);
}
float dfd_acid_get_param(Engine* e, int id) { return e && id >= 0 && id < dfd::P_COUNT ? e->params[id] : 0.f; }
int dfd_acid_get_num_params() { return dfd::P_COUNT; }
int dfd_acid_get_active_voices(Engine* e) { return e && (e->gateOn || e->vca > 1e-4f) ? 1 : 0; }

// Telemetry for the panel plots: [4] = cutoff now in Hz, [5] = accent charge, [6] = note now
float dfd_acid_get_tele(Engine* e, int i) { return e && i >= 0 && i < 8 ? e->tele[i] : 0.f; }

}
