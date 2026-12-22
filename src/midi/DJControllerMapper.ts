/**
 * DJControllerMapper - Routes MIDI from DJ controllers to the DJ engine
 *
 * Handles:
 * - CC messages → DJ parameters (crossfader, EQ, filter, pitch, volume)
 * - Note messages → DJ actions (play, cue, sync, hot cues)
 * - Jog wheel → scratch control (touch = start scratch, spin = velocity)
 *
 * Registers as a MIDI message handler alongside the existing useMIDIStore handler.
 * Only active when a DJ controller preset is selected AND the DJ view is active.
 */

import { getMIDIManager } from './MIDIManager';
import { isDJContext } from './MIDIContextRouter';
import { routeDJParameter, resetDJSoftTakeover, routeParameterToEngine } from './performance/parameterRouter';
import { getDJEngine } from '../engine/dj/DJEngine';
import { useDJStore } from '../stores/useDJStore';
import { useDrumPadStore } from '../stores/useDrumPadStore';
import { useMixerStore } from '../stores/useMixerStore';
import { DJBeatSync } from '../engine/dj/DJBeatSync';
import { setDeckPitch } from '../engine/dj/DJActions';
import { getTrackerScratchController } from '../engine/TrackerScratchController';
import { useVocoderStore } from '../stores/useVocoderStore';
import type {
  DJControllerPreset,
  DJControllerCCMapping,
  DJControllerNoteMapping,
  DJControllerPitchBendMapping
} from './djControllerPresets';
import { detectDJPreset, getPresetById } from './djControllerPresets';
import { handBook } from './handBook';
import { noteLayerProgram } from './xtouchLayer';
import { getControllerLayout } from './controllerLayouts';
import type { MIDIMessage } from './types';

const _motorSendTimestamps = new Map<number, number>();
// Track which faders are physically touched (CC 101-109, value > 0 = touched)
const _faderTouched = new Map<number, boolean>();

/** Called by xTouchFeedback when a motor fader command is sent */
export function recordMotorSend(cc: number): void {
  _motorSendTimestamps.set(cc, performance.now());
}

/** Called when a fader touch sensor CC arrives */
export function setFaderTouched(faderCC: number, touched: boolean): void {
  _faderTouched.set(faderCC, touched);
}

/** Returns true if the fader is being physically held by the user */
export function isFaderTouched(faderCC: number): boolean {
  return _faderTouched.get(faderCC) ?? false;
}

/**
 * Which dub parameters the performer currently has a hand on.
 *
 * A machine-driven ride must never fight a human hand, and "a hand" means two
 * things on this surface: a touch-sensitive fader being held, and a knob whose
 * soft takeover has engaged — that knob is now driving its parameter, so the
 * machine is not.
 *
 * Returns parameter PATHS rather than CC numbers, because that is the
 * vocabulary a ride speaks.
 */
export function getHeldDubParams(): Set<string> {
  const held = new Set<string>();
  for (const [cc, touched] of _faderTouched) {
    if (!touched) continue;
    // Layer A faders are CC 1-8, Layer B 28-35; both ride channel sends.
    if (cc >= 1 && cc <= 8) held.add(`dub.channelSend.ch${cc - 1}`);
    else if (cc >= 28 && cc <= 35) held.add(`dub.channelSend.ch${cc - 28 + 8}`);
  }
  // Everything a hand is currently on. Faders report themselves through the
  // touch sensors above; a knob has none, so the fact that it is SENDING is
  // the only evidence there is.
  for (const param of handBook.held(performance.now())) held.add(param);
  return held;
}

export class DJControllerMapper {
  private static instance: DJControllerMapper | null = null;

  private activePreset: DJControllerPreset | null = null;
  private handlerRegistered = false;

  // Lookup tables built from preset (for fast message routing)
  private ccLookup = new Map<string, DJControllerCCMapping>();
  private pitchBendLookup = new Map<number, DJControllerPitchBendMapping>();
  private noteLookup = new Map<string, DJControllerNoteMapping>();
  private jogCCs = new Set<string>();       // "channel:cc" keys for jog wheel CCs
  private jogTouchNotes = new Map<string, 'A' | 'B' | 'C'>(); // "channel:note" → deck
  /** Union of noteLookup and jogTouchNotes keys — see `ownedNotes()`. */
  private ownedNoteKeys = new Set<string>();

  /** Every CC the preset speaks for — see `ownedCCs()`. */
  private ownedCCKeys = new Set<string>();

  // Active loop roll state for noteOff handling
  private activeLoopRolls = new Map<string, {
    deckId: 'A' | 'B' | 'C';
    prevLooping: boolean;
    prevSize: 1 | 2 | 4 | 8 | 16 | 32;
    timeoutId?: NodeJS.Timeout;
  }>();

