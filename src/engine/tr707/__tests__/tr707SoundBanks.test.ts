/**
 * TR-707 sound banks (owner 2026-12-26: "can we add this to our tr-707?", the HKA Design expansion; "our own banks"):
 * other sample data in the same chip. The wasm and the ROM are the ones the app loads; the synth class posts to a chip in memory.
 */
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { TR707_CHIP_AVAILABLE, createTR707Chip, readTR707ROM } from '@/test/audio/tr707Chip';
import { MAMEBaseSynth } from '@engine/mame/MAMEBaseSynth';
import { CHIP_SYNTH_DEFS } from '@constants/chipParameters';
import { getNKSParametersForSynth } from '@/midi/performance/synthParameterMaps';
import { engineSettingOfLane } from '@/midi/performance/parameterRouter';
import type { InstrumentConfig } from '@typedefs/instrument';
import { TR707DrumMap, TR707Synth } from '../TR707Synth';
import { getInstrumentLayout } from '@constants/synthLayouts';
import { TR707_SOUND_BANKS, TR707_VOICE_SLOTS, overlayBank, slotAddresses, type TR707FileBank, type TR707Voice } from '../soundBanks';

const { rom } = vi.hoisted(() => ({ rom: { data: new Uint8Array(0x20000) } }));
vi.mock('@engine/mame/MAMEROMLoader', async (original) => ({ ...await original<object>(), loadTR707ROMs: async () => rom.data }));

const VOICES = Object.keys(TR707_VOICE_SLOTS) as TR707Voice[];
const BANKS = TR707_SOUND_BANKS.filter((b): b is TR707FileBank => 'file' in b);
const fileOf = (bank: TR707FileBank) => new Uint8Array(readFileSync(`public${bank.file}`));

interface ROMMessage { type: string; offset: number; data: ArrayBuffer; size: number }
/** The synth as a song starts it: saved parameters wait for the chip, then the ROM comes in. */
async function start(saved: Record<string, number>) {
  const sent: ROMMessage[] = [];
  const base = vi.spyOn(MAMEBaseSynth.prototype as unknown as { initialize(): Promise<void> }, 'initialize').mockImplementation(async function (this: unknown) {
    const self = this as { workletNode: unknown; _isReady: boolean; _pendingCalls: Array<{ args: [string, number] }>; setParam(k: string, v: number): void };
    self.workletNode = { port: { postMessage: (m: ROMMessage) => { sent.push(m); } } };
    self._isReady = true;
    self._pendingCalls.forEach((c) => self.setParam(...c.args));
  });
  const synth = Object.assign(Object.create(TR707Synth.prototype) as object, { _pendingCalls: [], _isReady: false, _disposed: false, _updateRomStatus: () => {} }) as unknown as TR707Synth;
  for (const [key, value] of Object.entries(saved)) synth.setParam(key, value);
  await (synth as unknown as { initialize(): Promise<void> }).initialize();
  base.mockRestore();
  return { synth, sent, roms: () => sent.filter((m) => m.type === 'loadROM') };
}

beforeEach(() => {
  rom.data = Uint8Array.from({ length: 0x20000 }, (_, i) => i * 31);
  vi.stubGlobal('fetch', async (url: string) => new Response(readFileSync(`public${url}`)));
});

describe('bank files', () => {
  it('every address of the ROM belongs to one sound', () => {
    expect(new Set(VOICES.flatMap(slotAddresses)).size).toBe(0x20000);
    const notes = Object.values(TR707DrumMap) as number[];
    for (const v of VOICES) expect(notes).toContain(TR707_VOICE_SLOTS[v].note);
  });

  // The mix (4) takes some sounds out of the file of the 727
  it.each(BANKS.filter((b) => b !== TR707_SOUND_BANKS[4]))('$label: each recorded sound starts and ends in silence, what is not recorded is empty', (bank) => {
    const data = fileOf(bank);
    expect(data.length).toBe(bank.label === 'TR-727' ? 0x20000 : 0x10000);
    for (const voice of VOICES.filter((v) => slotAddresses(v)[0] < data.length)) {
      const bytes = slotAddresses(voice).map((at) => data[at]);
      const swing = Math.max(...bytes.map((b) => Math.abs(b - 128)));
      expect([bytes[0], bytes[bytes.length - 1]], voice).toEqual([128, 128]);
      if (bank.voices[voice]) expect(swing, voice).toBeGreaterThan(40);
      else expect(swing, voice).toBe(0);
    }
  });

  it('a sound the kit does not have stays the 707 sound', () => {
    const own = rom.data;
    const expected = [
      ['tambourine', 'crash', 'ride'], ['cowbell', 'tambourine', 'crash', 'ride'], [],
      ['bass1', 'bass2', 'snare1', 'snare2', 'hiHat', 'crash', 'ride'],
    ];
    for (const [i, bank] of BANKS.entries()) {
      const image = overlayBank(own, bank, fileOf(bank));
      const kept = VOICES.filter((v) => slotAddresses(v).every((at) => image[at] === own[at]));
      expect(kept, bank.label).toEqual(expected[i]);
    }
  });

  it('the 727 comes with the credit and the terms of its maker', () => {
    for (const bank of BANKS.filter((b) => b.file.includes('727'))) expect(bank.credit).toContain('The 727 Sample Set was recorded and produced by Kent Williams');
    for (const name of ['README.txt', 'License.txt']) expect(readFileSync(`public/tr707/727/${name}`, 'latin1')).toContain('Kent Williams');
  });
});

