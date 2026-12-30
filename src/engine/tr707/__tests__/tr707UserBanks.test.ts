/**
 * DMX, LinnDrum and LM-1 banks of the TR-707 (owner 2026-12-26: "727 built in, rest user-loaded"): the user's EPROM images
 * come in through the ROM upload dialog. No real image is in the repository: the files here are made up.
 */
import 'fake-indexeddb/auto';
import JSZip from 'jszip';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { cacheRomImage, resolveUploadedRom, usesCombinedRomUpload } from '@engine/mame/MAMEROMLoader';
import { loadSynthROM } from '@engine/tone/SynthParameterUpdates';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { useRomDialogStore } from '@/stores/useRomDialogStore';
import type { InstrumentConfig } from '@typedefs/instrument';
import { TR707Synth } from '../TR707Synth';
import { TR707_SOUND_BANKS, TR707_USER_BANKS, TR707_VOICE_SLOTS, buildUserBank, decodeMuLaw, romFileOffsets, slotAddresses, type TR707Voice } from '../soundBanks';

const [DMX, LINN, LM1] = TR707_USER_BANKS;
const indexOf = (bank: (typeof TR707_USER_BANKS)[number]) => TR707_SOUND_BANKS.indexOf(bank);
const own = Uint8Array.from({ length: 0x20000 }, (_, i) => i * 31);

/** A .zip with a file of loud made-up bytes per name. */
async function zipOf(files: Record<string, number>): Promise<ArrayBuffer> {
  const zip = new JSZip();
  Object.entries(files).forEach(([name, size], n) => zip.file(`kit/${name}`, Uint8Array.from({ length: size }, (_, i) => 0x60 + ((i >> 4) + n) % 16 + (i & 32 ? 128 : 0))));
  return zip.generateAsync({ type: 'arraybuffer' });
}

function machine() {
  const roms: Uint8Array[] = [];
  const port = { postMessage: (m: { type: string; data: ArrayBuffer }) => { if (m.type === 'loadROM') roms.push(new Uint8Array(m.data.slice(0))); } };
  const synth = Object.assign(Object.create(TR707Synth.prototype) as object, { _isReady: true, _disposed: false, workletNode: { port } }) as unknown as TR707Synth;
  synth.loadROM(0, own.slice());
  return { synth, roms };
}

beforeEach(() => {
  useRomDialogStore.setState({ pendingRomRequest: null, missingRoms: {}, skippedThisSession: {}, openInstrumentId: null });
  useInstrumentStore.setState({ instruments: [
    { id: 4, synthType: 'MAMETR707', parameters: {} }, { id: 7, synthType: 'MAMETR707', parameters: { sound_bank: indexOf(DMX) } },
  ] as unknown as InstrumentConfig[] });
});

describe('files of a bank', () => {
  it('mu-law: 0x80 and 0x00 are silence, bit 7 is positive, 0x7f and 0xff are full scale', () => {
    expect([0x00, 0x80, 0x7f, 0xff].map((b) => decodeMuLaw(b) + 0)).toEqual([0, 0, -1, 1]);
    const rising = Array.from({ length: 128 }, (_, i) => decodeMuLaw(128 + i));
    expect(rising.every((v, i) => i === 0 || v > rising[i - 1])).toBe(true);
  });

  it.each(TR707_USER_BANKS)('$label: every file is used, and every used file is asked for', (bank) => {
    expect(new Set(Object.values(bank.voices))).toEqual(new Set(Object.keys(bank.files)));
    expect(usesCombinedRomUpload(bank.rom)).toBe(true);
  });

  it('takes only a .zip with every file at its exact size', async () => {
    const good = await resolveUploadedRom(LM1.rom, 'lm1.zip', await zipOf(LM1.files));
    expect(good!.length).toBe(Object.values(LM1.files).reduce((a, b) => a + b));
    await expect(resolveUploadedRom(LM1.rom, 'kit.bin', new ArrayBuffer(4096))).rejects.toThrow('not a .zip');
    await expect(resolveUploadedRom(LM1.rom, 'a.zip', await zipOf({ ...LM1.files, 'rim.bin': 4096 }))).rejects.toThrow('does not contain');
    const { 'cow.bin': _left, ...rest } = LM1.files;
    await expect(resolveUploadedRom(LM1.rom, 'b.zip', await zipOf(rest))).rejects.toThrow('does not contain');
  });

  it('a file fills its slot on the 25 kHz clock: silent first byte, silence after its end, a long one fades', () => {
    const offsets = romFileOffsets(LINN);
    const stored = new Uint8Array(Object.values(LINN.files).reduce((a, b) => a + b)).fill(0xff);
    const data = buildUserBank(LINN, stored);
    const bytes = (voice: TR707Voice) => slotAddresses(voice).map((at) => data[at]);
    const kick = bytes('bass1'), hat = bytes('hiHat');
    expect([kick[0], kick[1], kick[2047], kick[2048], kick[4095]]).toEqual([128, 1, 1, 128, 128]);
    expect([hat[0], hat[1], hat[7000], hat[8191]]).toEqual([128, 1, 1, 128]);
    expect(hat[7691]).toBeGreaterThan(50);
    expect(offsets['snare.bin']).toBe(4096);
  });
});

