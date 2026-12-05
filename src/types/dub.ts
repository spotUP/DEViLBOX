/**
 * Dub bus types — canonical home. Originally embedded in types/drumpad.ts;
 * promoted to its own module during Phase 0 of the Tracker Dub Studio work.
 *
 * See: thoughts/shared/plans/2026-04-19-tracker-dub-studio-design.md
 */

/**
 * Dub action IDs — pad-fired "King Tubby moves" that route DJ deck audio
 * into the shared Dub Bus. Behaviors:
 *
 *   dub_throw_*     — momentary one-shot: press grabs a slice of the deck
 *                     into the echo, then releases on its own after ~1 beat.
 *                     Dry deck audio never mutes.
 *   dub_hold_*      — press-and-hold: deck audio feeds the bus while held,
 *                     closes on release. Longer captures.
 *   dub_mute_*      — "the drop": mutes dry deck + opens bus at full while
 *                     held. The classic King Tubby move.
 */
export type DubActionId =
  // ── Auto-select: resolves the currently-loudest playing deck at press ──
  // Primary layout. One pad per gesture regardless of which deck is playing —
  // the kit follows the DJ's crossfader automatically.
  | 'dub_throw' | 'dub_hold' | 'dub_mute'
  // Throw-length variants — different musical rhythmic feel
  | 'dub_slap_back'      // 0.125 beats — tiny accent grab
  | 'dub_throw_short'    // 0.25 beats  — quarter-beat chop
  | 'dub_throw_long'     // 2 beats     — big half-bar phrase grab
  // Combined "the drop" — simultaneous mute + filter sweep, the classic
  // King Tubby move where the mix drops out AND ducks tonally at once.
  | 'dub_combo_drop'
  // ── Broadcast: hit every playing deck at once ──
  | 'dub_throw_all' | 'dub_hold_all' | 'dub_mute_all'
  // ── Explicit targeting (retained for context-menu power users; not in
  //    the factory kit layout anymore since auto-select covers every case).
  | 'dub_throw_a' | 'dub_throw_b' | 'dub_throw_c'
  | 'dub_hold_a' | 'dub_hold_b' | 'dub_hold_c'
  | 'dub_mute_a' | 'dub_mute_b' | 'dub_mute_c'
  // ── Bus FX: no deck source needed ──
  | 'dub_siren'
  | 'dub_filter_drop';

/** Dub Bus — shared send FX for all drumpads. Settings apply engine-wide. */
export interface DubBusSettings {
  enabled: boolean;
  // Return gain for the whole bus (0-1). 1 = full wet.
  returnGain: number;
  // HPF cutoff on the bus input — rolls bass off the send so the echo/reverb
  // doesn't muddy the low end (classic dub trick). Default 180 Hz.
  hpfCutoff: number;
  // Spring reverb amount in the bus chain (0-1).
  springWet: number;
  // Space Echo intensity (feedback) — one shared delay, so this can run
  // higher than a per-pad chain could. 0-0.85 sensible range.
  echoIntensity: number;
  // Space Echo wet amount (0-1).
  echoWet: number;
  // Space Echo rate in ms (shorter = tighter repeats, longer = more spaced).
  echoRateMs: number;
  // Sidechain-style duck on the bus return. When loud input hits the bus,
  // the return briefly ducks so transients cut through the tail (the
  // "pumping dub" effect). 0 = no duck, 1 = full duck.
  sidechainAmount: number;
  // Sidechain source — what audio drives the ducking.
  //   'bus'     = the bus input itself (self-compression; current default)
  //   'channel' = a specific tracker channel (e.g. only the kick triggers
  //               ducking, even when it's low in the bus)
  // Channel mode works via ChannelRoutedEffects' isolation tap: a per-
  // channel worklet output is summed into the bus compressor alongside
  // the normal bus signal, so loud channel transients pull the threshold
  // down harder than the bus alone would.
  // 'bus'    = self-compression, the bus detects its own return.
  // 'channel' = one named tracker channel keys the duck.
  // 'drums'  = key on whatever channel the classifier calls the drums, found
  //            again when the song changes. The kick sits on a different
  //            channel in every song, so this is the only setting that can say
  //            "key on the kick" without the performer counting channels.
  //            Resolved by resolveDrumKeyChannel() — the same classifier the
  //            Master FX "Drums (auto)" key uses.
  sidechainSource: 'bus' | 'channel' | 'drums';
  // When sidechainSource = 'channel', which tracker channel index (0-based)
  // drives the ducking. Ignored for 'bus' mode. Defaults to 0 (first ch).
  sidechainChannelIndex: number;
  // How much of a deck's audio is injected into the bus when a dub-action
  // pad fires (throw / hold / mute). 0-1; typical 0.85-1.0.
  deckTapAmount: number;
  // Throw duration in beats — how long the tap stays open for a
  // dub_throw_* action before it begins releasing. 0.5 = eighth note.
  throwBeats: number;
  // Siren feedback target (0-0.95) — how hot the self-oscillation runs
  // when a dub_siren pad is held. Above ~0.9 gets screaming.
  sirenFeedback: number;
  // Filter drop target in Hz — where the bus LPF drops to while a
  // dub_filter_drop pad is held. 80-600 Hz is the classic muffle range.
  filterDropHz: number;
  // Echo engine — which delay effect the bus uses. Default 'spaceEcho'
  // preserves the original bus behavior. Swapping the engine changes the
  // tonal character: RE-201 adds tape magnetisation + spring reverb,
  // AnotherDelay adds wow/flutter + Freeverb, RETapeEcho adds BBD echo.
  // Character presets auto-set this per engineer (Tubby=RE-201, etc.).
  echoEngine: 'spaceEcho' | 're201' | 'anotherDelay' | 'reTapeEcho' | 'tapeEcho2' | 'tapeDelay';

  // Echo rate BPM-sync — when non-'off', the SpaceEcho `rate` is derived
  // live from transport BPM using the selected note division instead of
  // the free-running `echoRateMs`. That's how classic dub delays stay
  // locked to the groove: repeats hit on the beat subdivisions.
  //   '1/4'  = quarter note   (one repeat per beat)
  //   '1/8'  = eighth note    (tight stutter)
  //   '1/8D' = dotted eighth  (the classic reggae/dub skank feel)
  //   '1/16' = sixteenth      (very dense)
  //   '1/2'  = half note      (long dub tail)
  echoSyncDivision: 'off' | '1/4' | '1/4T' | '1/8' | '1/8D' | '1/8T' | '1/16' | '1/2';
  // Throw quantize — when non-'off', dub throws wait for the next beat
  // subdivision boundary before firing. Gives the pad a "locked-to-the-
  // groove" feel instead of free-timing. 'offbeat' is the King Tubby
  // signature: hits land on the "&" between beats so echoes fill onbeats.
  //   'off'     = fire immediately
  //   '1/16'    = tight grid — hit feels perfectly locked
  //   '1/8'     = next eighth boundary
  //   'offbeat' = next half-beat (the "&" between downbeats)
  //   'bar'     = next downbeat only (biggest moves)
  throwQuantize: 'off' | '1/16' | '1/8' | 'offbeat' | 'bar';

  // ─── Sound coloring (research doc 2026-04-20_dub-sound-coloring.md) ──────
  // King Tubby bass shelf on the ECHO INPUT (what the echo and spring get) —
  // resonant lowshelf for the tail's "weight." The whole mix's bass is
  // `masterBassDb`. Gain in dB (negative = cut), Q around 0.7-1.0.
  // Default +3 dB to give the bus some inherent dub heft out of the box.
  bassShelfGainDb: number;
  bassShelfFreqHz: number;
  bassShelfQ: number;
  /** The whole mix's bass (dB, -12..+12; 0 = unchanged): the deck's Master
   *  BASS fader. Drives only the master insert's low end - shelf, low-band
   *  drive and the trim that pays for it. `bassShelfGainDb` used to drive it
   *  too, so the fader also re-voiced what went into the echo: "the bass
   *  shelf knob makes a huge difference on reverb ... should it not just add
   *  or remove bass?" (2026-09-30; the return moved ~6 dB over -6..+6). */
  masterBassDb: number;
  /** Master-only bass enhancer (dB). Stacks on top of `masterBassDb` for
   *  the master-insert dry path ONLY — does not affect the wet bus's
   *  feedback-loop bass shelf. Use this to add punch without triggering the
   *  feedback-runaway "BWOOOOOOOOO" that high `bassShelfGainDb` produces.
   *  Clamped to ±18 dB. Default 0. */
  masterBassPunchDb: number;
  // Scientist mid-scoop — peaking cut around 700 Hz for the "hollow" dub
  // space that lets vocals + horns pop through the echo tail. Gain in dB
  // (negative = cut). Default 0 — engage per-engineer via CHARACTER preset.
  midScoopGainDb: number;
  midScoopFreqHz: number;
  midScoopQ: number;
  // Master bus stereo width at the return (M/S matrix).
  //   0.0 = mono (Perry / Tubby era)
  //   1.0 = neutral stereo (what you have today)
  //   2.0 = doubled side signal (Mad Professor ping-pong width)
  stereoWidth: number;