describe('Sound Bank parameter', () => {
  it('an old song and a song on bank 707 send the chip the same ROM once, as before', async () => {
    const songs: Record<string, number>[] = [{}, { sound_bank: 0 }];
    for (const saved of songs) {
      const roms = (await start(saved)).roms();
      expect(roms.map((m) => [m.offset, m.size])).toEqual([[0, 0x20000]]);
      expect(new Uint8Array(roms[0].data)).toEqual(rom.data);
    }
  });

  it.each([1, 2, 3, 4])('a song saved on bank %i has it when the synth is ready', async (index) => {
    const bank = TR707_SOUND_BANKS[index] as TR707FileBank;
    const roms = (await start({ sound_bank: index })).roms();
    expect(roms.map((m) => [m.offset, m.size])).toEqual([[0, 0x20000], [0, 0x20000]]);
    expect(new Uint8Array(roms[1].data)).toEqual(overlayBank(rom.data, bank, fileOf(bank)));
  });

  it('changes live, the last choice wins, and 707 comes back exactly', async () => {
    const { synth, roms } = await start({});
    synth.setParam('sound_bank', 1);
    synth.setParam('sound_bank', 2);
    await vi.waitFor(() => expect(roms().length).toBe(2));
    const bank = TR707_SOUND_BANKS[2] as TR707FileBank;
    expect(new Uint8Array(roms()[1].data)).toEqual(overlayBank(rom.data, bank, fileOf(bank)));
    synth.setParam('sound_bank', 0);
    await vi.waitFor(() => expect(roms().length).toBe(3));
    expect(new Uint8Array(roms()[2].data)).toEqual(rom.data);
  });

  it('is on the generic panel and the MIDI page with the names of the banks', () => {
    const names = TR707_SOUND_BANKS.map((b) => b.label);
    const control = CHIP_SYNTH_DEFS.MAMETR707.parameters.find((p) => p.key === 'sound_bank')!;
    expect(control.options).toEqual(names.map((label, value) => ({ value, label })));
    const select = getInstrumentLayout({ synthType: 'MAMETR707' })!.tabs!.flatMap((t) => t.sections.flatMap((s) => s.controls)).find((c) => c.key === 'sound_bank')!;
    expect(select).toMatchObject({ type: 'select', options: control.options });
    const page = getNKSParametersForSynth('MAMETR707').find((p) => p.id === 'mametr707.sound_bank')!;
    expect(page).toMatchObject({ min: 0, max: names.length - 1, valueStrings: names });
    const instrument = { id: 1, synthType: 'MAMETR707', parameters: {} } as unknown as InstrumentConfig;
    expect(names.map((_, i) => i / (names.length - 1)).map((turn) => engineSettingOfLane('mametr707.sound_bank', instrument, turn)))
      .toEqual(names.map((_, value) => ({ key: 'sound_bank', value })));
  });
});

describe.skipIf(!TR707_CHIP_AVAILABLE)('in the chip', () => {
  let real: Uint8Array;
  beforeAll(async () => { real = await readTR707ROM(); });
  const play = async (note: number, ...roms: Uint8Array[]): Promise<Float32Array> => {
    const chip = await createTR707Chip(48000);
    for (const data of roms) chip.loadROM(0, data);
    const [l, r] = chip.render(note, 100, 0.4);
    return l.map((v, i) => (v + r[i]) / 2);
  };
  const db = (x: Float32Array) => 20 * Math.log10(x.reduce((p, v) => Math.max(p, Math.abs(v)), 0));

  it('every sound plays in every bank at the level of the 707; a recorded one differs, a kept one and the cymbals do not', async () => {
    for (const bank of BANKS) {
      const image = overlayBank(real, bank, fileOf(bank));
      for (const [voice, note] of [...VOICES.map((v) => [v, TR707_VOICE_SLOTS[v].note] as const), ['closed hat', 42] as const]) {
        const own = await play(note, real), now = await play(note, real, image);
        const recorded = (voice === 'closed hat' ? 'hiHat' : voice) in bank.voices;
        expect(Buffer.from(now.buffer).equals(Buffer.from(own.buffer)), `${bank.label} ${voice}`).toBe(!recorded);
        expect(db(now), `${bank.label} ${voice}`).toBeGreaterThan(-40);
        // The tool matches the loudest 100 ms, so a whistle or a scrape may differ more in its peak
        expect(Math.abs(db(now) - db(own)), `${bank.label} ${voice}`).toBeLessThan(bank.credit ? 12 : 6);
      }
    }
  }, 120_000);

  it('707 after another bank sounds exactly like 707', async () => {
    const image = overlayBank(real, BANKS[0], fileOf(BANKS[0]));
    expect(await play(36, real, image, real)).toEqual(await play(36, real));
  }, 60_000);
});