describe('a bank in the synth', () => {
  it('a song that loads with such a bank opens no dialog: the missing files are noted for the instrument', async () => {
    const { synth } = machine();
    useRomDialogStore.setState({ openInstrumentId: null });
    synth.setParam('sound_bank', indexOf(DMX));
    await vi.waitFor(() => expect(useRomDialogStore.getState().missingRoms[7]).toBe(DMX.rom));
    expect(useRomDialogStore.getState().pendingRomRequest).toBeNull();
  });

  it('without the files the 707 plays and the dialog opens for the instrument on that bank, whose editor is on screen', async () => {
    const { synth, roms } = machine();
    // The bank is chosen in the editor of instrument 7
    useRomDialogStore.setState({ openInstrumentId: 7 });
    synth.setParam('sound_bank', indexOf(DMX));
    await vi.waitFor(() => expect(useRomDialogStore.getState().pendingRomRequest).toMatchObject({ instrumentId: 7, synthType: DMX.rom }));
    expect(useRomDialogStore.getState().pendingRomRequest!.requiredZip).toContain('21KICK.BIN');
    expect(roms.at(-1)).toEqual(own);
  });

  it('an upload is heard at once in every TR-707 on the bank; kept sounds stay those of the 707', async () => {
    const a = machine(), b = machine(), other = machine();
    for (const m of [a, b]) m.synth.setParam('sound_bank', indexOf(LM1));
    await vi.waitFor(() => expect([a, b].map((m) => m.roms.length)).toEqual([2, 2]));
    const image = (await resolveUploadedRom(LM1.rom, 'lm1.zip', await zipOf(LM1.files)))!;
    const ctx = { instruments: new Map([[1, a.synth], [2, b.synth], [3, other.synth]]), instrumentIdFromKey: (key: number) => key };
    loadSynthROM(ctx as unknown as Parameters<typeof loadSynthROM>[0], 1, LM1.rom, 0, image);
    await vi.waitFor(() => expect([a, b].map((m) => m.roms.length)).toEqual([3, 3]));
    expect(other.roms.length).toBe(1);
    const data = buildUserBank(LM1, image);
    for (const m of [a, b]) {
      for (const voice of Object.keys(TR707_VOICE_SLOTS) as TR707Voice[]) {
        const from = voice in LM1.voices ? data : own;
        expect(slotAddresses(voice).every((at) => m.roms[2][at] === from[at]), voice).toBe(true);
      }
    }
  });

  it('files stored in an earlier session play without a dialog', async () => {
    const image = (await resolveUploadedRom(LINN.rom, 'linn.zip', await zipOf(LINN.files)))!;
    await cacheRomImage(LINN.rom, image);
    const { synth, roms } = machine();
    synth.setParam('sound_bank', indexOf(LINN));
    await vi.waitFor(() => expect(roms.length).toBe(2));
    expect(roms[1]).toEqual(buildUserBank(LINN, image)); // the LinnDrum has a sound for every key
    expect(useRomDialogStore.getState().pendingRomRequest).toBeNull();
  });
});
