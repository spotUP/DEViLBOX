/**
 * stereoSeparationPolicy — pure decision for the PT2-mode post-mix separation node.
 *
 * In PT2 ("Amiga clone") stereo mode the replayer normally separates by scaling
 * each channel's pan node toward centre. That only works for songs whose audio
 * flows through the per-channel Tone panners. Pre-mixed NATIVE output — libopenmpt
 * AND direct-routed native engines (UADE / Hively / SunTronic / …) whose finished
 * stereo is fed straight into `StereoSeparationNode.inputTone` — never touches those
 * panners, so the pan-scaling loop is a no-op and the slider appears to do nothing.
 * For those the post-mix `StereoSeparationNode` must do the work instead.
 *
 * Extracted as a pure function so the routing decision is unit-testable without
 * standing up Tone.js / WASM. Returns the 0-200 value to hand `setSeparation`.
 *
 * Scale: PT2 100% = the song's own full (hard Amiga) pan = node identity 100, so
 * PT2 maps 1:1. Doubling it made PT2 50% a no-op and PT2 100% wider than the song.
 */
export function resolvePt2NodeSeparation(
  stereoSeparation: number,   // user 0-100
  useLibopenmptPlayback: boolean,
  nativeRoutedCount: number,  // TrackerReplayer.routedNativeEngines.size
): number {
  // Pre-mixed native path: drive the node, 1:1 (PT2 100% = identity = full pan).
  if (useLibopenmptPlayback || nativeRoutedCount > 0) {
    return stereoSeparation;
  }
  // Pure-Tone song → identity; per-channel pan scaling already separated it, so
  // driving the node too would double-narrow.
  return 100;
}

/**
 * The 0-200 separation for an already-mixed stereo signal (libopenmpt output, a
 * DJ deck's rendered module WAV), from the user's settings: PT2 0-100 maps 1:1
 * (100 = identity = full pan), ModPlug mode is 0-200 already.
 */
export function resolvePremixedSeparation(settings: {
  stereoSeparationMode: 'pt2' | 'modplug';
  stereoSeparation: number;
  modplugSeparation: number;
}): number {
  return settings.stereoSeparationMode === 'pt2'
    ? settings.stereoSeparation
    : settings.modplugSeparation;
}

/**
 * The tracker replayer's post-mix node value for either mode. Every engine (libopenmpt,
 * UADE, Hively, Furnace, SID, the Amiga worklets) is routed through that one node, so
 * this is the single place the setting takes effect; engine-internal stages stay at identity.
 */
export function resolveTrackerNodeSeparation(
  mode: 'pt2' | 'modplug',
  stereoSeparation: number,   // PT2 0-100
  modplugSeparation: number,  // ModPlug 0-200
  useLibopenmptPlayback: boolean,
  nativeRoutedCount: number,
  ownWidth = false,           // the song plays at the width it was made with, whatever the setting
): number {
  if (ownWidth) return 100;
  return mode === 'modplug'
    ? modplugSeparation
    : resolvePt2NodeSeparation(stereoSeparation, useLibopenmptPlayback, nativeRoutedCount);
}