  // Engineer character preset — applies a curated snapshot of every
  // coloring param when selected. 'custom' = user-edited, don't overwrite.
  characterPreset: 'custom' | 'tubby' | 'scientist' | 'perry' | 'madProfessor' | 'jammy';

  /** Glue compressor bypass — Scientist mode. When true sets the glue
   *  DynamicsCompressor to 1:1 ratio (unity), passing the signal untouched.
   *  Research: Scientist explicitly rejected all bus compression as a design
   *  principle. Default false (3:1 ratio, −14 dB threshold active). */
  glueBypass: boolean;

  // ─── Altec-style stepped HPF (Tubby "Big Knob") ─────────────────────────
  // When true, the bus snaps hpfCutoff to the nearest of 11 discrete Altec
  // positions (70/100/150/250/500/1k/2k/3k/5k/7.5k/10k Hz) on every write.
  // Gives the rhythmic-click feel of Tubby sweeping his 9069B passive
  // filter on effect-return channels. Independent of HPF slope (which is
  // always 18 dB/oct as of 2026-04-20 — 3-biquad cascade).
  hpfStepped: boolean;
  /** Altec 9069B T-network resonant peak gain (dB). The real passive filter
   *  has a resonant hump just above the cutoff that gives Tubby's sweeps their
   *  characteristic voice vs a plain HPF. 0 = flat/off, 2.5 = authentic Altec.
   *  Q is fixed at 2.0 (moderately tight peak). */
  hpfResonanceDb: number;

  // ─── Liquid sweep — parallel short-delay comb filter with LFO ──────────
  // Dub's "liquid drums" motion. Technically a flanger (1-10ms modulated
  // delay + feedback); in practice the move also overlaps phaser territory
  // and swept-filter pseudo-phasing on returns. One amount knob: 0 = off,
  // 1 = full parallel send. Rate + depth expose per-preset for character.
  sweepAmount: number;   // 0..1, wet send level
  sweepRateHz: number;   // LFO rate, 0.05-5 Hz (dub norm: 0.1-0.5)
  sweepDepthMs: number;  // delay-time sweep excursion ±ms
  sweepFeedback: number; // 0-0.85, how "resonant" the comb gets

  // ─── Tape saturation mode ──────────────────────────────────────────────
  // 'single':     one WaveShaper (current default). 30 ips-adjacent.
  // 'stack':      3 parallel WaveShapers with different drives + uncorrelated
  //               wow, modeling Perry's 4-track-bounce tape-stacking at 7.5ips.
  // 'tape15ips':  heavier drive + rolled-off treble curve, mimicking slower
  //               tape speed (half of 30 ips). Research-quoted as the dub
  //               engineer's trick for "heavier/dirtier bottom."
  tapeSatMode: 'single' | 'stack' | 'tape15ips';

  // ─── Mad Professor asymmetric L/R ping-pong ──────────────────────────────
  // Two delay lines panned hard L/R with independent delay times (research:
  // Ariwa's SDE-3000 ran 3/8 note to the left and 1/2 note to the right).
  // Creates genuine stereo rhythmic motion vs the M/S width which is
  // mono-compatible. Activates on startPingPong(); off by default.
  pingPongLMs: number;   // left delay time in ms (default: 337.5 = 3/8 at 120 BPM)
  pingPongRMs: number;   // right delay time in ms (default: 450 = 1/2 at 120 BPM)
  pingPongFeedback: number; // feedback 0-0.9 (default 0.45)
  pingPongWet: number;   // 0-1 (default 0.65)
  /** When true, L/R delay times auto-calculate from BPM: L = 3/8 beat,
   *  R = 1/2 beat (the Ariwa SDE-3000 configuration). */
  pingPongSyncToBpm: boolean;

  // ─── RE-201 delay mode ────────────────────────────────────────────────────
  // The tape-head combination on the RE-201 engine, 0-10: RE201_DELAY_MODES.
  // Ignored when echoEngine is not 're201'. Default 1, head 1 only.
  re201DelayMode: number;

  // ─── Dub siren preset ────────────────────────────────────────────────────
  // The voice MANUAL siren fires play (siren pad, joystick, dubSiren move): a
  // DubSirenSynth preset id (DUB_SIREN_PRESETS, 'dub-siren-*') or, for SID
  // songs, a SID siren preset id (SID_SIREN_PRESETS). An id the active engine
  // cannot play falls back to that engine's default. Auto Dub ignores it: each
  // of its fires draws a voice from the persona (sirenVoice.ts).
  sirenPreset: string;

  // ─── SpaceEcho head mode (RE-201 mode selector) ──────────────────────────
  // The RE-201 has 12 mode positions selecting which tape heads are active
  // and whether the spring reverb is mixed in. Only applies when echoEngine
  // is 'spaceEcho'. Ignored (no-op) for re201/anotherDelay/reTapeEcho.
  //
  // Head map (per SpaceEchoEffect.setMode):
  //   1=H1,  2=H2,  3=H3,  4=H2+H3
  //   5=H1+reverb,  6=H2+reverb,  7=H3+reverb
  //   8=H1+H2+reverb,  9=H2+H3+reverb,  10=H1+H3+reverb
  //   11=all heads+reverb,  12=reverb only
  echoMode: number;  // 1-12, default 1 (single head)

  // ─── SpaceEcho in-feedback filters ───────────────────────────────────────
  // HPF in the feedback path prevents low-end buildup: each repeat passes
  // through a highpass, so bass rumble can't accumulate pass-over-pass.
  // The RE-201's tape-head gap naturally acts as a HPF around 200-400 Hz.
  //
  // LPF in the feedback path progressively darkens each repeat: simulates
  // tape-head wear and head-to-tape distance — the further a repeat travels,
  // the more HF is lost. Classic "warm distant echo" character.
  //
  // Both filters ramp smoothly (50 ms) so automating them during playback
  // (e.g. sweeping feedbackLpfHz down on a breakdown) is click-free.
  echoFeedbackHpfHz: number;  // 20-2000 Hz, default 250
  echoFeedbackLpfHz: number;  // 500-20000 Hz, default 4000

  // ─── Optional plate-stage insert (2026-04-21) ──────────────────────────
  // When non-'off', a plate reverb is inserted as a POST-processing stage
  // at the very end of the bus chain (after the M/S width matrix, before
  // the return gain). The spring + echo still run their normal path —
  // the plate only adds an additional colored tail on top. Useful for
  // layering a long Mad Professor cathedral OR a metallic Dattorro plate
  // over the shorter Aelapse spring + tape echo character.
  //
  // 'off'          = no plate stage (current behavior, bus unchanged)
  // 'madprofessor' = MVerb + pre-HPF + post-LPF (long dark PCM-70 voicing)
  // 'dattorro'     = Jon Dattorro 1997 plate (metallic, "infinite" tail)
  plateStage: 'off' | 'madprofessor' | 'dattorro';
  // Wet amount for the plate stage (0-1). 0 = bypassed (even when
  // plateStage !== 'off'); 1 = fully wet. Default 0.35 — audible colored
  // tail without overwhelming the bus.
  plateStageMix: number;

  // ─── Return EQ — sweepable parametric on the return path (2026-04-23) ──
  // 4-band WASM parametric EQ inserted between midScoop and LPF on the
  // return path. Only band 2 (peaking) is exposed as the primary dub knob;
  // bands 1/3/4 are flat by default (advanced users tweak via MCP).
  // The classic Tubby technique: sweep a resonant peak across the echo/
  // spring return to make it "sing." Always 100% wet (series insert).
  returnEqEnabled: boolean;
  returnEqFreq: number;   // band 2 center freq, 200-5000 Hz
  returnEqGain: number;   // band 2 gain, -18 to +18 dB (0 = flat/bypass)
  returnEqQ: number;      // band 2 Q, 0.5-8 (higher = narrower/more resonant)
  // Advanced: bands 1/3/4 for MCP/power users. Flat (0 dB gain) by default.
  returnEqB1Freq: number;
  returnEqB1Gain: number;
  returnEqB1Q: number;
  returnEqB3Freq: number;
  returnEqB3Gain: number;
  returnEqB3Q: number;
  returnEqB4Freq: number;
  returnEqB4Gain: number;
  returnEqB4Q: number;
  // ─── Fil4 HP / LP on the return EQ (2026-04-27) ──────────────────────────
  returnEqHpEnabled: boolean;
  returnEqHpFreq: number;    // Hz
  returnEqHpQ: number;
  returnEqLpEnabled: boolean;
  returnEqLpFreq: number;    // Hz
  returnEqLpQ: number;

