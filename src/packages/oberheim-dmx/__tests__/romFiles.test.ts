/** The user's ROM files: known by checksum or by name, refused with a reason, a firmware that comes later. All contents are made here. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { usesCombinedRomUpload, resolveUploadedRom } from '@engine/mame/MAMEROMLoader';
import { useRomDialogStore, showRomDialogForInstrument } from '@stores/useRomDialogStore';
import { FIRMWARES, IMAGE_SIZE, SAMPLE_FILES, hasFirmware, hasSamples, readDmxRoms } from '../romFiles';

vi.mock('@engine/mame/MAMEROMStore', () => ({ loadROM: async () => null, saveROM: async () => undefined }));
afterEach(() => { vi.restoreAllMocks(); });

const filled = (size: number, value: number) => new Uint8Array(size).fill(value);
const zipOf = async (files: Record<string, Uint8Array>): Promise<ArrayBuffer> => {
  const zip = new JSZip();
  for (const [name, data] of Object.entries(files)) zip.file(name, data);
  return zip.generateAsync({ type: 'arraybuffer' });
};
const samples = (): Record<string, Uint8Array> => Object.fromEntries(SAMPLE_FILES.map((f, i) => [f.name, filled(f.size, i + 1)]));

describe('the ROM files of the DMX', () => {
  it('cover the image once: 15 sample ROMs of 4096 bytes behind the firmware', () => {
    expect(SAMPLE_FILES.map((f) => f.offset)).toEqual(Array.from({ length: 15 }, (_, i) => 0x2000 + i * 0x1000));
    expect(IMAGE_SIZE).toBe(0x2000 + 15 * 0x1000);
  });

  it('are taken from a .zip by name, in any folder and any case, each to its place', async () => {
    const zip = await zipOf(Object.fromEntries(Object.entries(samples()).map(([name, data]) => [`obdmx/${name.toUpperCase()}`, data])));
    const image = await readDmxRoms('obdmx.zip', zip);
    SAMPLE_FILES.forEach((f, i) => expect([image[f.offset], image[f.offset + f.size - 1]], f.name).toEqual([i + 1, i + 1]));
    expect([hasSamples(image), hasFirmware(image)]).toEqual([true, false]);
  });

  it('are known by their SHA-1 whatever they are called, before a file of the right name', async () => {
    const snare = SAMPLE_FILES[1];
    const real = crypto.subtle.digest.bind(crypto.subtle);
    vi.spyOn(crypto.subtle, 'digest').mockImplementation(async (kind, data) =>
      ((data as Uint8Array)[0] === 99 ? Uint8Array.from(snare.sha1!.match(/../g)!, (h) => parseInt(h, 16)).buffer : real(kind, data)));
    const image = await readDmxRoms('mine.zip', await zipOf({ ...samples(), 'dump 7.bin': filled(0x1000, 99) }));
    expect(image[snare.offset]).toBe(99);
  });

  it('may have the names of the TR-707 bank: halves of the two-sound ROMs, the third variation first', async () => {
    const bank = {
      '21KICK.BIN': 0x1000, 'SNARE6.BIN': 0x1000, 'HAT1A.BIN': 0x1000, 'STOM5.BIN': 0x1000, 'SFLTOM2.BIN': 0x1000,
      'CLAPS.bin': 0x800, 'RIM.bin': 0x800, 'SHAKER.bin': 0x800, 'TAMB.bin': 0x800, 'CRASH.bin': 0x4000, 'RIDE.bin': 0x4000,
    };
    const image = await readDmxRoms('dmx.zip', await zipOf(Object.fromEntries(Object.entries(bank).map(([n, size], i) => [n, filled(size, i + 1)]))));
    expect([0x2000, 0x6000, 0x7000, 0x7800, 0x8000, 0x8800, 0x9000, 0xcfff, 0xd000, 0x10fff].map((o) => image[o])).toEqual([1, 5, 7, 9, 6, 8, 10, 10, 11, 11]);
    expect(hasSamples(image)).toBe(true);
  });

  it('refuse a file that is none of them, a wrong size and an incomplete set, and say what is missing', async () => {
    await expect(readDmxRoms('song.bin', filled(4096, 1).buffer)).rejects.toThrow('song.bin holds no ROM file of the DMX');
    await expect(readDmxRoms('a.zip', await zipOf({ ...samples(), 'hat1a.u7': filled(2048, 1) }))).rejects.toThrow('Still missing: hat1a.u7 (4096 bytes each)');
    const { 'crash2.u11': _crash, 'stik.u7': _stik, ...rest } = samples();
    await expect(readDmxRoms('b.zip', await zipOf(rest))).rejects.toThrow('Still missing: stik.u7, crash2.u11');
    await expect(readDmxRoms('fw.zip', await zipOf({ 'dmx_f0.u18': filled(4096, 1), 'dmx_f1.u17': filled(4096, 2) }))).rejects.toThrow('Still missing: 21kick.u7');
  });

  it('a firmware needs both ROMs of one revision, the newest wins, and it can come after the sounds', async () => {
    const stored = await readDmxRoms('s.zip', await zipOf(samples()));
    const [f, b, debug] = FIRMWARES;
    expect(hasFirmware(await readDmxRoms('mixed.zip', await zipOf({ ...samples(), [f[0].name]: filled(4096, 1), [b[1].name]: filled(4096, 2) })))).toBe(false);
    const revB = await readDmxRoms('b.zip', await zipOf({ [b[0].name]: filled(4096, 3), [b[1].name]: filled(4096, 4) }), stored);
    expect([revB[0], revB[0x1000], hasSamples(revB)]).toEqual([3, 4, true]);
    const both = await readDmxRoms('fb.zip', await zipOf(Object.fromEntries([...f, ...b].map((x, i) => [x.name, filled(4096, i + 10)]))), stored);
    expect([both[0], both[0x1000]]).toEqual([10, 11]);
    const dbg = await readDmxRoms(debug[0].name, filled(4096, 7).buffer, stored);
    expect([dbg[0], dbg[0x1000], dbg[0x1fff]]).toEqual([7, 0xff, 0xff]);
  });

  it('go through the common upload dialog', async () => {
    expect(usesCombinedRomUpload('OberheimDMX')).toBe(true);
    expect(hasSamples(await resolveUploadedRom('OberheimDMX', 'dmx.zip', await zipOf(samples())))).toBe(true);
    expect(showRomDialogForInstrument(3, 'OberheimDMX', 'asked')).toBe(true);
    const request = useRomDialogStore.getState().pendingRomRequest!;
    for (const f of [...SAMPLE_FILES, ...FIRMWARES[0]]) expect(request.requiredZip).toContain(f.name);
    expect(request.note).toContain('silent until you load');
  });
});
