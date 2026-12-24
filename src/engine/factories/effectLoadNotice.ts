/**
 * Tells the user, once per effect type and page load, that an effect's engine did not load.
 *
 * Every effect class catches its own failed load and stays on its dry or simple path. All of them load through a
 * static loader with one of the names below, and concurrent calls of a loader share one load (audio/loadOnce.ts),
 * so the factory can join the load a new effect has just started and hear how it ends.
 */
import * as Tone from 'tone';
import { notify } from '@stores/useNotificationStore';
import { EffectRegistry } from '../registry/EffectRegistry';

const LOADERS = ['ensureInitialized', '_ensureRegistered', 'ensureModuleLoaded', 'ensureLoaded'] as const;
type LoaderClass = Partial<Record<(typeof LOADERS)[number], (ctx: BaseAudioContext) => Promise<unknown>>>;

const told = new Set<string>();

export function tellEffectNotLoaded(type: string): void {
  if (told.has(type)) return;
  told.add(type);
  const name = EffectRegistry.get(type)?.name ?? type;
  notify.error(`${name} did not load, so it does not work as it should. Remove it and add it again to retry.`);
}

/** The loads a new effect is waiting for: its own, and that of an effect or core it holds (Mad Professor Plate, Vocoder). */
function loadsOf(node: object): Array<Promise<unknown>> {
  return [node, ...Object.values(node)].flatMap((part: unknown) => {
    const owner = (part as object | null | undefined)?.constructor as LoaderClass | undefined;
    const name = owner && LOADERS.find((n) => typeof owner[n] === 'function');
    return name ? [(async () => owner[name]!(Tone.getContext().rawContext as unknown as BaseAudioContext))()] : [];
  });
}

/** Call right after the effect is made, while its load is still running. */
export function watchEffectLoad(node: object, type: string): void {
  // A WAM plugin has finished loading by now and keeps the outcome in a flag.
  if ((node as { _loadFailed?: boolean })._loadFailed) { tellEffectNotLoaded(type); return; }
  Promise.all(loadsOf(node)).catch(() => {
    if (!(node as { disposed?: boolean }).disposed) tellEffectNotLoaded(type);
  });
}
