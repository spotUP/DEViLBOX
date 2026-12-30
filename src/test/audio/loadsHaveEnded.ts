import { vi } from 'vitest';
import { audioLoadsSettled } from './realWebAudio';

/**
 * Resolve once everything a build set in motion has come to an end: no load in flight, no dynamic import running, and
 * nothing that `progress` reports (attempts, notices) moved for `quietTurns` turns of the event loop in a row. A fixed
 * wait instead takes a slow machine for a missing message, and the message then lands in the next check.
 */
export async function loadsHaveEnded(progress: () => string | number, quietTurns = 4, timeoutMs = 60000): Promise<void> {
  const start = performance.now();
  let last = progress();
  for (let quiet = 0; quiet < quietTurns;) {
    if (performance.now() - start > timeoutMs) throw new Error(`loads still moving after ${timeoutMs} ms`);
    await audioLoadsSettled(10, timeoutMs);
    await vi.dynamicImportSettled();
    const now = progress();
    quiet = now === last ? quiet + 1 : 0;
    last = now;
  }
}