  // Auto-reconnect state: remember the bound device name so we can re-bind on replug
  private boundDeviceName: string | null = null;
  private boundDeviceConnected = false;

  private constructor() {}

  static getInstance(): DJControllerMapper {
    if (!DJControllerMapper.instance) {
      DJControllerMapper.instance = new DJControllerMapper();
    }
    return DJControllerMapper.instance;
  }

  /**
   * Initialize the mapper — registers MIDI handler, restores/detects preset.
   * Safe to call multiple times (idempotent via ensureHandlerRegistered).
   */
  init(): void {
    this.ensureHandlerRegistered();
  }

  /**
   * Activate a controller preset. Builds lookup tables and registers the MIDI handler.
   */
  /** The instance, only if one has been made. Never creates one. */
  static getInstanceIfExists(): DJControllerMapper | null {
    return DJControllerMapper.instance;
  }

  setPreset(preset: DJControllerPreset | null): void {
    this.activePreset = preset;
    this.ccLookup.clear();
    this.pitchBendLookup.clear();
    this.noteLookup.clear();
    this.jogCCs.clear();
    this.jogTouchNotes.clear();
    this.ownedNoteKeys.clear();
    this.ownedCCKeys.clear();
    resetDJSoftTakeover();

    if (preset) {
      // Build CC lookup: "channel:cc" → mapping
      for (const m of preset.ccMappings) {
        this.ccLookup.set(`${m.channel}:${m.cc}`, m);
        this.ownedCCKeys.add(`${m.channel}:${m.cc}`);
      }

      for (const m of preset.pitchBendMappings ?? []) {
        this.pitchBendLookup.set(m.channel, m);
      }

      // Build note lookup: "channel:note" → mapping
      for (const m of preset.noteMappings) {
        this.noteLookup.set(`${m.channel}:${m.note}`, m);
        this.ownedNoteKeys.add(`${m.channel}:${m.note}`);
      }

      // Touch-sensitive faders answer on a SECOND CC, which the mapping table
      // does not list because nothing routes it to a parameter — but the
      // preset still speaks for it, and anything else handling it is a bug.
      for (const control of getControllerLayout(preset.id)?.controls ?? []) {
        const touchCc = control.midi.touchCc;
        if (touchCc !== undefined) this.ownedCCKeys.add(`${control.midi.channel}:${touchCc}`);
      }

      // Build jog wheel lookup
      if (preset.jogMapping) {
        const { deckA, deckB } = preset.jogMapping;
        this.jogCCs.add(`${deckA.channel}:${deckA.cc}`);
        this.jogCCs.add(`${deckB.channel}:${deckB.cc}`);
        if (deckA.touchNote !== undefined) {
          this.jogTouchNotes.set(`${deckA.channel}:${deckA.touchNote}`, 'A');
          this.ownedNoteKeys.add(`${deckA.channel}:${deckA.touchNote}`);
        }
        if (deckB.touchNote !== undefined) {
          this.jogTouchNotes.set(`${deckB.channel}:${deckB.touchNote}`, 'B');
          this.ownedNoteKeys.add(`${deckB.channel}:${deckB.touchNote}`);
        }
      }

      this.ensureHandlerRegistered();
    }
  }

  getPreset(): DJControllerPreset | null {
    return this.activePreset;
  }

  /** True when a DJ controller preset is active (so useMIDIStore should skip DJ knob bank routing) */
  hasActivePreset(): boolean {
    return this.activePreset !== null;
  }

  /**
   * Every note the active preset treats as a BUTTON or a jog touch, as
   * "channel:note" keys.
   *
   * This is what lets `useMIDIStore` keep a controller's buttons off the
   * instrument. `hasActivePreset()` was the only query it had, and the note
   * path had no gate at all: an X-Touch button is a note-on at 127, and on
   * 2026-09-23 one struck a Hively player that a song load had already torn
   * down, so the note-off found nothing and it rang until the panic button.
   * Rebuilt on every `setPreset`, so a cleared preset claims nothing.
   */
  ownedNotes(): ReadonlySet<string> {
    return this.ownedNoteKeys;
  }

  /**
   * Every CC this preset speaks for, as "channel:cc".
   *
   * `useMIDIStore` guarded against double-handling with a HARDCODED range —
   * CC 1-25 and 28-52 — which was a guess at what a preset owns rather than
   * an answer from the preset. The X-Touch's touch-sensitive faders report on
   * CC 101-109 and 111-119, all outside that guess, and the store maps CC
   * 102-106 to TB-303 parameters: so touching a fader also drove envMod,
   * decay, accent, tuning and waveform (2026-09-23).
   *
   * The note path already asked this question properly via `ownedNotes`. The
   * CC path now asks it the same way.
   */
  ownedCCs(): ReadonlySet<string> {
    return this.ownedCCKeys;
  }

