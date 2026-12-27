/**
 * Calls `release` when the window or tab is left. The keyup of a key held at that moment goes to the other
 * window, so whatever the key holds must end here. `release` runs the same path as the keyup, for held keys only:
 * latched pads and held MIDI notes stay. Returns the function that stops listening.
 */
export function onWindowLeft(release: () => void): () => void {
  window.addEventListener('blur', release);
  document.addEventListener('visibilitychange', release);
  return () => {
    window.removeEventListener('blur', release);
    document.removeEventListener('visibilitychange', release);
  };
}