  // ─── Sweep mode — comb filter vs true phaser (2026-04-23) ─────────────
  // 'comb' = current liquid-sweep short-delay flanger (default)
  // 'phaser' = CalfPhaser WASM all-pass cascade (authentic Mutron Bi-Phase)
  sweepMode: 'comb' | 'phaser';
  /**
   * What Sub Harmonic does while it is held.
   *
   * 'pulse' — a short sine fired by an envelope follower on the low band, at
   * the pitch the bass is playing. Discrete, beat-synced weight on each kick.
   * 'continuous' — the lowpassed bass itself, added back as a bed. No
   * triggering, no pitch detection; it cannot go out of key because it IS the
   * bassline. Thicker and more "dub", but it adds weight rather than
   * brightness, since it reinforces content that is already there.
   *
   * Two different characters, not two settings of one: the pulse is a gesture,
   * the bed is a layer. Both are wanted, so both ship.
   */
  subHarmonicMode: 'pulse' | 'continuous';
  phaserRate: number;      // LFO rate Hz (0.01-10)
  phaserDepth: number;     // LFO depth (0-1)
  phaserStages: number;    // all-pass stages (2-12)
  phaserFeedback: number;  // feedback (-0.95 to 0.95)

  // ─── Post-echo tape saturation (2026-04-23) ───────────────────────────
  // Second tape sat AFTER echo output, BEFORE spring. First echo repeat
  // overdrives hard, subsequent repeats lighter (they're quieter).
  // Creates "degrading repeats" character. Independent of pre-echo tapeSat.
  postEchoSatEnabled: boolean;
  postEchoSatDrive: number;  // 0-1 drive amount

  // ─── Ring modulator (2026-04-23) ──────────────────────────────────────
  // Parallel send into RingModEffect WASM. Carrier multiplied with input.
  ringModEnabled: boolean;
  ringModFreq: number;      // carrier frequency Hz (20-2000)
  ringModWaveform: number;  // 0=sine, 1=square, 2=triangle, 3=saw
  ringModMix: number;       // 0-1 wet/dry on the ring mod output
  ringModAmount: number;    // 0-1 how much ring mod signal in the bus

  // ─── Lo-fi / voltage starve (2026-04-23) ──────────────────────────────
  // Bitta WASM bitcrusher for "near dead battery" / dictaphone effects.
  lofiEnabled: boolean;
  lofiBits: number;         // 1-16 bit depth (16 = full quality / off)

  // ─── External feedback loop (2026-04-23) ──────────────────────────────
  // Messian Dread: "Don't use delay feedback internally — loop back through
  // a mixer channel." Routes echo/spring return back to echo input through
  // a gain + parametric EQ. Adds mixer coloration to each repeat — the
  // "mixing desk as sound source" technique.
  extFeedbackGain: number;  // 0-0.85 (capped below unity to prevent runaway)
  extFeedbackEqFreq: number;  // 200-5000 Hz center of peaking EQ on feedback path
  extFeedbackEqGain: number;  // -18 to +18 dB
  extFeedbackEqQ: number;     // 0.5-8

  // ─── Club simulation via convolution (2026-04-23) ─────────────────────
  // ConvolverNode on the master output with algorithmically generated IRs.
  // Simulates listening in a real venue — "how does this mix translate to
  // a sound system dance?" (Interruptor).
  clubSimEnabled: boolean;
  clubSimPreset: 'smallClub' | 'soundSystem' | 'studioMonitor';
  clubSimMix: number;  // 0-1 dry/wet blend

  // ─── Effect chain order (2026-04-23) ──────────────────────────────────
  // "Combine effects in unusual order" — Interruptor. The two core effects
  // (echo + spring) can be reordered for dramatically different textures:
  // - 'echoSpring': echo → spring (default, Tubby/Scientist)
  //   Echoes get spring reverb → each repeat is progressively more washy
  // - 'springEcho': spring → echo (Perry — liquid chaos)
  //   Reverb tail gets echoed → "a room repeated", each repeat is a room
  // - 'parallel': both receive dry input, mix at output
  //   Independent echo + spring textures blended together
  chainOrder: 'echoSpring' | 'springEcho' | 'parallel';

  // ─── Auto EQ (2026-04-27) ────────────────────────────────────────────────
  /** 0–1 blend of computed auto-EQ curve toward flat. 0=flat, 1=full curve. Default 0.85. */
  autoEqStrength: number;
  /** Last genre label used by auto-EQ — set by DubBus when analysis fires. */
  autoEqLastGenre: string;
}

/**
 * The RE-201 engine's delay modes, as re201-wasm/RE201WASM.cpp (delayMode
 * switch) implements them. The one list the type, the panel and the presets
 * read - the old copies called 9 "H2 + H3 + Reverb", but 9 is all three heads
 * with no reverb.
 */
export const RE201_DELAY_MODES: readonly { value: number; label: string; heads: number }[] = [
  { value: 0, label: 'Reverb only', heads: 0 },
  { value: 1, label: 'Head 1', heads: 1 },
  { value: 2, label: 'Head 2', heads: 1 },
  { value: 3, label: 'Head 3', heads: 1 },
  { value: 4, label: 'Heads 1 + 2', heads: 2 },
  { value: 5, label: 'Heads 1 + 3', heads: 2 },
  { value: 6, label: 'Heads 2 + 3', heads: 2 },
  { value: 7, label: 'Head 1 + Reverb', heads: 1 },
  { value: 8, label: 'Heads 1 + 2 + Reverb', heads: 2 },
  { value: 9, label: 'Heads 1 + 2 + 3', heads: 3 },
  { value: 10, label: 'Heads 1 + 2 + 3 + Reverb', heads: 3 },
];

