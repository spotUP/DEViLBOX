/**
 * DubRecorder — write-path tests.
 *
 * On every live fire DubRecorder picks ONE inline target so replay never
 * double-fires:
 *   - Trigger moves  → cell effect command (DUB_EFFECT_GLOBAL/PERCHANNEL)
 *                       on the pattern. Curve is intentionally skipped to
 *                       prevent DubEffectScanner + AutomationPlayer both
 *                       firing the same row.
 *   - Hold moves     → automation step curve only. Cells can't encode
 *                       release, so cell-fired holds would leak the disposer.
 *
 * Lane-sourced fires (DubLanePlayer replays) are ignored to avoid an
 * infinite capture loop.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useDubStore } from '@/stores/useDubStore';
import { fire, setDubBusForRouter } from '../DubRouter';
import { startDubRecorder } from '../DubRecorder';
import { useAutomationStore } from '@/stores/useAutomationStore';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { useTransportStore } from '@/stores/useTransportStore';
import { isDubMoveEffectSlot, decodeDubEffect } from '../moveTable';
import { publishChannelSend, publishChannelShape } from '@/lib/dub/channelSendStream';
import { encodeChannelShapeLane } from '@/lib/dub/channelShape';
import { routeParameterToEngine } from '@/midi/performance/parameterRouter';
import { useMixerStore } from '@/stores/useMixerStore';
import { useUIStore } from '@/stores/useUIStore';
import type { DubBus } from '../DubBus';

function makeMockBus(): DubBus {
  return {
    get isEnabled() { return true; },
    openChannelTap: vi.fn(() => () => {}),
    modulateFeedback: vi.fn(),
    slamSpring: vi.fn(),
    filterDrop: vi.fn(() => () => {}),
    setSirenFeedback: vi.fn(() => () => {}),
    startTapeWobble: vi.fn(() => () => {}),
    fireNoiseBurst: vi.fn(),
    throwEchoTime: vi.fn(),
    backwardReverb: vi.fn(async () => {}),
    tapeStop: vi.fn(),
    soloChannelTap: vi.fn(() => () => {}),
    // DubRouter reads throwQuantize to decide whether to grid-snap a live
    // fire. 'off' keeps these tests firing synchronously.
    getSettings: vi.fn(() => ({ throwQuantize: 'off' })),
    beginRateOverride: vi.fn(() => () => {}),
    isRateOverridden: vi.fn(() => false),
    setEchoRate: vi.fn(),
    getEchoRateMs: vi.fn(() => 300),
    inputNode: { context: {} as AudioContext } as unknown as GainNode,
  } as unknown as DubBus;
}

function installPatterns(): void {
  const mkPattern = (id: string, name: string) => ({
    id,
    name,
    length: 64,
    channels: [
      { id: 'ch0', name: 'Ch 1', rows: Array(64).fill(null).map(() => ({})) },
      { id: 'ch1', name: 'Ch 2', rows: Array(64).fill(null).map(() => ({})) },
      { id: 'ch2', name: 'Ch 3', rows: Array(64).fill(null).map(() => ({})) },
      { id: 'ch3', name: 'Ch 4', rows: Array(64).fill(null).map(() => ({})) },
    ],
    dubLane: { enabled: true, events: [] },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any);
  useTrackerStore.setState((s) => ({
    ...s,
    patterns: [mkPattern('p0', 'Pattern 00'), mkPattern('p1', 'Pattern 01')],
    currentPatternIndex: 0,
  }));
}

function setRow(row: number): void {
  useTransportStore.setState((s) => ({ ...s, currentRow: row }));
}

function getCurves(patternId: string, channelIndex: number) {
  return useAutomationStore.getState().getCurvesForPattern(patternId, channelIndex);
}

/** Read the (effTyp, eff) pair at (channel, row) from the current pattern. */
function getCell(channel: number, row: number): { effTyp?: number; eff?: number } {
  const pat = useTrackerStore.getState().patterns[0];
  return pat?.channels[channel]?.rows[row] ?? {};
}

