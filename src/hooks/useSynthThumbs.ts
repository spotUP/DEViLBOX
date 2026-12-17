import { useEffect, useState } from 'react';

/** synthType -> thumbnail URL, from public/synth-thumbs/manifest.json (screenshots of synths' own graphical UIs). */
export type SynthThumbs = Readonly<Record<string, string>>;

const BASE = `${import.meta.env.BASE_URL}synth-thumbs/`;

let thumbs: Promise<SynthThumbs> | null = null;

/** Fetch the manifest once per page; a missing or broken manifest gives no thumbnails, so cards keep their icons. */
export function loadSynthThumbs(): Promise<SynthThumbs> {
  thumbs ??= fetch(`${BASE}manifest.json`)
    .then((r) => (r.ok ? (r.json() as Promise<Record<string, string>>) : {}))
    .then((m) => Object.fromEntries(Object.entries(m).map(([type, file]) => [type, BASE + file])))
    .catch(() => ({}));
  return thumbs;
}

/** Test hook: forget the cached manifest. */
export function resetSynthThumbs(): void {
  thumbs = null;
}

export function useSynthThumbs(): SynthThumbs {
  const [map, setMap] = useState<SynthThumbs>({});
  useEffect(() => {
    let live = true;
    void loadSynthThumbs().then((m) => { if (live) setMap(m); });
    return () => { live = false; };
  }, []);
  return map;
}