export const DEFAULT_DUB_BUS: DubBusSettings = {
  enabled: false,
  // Defaults tuned so dub moves are CLEARLY audible alongside the dry mix.
  // Subtle settings produced "I hear mostly the music" — the dub tail was
  // ~8 dB below the dry. These values put the tail within 3 dB of dry,
  // which is where King Tubby / Scientist records actually sit.
  // Gig-fix (2026-04-18): dropped returnGain 1.0 → 0.55. At 1.0 the dub
  // tail hit the master bus at parity with deck output — sirens + echo
  // throws were ~+6 dB hotter than the music. 0.55 sits it ~-5 dB under
  // the dry mix, which is where real dub records actually mix (the tail
  // supports, never dominates). User can push it back up via the Dub
  // Bus panel return knob if they want.
  //
  // The knob spans 0..1 (panel, MIDI CC, NKS map). A 3.0 default plus a fixed
  // +11 dB wet make-up were both tried on 2026-10-02 and both put the wash
  // over the dry mix ("almost no bass at all with dub bus on"); held toggles
  // get their own lift instead (WET_GESTURE_LIFT).
  returnGain: 0.85,
  // HPF default is 40 Hz — effectively off. Dub Bus is used across drumpad,
  // tracker, and DJ views, but only the DJ view benefits from rolling bass
  // off the send (deck kick + echo = mud). Drumpad + tracker mix per
  // channel/pad, so the kick is already placed; HPF at 180 Hz stripped the
  // low end of a bassy tom or synth bass before the echo could do anything
  // with it. DJ users who want the dub-trick HPF raise it via the Dub Bus
  // panel slider (20-600 Hz range).
  hpfCutoff: 40,
  springWet: 0.40,       // was 0.55
  echoIntensity: 0.62,   // was 0.55 — 4-5 repeats before decay
  echoWet: 0.5,          // 0.7 was too dominant — dark feedback LPF smeared the whole return.
                         // 0.5 keeps echo audible as accent without drowning clarity.
  echoRateMs: 300,
  echoEngine: 'spaceEcho',
  sidechainAmount: 0.15,
  sidechainSource: 'bus',
  sidechainChannelIndex: 0,
  deckTapAmount: 0.75,   // gig-fix: was 1.0 — tap is ALREADY hitting a
                         // bus with echo+spring+feedback; full deck into
                         // it stacks on top of the dry mix and overloads
                         // the return. 0.75 = -2.5 dB lands cleanly.
  throwBeats: 0.5,
  sirenFeedback: 0.85,
  filterDropHz: 220,
  // Echo sync defaults to the dotted eighth (owner decision 2026-12-05);
  // throw quantize stays off.
  echoSyncDivision: '1/8D',
  throwQuantize: 'off',

  // Coloring defaults — mild Tubby shelf out of the box so the bus has
  // some inherent dub character, mid scoop off (engaged per preset),
  // neutral stereo width. User picks a CHARACTER to load the full voicing.
  //
  // Bass shelf corner at 150 Hz. It was 80 Hz "deep sub", and on tracker
  // programme that lifted a band the music does not have: AHX and most module
  // bass lives at 80-200 Hz, and small speakers reproduce nothing under ~80.
  // Measured on the live insert 2026-09-22, bassShelfGainDb 12: +0.5 dB
  // broadband at 60 Hz. Moved live to 150 Hz — "it feels heavier".
  // Q 0.7: a low shelf above 0.707 overshoots at its corner, and at 150 Hz
  // that overshoot lands on the low mids — with AutoDub running and the BASS
  // control at its top, "everything gets muddled" (2026-09-22). At 60 Hz the
  // same bump sat under the programme and went unheard.
  bassShelfGainDb:  2,
  masterBassDb:     0,
  bassShelfFreqHz:  150,
  bassShelfQ:       0.7,
  masterBassPunchDb: 0,
  midScoopGainDb:   0,
  midScoopFreqHz:   700,
  midScoopQ:        1.4,
  stereoWidth:      1.0,
  characterPreset:  'custom',

  glueBypass:       false,
  // Head 1 only: distinct repeats. The stock RE-201 default (7, head 1 +
  // its own spring) put a second spring in front of the bus's spring and
  // plate, and the owner heard the dub echo as reverb: "SKANK skank ..."
  // is nothing i have heard yet" (2026-09-30). The bus has its own reverbs.
  re201DelayMode:   1,
  sirenPreset:      'dub-siren-dubplate',
  hpfStepped:       false,
  hpfResonanceDb:   0,
  pingPongLMs:          337,   // ~3/8 note at 120 BPM
  pingPongRMs:          450,   // ~1/2 note at 120 BPM
  pingPongFeedback:     0.45,
  pingPongWet:          0.65,
  pingPongSyncToBpm:    false,
  sweepAmount:      0,
  sweepRateHz:      0.15,
  sweepDepthMs:     4,
  sweepFeedback:    0.72,
  tapeSatMode:      'single',
  echoMode:         1,        // single head, plain repeats (owner decision 2026-12-05)
  echoFeedbackHpfHz: 350,   // was 250 — more low-end cleanup each repeat pass
  echoFeedbackLpfHz: 4000,
  // Default stage is 'madprofessor', NOT 'off'.
  //
  // The plate WASM is only built when plateStage !== 'off', and the mix write
  // is discarded outright when there is no plateSend node. With 'off' as the
  // default that made the Plate mix knob a no-op out of the box — the exact
  // opposite of its own documented 0.35 "audible colored tail" default. The
  // knob was not dead code, it was a control with nothing behind it.
  plateStage:       'madprofessor',
  plateStageMix:    0.35,

  // Return EQ — active with air shelf by default. Tape sat + dark feedback LPF
  // absorb high frequencies; +2 dB shelf at 8 kHz restores presence without
  // brightness. Band 2 (sweepable peak) stays flat until the user engages it.
  returnEqEnabled:  true,
  returnEqFreq:     800,
  returnEqGain:     0,      // band 2 flat — the performance sweep knob
  returnEqQ:        2.0,
  returnEqB1Freq:   100,
  returnEqB1Gain:   0,
  returnEqB1Q:      0.7,
  returnEqB3Freq:   2500,   // low presence band
  returnEqB3Gain:   0,
  returnEqB3Q:      0.7,
  returnEqB4Freq:   8000,
  returnEqB4Gain:   2.5,   // air shelf: restores sparkle the tape/echo steals
  returnEqB4Q:      0.7,
  returnEqHpEnabled: false,
  returnEqHpFreq:    20,
  returnEqHpQ:       0.7,
  returnEqLpEnabled: false,
  returnEqLpFreq:    20000,
  returnEqLpQ:       0.7,

  // Sweep mode — comb by default (backwards compat).
  sweepMode:        'comb',
  subHarmonicMode:  'pulse',
  phaserRate:       0.3,
  phaserDepth:      0.7,
  phaserStages:     6,
  phaserFeedback:   0.5,

  postEchoSatEnabled: false,
  postEchoSatDrive:   0.35,

  ringModEnabled:   false,
  ringModFreq:      440,
  ringModWaveform:  0,     // sine
  ringModMix:       0.5,
  ringModAmount:    0,

  lofiEnabled:      false,
  lofiBits:         16,    // full quality = effectively off

  extFeedbackGain:    0,      // off by default
  extFeedbackEqFreq:  1000,   // 1kHz center
  extFeedbackEqGain:  0,      // flat
  extFeedbackEqQ:     1.5,    // moderate bandwidth

  clubSimEnabled:     false,
  clubSimPreset:      'soundSystem',
  clubSimMix:         0.15,   // subtle — just adds room character

  chainOrder:         'echoSpring',

  autoEqStrength:   0.85,
  autoEqLastGenre:  '',
};

/**
 * The tail fields a dead return takes with it. Restored from factory when the
 * return is found closed — see `repairStoredDubBusVoicing`.
 */
/**
 * Top of the Return knob. The panel slider, the MIDI CC route and the NKS map
 * all span 0..this.
 */
export const DUB_RETURN_GAIN_MAX = 1;

const DUB_TAIL_FIELDS = [
  'returnGain',
  'echoWet',
  'echoIntensity',
  'echoRateMs',
] as const satisfies readonly (keyof DubBusSettings)[];

/**
 * Is this bus able to make a sound at all?
 *
 * `DubBus.return_` is the last node before the master and the ONLY route to
 * the speakers for the whole wet bus: the echo, the spring, and every
 * generated move layer (siren, stab, crack, sub, reverse) connect to it. A
 * return at zero is not a quiet mix, it is a mute with extra steps — measured
 * live at -137 dB on the return while every stage upstream of it carried
 * signal normally.
 */
export function isDubBusAudible(settings: Partial<DubBusSettings>): boolean {
  // Not `=== 0`: a stored value can also be missing or corrupt, and both kill
  // the bus just as thoroughly.
  return settings.returnGain !== undefined && settings.returnGain > 0;
}

/** Siren voice names before 2026-12-05 (never wired), mapped to real presets. */
const LEGACY_SIREN_PRESETS: Readonly<Record<string, string>> = {
  rasta: 'dub-siren-dubplate',
  pirate: 'dub-siren-cosmic',
  foghorn: 'dub-siren-foghorn',
  alarm: 'dub-siren-alert',
};

/**
 * A dub bus saved with its return closed is wreckage, not a voicing; one saved
 * above the Return knob's range is a leftover of an old calibration.
 *
 * `setDubBus` persists the whole voicing on every write, from every source —
 * the panel knobs, a controller CC (`parameterRouter.ts` maps the wet bank to
 * CC47-53 and writes straight through), an MCP `set_dub_bus_settings`, a
 * measurement probe. Boot rehydrates it verbatim, so one machine write of a
 * control bank used to end every later session with a bus that lit its buttons
 * and moved no air: "moves light up but there is no siren sound".
 *
 * The repair is deliberately narrow. A closed return is the one state with no
 * reading — there is no mix you can want from a bus that cannot be heard, and
 * it is the exact shape a bank dumped to its minimums leaves behind. So the
 * TAIL fields (the ones that decide whether a dub tail exists at all) go back
 * to factory. Everything else is the performer's: an open return is honoured
 * however quiet, a dry echo is a real decision, and spring mix, HPF, stereo
 * width, colouring and EQ are all left exactly as saved.
 *
 * Deliberately NOT a schema-version bump. The store's version gate discards
 * the entire key on a bump — every program, pad and MIDI mapping with it —
 * and none of that is broken.
 */
