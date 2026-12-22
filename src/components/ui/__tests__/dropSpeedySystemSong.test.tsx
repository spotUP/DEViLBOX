/**
 * Regression: a dropped Speedy System song (.ss) was taken for a Sonix sample, because the drop route went by
 * extension alone, and ended in "Skipped 1 unsupported file". The content decides.
 */
import { readFileSync } from 'fs';
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from 'vitest';
import { render, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { GlobalDragDropHandler } from '../GlobalDragDropHandler';
import { FILE_DIALOG_EXTENSIONS, isCompanionOnly } from '@/lib/file/fileDialogExtensions';
import { parseSpeedySystemFile } from '@/lib/import/formats/SpeedySystemParser';
import { exportSpeedySystem } from '@/lib/export/SpeedySystemExporter';
import { buildSonixInstrumentConfigs } from '@/lib/import/formats/SonixInstrumentImport';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';

const bytes = (path: string): ArrayBuffer => new Uint8Array(readFileSync(`public/data/songs/${path}`)).buffer;
const SONG = bytes('speedy-system/pauker_rap_2.ss');
const SONIX = bytes('iff-smus/JJ/Instruments/SnareDrum.ss');

const song = vi.fn(async (_file: File) => {});
const folder = vi.fn(async (_main: File, _companions: File[]) => {});
const bank = vi.fn(async (_files: File[]) => {});

const file = (name: string, data: ArrayBuffer | string = ''): File => new File([data], name);

function drop(...files: File[]): void {
  const items = files.map((f) => ({ kind: 'file', webkitGetAsEntry: () => ({ isFile: true, isDirectory: false, file: (cb: (f: File) => void) => cb(f) }) }));
  fireEvent.drop(document.body, { dataTransfer: { items, files } });
}

describe('dropping a .ss file', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    render(<GlobalDragDropHandler onFileLoaded={song} onFolderLoaded={folder} onStandaloneInstruments={bank}><div /></GlobalDragDropHandler>);
  });
  afterEach(cleanup);
  afterAll(() => setGridBaseline(null));

  it('opens a Speedy System song', async () => {
    const f = file('pauker_rap_2.ss', SONG);
    drop(f);
    await waitFor(() => expect(song).toHaveBeenCalledWith(f));
    expect(bank).not.toHaveBeenCalled();
  });

  it('opens an edited Speedy System song that the app exported', async () => {
    const parsed = await parseSpeedySystemFile(SONG.slice(0), 'pauker_rap_2.ss');
    setGridBaseline(baselineOf(parsed.patterns));
    const cell = parsed.patterns.flatMap((p) => p.channels.flatMap((c) => c.rows)).find((c) => c.note > 0 && c.note < 90)!;
    cell.note += 1;
    const out = await exportSpeedySystem(parsed);
    const data = new Uint8Array(out.data);
    expect(data, 'sentinel: the edit is in the file').not.toEqual(new Uint8Array(SONG));
    const f = file('pauker_rap_2.ss', data.buffer);
    drop(f);
    await waitFor(() => expect(song).toHaveBeenCalledWith(f));
    expect(bank).not.toHaveBeenCalled();
  });

  it('adds a real Sonix sample to the bank', async () => {
    expect(buildSonixInstrumentConfigs([{ name: 'SnareDrum.ss', buffer: SONIX }]).configs, 'sentinel: real Sonix sample').toHaveLength(1);
    const f = file('SnareDrum.ss', SONIX);
    drop(f);
    await waitFor(() => expect(bank).toHaveBeenCalledWith([f]));
    expect(song).not.toHaveBeenCalled();
  });

  it('opens the song when a Sonix sample is dropped with it, and keeps unreadable .ss files out of the song route', async () => {
    const main = file('pauker_rap_2.ss', SONG);
    const sample = file('SnareDrum.ss', SONIX);
    drop(sample, main);
    await waitFor(() => expect(folder).toHaveBeenCalledWith(main, [sample]));
    const junk = file('junk.ss', 'not a song');
    drop(junk);
    await waitFor(() => expect(bank).toHaveBeenCalledWith([junk]));
    expect(song).not.toHaveBeenCalled();
  });
});

describe('the drop route and the file dialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    render(<GlobalDragDropHandler onFileLoaded={song} onFolderLoaded={folder} onStandaloneInstruments={bank}><div /></GlobalDragDropHandler>);
  });
  afterEach(cleanup);

  it('accept the same extensions', async () => {
    // .instr and .tech are instruments of a song, never a song on their own.
    const names = FILE_DIALOG_EXTENSIONS.map((ext) => `x${ext}`).filter((n) => n.endsWith('.ss') || !isCompanionOnly(n));
    expect(names.length).toBeGreaterThan(100);
    for (const name of names) drop(file(name, name.endsWith('.ss') ? SONG : ''));
    await waitFor(() => expect(song.mock.calls.map(([f]) => f.name).sort()).toEqual([...names].sort()));
  });

  it('prefers a song over the .json dropped with it', async () => {
    const json = file('info.json', '{}');
    const mod = file('tune.mod');
    drop(json, mod);
    await waitFor(() => expect(folder).toHaveBeenCalledWith(mod, [json]));
  });
});
