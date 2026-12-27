/** The master chain builds in flight. Imports nothing, so the replayer can await them without the effect code. */

const inFlight = new Set<Promise<void>>();
/** Longest time a play waits for the chain: the ready limit of the effects plus their creation. */
const SETTLE_TIMEOUT_MS = 3000;

export function trackMasterChainBuild(build: Promise<void>): Promise<void> {
  const tracked = build.finally(() => { inFlight.delete(tracked); });
  inFlight.add(tracked);
  return tracked;
}

/**
 * Resolves when no master chain is being built. A play awaits this before its engine renders: started during a build,
 * a song played its first notes into the cut input or the old chain, and the new chain was swapped in under it.
 */
export async function masterChainSettled(): Promise<void> {
  const deadline = Date.now() + SETTLE_TIMEOUT_MS;
  while (inFlight.size > 0 && Date.now() < deadline) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      Promise.allSettled([...inFlight]),
      new Promise((resolve) => { timer = setTimeout(resolve, deadline - Date.now()); }),
    ]);
    clearTimeout(timer);
  }
}