  /**
   * Register our MIDI message handler with MIDIManager.
   * Called once — persists across preset changes.
   * Also subscribes to device change events for auto-reconnect.
   */
  private ensureHandlerRegistered(): void {
    if (this.handlerRegistered) return;
    this.handlerRegistered = true;

    const manager = getMIDIManager();
    manager.addMessageHandler((msg) => {
      if (!this.activePreset) return;
      // Allow MIDI through for tracker scratch even when not in DJ context
      // Individual handlers check isDJContext() when needed
      this.handleMessage(msg);
    });

    // Restore saved preset OR auto-detect from connected MIDI device
    this.restoreOrDetectPreset();

    // Snapshot the currently selected device for auto-reconnect
    this.snapshotBoundDevice();

    // Subscribe to device change events for auto-reconnect on USB replug
    // (singleton lives for app lifetime — no need to unsubscribe)
    manager.onDeviceChange(() => {
      this.handleDeviceChange();
    });
  }

  /**
   * Restore a previously saved DJ controller preset from localStorage,
   * or auto-detect from any connected MIDI input device.
   * This runs at startup so the preset is active regardless of which view is shown.
   * If the detected device isn't the selected input, opens it as an additional input.
   */
  private restoreOrDetectPreset(): void {
    const saved = localStorage.getItem('devilbox-dj-controller-preset');
    if (saved) {
      const preset = getPresetById(saved);
      if (preset) {
        console.log(`[DJControllerMapper] Restored preset from localStorage: ${preset.id} (${preset.name})`);
        this.setPreset(preset);
        // Ensure the device is open even if not the selected input
        this.ensureDeviceOpen();
        return;
      }
    }

    // Scan all connected inputs for a match (not just the selected one)
    const manager = getMIDIManager();
    const inputs = manager.getInputDevices();
    for (const input of inputs) {
      if (!input.name) continue;
      const detected = detectDJPreset(input.name);
      if (detected && detected.id !== 'generic-8x8') {
        console.log(`[DJControllerMapper] Auto-detected: ${input.name} → ${detected.name}`);
        this.setPreset(detected);
        localStorage.setItem('devilbox-dj-controller-preset', detected.id);
        // Open as additional input if not already the selected device
        if (input.id !== manager.getSelectedInput()?.id) {
          manager.openAdditionalInput(input.id);
        }
        return;
      }
    }
  }

  /**
   * Ensure the device matching the active preset is open (as additional input if needed).
   */
  private ensureDeviceOpen(): void {
    if (!this.activePreset?.detectPatterns) return;
    const manager = getMIDIManager();
    const selectedId = manager.getSelectedInput()?.id;
    const inputs = manager.getInputDevices();
    for (const input of inputs) {
      if (!input.name) continue;
      const lower = input.name.toLowerCase();
      const matches = this.activePreset.detectPatterns.some(p => lower.includes(p.toLowerCase()));
      if (matches && input.id !== selectedId) {
        manager.openAdditionalInput(input.id);
        return;
      }
    }
  }

  /**
   * Snapshot the currently selected MIDI input device name.
   * Called when the handler is first registered so we know what to reconnect to.
   */
  private snapshotBoundDevice(): void {
    const manager = getMIDIManager();
    const selected = manager.getSelectedInput();
    if (selected) {
      this.boundDeviceName = selected.name;
      this.boundDeviceConnected = true;
    }
  }

  /**
   * Handle MIDI device state changes (connect/disconnect).
   * On disconnect: log warning, keep mapping, mark as disconnected.
   * On reconnect of matching device name: automatically re-bind.
   */
  private handleDeviceChange(): void {
    const manager = getMIDIManager();
    const selected = manager.getSelectedInput();

    // Update bound device name from current selection if we don't have one yet
    if (!this.boundDeviceName && selected) {
      this.boundDeviceName = selected.name;
      this.boundDeviceConnected = true;
      return;
    }

    if (!this.boundDeviceName) return;

    // Check if the currently selected device is still connected
    if (this.boundDeviceConnected && !selected) {
      // Device disconnected — keep the mapping and preset, just mark disconnected
      console.warn(`[MIDI] DJ controller disconnected: ${this.boundDeviceName}`);
      this.boundDeviceConnected = false;
      return;
    }

    // Check if a disconnected device has come back (match by name)
    if (!this.boundDeviceConnected) {
      const inputs = manager.getInputDevices();
      const match = inputs.find(d => d.name === this.boundDeviceName && d.isConnected);
      if (match) {
        console.log(`[MIDI] DJ controller reconnected: ${match.name} — re-binding`);
        this.boundDeviceConnected = true;
        // Re-select the input by its (possibly new) ID
        manager.selectInput(match.id);
      }
    }
  }