export function repairStoredDubBusVoicing(stored: DubBusSettings): DubBusSettings {
  // The four named siren voices never played; their nearest real preset.
  const legacySiren = LEGACY_SIREN_PRESETS[stored.sirenPreset];
  const merged = legacySiren ? { ...stored, sirenPreset: legacySiren } : stored;
  if (!isDubBusAudible(merged)) {
    const repaired: DubBusSettings = { ...merged };
    for (const field of DUB_TAIL_FIELDS) {
      repaired[field] = DEFAULT_DUB_BUS[field];
    }
    return repaired;
  }
  // A return above the knob's range cannot be set from the panel or a
  // controller, only stored by a build that defaulted it to 3.0
  // (2026-10-02). Left alone it would sit +11 dB hot until the knob was
  // first touched.
  if (merged.returnGain > DUB_RETURN_GAIN_MAX) return { ...merged, returnGain: DUB_RETURN_GAIN_MAX };
  return merged;
}

/**
 * Check an outside write (MCP, a controller script) against the settings
 * shape before it reaches the store, which persists whatever it is given.
 *
 * Every key must be a real DubBusSettings field, and every value must have the
 * type the default has (a finite number where the default is a number). A bad
 * write is refused whole, with every problem named, rather than half-applied.
 */
export function checkDubBusPatch(
  raw: unknown,
): { ok: true; patch: Partial<DubBusSettings> } | { ok: false; errors: string[] } {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, errors: ['settings must be an object of DubBusSettings fields, e.g. { "returnGain": 0.8 }'] };
  }
  const errors: string[] = [];
  const defaults = DEFAULT_DUB_BUS as unknown as Record<string, unknown>;
  for (const [key, value] of Object.entries(raw)) {
    if (!(key in defaults)) { errors.push(`unknown field "${key}"`); continue; }
    const want = typeof defaults[key];
    if (typeof value !== want || (want === 'number' && !Number.isFinite(value as number))) {
      errors.push(`"${key}" must be a ${want === 'number' ? 'finite number' : want}, got ${JSON.stringify(value)}`);
    }
  }
  if (Object.keys(raw).length === 0) errors.push('settings is empty');
  return errors.length ? { ok: false, errors } : { ok: true, patch: raw as Partial<DubBusSettings> };
}

/** The 11 stepped positions of the Altec 9069B filter, per audiothing.net/
 *  pasttofuturereverbs.gumroad.com. Discrete positions the original unit
 *  clicked through — reproducing this is what gives the "Big Knob" sweep
 *  its characteristic rhythmic staccato. */
export const ALTEC_HPF_STEPS = [70, 100, 150, 250, 500, 1000, 2000, 3000, 5000, 7500, 10000] as const;

/** Snap a frequency to the nearest Altec step (log-spaced). */
export function snapToAltecStep(hz: number): number {
  let nearest: number = ALTEC_HPF_STEPS[0];
  let best = Math.abs(Math.log(hz) - Math.log(nearest));
  for (const step of ALTEC_HPF_STEPS) {
    const d = Math.abs(Math.log(hz) - Math.log(step));
    if (d < best) { best = d; nearest = step; }
  }
  return nearest;
}

// ─── Engineer character presets ─────────────────────────────────────────────
// Each preset snapshots the coloring params + echo + spring for a signature
// dub engineer voicing. See research doc
// thoughts/shared/research/2026-04-20_dub-sound-coloring.md for the sourcing
// behind each value (console, reverb type, quoted rules).
//
// Triggered via setDubBus({ characterPreset: 'tubby' | ... }) — the mirror
// effect in the bus consumer merges the preset's fields over current
// settings. Only the fields each preset is *defining* are listed; other
// params (return gain, sidechain amount) stay at user setting.

export interface DubCharacterPreset {
  label: string;
  description: string;
  overrides: Partial<DubBusSettings>;
  // Non-settings params (spring params + character flags) are applied
  // directly to the bus by DubBus.applyCharacterPreset().
  springsLength?: number;
  springsDamp?: number;
  springsChaos?: number;
  springsScatter?: number;
  springsTone?: number;
  tapeSatDrive?: number;  // 0..1 — TapeSat WaveShaper curve drive
  /** Default channel send levels applied when this preset is selected.
   *  Keyed by inferred channel role. 'default' is the fallback for any
   *  channel whose name doesn't match a known role. Applied to ALL visible
   *  channels on preset load — gives the bus audio to process immediately. */
  defaultSendsByRole?: {
    percussion?: number;
    bass?: number;
    lead?: number;
    chord?: number;
    arpeggio?: number;
    pad?: number;
    default: number;
  };
  /** Per-channel PerChannelDubFx settings applied when this preset loads.
   *  Keyed by channel role. 'default' is the fallback. */
  perChannelFxByRole?: {
    percussion?: ChannelFxConfig;
    bass?: ChannelFxConfig;
    lead?: ChannelFxConfig;
    chord?: ChannelFxConfig;
    arpeggio?: ChannelFxConfig;
    pad?: ChannelFxConfig;
    skank?: ChannelFxConfig;
    default?: ChannelFxConfig;
  };
}

export interface ChannelFxConfig {
  /** The channel's sound-shaping slot (lib/dub/channelShape.ts). */
  shape: import('@/lib/dub/channelShape').ChannelShapeKind;
  /** The slot's main parameter; omitted = the kind's default. */
  shapeValue?: number;
  reverbSend: number;
  sweepAmount: number;
  sweepRateHz?: number;
  sweepDepthMs?: number;
  sweepFeedback?: number;
}

/**
 * Character presets, and what each number in them is actually based on.
 *
 * Gate F3 — evidence levels. The historical record supports EQUIPMENT,
 * TECHNIQUES and broad working practices. It does not support numbers: nobody
 * wrote down that King Tubby's bass shelf sat at +9 dB around 60 Hz, because
 * no such control existed to write down. Presenting a reconstruction as
 * documented fact is the part that would be wrong, so every value below is
 * labelled with what it rests on:
 *
 *   L1 — DOCUMENTED FACT.
 *        "Tubby used an Altec stepped high-pass filter." Attested by the
 *        people who were there and by the surviving equipment.
 *
 *   L2 — STRONG TECHNICAL INFERENCE.
 *        "A stepped HPF is therefore the right character control for a Tubby
 *        preset." Follows from L1 and from how the equipment behaves, but is
 *        a conclusion rather than a record.
 *
 *   L3 — CREATIVE PARAMETERIZATION.
 *        "Set that shelf to +9 dB at 60 Hz." Ours. Chosen because it sounds
 *        right in THIS system, on THIS signal path, and it would have to be
 *        rechosen if either changed.
 *
 * The labels are not decoration: an L3 number is free to be retuned by ear
 * whenever it stops sounding right, while changing an L1 or L2 choice means
 * the preset has stopped representing the engineer it is named after. Anyone
 * tuning these should know which they are touching.
 *
 * Unless a comment says otherwise, every numeric value here is L3.
 */
