/**
 * An envelope, a note map or a whole .xi changed in the editor is in the module the player gets, also after the
 * OpenMPT soundlib has read that module and written it again. The soundlib has no setters for these fields, so
 * the bridge writes them into the saved bytes.
 */
import { describe, it, expect, vi, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { patchXmInstruments, readXmInstrumentBodies } from '@lib/import/formats/xmInstrumentBody';
import { readXI } from '@lib/import/formats/XIParser';
import { toXMInstrument } from '@lib/export/XIExporter';
import { writeXMInstrument } from '@lib/export/XMExporter';
import type { InstrumentConfig } from '@/types/instrument';

const ROOT = resolve(__dirname, '../../..');
const file = (p: string): ArrayBuffer => new Uint8Array(readFileSync(resolve(ROOT, p))).buffer;
const SONG = 'public/data/songs/xm/flo boarding - level 1.xm';
const XI = 'public/data/instruments/sunvox/instruments/bass/bass03.xi';
const env = { enabled: true, points: [{ tick: 0, value: 10 }, { tick: 7, value: 60 }, { tick: 30, value: 0 }], sustainPoint: 1, loopStartPoint: null, loopEndPoint: null };

describe('envelope and map edits reach the song', () => {
  beforeAll(() => {
    const wasmBinary = readFileSync(resolve(ROOT, 'public/openmpt/OpenMPTSoundlib.wasm'));
    (0, eval)(readFileSync(resolve(ROOT, 'public/openmpt/OpenMPTSoundlib.js'), 'utf8') + '\n;globalThis.__osl = createOpenMPTSoundlib;');
    const real = (globalThis as unknown as { __osl: (o: object) => Promise<unknown> }).__osl;
    (globalThis as unknown as Record<string, unknown>).createOpenMPTSoundlib = (o: object) => real({ ...o, wasmBinary });
    vi.spyOn(document.head, 'appendChild').mockImplementation((node: Node) => {
      queueMicrotask(() => (node as HTMLScriptElement).onload?.(new Event('load')));
      return node;
    });
  });

  it('the bridge serializes an edited envelope into the .xm', async () => {
    const bridge = await import('@engine/libopenmpt/OpenMPTEditBridge');
    const osl = await import('@lib/import/wasm/OpenMPTSoundlib');
    expect(await osl.loadModule(file(SONG))).toBe(true);
    bridge.markLoaded('xm', file(SONG));
    const [id, body] = [...readXmInstrumentBodies((await osl.saveModule('xm'))!)][0]!;
    const before = {
      id, name: 'x', synthType: 'Sampler', sample: {},
      metadata: { importedFrom: 'XM', xmBodyRead: true, originalEnvelope: body.volumeEnvelope, panningEnvelope: body.panningEnvelope, autoVibrato: body.autoVibrato, fadeout: body.fadeout, sampleMap: body.sampleMap },
    } as unknown as InstrumentConfig;
    const after = { ...before, metadata: { ...before.metadata, originalEnvelope: env } } as InstrumentConfig;
    await bridge.syncSamplerInstruments([before], []);
    await bridge.syncSamplerInstruments([after], [before]);
    const played = (await bridge.serialize())!;
    expect(readXmInstrumentBodies(played).get(id)!.volumeEnvelope).toMatchObject(env);
    expect(bridge.playsInstrumentEdits()).toBe(true);

    // The canonical reader finds the edit where we wrote it.
    expect(await osl.loadModule(played)).toBe(true);
    expect(readXmInstrumentBodies((await osl.saveModule('xm'))!).get(id)!.volumeEnvelope).toMatchObject(env);
    bridge.reset();
  }, 60000);

  it('an .xi put in a slot past the last instrument is read back by the soundlib', async () => {
    const osl = await import('@lib/import/wasm/OpenMPTSoundlib');
    await osl.loadModule(file(SONG));
    const base = (await osl.saveModule('xm'))!;
    const id = new DataView(base).getUint16(72, true) + 2;
    const inst = readXI(file(XI), id);
    const patched = patchXmInstruments(base, [{ id, block: writeXMInstrument(await toXMInstrument(inst)) }]);
    expect(await osl.loadModule(patched)).toBe(true);
    const again = readXmInstrumentBodies((await osl.saveModule('xm'))!);
    expect(again.get(id)!.volumeEnvelope.points).toEqual(inst.metadata!.originalEnvelope!.points);
    expect(again.get(id)!.sampleMap).toEqual(inst.metadata!.sampleMap);
    for (const [other, was] of readXmInstrumentBodies(base)) expect(again.get(other)!.volumeEnvelope, `instrument ${other}`).toEqual(was.volumeEnvelope);
  }, 60000);
});