  /**
   * Process a MIDI message against the active preset.
   */
  private handleMessage(msg: MIDIMessage): void {
    // A monitor, because guessing what a surface sends is how a whole evening
    // goes. Turn it on from the console with `__midiMonitor__ = true` and every
    // incoming message prints with what this preset believes it is — so
    // "that button does something random" becomes a fact rather than a theory.
    if ((globalThis as { __midiMonitor__?: boolean }).__midiMonitor__) {
      const n = msg.type === 'cc' ? msg.cc : msg.note;
      const key = `${msg.channel}:${n}`;
      const owns = msg.type === 'cc'
        ? this.ccLookup.get(key)
        : this.noteLookup.get(key);
      const target = owns
        ? ('param' in owns ? owns.param : owns.action)
        : 'UNMAPPED — something else in the app will handle this';
      console.log(
        `[MIDI] ${msg.type} ch${msg.channel} ${msg.type === 'cc' ? 'CC' : 'note'}${n} ` +
        `val=${msg.value ?? msg.velocity} -> ${target}`,
      );
    }

    // The LAYER buttons report themselves as a Program Change, which is what
    // the `layer-a` / `layer-b` descriptors have said all along. Listening for
    // it is how the lamps know which of a control's two notes is on show.
    if (msg.type === 'programChange' && msg.program !== undefined) {
      noteLayerProgram(msg.program);
      return;
    }

    if (msg.type === 'cc' && msg.cc !== undefined && msg.value !== undefined) {
      this.handleCC(msg.channel, msg.cc, msg.value);
    } else if (msg.type === 'pitchBend' && msg.value !== undefined) {
      this.handlePitchBend(msg.channel, msg.value);
    } else if (msg.type === 'noteOn' && msg.note !== undefined && msg.velocity !== undefined) {
      // Jog wheel touch
      const touchKey = `${msg.channel}:${msg.note}`;
      const touchDeck = this.jogTouchNotes.get(touchKey);
      if (touchDeck) {
        this.handleJogTouch(touchDeck, true);
        return;
      }

      // Action button (only trigger on velocity > 0)
      if (msg.velocity > 0) {
        this.handleNote(msg.channel, msg.note);
      }
    } else if (msg.type === 'noteOff' && msg.note !== undefined) {
      // Jog wheel release
      const touchKey = `${msg.channel}:${msg.note}`;
      const touchDeck = this.jogTouchNotes.get(touchKey);
      if (touchDeck) {
        this.handleJogTouch(touchDeck, false);
      }

      // Loop roll release
      const loopRollKey = `${msg.channel}:${msg.note}`;
      const loopRollState = this.activeLoopRolls.get(loopRollKey);
      if (loopRollState) {
        this.releaseLoopRoll(loopRollKey, loopRollState);
      }

      // PTT release (hold-to-talk: note-on = talk, note-off = mute)
      const noteMapping = this.noteLookup.get(touchKey);
      if (noteMapping && 'action' in noteMapping && noteMapping.action === 'ptt') {
        useVocoderStore.getState().setPTT(false);
      } else if (noteMapping && 'param' in noteMapping && noteMapping.offValue !== null) {
        routeParameterToEngine(noteMapping.param, noteMapping.offValue ?? 0);
      }
    }
  }

