import { type ComponentType, createElement, lazy, useState } from "react";

type Module<P> = { default: ComponentType<P> };

/**
 * A code-split component that can be fetched ahead of time. Once its code has arrived it renders directly, with no
 * Suspense round trip: React holds a revealed fallback for about 300 ms, which would make a prefetched screen feel slow.
 */
export function preloadable<P extends object>(load: () => Promise<Module<P>>) {
  let loaded: ComponentType<P> | null = null;
  let pending: Promise<Module<P>> | null = null;
  const preload = (): Promise<Module<P>> =>
    (pending ??= load().then(
      (module) => {
        loaded = module.default;
        return module;
      },
      (error: unknown) => {
        pending = null; // a failed download (e.g. offline) may be retried later
        throw error;
      },
    ));
  const Lazy = lazy(preload);
  function Preloadable(props: P) {
    // Chosen once per mount: switching from Lazy to the loaded component later would remount the screen.
    const [Component] = useState<ComponentType<P>>(() => loaded ?? Lazy);
    return createElement(Component, props);
  }
  return Object.assign(Preloadable, { preload });
}