export const DUB_CHARACTER_PRESETS: Record<Exclude<DubBusSettings['characterPreset'], 'custom'>, DubCharacterPreset> = {
  tubby: {
    label: 'King Tubby',
    description: 'Dark, noisy, loose-spring. Stepped filter + tape-echo feedback. Narrow stereo. Light bus compression.',
    overrides: {
      returnGain:     0.75,  // heavy bus presence — Tubby is LOUD
      hpfCutoff:      65,   // was 100 — lower to let sub-bass breathe
      hpfStepped:     true,   // L1: the Altec's stepped "Big Knob" is documented equipment.
      hpfResonanceDb: 2.5,    // L2 that it should resonate (the 9069B T-network does); L3 for 2.5 dB.
      // L2: Tubby's mixes are bass-forward and that is well attested. L3: every
      // number here — the shelf, its corner and its Q are ours, not his.
      bassShelfGainDb: 9, bassShelfFreqHz: 90,  bassShelfQ: 0.9,   // 90 Hz is the research figure (§B); 60 lifted nothing the programme had
      masterBassPunchDb: 6,   // dry-path punch — Tubby's signature kick weight
      midScoopGainDb:  0,
      echoIntensity:  0.55,   // was 0.65 — echoSpring mode: repeats each get a spring tail,
                               // so fewer repeats avoids exponential spring buildup
      echoRateMs:     300,
      echoWet:        0.80,
      springWet:      0.50,   // restored — Tubby's spring is load-bearing
      sidechainAmount: 0.3,
      stereoWidth:    0.45,  // narrow — 4-track console + loose spring
      sweepAmount:    0,      // no flanger; Tubby's "sweep" was filter, not comb
      // Tubby's MCI 416B ran at 15 ips — heavier, dirtier bottom. tape15ips
      // gives the same "heavier/dirtier bottom" character that makes the bus
      // feel phat the way Perry's tape-stack does, with Tubby's own voice.
      tapeSatMode:   'tape15ips',
      echoFeedbackHpfHz: 180,  // was 250 — let more low-end survive echo repeats
      echoFeedbackLpfHz: 5500, // was 3000 — brighter echo tails, less "in a jar"
      re201DelayMode: 9,       // H1+H2+H3, no reverb (three-tap). This said 7 with the same
                               // intent, but 7 is head 1 + the RE-201's own spring - the
                               // double spring this comment meant to avoid. Aelapse provides
                               // the spring separately.
      echoEngine:    're201',     // Tubby's MCI → RE-201 signal chain
      chainOrder:    'echoSpring', // echo FIRST (historically correct for Tubby's RE-201):
                                    // dry → RE-201 tape echo → spring. springEcho was borrowed
                                    // from Perry but kills audibility: in springEcho the RE-201
                                    // output is the ONLY contributor to the bus return (spring
                                    // feeds into RE-201, not directly to output), so the RE-201
                                    // echoing a low-energy spring tail produces an inaudible wash.
                                    // echoSpring: spring's output reaches the sidechain directly,
                                    // each RE-201 repeat goes through the spring once (the "double
                                    // tail" concern), but springWet: 0.50 keeps that under control.
      // Tubby's return EQ — meant to be swept by hand during performance, not left on.
      // Keeping it enabled at a fixed frequency created a constant 700Hz "beep".
      // User can enable + sweep manually via DubBusPanel.
      returnEqEnabled: false,
      returnEqFreq:   700,
      returnEqGain:   3,
      returnEqQ:      1.5,
    },
    springsLength: 0.35, springsDamp: 0.35, springsChaos: 0.20, springsScatter: 0.75, springsTone: 0.65,
    // springsScatter 0.60 → 0.75 — more spatial diffusion in the spring tail
    // so even the narrow Tubby width has dimensional depth.
    tapeSatDrive:  0.65,  // 0.55 → 0.65 — drive the 15 ips curve harder for phat low end.
    // Tubby's style: everything through the bus, loud. Drums + bass dominate;
    // melodic lines get heavy echo throws; nothing stays dry.
    defaultSendsByRole: { percussion: 1.0, bass: 0.85, lead: 0.70, chord: 0.60, arpeggio: 0.60, pad: 0.50, default: 0.55 },
    // Percussion gets the signature liquid comb sweep. Bass stays completely
    // dry (no filter, no reverb — it competes with the bass shelf). Leads get
    // a gentle HPF to prevent mud buildup during echo throws.
    perChannelFxByRole: {
      percussion: { shape: 'hpf', shapeValue: 150, reverbSend: 0.0, sweepAmount: 0.75, sweepRateHz: 0.08, sweepDepthMs: 4.0, sweepFeedback: 0.70 },
      bass:       { shape: 'off', shapeValue: 80,  reverbSend: 0.0, sweepAmount: 0.0 },
      lead:       { shape: 'hpf', shapeValue: 200, reverbSend: 0.0, sweepAmount: 0.50, sweepRateHz: 0.15, sweepDepthMs: 5.0, sweepFeedback: 0.65 },
      chord:      { shape: 'hpf', shapeValue: 120, reverbSend: 0.0, sweepAmount: 0.40, sweepRateHz: 0.10, sweepDepthMs: 3.0, sweepFeedback: 0.60 },
      skank:      { shape: 'hpf', shapeValue: 120, reverbSend: 0.0, sweepAmount: 0.55, sweepRateHz: 0.12, sweepDepthMs: 4.0, sweepFeedback: 0.65 },
      arpeggio:   { shape: 'hpf', shapeValue: 180, reverbSend: 0.0, sweepAmount: 0.35, sweepRateHz: 0.15, sweepDepthMs: 4.5, sweepFeedback: 0.62 },
      pad:        { shape: 'off', shapeValue: 80,  reverbSend: 0.0, sweepAmount: 0.0 },
      default:    { shape: 'hpf', shapeValue: 150, reverbSend: 0.0, sweepAmount: 0.45, sweepRateHz: 0.12, sweepDepthMs: 3.5, sweepFeedback: 0.65 },
    },
  },
  scientist: {
    label: 'Scientist',
    description: 'Bright, dry, precise. Plate not spring. ZERO bus compression. Extreme mid-scoop on drops.',
    overrides: {
      chainOrder:    'echoSpring',  // echo first: distinct repeats. Unset, a preset
                                    // inherited the bus's order - Perry's spring-first
                                    // wash once he had been loaded (2026-09-30).
      returnGain:     0.65,
      hpfCutoff:       50,   // was 80 — more sub-bass room
      glueBypass:      true,   // research: "try mastering a song with compression" — he rejected ALL bus comp
      hpfStepped:      false,
      bassShelfGainDb: 1,     // drier low end vs Tubby
      masterBassPunchDb: 4,   // dry-path punch — Scientist still wants tight, present low end
      midScoopGainDb: -10, midScoopFreqHz: 700, midScoopQ: 1.6,  // deeper signature scoop
      echoIntensity:  0.35,   // drier — Scientist's hallmark precision
      echoRateMs:     280,
      echoWet:        0.55,
      springWet:      0.30,   // plate decays faster than spring; less wet
      sidechainAmount: 0.7,   // more pumping to compensate for no bus comp
      stereoWidth:    1.4,
      sweepAmount:    0,
      tapeSatMode:   'single',
      echoFeedbackHpfHz: 300,   // research spec: tighter HPF — Scientist's precise, dry repeats
      echoFeedbackLpfHz: 5000,  // research spec: brighter tail — plate, not spring
      echoEngine:    'tapeDelay',  // "echo explosions and blasts of feedback": long dark tape repeats (thoughts/shared/plans/2026-12-02_dub-persona-delays.md)
      echoMode:      5,            // tapeDelay wear: Dub Echo
    },
    springsLength: 0.55, springsDamp: 0.25, springsChaos: 0.40, springsScatter: 0.55, springsTone: 0.70,
    // springsScatter 0.40 → 0.55 — wider plate-style diffusion adds dimension
    // without sacrificing Scientist's precision.
    tapeSatDrive:  0.40,  // 0.20 → 0.40 — more body without losing clarity.
    // Scientist: selective — melodics get the most echo, bass controlled,
    // drums moderate. The mid-scoop drop only bites when leads are routed in.
    defaultSendsByRole: { percussion: 0.70, bass: 0.60, lead: 0.80, chord: 0.50, arpeggio: 0.55, pad: 0.40, default: 0.45 },
    // No comb sweep (antithetical to precision). "Dry" means minimal direct
    // spring sends — Scientist's reverb should come from the echo decay, not
    // constant spring saturation. Leads get a touch of plate air; everything
    // else stays analytical and clean.
    perChannelFxByRole: {
      percussion: { shape: 'hpf', shapeValue: 200, reverbSend: 0.0,  sweepAmount: 0.0 },
      bass:       { shape: 'lpf', shapeValue: 800, reverbSend: 0.0,  sweepAmount: 0.0 },
      lead:       { shape: 'hpf', shapeValue: 250, reverbSend: 0.25, sweepAmount: 0.0 },
      chord:      { shape: 'off', shapeValue: 200, reverbSend: 0.0,  sweepAmount: 0.0 },
      skank:      { shape: 'hpf', shapeValue: 250, reverbSend: 0.10, sweepAmount: 0.0 },
      arpeggio:   { shape: 'hpf', shapeValue: 220, reverbSend: 0.20, sweepAmount: 0.0 },
      pad:        { shape: 'off', shapeValue: 200, reverbSend: 0.15, sweepAmount: 0.0 },
      default:    { shape: 'hpf', shapeValue: 180, reverbSend: 0.0,  sweepAmount: 0.0 },
    },
  },
  perry: {
    label: 'Lee "Scratch" Perry',
    description: 'Stacked tape saturation. Near-mono. Kickable spring with high chaos. Dark shelf, subtractive air. Phaser-like comb sweep on parallel send.',
    overrides: {
      returnGain:     0.90,  // crushed, dominant bus
      hpfCutoff:       40,
      hpfStepped:      false,
      bassShelfGainDb: 2, bassShelfFreqHz: 80, bassShelfQ: 0.5,
      masterBassPunchDb: 8,   // dry-path punch — Perry's saturated, fat low end
      midScoopGainDb: -4, midScoopFreqHz: 800,
      echoIntensity:  0.45,   // 0.55 → 0.45 — fewer audible repeats so 400 Hz energy
                              // can't pile up in the self-feeding loop and turn muddy
      echoRateMs:     380,
      echoSyncDivision: '1/4T', // research: Perry used triplet-feel echoes against the riddim
      echoWet:        0.60,   // was 0.80 — spring feeds echo in springEcho order, so this was doubling reverb
      springWet:      0.20,   // was 0.28
      sidechainAmount: 0.4,
      stereoWidth:    0.25,  // near-mono — Perry's defining texture
      // Perry had actual phasers (Mutron Bi-Phase, Eventide, MXR Phase 90)
      // on guitars and vocals. True phaser mode with all-pass cascade.
      sweepAmount:    0.50,
      sweepMode:      'phaser',
      phaserRate:     0.15,   // slow, Space Echo wow territory
      phaserDepth:    0.8,
      phaserStages:   8,      // Mutron Bi-Phase is 6-stage; 8 for extra depth
      phaserFeedback: 0.65,
      tapeSatMode:    'stack', // 3 parallel tape paths ≈ 4-track bouncing
      echoFeedbackHpfHz: 220,   // 150 → 220 — cut sub-bass mud from repeats. Sub frequencies
                                // pile up in the feedback loop and get more pronounced with
                                // every pass, turning the tail muddy after ~3-4 repeats.
      echoFeedbackLpfHz: 3500,  // 3200 → 3500 — slightly brighter, still tape-warm. Lower
                                // value caused the tail to sound dark+thick (mud territory).
      // Research: "Space Echo output patched back into a second TEAC input →
      // semi-manual feedback loop." The extFeedback loop recreates this —
      // return audio re-enters the input chain through a peaking EQ, creating
      // the self-feeding chaos that defined Perry's Black Ark sound.
      extFeedbackGain:   0.035,  // 0.06 → 0.035 — halved so the self-feeding loop quiets
                                 // down quickly after the initial impact instead of
                                 // sustaining at full level for many seconds.
      extFeedbackEqFreq: 400,   // 400 Hz — the tape-saturation warmth zone
      extFeedbackEqGain: 1,     // 3 → 1 dB — was the main mud culprit. +3 dB at 400 Hz
                                // compounded over each feedback pass (3 dB × N passes)
                                // eventually saturated the low-mids into wool.
      extFeedbackEqQ:    1.2,
      echoEngine:    'tapeDelay',  // Space Echo driven into distortion at the Black Ark (plan 2026-12-02_dub-persona-delays.md)
      echoMode:      4,            // tapeDelay wear: Damaged Tape
      chainOrder:    'springEcho',   // spring FIRST: reverb cloud feeds the echo,
                                      // so repeats decay cleanly instead of adding
                                      // new reverb tail to each repeat
    },
    springsLength: 0.65, springsDamp: 0.55, springsChaos: 0.85, springsScatter: 0.85, springsTone: 0.45,
    // springsLength stays at 0.65 (the tail still LINGERS as long as before).
    // springsDamp 0.20 → 0.55 — high-frequency energy decays much faster, so the
    // perceived loudness of the spring drops quickly even though the physical
    // ring-out continues. This is the "fast attenuation, slow decay" feel: the
    // initial impact is loud, then it falls away into a quiet sustained tail.
    tapeSatDrive:  0.70,   // per-path drive; stack provides total character
    // Perry: maximum chaos — everything bleeds. He literally had nothing dry.
    // The self-feeding ext-feedback loop needs all channels routed through.
    defaultSendsByRole: { percussion: 1.0, bass: 0.95, lead: 0.90, chord: 0.85, arpeggio: 0.85, pad: 0.80, default: 0.85 },
    // No filters — Perry's philosophy was "everything through, nothing dry."
    // reverbSend is 0 — Perry's reverb comes from the echo→spring chain (chainOrder: springEcho),
    // not from direct per-channel spring taps. Constant direct sends created a rolling reverb bed.
    // Phaser sweep is present but moderate — too high across all channels stacks into a wash.
    perChannelFxByRole: {
      percussion: { shape: 'off', shapeValue: 80,  reverbSend: 0.0, sweepAmount: 0.40, sweepRateHz: 0.12, sweepDepthMs: 6.0, sweepFeedback: 0.65 },
      bass:       { shape: 'off', shapeValue: 80,  reverbSend: 0.0, sweepAmount: 0.35, sweepRateHz: 0.10, sweepDepthMs: 5.5, sweepFeedback: 0.62 },
      lead:       { shape: 'off', shapeValue: 80,  reverbSend: 0.0, sweepAmount: 0.45, sweepRateHz: 0.15, sweepDepthMs: 6.0, sweepFeedback: 0.68 },
      chord:      { shape: 'off', shapeValue: 80,  reverbSend: 0.0, sweepAmount: 0.40, sweepRateHz: 0.12, sweepDepthMs: 6.0, sweepFeedback: 0.65 },
      skank:      { shape: 'off', shapeValue: 80,  reverbSend: 0.0, sweepAmount: 0.42, sweepRateHz: 0.13, sweepDepthMs: 6.0, sweepFeedback: 0.66 },
      arpeggio:   { shape: 'off', shapeValue: 80,  reverbSend: 0.0, sweepAmount: 0.40, sweepRateHz: 0.14, sweepDepthMs: 5.5, sweepFeedback: 0.65 },
      pad:        { shape: 'off', shapeValue: 80,  reverbSend: 0.0, sweepAmount: 0.30, sweepRateHz: 0.08, sweepDepthMs: 5.0, sweepFeedback: 0.60 },
      default:    { shape: 'off', shapeValue: 80,  reverbSend: 0.0, sweepAmount: 0.38, sweepRateHz: 0.12, sweepDepthMs: 5.5, sweepFeedback: 0.64 },
    },
  },
  jammy: {
    label: 'Prince Jammy',
    description: 'Lloyd "Prince Jammy" James — digital dancehall pioneer (Sleng Teng era). Crisp gated drums, bright Lexicon reverb tails, BBD echo, heavy sidechain. The bridge from analog dub into 80s/90s digital. Cleaner and more groove-locked than Sherwood, less echoey than Tubby.',
    overrides: {
      chainOrder:    'echoSpring',  // echo first: distinct repeats (see scientist).
      returnGain:     0.80,
      hpfCutoff:      60,
      hpfStepped:     false,
      bassShelfGainDb: 2, bassShelfFreqHz: 90,
      masterBassPunchDb: 5,   // dry-path punch — 80s dub still wants kick weight
      midScoopGainDb:  0,
      echoIntensity:  0.55,
      echoRateMs:     250,
      echoWet:        0.7,
      springWet:      0.25,   // gated — short
      sidechainAmount: 0.5,
      stereoWidth:    1.3,
      sweepAmount:    0.30,   // 0.42 → 0.30 — Jammy was less flanger-heavy than
                              // Sherwood. Subtle modulation, not the swirly On-U Sound character.
      sweepRateHz:    1.5,    // faster cycle = more musical, less liquid/wild
      sweepDepthMs:   3,      // narrow comb = controlled metallic sheen
      sweepFeedback:  0.52,   // was 0.80 — high feedback caused runaway resonance
      // tape15ips for warmer BBD-style saturation — adds the phat 80s low-end
      // body without compromising the gated/sweep character.
      tapeSatMode:   'tape15ips',
      echoEngine:    'tapeDelay',  // Tubby-lineage tape echo; reTapeEcho clamped rates to 94 ms (plan 2026-12-02_dub-persona-delays.md)
      echoMode:      2,            // tapeDelay wear: Warm Tape
    },
    springsLength: 0.25, springsDamp: 0.65, springsChaos: 0.15, springsScatter: 0.50, springsTone: 0.68,
    // springsScatter 0.30 → 0.50 — wider gated tail for deeper space.
    tapeSatDrive:  0.55,  // 0.35 → 0.55 — drive the BBD curve harder for fatter low end.
    // Prince Jammy: crisp gated drums + heavy sidechain. Heavy on percussion
    // for the digital dancehall snap; less swirly than Sherwood-style preset.
    defaultSendsByRole: { percussion: 0.85, bass: 0.55, lead: 0.60, chord: 0.65, arpeggio: 0.55, pad: 0.75, default: 0.55 },
    // Jammy-style minimalism: extremely selective routing, tight HPFs.
    // Only lead and pad get any reverb. Bass gets LPF to stay clean.
    perChannelFxByRole: {
      percussion: { shape: 'hpf', shapeValue: 80,  reverbSend: 0.0,  sweepAmount: 0.0 },
      bass:       { shape: 'lpf', shapeValue: 600, reverbSend: 0.15, sweepAmount: 0.0 },
      lead:       { shape: 'hpf', shapeValue: 120, reverbSend: 0.40, sweepAmount: 0.0 },
      chord:      { shape: 'off', shapeValue: 200, reverbSend: 0.0,  sweepAmount: 0.0 },
      skank:      { shape: 'off', shapeValue: 200, reverbSend: 0.0,  sweepAmount: 0.0 },
      arpeggio:   { shape: 'off', shapeValue: 200, reverbSend: 0.0,  sweepAmount: 0.0 },
      pad:        { shape: 'off', shapeValue: 200, reverbSend: 0.30, sweepAmount: 0.0 },
      default:    { shape: 'hpf', shapeValue: 100, reverbSend: 0.0,  sweepAmount: 0.0 },
    },
  },
  madProfessor: {
    label: 'Mad Professor',
    description: 'Hi-fi clarity. Low shelf + high shelf air. Wide ping-pong stereo. Lush long springs.',
    overrides: {
      chainOrder:    'echoSpring',  // echo first: distinct repeats (see scientist).
      re201DelayMode: 1,            // head 1: clean repeats; the bus has its own spring and plate.
      returnGain:     0.70,
      hpfCutoff:       35,
      hpfStepped:      false,
      bassShelfGainDb: 5, bassShelfFreqHz: 70, bassShelfQ: 0.7,  // deeper rumble lift
      masterBassPunchDb: 6,   // dry-path punch — Mad Prof's lush hi-fi sub
      midScoopGainDb:  0,
      echoIntensity:  0.38,   // cleaner, fewer repeats
      echoRateMs:     360,
      echoWet:        0.55,
      springWet:      0.50,   // lusher long springs (was 0.68)
      sidechainAmount: 0.5,
      stereoWidth:    1.9,    // ultra-wide Ariwa ping-pong
      sweepAmount:    0,
      // tape15ips for the lush low-end body that defines Mad Prof's hi-fi
      // saturation. Cleaner than Perry's stack, but still phat.
      tapeSatMode:   'tape15ips',
      echoFeedbackHpfHz: 400,   // research spec: cleaner HPF — Mad Prof hi-fi clarity
      echoFeedbackLpfHz: 8000,  // research spec: bright, articulate repeats — Lexicon PCM-70 character
      pingPongLMs:          337,    // research: Ariwa SDE-3000 ran 3/8 note left
      pingPongRMs:          450,    // research: Ariwa SDE-3000 ran 1/2 note right
      pingPongFeedback:     0.50,
      pingPongWet:          0.70,
      pingPongSyncToBpm:    true,   // auto-follows song BPM — always metrically correct
      echoEngine:    'tapeDelay',  // Roland SDE-3000 digital delay (Tape Op interview; plan 2026-12-02_dub-persona-delays.md)
      echoMode:      1,            // tapeDelay wear: Clean Digital
    },
    springsLength: 0.55, springsDamp: 0.28, springsChaos: 0.20, springsScatter: 0.65, springsTone: 0.72,
    // springsChaos 0.10 → 0.20 — subtle dimensional movement (still hi-fi clean).
    // springsScatter 0.55 → 0.65 — wider plate diffusion for deeper space.
    tapeSatDrive:  0.30,   // 0.12 → 0.30 — saturation body without losing clarity.
    // Mad Professor: balanced and lush. Pads and leads get the most reverb
    // (ghostReverb/madProfPingPong); drums are present but not dominant.
    defaultSendsByRole: { percussion: 0.65, bass: 0.60, lead: 0.70, chord: 0.70, arpeggio: 0.65, pad: 0.80, default: 0.60 },
    // No comb sweep (width comes from ping-pong, not flanger). Pads + bass get
    // the highest direct spring reverb send — "sub bass in reverb" is the
    // definitive Mad Prof texture. Leads swim in lush plate decay.
    perChannelFxByRole: {
      percussion: { shape: 'hpf', shapeValue: 80,  reverbSend: 0.0,  sweepAmount: 0.0 },
      bass:       { shape: 'off', shapeValue: 80,  reverbSend: 0.80, sweepAmount: 0.0 },
      lead:       { shape: 'hpf', shapeValue: 150, reverbSend: 0.75, sweepAmount: 0.0 },
      chord:      { shape: 'hpf', shapeValue: 120, reverbSend: 0.65, sweepAmount: 0.0 },
      skank:      { shape: 'hpf', shapeValue: 130, reverbSend: 0.55, sweepAmount: 0.0 },
      arpeggio:   { shape: 'hpf', shapeValue: 140, reverbSend: 0.60, sweepAmount: 0.0 },
      pad:        { shape: 'off', shapeValue: 80,  reverbSend: 0.90, sweepAmount: 0.0 },
      default:    { shape: 'hpf', shapeValue: 100, reverbSend: 0.50, sweepAmount: 0.0 },
    },
  },
};