  /**
   * Handle a CC message — route to DJ parameter or jog wheel.
   */
  private handleCC(channel: number, cc: number, value: number): void {
    const key = `${channel}:${cc}`;

    // Check jog wheel
    if (this.jogCCs.has(key) && this.activePreset?.jogMapping) {
      const isA = this.activePreset.jogMapping.deckA.channel === channel
        && this.activePreset.jogMapping.deckA.cc === cc;
      this.handleJogSpin(isA ? 'A' : 'B', value);
      return;
    }

    // X-Touch Compact: when dub bus is enabled, faders 1-8 control dub channel sends
    // Layer A: CC 1-8, Layer B: CC 28-35
    if (this.activePreset?.id === 'behringer-xtouch-compact'
        && channel === 0
        && useDrumPadStore.getState().dubBus.enabled) {
      // Track fader touch sensors — Layer A CC 101-109, Layer B CC 111-119.
      //
      // Layer B's touch range was missing, so `isFaderTouched` was never true
      // for a Layer B fader and the guard below discarded every move it made:
      // that whole bank did nothing (2026-09-23).
      if (cc >= 101 && cc <= 109) {
        setFaderTouched(cc - 100, value > 0);   // touch CC 101 → fader CC 1
        return;
      }
      if (cc >= 111 && cc <= 119) {
        setFaderTouched(cc - 83, value > 0);    // touch CC 111 → fader CC 28
        return;
      }
      // Layer B addresses the SECOND bank of channels, not the same eight
      // again — otherwise the layer buys nothing on the faders.
      let chIndex = -1;
      if (cc >= 1 && cc <= 8) chIndex = cc - 1;            // Layer A → channels 1-8
      else if (cc >= 28 && cc <= 35) chIndex = cc - 28 + 8; // Layer B → channels 9-16
      if (chIndex >= 0) {
        // Only accept fader input when user is physically touching it.
        // If not touched, it's motor echo — ignore completely.
        if (!isFaderTouched(cc)) return;
        const normalized = value / 127;
        useMixerStore.getState().setChannelDubSend(chIndex, normalized);
        return;
      }
      // The NINTH fader — the master send — is motorised like the other
      // eight and had no such guard, so its own motor echo could drive it:
      // the fader fights the hand on it. Its touch sensor was already being
      // tracked by the CC 101-109 branch above (109 - 100 = 9); nothing was
      // reading it. Routing is untouched — CC 9 still travels on through the
      // parameter mapping to `dub.masterSend`.
      if (cc === 9 && !isFaderTouched(9)) return;
    }

    // Check parameter mapping
    const mapping = this.ccLookup.get(key);
    if (!mapping) return;

    // Tracker CC actions bypass normal param routing
    if (mapping.param === 'tracker_fader_gain') {
      this.executeTrackerScratchAction('tracker_fader_gain', value);
      return;
    }

    let normalized = value / 127;
    if (mapping.invert) normalized = 1 - normalized;

    // NO soft takeover here.
    //
    // It was added on 2026-09-23 against "when i pull the knobs on the
    // behringer compact they reset and start from 0". That symptom had a
    // different cause — `routeDJParameter` was dropping every `dub.*` mapping
    // because it looked them up in a table of `dj.*` routes — and with
    // takeover in front, a knob whose parameter sat HIGH could not move it at
    // all: returnGain at 0.9 and the bass shelf at 0.58 were dead, while
    // hpfCutoff at 0.05 and stereoWidth at 0.13 worked, because a knob near
    // the bottom of its travel catches a low value immediately.
    //
    // A control that does nothing until you find an invisible threshold is
    // worse than one that jumps. If the jump returns now that routing works,
    // the answer is relative-mode decoding or motor/ring sync — not a gate
    // that hides the control.

    // A hand is on this control. Say so BEFORE routing, so anything the write
    // wakes up already knows the parameter is taken. An encoder has no touch
    // sensor, so its own traffic is the only evidence there is — and without
    // it AutoDub rode the very knob being turned and dragged it back.
    handBook.note(mapping.param, performance.now());

    routeDJParameter(mapping.param, normalized);
  }

  /**
   * Handle pitch-bend messages — used by Mackie-style motor faders and jogs.
   */
  private handlePitchBend(channel: number, value: number): void {
    const mapping = this.pitchBendLookup.get(channel);
    if (mapping) {
      const normalized = mapping.invert ? 1 - value : value;
      routeDJParameter(mapping.param, normalized);
    }
  }

  /**
   * Handle a note-on message — trigger a DJ action.
   */
  private handleNote(channel: number, note: number): void {
    const key = `${channel}:${note}`;
    const mapping = this.noteLookup.get(key);
    if (!mapping) return;

    if ('param' in mapping) {
      routeParameterToEngine(mapping.param, mapping.onValue ?? 1);
      return;
    }

    // Check if this is a loop roll action
    if (mapping.action.startsWith('loop_roll_')) {
      // Store the note key for noteOff handling
      this.executeDJAction(mapping.action, key);
    } else {
      this.executeDJAction(mapping.action);
    }
  }

