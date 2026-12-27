/**
 * DJKeyboardHandler - Keyboard shortcuts for DJ mode
 *
 * Left-hand keys = Deck A, right-hand keys = Deck B.
 * Integrates with KeyboardRouter for view-isolated key handling.
 */

import { onWindowLeft } from '@/lib/keyboard/onWindowLeft';
import { useEffect, useCallback } from 'react';
import { useDJStore } from '@/stores/useDJStore';
import { registerViewHandler, registerViewKeyUpHandler } from '@/engine/keyboard/KeyboardRouter';
import type { NormalizedKeyEvent } from '@/engine/keyboard/types';
import { getDJEngine } from '@/engine/dj/DJEngine';
import {
  togglePlay,
  cueDeck,
  nudgeDeck,
  setDeckLineLoop,
  clearDeckLineLoop,
  setCrossfader,
  killAllDecks,
  setDeckSlipEnabled,
  setDeckRepitchLock,
  djPanic,
  setDeckPitch,
  holdNudgeDeck,
  releaseNudgeDeck,
  stepDeckTempo,
  setDeckSlipRestart,
  cycleDeckPatternLoop,
  stepDeckSongPos,
  moveDeckRows,
  setDeckKeyLock,
} from '@/engine/dj/DJActions';
import type { DeckId } from '@/engine/dj/DeckEngine';
import { DJBeatSync } from '@/engine/dj/DJBeatSync';
import { beatJump, triggerHotCue, activateSeratoLoop } from '@/engine/dj/DJBeatJump';
import {
  quantizedEQKill,
  instantEQKill,
  getQuantizeMode,
  setQuantizeMode,
  type QuantizeMode,
  type EQBand,
} from '@/engine/dj/DJQuantizedFX';
import { syncBPMToOther, phaseAlign } from '@/engine/dj/DJAutoSync';

// Physical key -> the character on a US layout, so Shift+1 still matches '1' (e.key is '!').
const CODE_CHARS: Record<string, string> = {
  Space: ' ', Minus: '-', Equal: '=', Backslash: '\\', Backquote: '`', Comma: ',', Period: '.',
  Slash: '/', Semicolon: ';', Quote: "'",
};
export function djKeyFromEvent(e: Pick<KeyboardEvent, 'code' | 'key'>): string {
  const c = e.code;
  if (/^Key[A-Z]$/.test(c)) return c.slice(3).toLowerCase();
  if (/^Digit\d$/.test(c)) return c.slice(5);
  if (CODE_CHARS[c]) return CODE_CHARS[c];
  return (c || e.key).toLowerCase();
}

// PT-1210 hold keys. Up/Down repeat only after this long held (OS repeat is ignored before).
export const PITCH_REPEAT_DELAY_MS = 600;
const FINE_STEP_BPM = 1 / 16;
let pitchKeyDownAt = 0;
let nudgeHeld: { deck: DeckId; code: string } | null = null;

export function releaseHeldNudge(): void {
  if (!nudgeHeld) return;
  releaseNudgeDeck(nudgeHeld.deck);
  nudgeHeld = null;
}

type LoopSize = 1 | 2 | 4 | 8 | 16 | 32;

const LOOP_SIZES: LoopSize[] = [1, 2, 4, 8, 16, 32];

