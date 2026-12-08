/**
 * A key pressed while a pool voice is still being created waits for the voice instead of being dropped.
 * Runs `action` once `setup` settles, if the voice then exists. Calls run in the order they were queued,
 * so a release queued after an attack stays after it. The caller passes its original audio time through:
 * the worklet scheduler (public/worklets/scheduled-messages.js) applies a time already past at once.
 */
export function afterVoiceSetup(setup: Promise<void> | null, hasVoice: () => boolean, action: () => void): void {
  if (!setup) return;
  void setup.then(() => { if (hasVoice()) action(); });
}