  /**
   * Execute a named DJ action (play, cue, sync, hot cue, etc.)
   * @param noteKey - Optional MIDI note key for tracking loop rolls
   */
  private executeDJAction(action: string, noteKey?: string): void {
    // Tracker scratch actions work without DJ engine
    if (action.startsWith('tracker_')) {
      this.executeTrackerScratchAction(action);
      return;
    }

    // Push-to-talk: note-on activates, note-off deactivates (hold-to-talk)
    if (action === 'ptt') {
      useVocoderStore.getState().setPTT(true);
      return;
    }

    // Channel mute/solo — works in any context (tracker, DJ, etc.)
    if (action.startsWith('channel_mute_')) {
      const ch = parseInt(action.replace('channel_mute_', ''), 10) - 1;
      if (ch >= 0 && ch < 32) {
        const mixer = useMixerStore.getState();
        mixer.setChannelMute(ch, !mixer.channels[ch]?.muted);
      }
      return;
    }
    if (action.startsWith('channel_solo_')) {
      const ch = parseInt(action.replace('channel_solo_', ''), 10) - 1;
      if (ch >= 0 && ch < 32) {
        const mixer = useMixerStore.getState();
        mixer.setChannelSolo(ch, !mixer.channels[ch]?.soloed);
      }
      return;
    }

    // DJ engine-dependent actions require DJ context
    if (!isDJContext()) return;

    try {
      const engine = getDJEngine();
      const store = useDJStore.getState();

      switch (action) {
        // ── Transport ──────────────────────────────────────────────
        case 'play_a': {
          if (engine.deckA.isPlaying()) {
            engine.deckA.pause();
            store.setDeckPlaying('A', false);
          } else {
            engine.deckA.play();
            store.setDeckPlaying('A', true);
          }
          break;
        }
        case 'play_b': {
          if (engine.deckB.isPlaying()) {
            engine.deckB.pause();
            store.setDeckPlaying('B', false);
          } else {
            engine.deckB.play();
            store.setDeckPlaying('B', true);
          }
          break;
        }
        case 'cue_a': {
          const cuePoint = store.decks.A.cuePoint;
          engine.deckA.cue(cuePoint);
          break;
        }
        case 'cue_b': {
          const cuePoint = store.decks.B.cuePoint;
          engine.deckB.cue(cuePoint);
          break;
        }
        case 'sync_a': {
          try {
            const semitones = DJBeatSync.syncBPM(engine.deckB, engine.deckA);
            setDeckPitch('A', semitones);
          } catch { /* other deck may not be loaded */ }
          break;
        }
        case 'sync_b': {
          try {
            const semitones = DJBeatSync.syncBPM(engine.deckA, engine.deckB);
            setDeckPitch('B', semitones);
          } catch { /* other deck may not be loaded */ }
          break;
        }

        // ── Loop Controls ──────────────────────────────────────────
        case 'loop_a': {
          store.toggleLoop('A');
          break;
        }
        case 'loop_b': {
          store.toggleLoop('B');
          break;
        }

        // ── Loop Rolls (momentary loops) ───────────────────────────
        case 'loop_roll_4_a':
        case 'loop_roll_8_a':
        case 'loop_roll_16_a':
        case 'loop_roll_32_a': {
          const size = parseInt(action.match(/\d+/)?.[0] || '4') as 1 | 2 | 4 | 8 | 16 | 32;
          this.activateLoopRoll('A', size, noteKey);
          break;
        }
        case 'loop_roll_4_b':
        case 'loop_roll_8_b':
        case 'loop_roll_16_b':
        case 'loop_roll_32_b': {
          const size = parseInt(action.match(/\d+/)?.[0] || '4') as 1 | 2 | 4 | 8 | 16 | 32;
          this.activateLoopRoll('B', size, noteKey);
          break;
        }

        // ── Beat Jump ──────────────────────────────────────────────
        case 'beatjump_back_a': {
          this.beatJump('A', -4);  // Jump back 4 beats
          break;
        }
        case 'beatjump_fwd_a': {
          this.beatJump('A', 4);  // Jump forward 4 beats
          break;
        }
        case 'beatjump_back_b': {
          this.beatJump('B', -4);
          break;
        }
        case 'beatjump_fwd_b': {
          this.beatJump('B', 4);
          break;
        }

        // ── PFL (Headphone Cue) ────────────────────────────────────
        case 'pfl_a': {
          store.togglePFL('A');
          break;
        }
        case 'pfl_b': {
          store.togglePFL('B');
          break;
        }

        // ── Quantized FX ───────────────────────────────────────────
        case 'fx_echo_a':
        case 'fx_reverb_a':
        case 'fx_delay_a':
        case 'fx_flanger_a': {
          const fxType = action.replace('fx_', '').replace('_a', '');
          this.triggerQuantizedFX('A', fxType);
          break;
        }
        case 'fx_echo_b':
        case 'fx_reverb_b':
        case 'fx_delay_b':
        case 'fx_flanger_b': {
          const fxType = action.replace('fx_', '').replace('_b', '');
          this.triggerQuantizedFX('B', fxType);
          break;
        }

        default: {
          // Hot cue actions: hotcue{N}_{a|b}
          const hotcueMatch = action.match(/^hotcue(\d)_([ab])$/);
          if (hotcueMatch) {
            const cueIndex = parseInt(hotcueMatch[1]) - 1;
            const deckId = hotcueMatch[2].toUpperCase() as 'A' | 'B' | 'C';
            const cuePoints = store.decks[deckId].seratoCuePoints;
            const cue = cuePoints.find(c => c.index === cueIndex);
            if (cue) {
              const deck = engine.getDeck(deckId);
              if (deck.playbackMode === 'audio') {
                deck.audioPlayer.seek(cue.position / 1000);
                store.setDeckState(deckId, {
                  audioPosition: cue.position / 1000,
                  elapsedMs: cue.position,
                });
              }
            }
          }
        }
      }
    } catch {
      // DJ engine not initialized
    }
  }

