/**
 * What a paired agent started and would go on after Disconnect (GF-9). A call from the agent link runs through
 * runForAgent with the link's signal; when the user ends the link, everything noted here is stopped. What the
 * user turned on is never noted, so it is never stopped.
 */
import { useDJStore } from '@stores/useDJStore';
import { useDubStore } from '@stores/useDubStore';
import { cancelAutoEffect, releaseDubMove, releaseNote, setAutoDubConfig } from './handlers/writeHandlers';
import { djAutoDJDisable, djUnduck } from './handlers/djHandlers';

type Params = Record<string, unknown>;

/** Per started thing: how to stop it. */
const started = new Map<string, () => unknown>();

function note(key: string, signal: AbortSignal, stop: () => unknown): void {
  started.set(key, stop);
  const end = (): void => {
    if (started.get(key) !== stop) return;
    started.delete(key);
    void (async () => stop())().catch((e: unknown) => console.error(`[agent-control] could not stop ${key}`, e));
  };
  if (signal.aborted) end();
  else signal.addEventListener('abort', end, { once: true });
}

/** Performers with an on/off switch that the user has too. */
const SWITCHES: Record<string, { isOn: () => boolean; follow: (changed: () => void) => () => void; off: () => unknown }> = {
  set_auto_dub_config: {
    isOn: () => useDubStore.getState().autoDubEnabled,
    follow: (changed) => useDubStore.subscribe(changed),
    off: () => setAutoDubConfig({ enabled: false }),
  },
  dj_auto_dj_enable: {
    isOn: () => useDJStore.getState().autoDJEnabled,
    follow: (changed) => useDJStore.subscribe(changed),
    off: () => djAutoDJDisable(),
  },
};

export async function runForAgent(
  method: string, params: Params, handler: (params: Params) => unknown, signal: AbortSignal,
): Promise<unknown> {
  const power = Object.hasOwn(SWITCHES, method) ? SWITCHES[method] : undefined;
  const wasOn = power?.isOn();
  const result = await handler(method === 'load_file' ? { ...params, signal } : params);

  if (power && !wasOn && power.isOn()) {
    // Once anybody turns it off it is no longer the agent's: the next one to turn it on may be the user.
    const unfollow = power.follow(() => {
      if (power.isOn()) return;
      unfollow();
      started.delete(method);
    });
    note(method, signal, () => { unfollow(); return power.off(); });
  }

  const r = (result ?? {}) as { ok?: boolean; cancelKey?: string; heldHandle?: string | null };
  const noteKey = `note:${params.id}:${params.note}`;
  switch (method) {
    case 'set_auto_effect':
      if (r.cancelKey) note(`effect:${r.cancelKey}`, signal, () => cancelAutoEffect({ key: r.cancelKey }));
      break;
    case 'fire_dub_move':
      if (r.heldHandle) note(`dub:${r.heldHandle}`, signal, () => releaseDubMove({ heldHandle: r.heldHandle }));
      break;
    case 'trigger_note':
      if (r.ok && !params.duration) note(noteKey, signal, () => releaseNote({ id: params.id, note: params.note }));
      break;
    case 'release_note': started.delete(noteKey); break;
    case 'dj_duck': note('duck', signal, () => djUnduck()); break;
    case 'dj_unduck': started.delete('duck'); break;
  }
  return result;
}
