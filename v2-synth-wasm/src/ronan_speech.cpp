/**
 * The V2 speech synthesizer (Ronan) for this build: the vendored source, unchanged, plus a latch
 * in front of its note input. Speech runs on MIDI channel 16 (index 15), as in the real V2.
 *
 * The latch is an addition. In a tracker a note ends on the same tick the next one starts. Ronan
 * drops a note on that arrives before its text has reached the next '!', so the word fell one
 * syllable behind at every joined note. Here the note on waits until the text asks for it, and a
 * '_' lets go when the key is up or when the next note is already waiting.
 */
#define ronanCBTick ronanSourceTick
#define ronanCBNoteOn ronanSourceNoteOn
#define ronanCBNoteOff ronanSourceNoteOff
#define ronanCBSetCtl ronanSourceSetCtl
#include "../../third-party/v2redux/src/ronan.cpp"
#undef ronanCBTick
#undef ronanCBNoteOn
#undef ronanCBNoteOff
#undef ronanCBSetCtl

// One synth per WASM module (g_synth in v2synth_wasm.cpp), so one latch.
static bool s_keyDown = false;
static int s_notesWaiting = 0;

extern "C" {

void ronanCBNoteOn(syWRonan *ws) {
  (void)ws;
  s_keyDown = true;
  s_notesWaiting++;
}

void ronanCBNoteOff(syWRonan *ws) {
  (void)ws;
  s_keyDown = false;
}

void ronanCBSetCtl(syWRonan *ws, sU32 ctl, sU32 val) {
  ronanSourceSetCtl(ws, ctl, val);
  // A text chosen while a key is down starts on that key
  if (ctl == 4 && val < 63) s_notesWaiting = s_keyDown ? 1 : 0;
}

void ronanCBTick(syWRonan *ws) {
  if (ws->wait4off && (!s_keyDown || s_notesWaiting > 0)) ronanSourceNoteOff(ws);
  if (ws->wait4on && s_notesWaiting > 0) {
    s_notesWaiting--;
    ronanSourceNoteOn(ws);
  }
  ronanSourceTick(ws);
}

}
