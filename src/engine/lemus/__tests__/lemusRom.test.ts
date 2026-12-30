/** The optional CPU ROMs: known by SHA-1 and nothing else, never fetched, and the synth starts without one. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';

const kept = vi.hoisted(() => ({ roms: {} as Record<string, Uint8Array> }));
vi.mock('@engine/mame/MAMEROMStore', () => ({
  loadROM: async (key: string) => kept.roms[key] ?? null, hasROM: async (key: string) => key in kept.roms, saveROM: async (key: string, data: Uint8Array) => { kept.roms[key] = data; },
}));
const audio = vi.hoisted(() => ({ sent: [] as Array<Record<string, unknown>>, node: null as null | { port: { onmessage?: (e: object) => void } } }));
vi.mock('@/utils/audio-context', async (original) => ({
  ...(await original<object>()), getDevilboxAudioContext: () => ({ sampleRate: 48000, createGain: () => ({ gain: { value: 1 }, connect() {} }) }),
}));
vi.mock('@engine/audio/loadOnce', async (original) => ({
  ...(await original<object>()), addWorkletModuleOnce: async () => {}, fetchFile: async () => null, loadOnce: () => async () => null,
}));
vi.mock('@engine/audio/workletKeepalive', () => ({ connectKeepalive: () => {} }));
vi.stubGlobal('AudioWorkletNode', class {
  port = { postMessage: (m: Record<string, unknown>) => { audio.sent.push(m); }, onmessage: undefined };
  constructor() { audio.node = this as never; }
  connect() {}
  disconnect() {}
});
const fetched: string[] = [];
vi.stubGlobal('fetch', async (url: string) => { fetched.push(String(url)); return { ok: true, arrayBuffer: async () => new ArrayBuffer(8), text: async () => '' }; });

import { cacheRomImage, resolveUploadedRom, usesCombinedRomUpload } from '@engine/mame/MAMEROMLoader';
import { isTd3Voice } from '@engine/td3Step';
import { LEMUS_MACHINES } from '../lemusMachines';
import { LemusMachineSynth } from '../LemusMachineSynth';

afterEach(() => { vi.restoreAllMocks(); kept.roms = {}; audio.sent = []; fetched.length = 0; });

const bytesOf = (hex: string) => Uint8Array.from(hex.match(/../g)!, (b) => parseInt(b, 16)).buffer;

describe.each(['LemusSH101', 'LemusTB303'] as const)('%s', (type) => {
  const machine = LEMUS_MACHINES[type], rom = machine.rom!;

  it('refuses any other file, and says which one it needs', async () => {
    expect(usesCombinedRomUpload(type)).toBe(true);
    await expect(resolveUploadedRom(type, rom.file, new Uint8Array(rom.size).buffer)).rejects.toThrow(rom.sha1);
  });

  it('takes the right one under any name, alone or in a .zip', async () => {
    const image = new Uint8Array(rom.size).fill(7), other = new Uint8Array(12);
    // No ROM here: the digest is made to know our stand-in
    vi.spyOn(crypto.subtle, 'digest').mockImplementation(async (_how, data) => bytesOf((data as Uint8Array).byteLength === rom.size ? rom.sha1 : '00'.repeat(20)));
    expect(await resolveUploadedRom(type, 'my dump.bin', image.buffer)).toEqual(image);
    const zip = await new JSZip().file('readme', other).file('x/whatever.rom', image).generateAsync({ type: 'arraybuffer' });
    expect(await resolveUploadedRom(type, 'dump.zip', zip)).toEqual(image);
  });

  it('starts without it, takes the stored one, and hands a new one to every voice', async () => {
    const bare = new LemusMachineSynth({}, type);
    await bare.ensureInitialized();
    audio.node!.port.onmessage!({ data: { type: 'ready' } });
    expect(isTd3Voice(bare)).toBe(true);
    bare.triggerAttack('C2', 1, 1, true, true);
    expect(audio.sent.at(-1)).toMatchObject({ type: 'noteOn', note: 36, velocity: 127, mode: 1, time: 1 });
    expect(audio.sent.some((m) => m.type === 'rom')).toBe(false);
    expect(fetched.every((url) => /lemus\/(sh101|tb303)\.(js|wasm)$/.test(url)), fetched.join()).toBe(true);

    const data = new Uint8Array(rom.size).fill(3);
    await cacheRomImage(type, data);
    const stocked = new LemusMachineSynth({}, type);
    await stocked.ensureInitialized();
    audio.node!.port.onmessage!({ data: { type: 'ready' } });
    expect(audio.sent.filter((m) => m.type === 'rom')).toEqual([{ type: 'rom', index: 0, data }]);

    bare.loadROM(0, data);
    expect(audio.sent.filter((m) => m.type === 'rom').length).toBe(3);
    bare.dispose(); stocked.dispose();
  });
});

it('the MS-20 takes no steps and asks for no ROM', async () => {
  const synth = new LemusMachineSynth({}, 'LemusMs20');
  await synth.ensureInitialized();
  audio.node!.port.onmessage!({ data: { type: 'ready' } });
  synth.triggerAttack('C3', 1, 1, true, true);
  expect(isTd3Voice(synth)).toBe(false);
  expect(audio.sent.at(-1)).toEqual({ type: 'noteOn', note: 48, velocity: 127, time: 1 });
  synth.dispose();
});
