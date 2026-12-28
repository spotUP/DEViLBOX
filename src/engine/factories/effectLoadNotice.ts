/**
 * Tells the user, once per effect type and page load, that an effect's engine did not load.
 *
 * Every effect class catches its own failed load and stays on its dry or simple path. All of them load through a
 * static loader with one of the names below (LemusEffect, one class for many machines, has it on the effect), and
 * concurrent calls of a loader share one load (audio/loadOnce.ts), so the factory can join the load a new effect has
 * just started and hear how it ends. An engine that loaded can still fail to start: its worklet then posts
 * { type: 'error' }, or the browser fires processorerror on the node.
 */
import * as Tone from 'tone';
import { notify } from '@stores/useNotificationStore';
import { EffectRegistry } from '../registry/EffectRegistry';

const LOADERS = ['ensureInitialized', '_ensureRegistered', 'ensureModuleLoaded', 'ensureLoaded'] as const;
type LoaderClass = Partial<Record<(typeof LOADERS)[number], (ctx: BaseAudioContext) => Promise<unknown>>>;

const told = new Set<string>();

function tellOnce(type: string, message: string): void {
  if (told.has(type)) return;
  told.add(type);
  notify.error(message);
}

const nameOf = (type: string): string => EffectRegistry.get(type)?.name ?? type;
// A built-in part cannot be removed, and a worklet keeps its failed start until the page is loaded again.
const RELOAD = 'Save your song and reload the page to retry.';

export function tellEffectNotLoaded(type: string): void {
  tellOnce(type, `${nameOf(type)} did not load, so it does not work as it should. Remove it and add it again to retry.`);
}

const loaderOf = (part: unknown): (() => Promise<unknown>) | undefined => {
  for (const owner of [(part as object | null | undefined)?.constructor, part] as Array<LoaderClass | null | undefined>) {
    const name = owner && LOADERS.find((n) => typeof owner[n] === 'function');
    if (name) return async () => owner[name]!(Tone.getContext().rawContext as unknown as BaseAudioContext);
  }
  return undefined;
};

/** What loads files in a new effect: itself, and an effect or core it holds (Mad Professor Plate, Vocoder). */
const loadingParts = (node: object): object[] =>
  [node, ...Object.values(node)].filter((part): part is object => loaderOf(part) !== undefined);

/** Its own function, and a weak reference: a live port keeps its listeners, and must not keep a removed effect. */
function onWorkletError(worklet: AudioWorkletNode, effect: WeakRef<object>, tell: () => void): void {
  const failed = (): void => {
    const node = effect.deref() as { disposed?: boolean } | undefined;
    if (node && !node.disposed) tell();
  };
  worklet.addEventListener('processorerror', failed);
  worklet.port.addEventListener('message', (e: MessageEvent<{ type?: string } | null>) => {
    if (e.data?.type === 'error') failed();
  });
}

function watchWorklets(node: object, tell: () => void): void {
  for (const value of loadingParts(node).flatMap((part) => Object.values(part) as unknown[])) {
    const worklet = value as AudioWorkletNode | null | undefined;
    if (typeof worklet?.port?.addEventListener === 'function') onWorkletError(worklet, new WeakRef(node), tell);
  }
}

function watch(node: object, tellNotLoaded: () => void, tellNotStarted: () => void): void {
  Promise.all(loadingParts(node).map((part) => loaderOf(part)!())).then(
    // The effect waits for the same load and has made its worklet by now; the worklet cannot have answered yet.
    () => watchWorklets(node, tellNotStarted),
    () => { if (!(node as { disposed?: boolean }).disposed) tellNotLoaded(); },
  );
}

const notStarted = (name: string): string => `${name} stopped with an error, so it does not work as it should. ${RELOAD}`;

/** Call right after the effect is made, while its load is still running. */
export function watchEffectLoad(node: object, type: string): void {
  // A WAM plugin has finished loading by now and keeps the outcome in a flag.
  if ((node as { _loadFailed?: boolean })._loadFailed) { tellEffectNotLoaded(type); return; }
  watch(node, () => tellEffectNotLoaded(type), () => tellOnce(type, notStarted(nameOf(type))));
}

/** For an effect that is a fixed part of a host (the dub bus, a channel's shape, the vocoder): `name` is what the user calls it. */
export function watchBuiltInEffect<T extends object>(node: T, type: string, name: string): T {
  watch(
    node,
    () => tellOnce(type, `${name} did not load, so it does not work as it should. ${RELOAD}`),
    () => tellOnce(type, notStarted(name)),
  );
  return node;
}