export function useDJKeyboardHandler(): void {
  const handleKeyDown = useCallback((_normalized: NormalizedKeyEvent, originalEvent: KeyboardEvent): boolean => {
    const e = originalEvent;

    const engine = getDJEngine();
    const store = useDJStore.getState();
    const shift = e.shiftKey;
    const fd = store.djFocusDeck;

    // Helper: toggle EQ kill with quantize awareness
    const toggleEQKill = (deckId: 'A' | 'B', band: EQBand) => {
      const killKey = `eq${band.charAt(0).toUpperCase() + band.slice(1)}Kill` as 'eqLowKill' | 'eqMidKill' | 'eqHighKill';
      const current = store.decks[deckId][killKey];
      const newKill = !current;
      store.setDeckEQKill(deckId, band, newKill);
      if (getQuantizeMode() !== 'off') {
        quantizedEQKill(deckId, band, newKill);
      } else {
        instantEQKill(deckId, band, newKill);
      }
    };

    let handled = true;

    // ── Ctrl+key combos: beat jumps + Serato loop activation ──
    if (e.ctrlKey || e.metaKey) {
      const key = djKeyFromEvent(e);
      switch (key) {
        // Beat jump Deck A: Ctrl+Z/X/C/V = -16/-4/+4/+16 beats
        case 'z': beatJump('A', -16); break;
        case 'x': beatJump('A', -4); break;
        case 'c': beatJump('A', 4); break;
        case 'v': beatJump('A', 16); break;
        // Beat jump Deck B: Ctrl+M/,/./;
        case 'm': beatJump('B', -16); break;
        case ',': beatJump('B', -4); break;
        case '.': beatJump('B', 4); break;
        case '/': beatJump('B', 16); break;
        // PT-1210 cue pattern +1 / -1 (preventDefault: Ctrl+= and Ctrl+- zoom the browser)
        case '=': case '-': {
          e.preventDefault();
          const next = store.decks[fd].cuePoint + (key === '=' ? 1 : -1);
          store.setDeckCuePoint(fd, Math.max(0, Math.min(Math.max(store.decks[fd].totalPositions - 1, 0), next)));
          break;
        }
        // Serato loop Deck A: Ctrl+1-4
        case '1': activateSeratoLoop('A', 0); break;
        case '2': activateSeratoLoop('A', 1); break;
        case '3': activateSeratoLoop('A', 2); break;
        case '4': activateSeratoLoop('A', 3); break;
        // Serato loop Deck B: Ctrl+7-0
        case '7': activateSeratoLoop('B', 0); break;
        case '8': activateSeratoLoop('B', 1); break;
        case '9': activateSeratoLoop('B', 2); break;
        case '0': activateSeratoLoop('B', 3); break;
        default: handled = false;
      }
      if (handled) {
        return true;
      }
      handled = true; // reset for main switch
    }

    const k = djKeyFromEvent(e);
    switch (k) {
      // ================================================================
      // PANIC — silence FX/drumpads/mic, keep songs playing
      // Modals intercept ESC first via stopPropagation; this only fires
      // when nothing else consumed the key.
      // ================================================================
      case 'escape':
        djPanic();
        break;

      // Focus deck for the PT-1210 keys
      case 'home': store.setDjFocusDeck('A'); break;
      case 'end': store.setDjFocusDeck('B'); break;
      case 'pagedown': store.setDjFocusDeck('C'); break;

      // ================================================================
      // DECK A (left hand)
      // ================================================================
      case 'q': // Play/Pause (with spin-down)
        togglePlay('A');
        break;

      case 'w':
        if (shift) {
          // Pitch up (coarse)
          setDeckPitch('A', store.decks.A.pitchOffset + 1);
        } else {
          // Cue (jump to cue point)
          cueDeck('A', store.decks.A.cuePoint);
        }
        break;

      case 'e': // Slip cue — jump at next pattern boundary
        cueDeck('A', store.decks.A.songPos + 1);
        break;

      case 'r': // Set cue point at current position
        store.setDeckCuePoint('A', engine.deckA.replayer.getSongPos());
        break;

      case 'a': // Nudge back
        nudgeDeck('A', shift ? -5 : -2, shift ? 16 : 8);
        break;

      case 'd': // Nudge forward
        nudgeDeck('A', shift ? 5 : 2, shift ? 16 : 8);
        break;

      case 's':
        if (shift) {
          // Pitch down (coarse)
          setDeckPitch('A', store.decks.A.pitchOffset - 1);
        } else {
          // Pitch reset
          setDeckPitch('A', 0);
        }
        break;

      case 'z': // Loop on/off
        if (store.decks.A.loopActive) {
          clearDeckLineLoop('A');
          store.setDeckLoop('A', 'off', false);
        } else {
          setDeckLineLoop('A', store.decks.A.lineLoopSize);
          store.setDeckLoop('A', 'line', true);
        }
        break;

      case 'x': { // Loop size decrease (halve)
        const idx = LOOP_SIZES.indexOf(store.decks.A.lineLoopSize);
        if (idx > 0) {
          const newSize = LOOP_SIZES[idx - 1];
          store.setDeckLoopSize('A', newSize);
          if (store.decks.A.loopActive) setDeckLineLoop('A', newSize);
        }
        break;
      }

      case 'c': { // Loop size increase (double)
        const idx = LOOP_SIZES.indexOf(store.decks.A.lineLoopSize);
        if (idx < LOOP_SIZES.length - 1) {
          const newSize = LOOP_SIZES[idx + 1];
          store.setDeckLoopSize('A', newSize);
          if (store.decks.A.loopActive) setDeckLineLoop('A', newSize);
        }
        break;
      }

      case '1': case '2': case '3': case '4': {
        const ch = parseInt(k) - 1;
        if (shift) {
          // Solo: enable only this channel
          store.setAllDeckChannels('A', false);
          store.toggleDeckChannel('A', ch);
        } else {
          store.toggleDeckChannel('A', ch);
        }
        break;
      }

      case '5': // All channels on
        store.setAllDeckChannels('A', true);
        break;

      // ================================================================
      // PT-1210 keys on the focus deck (Home/End/PageDown pick the deck)
      // ================================================================
      case 'tab': // Repitch toggle = key lock toggle inverted (repitch ON = key lock OFF)
        e.preventDefault();
        setDeckKeyLock(fd, !store.decks[fd].keyLockEnabled);
        break;

      case 'backspace': // Repitch lock
        e.preventDefault();
        setDeckRepitchLock(fd, !store.decks[fd].repitchLock);
        break;

      case 'arrowleft': case 'arrowright': { // Held nudge, -/+ 1 BPM (Shift: 6)
        e.preventDefault();
        if (e.repeat) break;
        releaseHeldNudge();
        nudgeHeld = { deck: fd, code: e.code };
        holdNudgeDeck(fd, (k === 'arrowleft' ? -1 : 1) * (shift ? 6 : 1));
        break;
      }

      case 'arrowup': case 'arrowdown': { // Tempo step, repeats after a 0.6 s hold
        e.preventDefault();
        const now = Date.now();
        if (!e.repeat) pitchKeyDownAt = now;
        else if (now - pitchKeyDownAt < PITCH_REPEAT_DELAY_MS) break;
        stepDeckTempo(fd, (k === 'arrowup' ? 1 : -1) * (shift ? FINE_STEP_BPM : 1));
        break;
      }

      case 'delete': // Pitch reset
        e.preventDefault();
        setDeckPitch(fd, 0);
        break;

      // ================================================================
      // DECK B (right hand)
      // ================================================================
      case 'p': // Play/Pause (with spin-down)
        togglePlay('B');
        break;

      case 'o':
        if (shift) {
          // Pitch up (coarse)
          setDeckPitch('B', store.decks.B.pitchOffset + 1);
        } else {
          // Cue
          cueDeck('B', store.decks.B.cuePoint);
        }
        break;

      case 'i': // Slip cue
        cueDeck('B', store.decks.B.songPos + 1);
        break;

      case 'u': // Set cue point
        store.setDeckCuePoint('B', engine.deckB.replayer.getSongPos());
        break;

      case 'j': // Nudge back
        nudgeDeck('B', shift ? -5 : -2, shift ? 16 : 8);
        break;

      case 'l': // Nudge forward
        nudgeDeck('B', shift ? 5 : 2, shift ? 16 : 8);
        break;

      case 'k':
        if (shift) {
          // Pitch down (coarse)
          setDeckPitch('B', store.decks.B.pitchOffset - 1);
        } else {
          // Pitch reset
          setDeckPitch('B', 0);
        }
        break;

      case 'm': // Loop on/off
        if (store.decks.B.loopActive) {
          clearDeckLineLoop('B');
          store.setDeckLoop('B', 'off', false);
        } else {
          setDeckLineLoop('B', store.decks.B.lineLoopSize);
          store.setDeckLoop('B', 'line', true);
        }
        break;

      case ',': { // Loop size decrease
        const idx = LOOP_SIZES.indexOf(store.decks.B.lineLoopSize);
        if (idx > 0) {
          const newSize = LOOP_SIZES[idx - 1];
          store.setDeckLoopSize('B', newSize);
          if (store.decks.B.loopActive) setDeckLineLoop('B', newSize);
        }
        break;
      }

      case '.': { // Loop size increase
        const idx = LOOP_SIZES.indexOf(store.decks.B.lineLoopSize);
        if (idx < LOOP_SIZES.length - 1) {
          const newSize = LOOP_SIZES[idx + 1];
          store.setDeckLoopSize('B', newSize);
          if (store.decks.B.loopActive) setDeckLineLoop('B', newSize);
        }
        break;
      }

      case '7': case '8': case '9': case '0': {
        const chMap: Record<string, number> = { '7': 0, '8': 1, '9': 2, '0': 3 };
        const ch = chMap[k];
        if (shift) {
          store.setAllDeckChannels('B', false);
          store.toggleDeckChannel('B', ch);
        } else {
          store.toggleDeckChannel('B', ch);
        }
        break;
      }

      case '6': // All channels on (was '-', which is now pattern -1)
        store.setAllDeckChannels('B', true);
        break;

      case '\\': // Repitch lock toggle
        setDeckRepitchLock('B', !store.decks.B.repitchLock);
        break;

      // ================================================================
      // GLOBAL
      // ================================================================
      case ' ': // Play/Pause on the focus deck; Shift+Space: crossfader to center
        e.preventDefault();
        if (shift) setCrossfader(0.5);
        else togglePlay(fd);
        break;

      case 'f': // Crossfader toward A
        setCrossfader(Math.max(0, store.crossfaderPosition - 0.05));
        break;

      case 'g': // Crossfader toward B
        setCrossfader(Math.min(1, store.crossfaderPosition + 0.05));
        break;

      case 't': // Sync Deck B BPM to Deck A (use phase-locked if available)
        {
          const stateA = store.decks.A;
          const stateB = store.decks.B;
          if (stateA.beatGrid && stateB.beatGrid) {
            const semitones = syncBPMToOther('B', 'A');
            phaseAlign('B', 'A', 'beat', 'seek');
            setDeckPitch('B', semitones);
          } else {
            const semitones = DJBeatSync.syncBPM(engine.deckA, engine.deckB);
            setDeckPitch('B', semitones);
          }
        }
        break;

      case '`': // Kill all audio
        killAllDecks();
        break;

      case 'f1': // Restart at the cue pattern; Shift+F1: PFL Deck A toggle
        e.preventDefault();
        if (shift) store.setDeckPFL('A', !store.decks.A.pflEnabled);
        else cueDeck(fd, store.decks[fd].cuePoint);
        break;

      case 'f2': // Slip restart (at pattern end go to the cue pattern); Shift+F2: PFL Deck B toggle
        e.preventDefault();
        if (shift) store.setDeckPFL('B', !store.decks.B.pflEnabled);
        else setDeckSlipRestart(fd, !store.decks[fd].slipRestartArmed);
        break;

      case 'f3': // Cue pattern = current song position
        e.preventDefault();
        store.setDeckCuePoint(fd, engine.getDeck(fd).replayer.getSongPos());
        break;

      case 'f4': { // Slip mode toggle on the focus deck
        e.preventDefault();
        const newSlip = !store.decks[fd].slipEnabled;
        store.setDeckSlip(fd, newSlip);
        setDeckSlipEnabled(fd, newSlip);
        break;
      }

      // ================================================================
      // FX — DECK A (bottom row)
      // ================================================================
      case 'v': // Kill Low A
        toggleEQKill('A', 'low');
        break;

      case 'b': // Kill Mid A
        toggleEQKill('A', 'mid');
        break;

      case 'n': // Kill High A
        toggleEQKill('A', 'high');
        break;

      // ================================================================
      // FX — DECK B
      // ================================================================
      case '/': // Kill Low B
        toggleEQKill('B', 'low');
        break;

      case ';': // Kill Mid B
        toggleEQKill('B', 'mid');
        break;

      case "'": // Kill High B
        toggleEQKill('B', 'high');
        break;

      // ================================================================
      // FX — GLOBAL
      // ================================================================
      case 'h': { // Cycle quantize mode: off → beat → bar → off
        const modes: QuantizeMode[] = ['off', 'beat', 'bar'];
        const idx = modes.indexOf(getQuantizeMode());
        setQuantizeMode(modes[(idx + 1) % modes.length]);
        break;
      }

      case 'y': { // Quick sync: Deck A syncs to B (phase-locked if available)
        if (store.decks.A.beatGrid && store.decks.B.beatGrid) {
          const sem = syncBPMToOther('A', 'B');
          phaseAlign('A', 'B', 'beat', 'seek');
          setDeckPitch('A', sem);
        } else {
          const sem = DJBeatSync.syncBPM(engine.deckB, engine.deckA);
          setDeckPitch('A', sem);
        }
        break;
      }

      // ================================================================
      // F5-F7 loop (focus deck), F10 pattern loop. Hot cues: Alt+F5-F8 = Deck A cues 1-4,
      // Alt+F9-F12 = Deck B cues 1-4; Shift+Alt = cues 5-8.
      // ================================================================
      case 'f5': case 'f6': case 'f7': case 'f8': case 'f9': case 'f10': case 'f11': case 'f12': {
        e.preventDefault();
        const n = parseInt(k.slice(1));
        if (e.altKey) {
          triggerHotCue(n <= 8 ? 'A' : 'B', ((n - 5) % 4) + (shift ? 4 : 0));
        } else if (n === 5) {
          if (store.decks[fd].loopActive) {
            clearDeckLineLoop(fd);
            store.setDeckLoop(fd, 'off', false);
          } else {
            setDeckLineLoop(fd, store.decks[fd].lineLoopSize);
            store.setDeckLoop(fd, 'line', true);
          }
        } else if (n === 6 || n === 7) {
          const size = LOOP_SIZES[LOOP_SIZES.indexOf(store.decks[fd].lineLoopSize) + (n === 6 ? -1 : 1)];
          if (size) {
            store.setDeckLoopSize(fd, size);
            if (store.decks[fd].loopActive) setDeckLineLoop(fd, size);
          }
        } else if (n === 10) {
          cycleDeckPatternLoop(fd);
        }
        break;
      }

      case '=': // Song position +1; Shift: move by the loop size in rows
        e.preventDefault();
        if (shift) moveDeckRows(fd, store.decks[fd].lineLoopSize);
        else stepDeckSongPos(fd, 1);
        break;

      case '-':
        e.preventDefault();
        if (shift) moveDeckRows(fd, -store.decks[fd].lineLoopSize);
        else stepDeckSongPos(fd, -1);
        break;

      default:
        handled = false;
    }

    return handled;
  }, []);

  const handleKeyUp = useCallback((_n: NormalizedKeyEvent, e: KeyboardEvent): boolean => {
    if (nudgeHeld?.code !== e.code) return false;
    releaseHeldNudge();
    return true;
  }, []);

  useEffect(() => {
    const unregister = registerViewHandler('dj', handleKeyDown);
    const unregisterUp = registerViewKeyUpHandler('dj', handleKeyUp);
    const stopWatchingWindow = onWindowLeft(releaseHeldNudge);
    return () => {
      unregister();
      unregisterUp();
      stopWatchingWindow();
      releaseHeldNudge();
    };
  }, [handleKeyDown, handleKeyUp]);
}
