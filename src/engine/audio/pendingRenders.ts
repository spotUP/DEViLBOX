/**
 * Sounds that are made beside the audio thread (rendered drum hits). While a song plays live, the old sound goes on until the
 * new one is there. An offline render is faster than the clock, so it waits at every step until nothing is outstanding.
 */
const pending = new Set<Promise<unknown>>();

export function trackRender(render: Promise<unknown>): void {
  pending.add(render);
  const over = () => { pending.delete(render); };
  render.then(over, over);
}

export async function rendersDone(): Promise<void> {
  while (pending.size > 0) await Promise.allSettled([...pending]);
}