// ── AutoDub EQ Union ─────────────────────────────────────────────────────

export interface PersonaImprovConfig {
  /** Which analysis signal drives the continuous EQ loop. */
  driver: 'beat-sync' | 'energy-reactive' | 'spectral';
  /** Which Fil4 parametric bands (0-3) the loop may modulate. */
  liveBands: number[];
  /** Maximum gain delta in dB the loop can apply above/below baseline. */
  depth: number;
  /** Loop cadence multiplier. 1.0 = 250 ms base. */
  rate: number;
}

export interface PersonaRiddimConfig {
  /** Whether this persona performs bass+drums breakdowns. */
  enabled: boolean;
  /** How often the breakdown fires (every N bars). */
  freqBars: number;
  /** How long the breakdown lasts (bars). */
  holdBars: number;
}

// ─── Phase 1: dub lane + event types ──────────────────────────────────────
// Per-pattern automation: dub moves performed live (or written offline in
// the lane editor) are serialised as DubEvents and replayed by DubLanePlayer
// on each tracker tick. See:
//   thoughts/shared/plans/2026-04-19-tracker-dub-studio-phase-1-plan.md

/** Quantize modes — shared between Echo Throw's snap-to-grid behavior and
 *  future moves. 'off' fires immediately; everything else snaps to the next
 *  corresponding beat subdivision boundary relative to transport.currentBeat. */