describe('DubRecorder — automation store write path', () => {
  let unsubRecorder: (() => void) | null = null;

  beforeEach(() => {
    vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => {
      fn(0);
      return null as unknown as number;
    });
    setDubBusForRouter(makeMockBus());
    installPatterns();
    useAutomationStore.setState((s) => ({ ...s, curves: [] }));
    setRow(0);
    // These tests are about WHAT gets captured; arming is tested on its own
    // below. Without this they would all pass for the wrong reason once the
    // arm gate exists.
    useDubStore.setState({ armed: true });
    unsubRecorder = startDubRecorder();
  });

  afterEach(() => {
    unsubRecorder?.();
    unsubRecorder = null;
    setDubBusForRouter(null);
    vi.unstubAllGlobals();
  });

  it('per-channel trigger writes effect cell on the firing channel (no curve)', () => {
    setRow(12);
    fire('echoThrow', 2, { intensity: 0.75 });
    const cell = getCell(2, 12);
    expect(cell.effTyp).toBeDefined();
    expect(isDubMoveEffectSlot(cell.effTyp!)).toBe(true);
    const decoded = decodeDubEffect(cell.effTyp!, cell.eff!);
    expect(decoded?.moveId).toBe('echoThrow');
    expect(decoded?.channelId).toBe(2);
    // Curve intentionally skipped to avoid double-fire on replay (cell + curve)
    const curves = getCurves('p0', 2);
    expect(curves.some(c => c.parameter === 'dub.echoThrow')).toBe(false);
  });

  it('per-channel hold writes curve only — cells leak disposers', () => {
    setRow(5);
    fire('channelMute', 3);
    // Cell on the firing channel must NOT be written (cell-fired holds
    // would leak their disposer; the move would never release on replay).
    const cell = getCell(3, 5);
    expect(cell.effTyp).toBeUndefined();
    // Curve IS written so AutomationPlayer can replay fire+release.
    const curves = getCurves('p0', 3);
    expect(curves.some(c => c.parameter === 'dub.channelMute')).toBe(true);
  });

  it('global trigger writes curve to global lane (channelIndex=-1, no cell)', () => {
    setRow(8);
    fire('springSlam', undefined);
    // No cell on any channel — global moves don't belong on a per-channel
    // effect column. They live on the global FX lane next to bus-wide
    // automation (echoWet, hpfCutoff, returnGain, etc.).
    for (let ch = 0; ch < 4; ch++) {
      const cell = getCell(ch, 8);
      expect(cell.effTyp).toBeUndefined();
    }
    // Curve appears on the global lane (channelIndex = -1).
    const globalCurves = useAutomationStore.getState().getGlobalCurves('p0');
    expect(globalCurves.some(c => c.parameter === 'dub.springSlam')).toBe(true);
  });

  it('hold move: value=1 at fire row, value=0 stamped at release row', () => {
    setRow(4);
    const disposer = fire('filterDrop', 1);
    expect(disposer).not.toBeNull();
    setRow(20);
    disposer!.dispose();
    const curves = getCurves('p0', 1);
    const curve = curves.find(c => c.parameter === 'dub.filterDrop');
    expect(curve).toBeDefined();
    expect(curve!.points.some(p => p.row === 4 && p.value === 1)).toBe(true);
    expect(curve!.points.some(p => p.row === 20 && p.value === 0)).toBe(true);
  });

  /**
   * The arm gate, reversed back in on 2026-09-22.
   *
   * `628d70f18` (April) stated "Armed state no longer gates recording" with no
   * reason given, and this test pinned that. The cost was measured over a
   * whole evening: every press made while simply trying the deck out was
   * written into the pattern as `dub.*` automation and replayed for ever,
   * arriving as "i turned autodub off but he keeps going" (it was off),
   * "are you pushing the buttons now they are firing like crazy" (nobody
   * was), and "version drop only works sometimes" (a recorded hold latched
   * for 60 s). The REC button meanwhile only CLEARED curves, while its own
   * label said "Arm recording" — so the control lied about what it did.
   */
  it('captures nothing until REC is armed', () => {
    useDubStore.setState({ armed: false });
    setRow(8);
    fire('echoThrow', 0);

    const cell = getCell(0, 8);
    expect(
      cell.effTyp,
      'an unarmed deck recorded a press — this is the ghost'
    ).toBeUndefined();
    expect(getCurves('p0', 0).some(c => c.parameter === 'dub.echoThrow')).toBe(false);
  });

  it('captures once REC is armed', () => {
    useDubStore.setState({ armed: true });
    setRow(8);
    fire('echoThrow', 0);
    // echoThrow on channel 0 → effect cell on (ch 0, row 8)
    const cell = getCell(0, 8);
    expect(cell.effTyp).toBeDefined();
    expect(isDubMoveEffectSlot(cell.effTyp!)).toBe(true);
    expect(decodeDubEffect(cell.effTyp!, cell.eff!)?.moveId).toBe('echoThrow');
  });

  it('lane-sourced fires are ignored', () => {
    setRow(10);
    fire('echoThrow', 0, {}, 'lane');
    // No cell, no curve — lane fires loop forever otherwise.
    const cell = getCell(0, 10);
    expect(cell.effTyp).toBeUndefined();
    const curves = getCurves('p0', 0);
    expect(curves.some(c => c.parameter === 'dub.echoThrow')).toBe(false);
  });

  /**
   * The arm gate, on the THIRD subscription.
   *
   * `55b38200c` gated the fire path and stopped there. `DubRecorder` has three
   * subscriptions — fire, release and the channel-send ride (X5) — and the
   * ride kept writing `dub.channelSend` curves with REC off. Reported
   * 2026-09-23: "i see dublanes in amanda now but record is off", while an
   * MCP sweep was opening and closing a send between measurements. The ride
   * also force-opens the automation lanes, so the junk it wrote announced
   * itself as lanes appearing unbidden.
   *
   * Release needs no test of its own: it acts only on an invocation the fire
   * path recorded, so the gate there already covers it.
   */
  it('a send ride writes nothing until REC is armed', () => {
    useDubStore.setState({ armed: false });
    useUIStore.setState({ showAutomationLanes: false });
    setRow(12);

    publishChannelSend({ channelId: 0, value: 0.6, row: 12, source: 'live' });
    publishChannelSend({ channelId: 0, value: 0.0, row: 20, source: 'live' });

    expect(
      getCurves('p0', 0).some(c => c.parameter === 'dub.channelSend'),
      'an unarmed deck recorded a fader ride — this is the ghost, one subscription over'
    ).toBe(false);
    expect(
      useUIStore.getState().showAutomationLanes,
      'an unarmed deck opened the automation lanes to show what it should not have written'
    ).toBe(false);
  });

  it('a send ride is captured once REC is armed', () => {
    useDubStore.setState({ armed: true });
    setRow(12);

    publishChannelSend({ channelId: 0, value: 0.6, row: 12, source: 'live' });

    const curve = getCurves('p0', 0).find(c => c.parameter === 'dub.channelSend');
    expect(curve, 'an armed deck dropped the fader ride').toBeDefined();
    expect(curve!.points.some(pt => pt.row === 12)).toBe(true);
  });

  it('a lane-replayed send ride is ignored even when armed', () => {
    useDubStore.setState({ armed: true });
    setRow(14);

    publishChannelSend({ channelId: 0, value: 0.6, row: 14, source: 'lane' });

    expect(
      getCurves('p0', 0).some(c => c.parameter === 'dub.channelSend'),
      'replaying a ride re-recorded it — one take becomes an endless accumulation of itself'
    ).toBe(false);
  });

  // 2026-12-06: lanes showed up in three empty channels with the drum
  // channel's curves. The master fader fanned one move out as a send write per
  // channel, and each was recorded as that channel's own ride.
  it('the master send records one global lane and nothing on any channel', async () => {
    const masterPoints = () =>
      getCurves('p0', -1).find(c => c.parameter === 'dub.masterSend')?.points.length ?? 0;
    // The store publishes after a dynamic import, so wait for each write to land.
    setRow(8);
    useMixerStore.getState().setAllChannelDubSends(0.7);
    await vi.waitFor(() => expect(masterPoints()).toBe(1));
    setRow(12);
    useMixerStore.getState().setAllChannelDubSends(0.2);
    await vi.waitFor(() => expect(masterPoints()).toBe(2));

    for (let ch = 0; ch < 4; ch++) {
      expect(
        getCurves('p0', ch).some(c => c.parameter === 'dub.channelSend'),
        `a bus-wide move drew a lane on channel ${ch}`,
      ).toBe(false);
    }
    const master = getCurves('p0', -1).find(c => c.parameter === 'dub.masterSend');
    expect(master, 'the bus-wide move was not recorded at all').toBeDefined();
    expect(master!.points.map(pt => pt.value)).toEqual([0.7, 0.2]);
  });

  // Auto Dub's ALL ride wrote every channel through the per-channel send
  // path, so each channel drew a copy of the same curve.
  it('the Auto Dub ALL ride records one global lane and no channel lanes', async () => {
    const allPoints = () =>
      getCurves('p0', -1).find(c => c.parameter === 'dub.masterSendAll')?.points.length ?? 0;
    setRow(8);
    routeParameterToEngine('dub.masterSendAll', 0.6, undefined, 'live');
    await vi.waitFor(() => expect(allPoints()).toBe(1));
    setRow(12);
    routeParameterToEngine('dub.masterSendAll', 0, undefined, 'live');
    await vi.waitFor(() => expect(allPoints()).toBe(2));

    for (let ch = 0; ch < 4; ch++) {
      expect(
        getCurves('p0', ch).some(c => c.parameter === 'dub.channelSend'),
        `the ALL ride drew a lane on channel ${ch}`,
      ).toBe(false);
    }
    const all = getCurves('p0', -1).find(c => c.parameter === 'dub.masterSendAll')!;
    expect(all.points.map(pt => pt.value)).toEqual([0.6, 0]);
  });

  // Persona bus rides (hpfCutoff, returnGain, echoIntensity, springWet) went
  // straight to the bus settings and were heard but never recorded.
  it('an Auto Dub bus ride records one global lane named after its knob', async () => {
    const hpf = () => getCurves('p0', -1).find(c => c.parameter === 'dub.hpfCutoff');
    setRow(8);
    routeParameterToEngine('dub.hpfCutoff', 0.2, undefined, 'live');
    await vi.waitFor(() => expect(hpf()?.points.length ?? 0).toBe(1));
    setRow(12);
    routeParameterToEngine('dub.hpfCutoff', 0.1, undefined, 'live');
    await vi.waitFor(() => expect(hpf()?.points.length ?? 0).toBe(2));
    expect(hpf()!.points.map(pt => pt.value)).toEqual([0.2, 0.1]);
    for (let ch = 0; ch < 4; ch++) {
      expect(getCurves('p0', ch).length, `bus ride drew a lane on channel ${ch}`).toBe(0);
    }
  });

  it('a lane-replayed bus ride is not recorded again', async () => {
    setRow(8);
    routeParameterToEngine('dub.returnGain', 0.5, undefined, 'lane');
    await new Promise(r => setTimeout(r, 20));
    expect(getCurves('p0', -1).some(c => c.parameter === 'dub.returnGain')).toBe(false);
  });

  it('a channel send ride draws only on its own channel', () => {
    publishChannelSend({ channelId: 2, value: 0.5, row: 4, source: 'live' });
    for (let ch = 0; ch < 4; ch++) {
      const has = getCurves('p0', ch).some(c => c.parameter === 'dub.channelSend');
      expect(has, `channel ${ch}`).toBe(ch === 2);
    }
    expect(getCurves('p0', -1)).toEqual([]);
  });

  // The owner loops one pattern while recording. Each pass lands on slightly
  // different fractional rows, and addPoint only replaces an exact row, so
  // the previous pass's points stayed between the new ones as stray dots.
  it('a re-record over a looped pattern replaces the previous pass, no stale dots', () => {
    const ride = (rows: number[], values: number[]) => rows.forEach((row, i) => {
      setRow(row);
      publishChannelSend({ channelId: 1, value: values[i], row, source: 'live' });
    });
    ride([4.0, 4.1, 4.2], [0.2, 0.5, 0.8]);
    ride([4.05, 4.15, 4.25], [0.9, 0.6, 0.3]); // second pass, loop wrapped

    const curve = getCurves('p0', 1).find(c => c.parameter === 'dub.channelSend')!;
    const rows = curve.points.map(pt => pt.row);
    expect(rows, 'a pass-1 point survived between pass-2 points').not.toContain(4.1);
    expect(rows).not.toContain(4.2);
    expect(curve.points.filter(pt => pt.row >= 4.05).map(pt => pt.value)).toEqual([0.9, 0.6, 0.3]);
  });

  // The channel sound-shaping slot (F1): chosen by hand, it is part of how the
  // channel was performed, so it records like the send ride — and replays.
  it('a shaping slot chosen by hand is recorded on its channel as a step lane', () => {
    useDubStore.setState({ armed: true });
    publishChannelShape({ channelId: 2, kind: 'lofi', value: 6, row: 16, source: 'live' });
    const curve = getCurves('p0', 2).find(c => c.parameter === 'dub.shapeSlot');
    expect(curve, 'an armed deck dropped the slot change').toBeDefined();
    expect(curve!.mode, 'a slot interpolated between kinds would pass through every kind between').toBe('steps');
    expect(curve!.points).toEqual([expect.objectContaining({ row: 16, value: encodeChannelShapeLane('lofi', 6) })]);
  });

  it('a lane replaying the slot is not recorded again, and an unarmed deck records nothing', () => {
    useDubStore.setState({ armed: true });
    publishChannelShape({ channelId: 1, kind: 'hpf', value: 400, row: 8, source: 'lane' });
    useDubStore.setState({ armed: false });
    publishChannelShape({ channelId: 1, kind: 'hpf', value: 400, row: 9, source: 'live' });
    expect(getCurves('p0', 1).some(c => c.parameter === 'dub.shapeSlot')).toBe(false);
  });

  it('a recorded slot point replays as the same slot on its channel', async () => {
    useMixerStore.getState().setChannelDubShape(3, 'off');
    routeParameterToEngine('dub.shapeSlot.ch3', encodeChannelShapeLane('ringMod', 250), undefined, 'lane');
    await vi.waitFor(() => expect(useMixerStore.getState().channels[3].dubShape).toBe('ringMod'));
    expect(useMixerStore.getState().channels[3].dubShapeValue).toBeCloseTo(250, 6);
  });
});
