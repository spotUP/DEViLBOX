// @vitest-environment node
/**
 * Every factory patch of Helm and OB-Xf the preset lists offer: read from the shipped archive by the app's importer,
 * stored the way the instrument stores it, given to the shipped engine by the ids of its descriptor. The engine takes
 * every value, and one note of the patch is sound: not NaN, not silent.
 * PATCH_REPORT=<file> writes the level of each patch there.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { patchLibraryFormat, parseLibraryPatch } from '@lib/presetImport';
import { SYNTH_REGISTRY } from '@engine/vstbridge/synth-registry';
import type { SynthType } from '@typedefs/instrument';

const PUBLIC = resolve(__dirname, '../../../../public');
const RATE = 48000;
const FRAMES = 128;

interface Synth {
  initialize(sampleRate: number): void;
  setParameter(id: number, value: number): void;
  getParameter(id: number): number;
  getParameterName(id: number): string;
  noteOn(note: number, velocity: number): void;
  noteOff(note: number): void;
  process(l: number, r: number, n: number): void;
  delete(): void;
}
interface WasmModule { _malloc(n: number): number; [cls: string]: unknown }

async function engine(synthType: SynthType) {
  const d = SYNTH_REGISTRY.get(synthType)!;
  let memory: WebAssembly.Memory | undefined;
  const orig = WebAssembly.instantiate;
  WebAssembly.instantiate = (async (...args: unknown[]) => {
    const result = await (orig as (...a: unknown[]) => Promise<unknown>).apply(WebAssembly, args);
    const instance = (result as { instance?: WebAssembly.Instance }).instance ?? (result as WebAssembly.Instance);
    memory = Object.values(instance.exports).find((v): v is WebAssembly.Memory => v instanceof WebAssembly.Memory);
    return result;
  }) as typeof WebAssembly.instantiate;
  let mod: WasmModule;
  try {
    const file = resolve(PUBLIC, d.wasmDir, d.wasmFile);
    const { default: create } = await import(/* @vite-ignore */ pathToFileURL(`${file}.js`).href) as { default: (o: object) => Promise<WasmModule> };
    mod = await create({ wasmBinary: readFileSync(`${file}.wasm`) });
  } finally {
    WebAssembly.instantiate = orig;
  }
  const out = [mod._malloc(FRAMES * 4), mod._malloc(FRAMES * 4)];
  const open = (parameters: Record<string, number>): Synth => {
    const synth = new (mod[d.synthClassName] as new () => Synth)();
    synth.initialize(RATE);
    for (const [key, value] of Object.entries(parameters)) synth.setParameter(d.paramMapping![key], value);
    return synth;
  };
  /** Peak of both channels over the time, NaN when a sample is. */
  const peak = (synth: Synth, seconds: number): number => {
    let top = 0;
    for (let b = 0; b < seconds * RATE / FRAMES; b++) {
      synth.process(out[0], out[1], FRAMES);
      for (const at of out) for (const x of new Float32Array(memory!.buffer, at, FRAMES)) {
        if (!Number.isFinite(x)) return NaN;
        if (Math.abs(x) > top) top = Math.abs(x);
      }
    }
    return top;
  };
  return { d, open, peak };
}

/** Below this a patch counts as silent: -60 dB of full scale. */
const SILENT = 0.001;
/** Tried in turn: a middle note, a long one for slow attacks, and the ends of the keyboard. */
const NOTES: [note: number, seconds: number][] = [[60, 1], [60, 8], [36, 4], [84, 4], [24, 4], [96, 4]];

describe.each<[SynthType, string, number]>([['Helm', 'helm', 274], ['OBXf', 'obxf', 620]])('the shipped patches of %s', (synthType, folder, count) => {
  it('load whole into the shipped engine and sound', async () => {
    const format = patchLibraryFormat(synthType)!;
    const { d, open, peak } = await engine(synthType);
    const index = JSON.parse(readFileSync(resolve(PUBLIC, folder, 'patches/index.json'), 'utf8')) as { root: string; archives: { file: string; patches: string[] }[] };
    const problems: string[] = [];
    const report: string[] = [];
    let patches = 0;
    for (const { file, patches: paths } of index.archives) {
      const zip = await JSZip.loadAsync(readFileSync(resolve(PUBLIC, folder, 'patches', file)));
      for (const path of paths) {
        patches++;
        const bytes = await zip.file(`${index.root}/${path}${format.extensions[0]}`)!.async('uint8array');
        const preset = await parseLibraryPatch(format, bytes, path.split('/').pop()!);
        problems.push(...preset.notes.map((note) => `${path}: ${note}`));
        const parameters = preset.config!.parameters as Record<string, number>;
        const synth = open(parameters);
        for (const [key, value] of Object.entries(parameters)) {
          const id = d.paramMapping![key];
          if (id === undefined || !synth.getParameterName(id)) problems.push(`${path}: the engine has no ${key}`);
          else if (Math.abs(synth.getParameter(id) - value) > 1e-5) problems.push(`${path}: ${key} is ${synth.getParameter(id)}, not ${value}`);
        }
        let heard = 0;
        let played = '';
        for (const [note, seconds] of NOTES) {
          synth.noteOn(note, 100);
          heard = peak(synth, seconds);
          synth.noteOff(note);
          played = `note ${note}, ${seconds} s`;
          if (!(heard < SILENT)) break;
        }
        synth.delete();
        if (!(heard >= SILENT)) problems.push(`${path}: ${Number.isNaN(heard) ? 'NaN' : 'silent'}`);
        report.push([path, heard.toFixed(4), played].join('\t'));
      }
    }
    if (process.env.PATCH_REPORT) writeFileSync(`${process.env.PATCH_REPORT}.${folder}.tsv`, `${report.join('\n')}\n`);
    expect(problems).toEqual([]);
    expect(patches).toBe(count);
  }, 600000);
});