export type QuantizeMode = 'off' | '1/16' | '1/8' | 'offbeat' | 'bar';

/** A single recorded dub move. Lives on the pattern's dubLane.events[].
 *  Stored sorted by `row` (row-mode lanes) or `timeSec` (time-mode lanes)
 *  so DubLanePlayer can advance a cursor in O(1)/tick. */
export interface DubEvent {
  /** Stable uuid — survives edits so the lane editor can reference events. */
  id: string;
  /** Move registry key — 'echoThrow' today; 'dubStab', 'channelMute', … in later phases. */
  moveId: string;
  /** Target channel (0-based). For row-mode lanes: tracker channel. For time-mode
   *  lanes (raw SID / SC68): SID voice 0–2, or undefined for global moves. */
  channelId?: number;
  /** Quantized row within pattern (float — fractional for sub-row placement).
   *  Used by row-mode lanes. Ignored (kept as 0) for time-mode lanes. */
  row: number;
  /** Song-time position in seconds from song start. Only set on events in
   *  time-mode lanes (raw SID, SC68, etc. — formats with no structured pattern).
   *  When present, `row` is ignored and `DubLanePlayer.onTimeTick` schedules
   *  this event instead of the row-based cursor. */
  timeSec?: number;
  /** For hold-style moves: filled on release. Undefined = trigger/one-shot.
   *  Row-mode: fractional rows. */
  durationRows?: number;
  /** Hold duration in seconds — time-mode lanes. */
  durationSec?: number;
  /** Move-specific params — e.g. echoThrow: { throwBeats, feedbackBoost }. */
  params: Record<string, number>;
  /** Kept so the lane editor can re-quantize later without losing user intent. */
  sourceQuantize?: QuantizeMode;
}

/** Per-pattern dub lane. `enabled: false` mute/solos the whole lane so the
 *  user can audition the naked song (and still perform moves live on top).
 *
 *  Two kinds:
 *    - 'row' (default, back-compat): events are row-indexed, replayed by the
 *      tracker tick loop. All editable formats use this.
 *    - 'time': events are seconds-indexed from song start, replayed by a
 *      rAF driver. Used for raw SIDs, SC68/SNDH, and other formats with no
 *      structured pattern data — the user can still perform dub moves on
 *      top of register-level emulation and have them recorded/edited. */
export interface DubLane {
  enabled: boolean;
  events: DubEvent[];
  /** Lane mode. Absent or 'row' = row-indexed (tracker formats). */
  kind?: 'row' | 'time';
  /** For time-mode lanes only: song duration in seconds if known (e.g. SID
   *  metadata length). Used by the timeline UI to scale the axis. Lanes can
   *  still hold events past this duration — it's purely a display hint. */
  durationSec?: number;
}
