// Loads public/openmpt/OpenMPTSoundlib.{js,wasm} in jsdom by faking the <script> tag the loader appends.
import { readFileSync } from 'node:fs';
import path from 'node:path';

export function shimOpenMptScriptTag(): void {
  const dir = path.resolve(__dirname, '../../../../public/openmpt');
  const realCreate = document.createElement.bind(document);
  document.createElement = ((tag: string) => (tag === 'script' ? ({} as HTMLScriptElement) : realCreate(tag))) as typeof document.createElement;
  document.head.appendChild = ((s: HTMLScriptElement) => {
    // eslint-disable-next-line no-new-func
    new Function(`${readFileSync(path.join(dir, 'OpenMPTSoundlib.js'), 'utf8')}\n;globalThis.createOpenMPTSoundlib = createOpenMPTSoundlib;`)();
    const g = globalThis as unknown as { createOpenMPTSoundlib: (o: object) => unknown };
    const factory = g.createOpenMPTSoundlib;
    g.createOpenMPTSoundlib = (o) => factory({ ...o, wasmBinary: readFileSync(path.join(dir, 'OpenMPTSoundlib.wasm')) });
    queueMicrotask(() => s.onload?.(new Event('load')));
    return s;
  }) as typeof document.head.appendChild;
}
