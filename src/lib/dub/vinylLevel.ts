/**
 * Resolve the JA Press vinyl-wear level the dub bus should actually apply.
 *
 * The vinyl chain is wired POST-MASTER in DubBus (`this.master -> vinylEffect
 * -> vinylOutputNode`), so none of the disable path's measures reach it: the
 * input gate closing, echo intensity and spring wet going to zero, and
 * `return_.gain` dropping all sit upstream of it. Left alone, the vinyl
 * colouring and its surface noise keep running after the bus is switched off.
 *
 * That is not merely wrong, it is unrecoverable from the UI: the JA slider is
 * `disabled={!busEnabled}`, so a user who disables the bus to stop the noise
 * has just locked the only control that would silence it.
 *
 * Invariant: disabling the bus silences everything the bus generates. The
 * user's chosen level is kept, not zeroed, so re-enabling restores it.
 */
export function resolveVinylLevel(enabled: boolean, desiredLevel10: number, spinning = true): number {
  if (!enabled) return 0;
  if (!spinning) return 0;
  return Math.max(0, Math.min(10, desiredLevel10));
}

/** Wet-ramp time to let the surface noise fade before its params drop to 0. */
export const VINYL_STOP_FADE_MS = 40;

/**
 * Is the record turning?
 *
 * The vinyl chain sits post-master and makes its own surface noise, so
 * nothing upstream stops it: "the vinyl noise keep playing when i stop the
 * song" (2026-09-23, 2026-12-05). A stopped record makes no noise. The
 * record turns while the song transport runs or a DJ deck plays (the decks
 * have no tracker transport). Play state, never a level meter: a meter
 * hears send-return tails and idle engine floors and keeps it turning.
 */
export function isRecordSpinning(transportPlaying: boolean, djDeckPlaying: boolean): boolean {
  return transportPlaying || djDeckPlaying;
}
