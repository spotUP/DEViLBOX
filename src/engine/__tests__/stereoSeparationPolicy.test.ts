/**
 * Regression: native pre-mixed engines (SunTronic/UADE/Hively) respond to the
 * stereo-separation slider in PT2 mode.
 *
 * BUG (user-reported): "the devilbox stereo separation settings have no effect"
 * for native SunTronic. Root cause — TrackerReplayer.setStereoSeparation in PT2
 * mode only drove the post-mix StereoSeparationNode when `useLibopenmptPlayback`.
 * A direct-routed native engine's finished stereo flows through the SAME node but
 * `useLibopenmptPlayback` is false and there are no per-channel Tone panners to
 * scale, so the slider changed nothing → the node stayed at identity (100).
 *
 * These pin the routing decision. Fails on revert: drop the `nativeRoutedCount`
 * term and the native case returns identity (100) instead of the scaled value.
 */
import { describe, it, expect } from 'vitest';
import { resolvePt2NodeSeparation, resolvePremixedSeparation, resolveTrackerNodeSeparation } from '../stereoSeparationPolicy';

describe('resolvePt2NodeSeparation (PT2 post-mix node value)', () => {
  it('drives the node for a direct-routed native engine (SunTronic) — was the bug', () => {
    // 1 native engine routed, not libopenmpt: PT2 maps 1:1 onto the 0-200 node scale.
    expect(resolvePt2NodeSeparation(50, false, 1)).toBe(50);
    // The whole slider range maps through, so moving it audibly changes width.
    expect(resolvePt2NodeSeparation(0, false, 1)).toBe(0);     // mono
    expect(resolvePt2NodeSeparation(25, false, 1)).toBe(25);
    // 100% = the song's own full pan = node identity; 200 (the old doubling) widened past it.
    expect(resolvePt2NodeSeparation(100, false, 1)).toBe(100);
    // NOT stuck at identity — that was the bug.
    expect(resolvePt2NodeSeparation(25, false, 1)).not.toBe(100);
  });

  it('drives the node for libopenmpt (pre-existing behaviour, unchanged)', () => {
    expect(resolvePt2NodeSeparation(25, true, 0)).toBe(25);
    expect(resolvePt2NodeSeparation(70, true, 0)).toBe(70);
  });

  it('keeps the node at identity for pure-Tone songs (pan scaling separates them)', () => {
    // No native engine, no libopenmpt → per-channel pan handles it; node = identity.
    expect(resolvePt2NodeSeparation(25, false, 0)).toBe(100);
    expect(resolvePt2NodeSeparation(0, false, 0)).toBe(100);
    expect(resolvePt2NodeSeparation(100, false, 0)).toBe(100);
  });
});

// DJ decks play the render's raw Amiga LRRL mix (owner: "the dj mixer outputs amiga
// stereo that is not nice"); DeckEngine narrows it with this value, like the tracker view.
describe('resolvePremixedSeparation — a rendered module on a DJ deck', () => {
  it('uses the ModPlug value as-is (default 50 = rich mono, not hard LRRL)', () => {
    expect(resolvePremixedSeparation({ stereoSeparationMode: 'modplug', stereoSeparation: 25, modplugSeparation: 50 })).toBe(50);
  });
  it('maps the PT2 slider 1:1 (100% = full pan = identity, never wider)', () => {
    expect(resolvePremixedSeparation({ stereoSeparationMode: 'pt2', stereoSeparation: 25, modplugSeparation: 50 })).toBe(25);
    expect(resolvePremixedSeparation({ stereoSeparationMode: 'pt2', stereoSeparation: 100, modplugSeparation: 50 })).toBe(100);
  });
});

// Owner 2026-12-14: "stereo separation dont work for many formats". The store defaults to
// ModPlug mode, but the tracker replayer never received the mode or the ModPlug value, so
// only libopenmpt (internally) followed the slider. The node is now the one stage for all.
describe('resolveTrackerNodeSeparation — the one post-mix stage for every engine', () => {
  it('ModPlug mode drives the node with the ModPlug value for native engines too', () => {
    expect(resolveTrackerNodeSeparation('modplug', 35, 0, false, 1)).toBe(0);     // mono
    expect(resolveTrackerNodeSeparation('modplug', 35, 100, false, 1)).toBe(100); // song's own pan
    expect(resolveTrackerNodeSeparation('modplug', 35, 200, false, 0)).toBe(200);
  });
  it('PT2 mode maps 1:1 when anything pre-mixed is routed, identity otherwise', () => {
    expect(resolveTrackerNodeSeparation('pt2', 0, 50, false, 2)).toBe(0);
    expect(resolveTrackerNodeSeparation('pt2', 100, 50, true, 0)).toBe(100);
    expect(resolveTrackerNodeSeparation('pt2', 20, 50, false, 0)).toBe(100);
  });
});
