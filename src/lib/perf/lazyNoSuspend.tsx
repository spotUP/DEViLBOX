/**
 * Code-split component that never suspends.
 *
 * React.lazy suspends on its first render even when the chunk is already in
 * memory, so the Suspense fallback commits, and React then holds back the real
 * content until 300 ms after that fallback commit (FALLBACK_THROTTLE_MS in
 * react-dom, development and production). For something opened on a click that
 * is a fixed ~300 ms pause on the first open.
 *
 * This loads the same chunk but shows it through a plain state update:
 *  - chunk already loaded (preload() or an earlier mount): renders at once;
 *  - else: renders `Fallback` (or nothing) and swaps in the component the
 *    moment the import resolves.
 */
import { useEffect, useState, type ComponentType } from 'react';

export type LazyNoSuspend<P> = ComponentType<P> & { preload: () => Promise<void> };
type PropsOf<C> = C extends ComponentType<infer P> ? P : never;

// Generic over the component (as React.lazy is), not its props: inferring the
// props through `import().then(...)` resolves them to `never`.
export function lazyNoSuspend<C extends ComponentType<never>>(
  load: () => Promise<{ default: C }>,
  Fallback?: ComponentType,
): LazyNoSuspend<PropsOf<C>> {
  // Props are opaque in here; the return cast restores the caller's prop type.
  let Loaded: ComponentType<object> | null = null;
  let pending: Promise<void> | null = null;

  const preload = (): Promise<void> => {
    pending ??= load().then(
      (m) => { Loaded = m.default as unknown as ComponentType<object>; },
      (e: unknown) => { pending = null; throw e; }, // a later mount may try again
    );
    return pending;
  };

  function Lazy(props: object) {
    const [, setTick] = useState(0);
    const [error, setError] = useState<unknown>(null);
    useEffect(() => {
      if (Loaded) return;
      let live = true;
      preload().then(
        () => { if (live) setTick((n) => n + 1); },
        (e: unknown) => { if (live) setError(e); },
      );
      return () => { live = false; };
    }, []);
    if (error) throw error; // to the nearest error boundary, as React.lazy does
    const Ready = Loaded as ComponentType<object> | null; // assigned in preload's closure
    if (Ready) return <Ready {...props} />;
    return Fallback ? <Fallback /> : null;
  }

  return Object.assign(Lazy, { preload }) as unknown as LazyNoSuspend<PropsOf<C>>;
}
