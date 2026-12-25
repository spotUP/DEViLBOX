/**
 * An old ZynAddSubFX instrument stored outside a song plays at another level: before schema 32 its volumes were decibels
 * from 0 to 1. Instrument files, sound effect files, pattern bundles and drum pads convert them once, on read.
 */
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CURRENT_SCHEMA } from '@/lib/persistence/migrations';
import { exportConfig, importConfig, loadAllPrograms, openDB, saveAllPrograms } from '@/lib/drumpad/drumpadDB';
import { bundleToJson, parseBundle, type LibraryPattern } from '@/lib/patternLibrary/patternLibrary';
import { readStoredPatterns, storePatterns } from '@/lib/patternLibrary/patternLibraryDB';
import { useDrumPadStore } from '@/stores/useDrumPadStore';
import { createEmptyPattern } from '@/stores/useTrackerStore';
import { createEmptyProgram, type DrumProgram } from '@typedefs/drumpad';
import type { InstrumentConfig } from '@typedefs/instrument';
import { exportSFX, importInstrument, importSFX, instrumentToDbiJson } from '../exporters';

const saved = vi.hoisted(() => ({ blob: null as Blob | null }));
vi.mock('file-saver', () => ({ saveAs: (blob: Blob) => { saved.blob = blob; } }));
vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});

const OLD = { addVolume: 0.5, subVolume: 0.8, addVoice1Volume: 0, addVoice2Volume: 0.5, addVoice3Volume: 0 };
/** The same levels on the knobs of today: 0.8 + (127 v - 101.6) * 0.625 dB for a part, 1 + 60 (v - 1) dB for a voice. */
const NEW = { addVolume: (101.6 - 0.3 / 0.625) / 127, subVolume: 0.8, addVoice1Volume: 59 / 60, addVoice2Volume: 1 - 0.5 / 60, addVoice3Volume: 0 };

const zyn = (volumes: object): InstrumentConfig =>
  structuredClone({ id: 1, name: 'Zyn', type: 'synth', synthType: 'ZynAddSubFX', effects: [], volume: -8, pan: 0, zynaddsubfx: volumes }) as never;
const expectNew = (instrument: InstrumentConfig | undefined) => {
  const volumes = (instrument as unknown as { zynaddsubfx: Record<string, number> }).zynaddsubfx;
  for (const [key, value] of Object.entries(NEW)) expect(volumes[key], key).toBeCloseTo(value, 9);
};
const file = (text: string, name = 'zyn.dbi') => new File([text], name);
const readDbi = async (text: string) => (await importInstrument(file(text)))!.instrument;

describe('ZynAddSubFX volumes in .dbi files', () => {
  const dbi = (volumes: object, extra: object = {}) => JSON.stringify({ format: 'devilbox-instrument', version: '1.0.0', ...extra, instrument: zyn(volumes) });

  it.each([['no schema version', {}], ['schema 31', { schemaVersion: 31 }]])('converts a file with %s', async (_label, extra) => {
    expectNew(await readDbi(dbi(OLD, extra)));
  });

  it.each([['today', CURRENT_SCHEMA], ['a newer app', CURRENT_SCHEMA + 1]])('leaves a file from %s alone', async (_label, schemaVersion) => {
    expect(await readDbi(dbi(NEW, { schemaVersion }))).toEqual(zyn(NEW));
  });

  it('open, save, open again keeps the values, and the file says which schema it holds', async () => {
    const first = await readDbi(dbi(OLD));
    const text = instrumentToDbiJson(first);
    expect(JSON.parse(text).schemaVersion).toBe(CURRENT_SCHEMA);
    expect(await readDbi(text)).toEqual(first);
    expectNew(first);
  });
});

describe('ZynAddSubFX volumes in the other instrument stores', () => {
  beforeEach(() => { saved.blob = null; });

  it('sound effect file: an old one is converted, a new one is not', async () => {
    const pattern = createEmptyPattern();
    const old = await importSFX(file(JSON.stringify({ format: 'devilbox-sfx', version: '1.0.0', name: 'a', instrument: zyn(OLD), pattern, bpm: 125 })));
    expectNew(old!.instrument);
    exportSFX('a', old!.instrument, pattern, 125);
    expect((await importSFX(file(await saved.blob!.text())))!.instrument).toEqual(old!.instrument);
  });

  const cell = { note: 49, instrument: 1, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
  const entry = (volumes: object): LibraryPattern => ({ schema: 1, id: 'p', name: 'Riff', createdAt: 1, from: 'song', rows: 1, channels: [{ name: '1', rows: [cell] }], instruments: [zyn(volumes)] }) as LibraryPattern;

  it('pattern bundle: an old one is converted, a new one is not', () => {
    const [old] = parseBundle(JSON.stringify({ format: 'devilbox-pattern-bundle', schema: 1, patterns: [entry(OLD)] }));
    expectNew(old.instruments[0]);
    expect(parseBundle(bundleToJson([old]))[0].instruments).toEqual(old.instruments);
    expect(parseBundle(bundleToJson([entry(NEW)]))[0].instruments).toEqual([zyn(NEW)]);
  });

  it('pattern library: an old entry is converted, a new one is not', async () => {
    await storePatterns([]); // creates the database
    await new Promise<void>((resolve, reject) => {
      const open = indexedDB.open('devilbox-pattern-library');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction(Array.from(db.objectStoreNames), 'readwrite');
        tx.objectStore(db.objectStoreNames[0]).put(entry(OLD));
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => reject(tx.error);
      };
    });
    const [old] = await readStoredPatterns();
    expectNew(old.instruments[0]);
    await storePatterns([old]);
    expect((await readStoredPatterns())[0].instruments).toEqual(old.instruments);
  });

  const program = (volumes: object): DrumProgram => {
    const p = createEmptyProgram('A-01', 'Kit');
    p.pads[0].synthConfig = zyn(volumes);
    return p;
  };
  const noAudio = {} as BaseAudioContext;
  const pad = (programs: Map<string, DrumProgram> | null) => programs!.get('A-01')!.pads[0].synthConfig;

  it('drum pad file: an old one is converted, a new one is not', async () => {
    const blob = new Blob([JSON.stringify({ version: 1, samples: [], programs: [program(OLD)] })]);
    const old = await importConfig(blob, noAudio);
    expectNew(pad(old));
    expect(pad(await importConfig(await exportConfig(old), noAudio))).toEqual(pad(old));
  });

  it('drum pad database: an old kit is converted, a new one is not', async () => {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('programs', 'readwrite');
      tx.objectStore('programs').put(program(OLD));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    const old = await loadAllPrograms(noAudio);
    expectNew(pad(old));
    await saveAllPrograms(old!);
    expect(pad(await loadAllPrograms(noAudio))).toEqual(pad(old));
  });

  it('drum pads in the browser storage: an old kit is converted, a new one is not', () => {
    const store = () => useDrumPadStore.getState();
    store().saveToStorage(); // writes today's drum pad version
    const state = JSON.parse(localStorage.getItem('devilbox_drumpad')!);
    localStorage.setItem('devilbox_drumpad', JSON.stringify({ ...state, programs: { 'A-01': program(OLD) } }));
    store().loadFromStorage();
    const old = pad(store().programs);
    expectNew(old);
    store().saveToStorage();
    store().loadFromStorage();
    expect(pad(store().programs)).toEqual(old);
  });
});