  /**
   * Execute tracker scratch actions (fader cut, pattern toggles).
   * These work without DJ engine — they use TrackerScratchController directly.
   */
  private executeTrackerScratchAction(action: string, midiValue?: number): void {
    const ctrl = getTrackerScratchController();
    switch (action) {
      case 'tracker_fader_cut':
        ctrl.setFaderCut(true);
        // Auto-release after 50ms if no note-off (CC mode)
        setTimeout(() => ctrl.setFaderCut(false), 50);
        break;
      case 'tracker_fader_cut_on':
        ctrl.setFaderCut(true);
        break;
      case 'tracker_fader_cut_off':
        ctrl.setFaderCut(false);
        break;
      case 'tracker_scratch_trans':
        ctrl.toggleFaderPattern('Transformer');
        break;
      case 'tracker_scratch_crab':
        ctrl.toggleFaderPattern('Crab');
        break;
      case 'tracker_scratch_flare':
        ctrl.toggleFaderPattern('Flare');
        break;
      case 'tracker_scratch_chirp':
        ctrl.toggleFaderPattern('Chirp');
        break;
      case 'tracker_scratch_stab':
        ctrl.toggleFaderPattern('Stab');
        break;
      case 'tracker_scratch_8crab':
        ctrl.toggleFaderPattern('8-Finger Crab');
        break;
      case 'tracker_scratch_twdl':
        ctrl.toggleFaderPattern('Twiddle');
        break;
      case 'tracker_scratch_stop':
        ctrl.stopFaderPattern();
        break;
      case 'tracker_fader_gain': {
        const gain = (midiValue ?? 0) / 127;
        ctrl.setFaderGain(gain);
        break;
      }
    }
  }

  /**
   * Handle jog wheel touch on/off — starts/stops scratch mode.
   * Routes to DJ engine in DJ context, or tracker turntable physics otherwise.
   */
  private handleJogTouch(deckId: 'A' | 'B' | 'C', touching: boolean): void {
    if (isDJContext()) {
      try {
        const deck = getDJEngine().getDeck(deckId);
        if (touching) {
          deck.startScratch();
          useDJStore.getState().setDeckScratchActive(deckId, true);
        } else {
          deck.stopScratch();
          useDJStore.getState().setDeckScratchActive(deckId, false);
        }
      } catch {
        // Engine not ready
      }
    } else {
      // Tracker context: jog touch = hand on record (grab mode)
      getTrackerScratchController().onMidiJogTouch(touching);
    }
  }

  /**
   * Handle jog wheel spin CC — converts relative CC to scratch velocity.
   *
   * Most DJ controllers send relative values:
   *   0-63 = clockwise (forward), 65-127 = counter-clockwise (backward)
   *   64 = no movement (some controllers), value distance from 64 = speed
   */
  private handleJogSpin(deckId: 'A' | 'B' | 'C', value: number): void {
    // Get jog wheel sensitivity multiplier from store (0.5-2.0x)
    const store = useDJStore.getState();
    const sensitivity = store.jogWheelSensitivity || 1.0;

    // Convert relative CC to velocity: 0-63 = forward, 65-127 = backward
    let velocity: number;
    if (value <= 63) {
      velocity = value / 63;         // 0 to 1 (forward, slow to fast)
    } else {
      velocity = -(128 - value) / 63; // -1 to 0 (backward, fast to slow)
    }
    velocity *= 2 * sensitivity; // Scale up for dramatic effect + apply sensitivity

    // Route to DJ engine if in DJ context, otherwise to tracker scratch
    if (isDJContext()) {
      try {
        const deck = getDJEngine().getDeck(deckId);
        deck.setScratchVelocity(velocity);
      } catch { /* Engine not ready */ }
    } else {
      // Route jog to tracker turntable physics.
      // When jog touch is active, treat as direct velocity (grab);
      // when not touching (outer ring spin), treat as nudge impulse.
      const ctrl = getTrackerScratchController();
      const isTouching = ctrl.turntable.touching;
      ctrl.onMidiJogSpin(value, isTouching);
    }
  }

