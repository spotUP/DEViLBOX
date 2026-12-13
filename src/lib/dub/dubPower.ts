/**
 * Switching Auto Dub and the Dub Bus on and off - one rule for every switch.
 *
 * Auto Dub performs on the dub bus; a performer with no bus does nothing. So
 * switching Auto Dub on switches the bus on (owner, 2026-10-08: "if auto dub
 * is turned on in the dj view turn on the dub bus" - the DJ view had an Auto
 * Dub button and no bus switch), and switching the bus off stops Auto Dub
 * (it went on muting channels after the bus was off). The Dub Deck strip,
 * the DJ view's Auto Dub panel and the MCP all call these.
 */
import { useDubStore } from '@/stores/useDubStore';
import { useDrumPadStore } from '@/stores/useDrumPadStore';
import { isAutoDubRunning, startAutoDub, stopAutoDub } from '@/engine/dub/AutoDub';

/** Auto Dub on (and the bus with it) or off. */
export function setAutoDubPower(on: boolean): void {
  if (on && !useDrumPadStore.getState().dubBus.enabled) {
    // Keep the chosen character preset, so the preset menu does not flip to Custom.
    const { characterPreset } = useDrumPadStore.getState().dubBus;
    useDrumPadStore.getState().setDubBus({ enabled: true, characterPreset });
  }
  useDubStore.getState().setAutoDubEnabled(on);
  // The switch starts the performer itself. It used to start only from the
  // Auto Dub settings component's effect, so with that component unmounted
  // (strip collapsed to its handle) Dub School's Watch left Auto Dub enabled
  // and idle (2026-12-05 "waiting for it to make a move that never happens").
  if (on) startAutoDub();
  else if (isAutoDubRunning()) stopAutoDub();
}

/** The Dub Bus on or off; off also stops Auto Dub. */
export function setDubBusPower(on: boolean): void {
  if (!on && useDubStore.getState().autoDubEnabled) setAutoDubPower(false);
  useDrumPadStore.getState().setDubBus({ enabled: on });
}