  /**
   * Sync DJ parameter changes back to the Zustand store for UI feedback.
   */
  /**
   * Activate a momentary loop roll (auto-releases when pad is released).
   * Loop roll is a performance technique where a small loop plays momentarily
   * then resumes normal playback.
   * @param noteKey - Optional MIDI note key for tracking state on noteOff
   */
  private activateLoopRoll(
    deckId: 'A' | 'B' | 'C',
    beats: 1 | 2 | 4 | 8 | 16 | 32,
    noteKey?: string
  ): void {
    const store = useDJStore.getState();
    // Store previous loop state
    const wasLooping = store.decks[deckId].loopActive;
    const prevSize = store.decks[deckId].lineLoopSize;
    
    // Activate loop with specified size
    store.setLineLoopSize(deckId, beats);
    if (!wasLooping) {
      store.toggleLoop(deckId);
    }
    
    // If noteKey provided, track for immediate noteOff release
    if (noteKey) {
      // Clear any existing timeout for this note
      const existing = this.activeLoopRolls.get(noteKey);
      if (existing?.timeoutId) {
        clearTimeout(existing.timeoutId);
      }

      // Set fallback timeout (50ms)
      const timeoutId = setTimeout(() => {
        const state = this.activeLoopRolls.get(noteKey);
        if (state) {
          this.releaseLoopRoll(noteKey, state);
        }
      }, 50);

      this.activeLoopRolls.set(noteKey, {
        deckId,
        prevLooping: wasLooping,
        prevSize,
        timeoutId,
      });
    } else {
      // No note tracking (CC-based trigger): use timeout only
      setTimeout(() => {
        if (!wasLooping) {
          store.toggleLoop(deckId);
        }
        store.setLineLoopSize(deckId, prevSize);
      }, 50);
    }
  }

  /**
   * Release a loop roll immediately (called on MIDI noteOff).
   */
  private releaseLoopRoll(
    noteKey: string,
    state: {
      deckId: 'A' | 'B' | 'C';
      prevLooping: boolean;
      prevSize: 1 | 2 | 4 | 8 | 16 | 32;
      timeoutId?: NodeJS.Timeout;
    }
  ): void {
    // Clear fallback timeout
    if (state.timeoutId) {
      clearTimeout(state.timeoutId);
    }

    // Restore previous loop state
    const store = useDJStore.getState();
    if (!state.prevLooping) {
      store.toggleLoop(state.deckId);
    }
    store.setLineLoopSize(state.deckId, state.prevSize);

    // Remove from tracking
    this.activeLoopRolls.delete(noteKey);
  }

  /**
   * Jump forward/backward by beat grid.
   * Uses DJBeatJump engine to snap to nearest beat.
   */
  private beatJump(deckId: 'A' | 'B' | 'C', beats: number): void {
    try {
      const engine = getDJEngine();
      const deck = engine.getDeck(deckId);
      const store = useDJStore.getState();
      const deckState = store.decks[deckId];
      
      // Calculate new position based on BPM and beat count
      // A stretch of the track, in track seconds: the grid's BPM, not the pitched one.
      const beatsPerSecond = (deckState.beatGrid?.bpm || deckState.detectedBPM || 120) / 60;
      const secondsToJump = beats / beatsPerSecond;
      const newPosition = deckState.audioPosition + secondsToJump;
      
      // Clamp to track duration
      const clampedPosition = Math.max(0, Math.min(newPosition, deckState.durationMs / 1000));
      
      if (deck.playbackMode === 'audio') {
        deck.audioPlayer.seek(clampedPosition);
        store.setDeckState(deckId, {
          audioPosition: clampedPosition,
          elapsedMs: clampedPosition * 1000,
        });
      }
    } catch {
      // Engine not ready
    }
  }

  /**
   * Trigger quantized FX (echo, reverb, delay, flanger).
   * FX are beat-synced to the current BPM.
   */
  private async triggerQuantizedFX(deckId: 'A' | 'B' | 'C', fxType: string): Promise<void> {
    try {
      switch (fxType) {
        case 'echo': {
          // Echo out over 4 beats
          const { echoOut } = await import('@/engine/dj/DJQuantizedFX');
          echoOut(deckId, 4);
          break;
        }
        case 'reverb': {
          // Filter sweep up (simulate reverb tail)
          const { filterSweep } = await import('@/engine/dj/DJQuantizedFX');
          filterSweep(deckId, 0.8, 4); // LPF sweep up over 4 beats
          break;
        }
        case 'delay': {
          // Filter sweep down then up (delay-like effect)
          const { filterSweep } = await import('@/engine/dj/DJQuantizedFX');
          filterSweep(deckId, -0.6, 2, () => {
            filterSweep(deckId, 0, 2); // HPF down, then reset
          });
          break;
        }
        case 'flanger': {
          // Quick filter wobble
          const { filterSweep } = await import('@/engine/dj/DJQuantizedFX');
          filterSweep(deckId, 0.5, 1, () => {
            filterSweep(deckId, -0.5, 1, () => {
              filterSweep(deckId, 0, 1); // Up, down, reset
            });
          });
          break;
        }
        default:
          console.log(`Unknown FX type: ${fxType}`);
      }
    } catch (err) {
      console.warn(`[DJControllerMapper] Failed to trigger quantized FX: ${fxType}`, err);
    }
  }
}

export function getDJControllerMapper(): DJControllerMapper {
  return DJControllerMapper.getInstance();
}
