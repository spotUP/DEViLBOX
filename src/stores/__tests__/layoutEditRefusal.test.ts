/**
 * A byte-exact grid edit with no backing byte (cm.viking_child voice 0 row 2: no `82` instrument command) is refused in the
 * shared store path: the reason is shown once (notify.warning) and the cell keeps its old value.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseCustomMadeFile } from '@lib/import/formats/CustomMadeParser';
import { useTrackerStore, layoutEditRefusal } from '../useTrackerStore';
import { useFormatStore } from '../useFormatStore';
import { notify } from '../useNotificationStore';

const FILE = join(__dirname, '../../../public/data/songs/custommade/cm.viking_child');

describe('byte-exact edit refusal reaches the owner', () => {
  it('shows the reason and keeps the old cell', async () => {
    const raw = readFileSync(FILE);
    const song = await parseCustomMadeFile(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer, 'cm.viking_child');
    useFormatStore.setState({ uadePatternLayout: song.uadePatternLayout! });
    useTrackerStore.setState({ patterns: song.patterns, currentPatternIndex: 0 });
    const before = { ...useTrackerStore.getState().patterns[0].channels[0].rows[2] };
    expect(layoutEditRefusal(0, 0, 2, { ...before, instrument: 0x0a })).toMatch(/stream length/);
    const warn = vi.spyOn(notify, 'warning');
    useTrackerStore.getState().setCell(0, 2, { instrument: 0x0a }, 0);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toMatch(/^An instrument command cannot be added .*the edit was not written\.$/);
    expect(useTrackerStore.getState().patterns[0].channels[0].rows[2]).toEqual(before);
    // An edit with a backing byte (row 0 carries `82 05`) is written.
    useTrackerStore.getState().setCell(0, 0, { instrument: 0x0a }, 0);
    expect(useTrackerStore.getState().patterns[0].channels[0].rows[0].instrument).toBe(0x0a);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('refuses a row shift, reverse or channel swap as a whole, and puts back what a cut cannot take away', async () => {
    const raw = readFileSync(FILE);
    const song = await parseCustomMadeFile(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer, 'cm.viking_child');
    const warn = vi.spyOn(notify, 'warning');
    const store = () => useTrackerStore.getState();
    const actions: Array<[string, boolean, () => void]> = [
      ['insertRow', true, () => store().insertRow(0, 1)],
      ['deleteRow', true, () => store().deleteRow(0, 1)],
      ['reverseBlock', true, () => store().reverseBlock(0, 0, 15)],
      ['doubleBlock', true, () => store().doubleBlock(0, 0, 15)],
      ['halveBlock', true, () => store().halveBlock(0, 0, 15)],
      ['swapChannels', true, () => store().swapChannels(0, 1)],
      ['clearChannel', false, () => store().clearChannel(0)],
      ['clearPattern', false, () => store().clearPattern()],
      ['cutTrack', false, () => store().cutTrack(0)],
      ['killToEnd', false, () => store().killToEnd(0, 0)],
    ];
    for (const [name, whole, run] of actions) {
      useFormatStore.setState({ uadePatternLayout: song.uadePatternLayout! });
      useTrackerStore.setState({ patterns: structuredClone(song.patterns), currentPatternIndex: 0 });
      const before = store().patterns[0];
      warn.mockClear();
      run();
      const after = store().patterns[0];
      expect(warn, name).toHaveBeenCalledTimes(1);
      if (whole) expect(after, name).toEqual(before);
      after.channels.forEach((c, ch) => c.rows.forEach((cell, row) => {
        const old = before.channels[ch].rows[row];
        if (JSON.stringify(cell) !== JSON.stringify(old)) expect(layoutEditRefusal(0, ch, row, cell, old), `${name} voice ${ch} row ${row}`).toBeNull();
      }));
    }
  });

  it('writes a STRC edit the file can hold and refuses one it cannot, with a notice', () => {
    const file = readFileSync(join(process.cwd(), 'public/data/songs/ay-strc/mega mix 1.strc'));
    const ayFileData = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
    useFormatStore.setState({ uadePatternLayout: null, ayFileData });
    const warn = vi.spyOn(notify, 'warning').mockClear();
    const cell = () => useTrackerStore.getState().patterns[0].channels[0].rows[0];
    const edit = (change: object) => useTrackerStore.getState().setCell(0, 0, { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0, ornament: undefined, ...change }, 0);
    edit({ note: 30, instrument: 2 });
    expect(warn).not.toHaveBeenCalled();
    expect(cell()).toMatchObject({ note: 30, instrument: 2 });
    edit({ note: 5, instrument: 2 });
    expect(warn).toHaveBeenCalledWith('The lowest STRC note is A#0: the edit was not written.');
    expect(cell()).toMatchObject({ note: 30, instrument: 2 });
    useFormatStore.setState({ ayFileData: null });
  });
});

describe('a song whose player never gets the grid refuses its edits', () => {
  const songs = join(__dirname, '../../../public/data/songs');
  const file = (rel: string): ArrayBuffer => new Uint8Array(readFileSync(join(songs, rel))).buffer;
  const none = { editorMode: 'classic' as const, uadePatternLayout: null, asapFileData: null, s98FileData: null, v2mFileData: null, adplugFileData: null };
  /** Types a note over a C-3 and cuts the pattern: the notices, and the note then held. */
  const edit = (state: object): { warnings: number; notes: number[] } => {
    useFormatStore.setState({ ...none, ...state });
    const cell = { note: 25, instrument: 1, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
    useTrackerStore.setState({ currentPatternIndex: 0, patterns: [{ id: 'p', name: 'p', length: 1, channels: [{ id: 'c', name: 'c', rows: [cell], muted: false, solo: false, collapsed: false, volume: 100, pan: 0, instrumentId: null, color: null }] }] });
    const warn = vi.spyOn(notify, 'warning');
    warn.mockClear();
    const note = (): number => useTrackerStore.getState().patterns[0].channels[0].rows[0].note;
    useTrackerStore.getState().setCell(0, 0, { note: 27 }, 0);
    const typed = note();
    useTrackerStore.getState().clearPattern();
    const out = { warnings: warn.mock.calls.length, notes: [typed, note()] };
    useFormatStore.setState(none);
    return out;
  };
  const refused = { warnings: 2, notes: [25, 25] }, taken = { warnings: 0, notes: [27, 0] };

  it.each([
    ['SAP', () => ({ editorMode: 'sc68', asapFileData: file('sap/warhawk.sap') })],
    ['S98', () => ({ editorMode: 'sc68', s98FileData: file('s98/ys2x105.s98') })],
    ['AdLib Tracker 2 version 9', () => ({ adplugFileData: file('ad-lib/AdLib Tracker 2/Benjamin Gerardin/song100.a2m') })],
    ['AdLib Tracker 2 version 11', () => ({ adplugFileData: file('ad-lib/AdLib Tracker 2/NAB622/rainbow factory.a2m') })],
  ])('%s', (_name, state) => expect(edit(state())).toEqual(refused));

  it('V2M, AdLib Tracker 2 version 5 and a song without a file take them', () => {
    expect(edit({ v2mFileData: file('v2/gamma projection.v2m') })).toEqual(taken);
    expect(edit({ adplugFileData: file('ad-lib/AdLib Tracker 2/DJ Speedstar/come to dance.a2m') })).toEqual(taken);
    expect(edit({})).toEqual(taken);
  });
});

describe('AdLib Tracker 2 edits the file version cannot store', () => {
  const songs = join(__dirname, '../../../public/data/songs/ad-lib/AdLib Tracker 2');
  const packed = { old: 'Nula/kulje.a2m', new: 'DJ Speedstar/come to dance.a2m' }; // versions 1 and 5
  /** The song file with its version byte set: 4 and 8 are the unpacked forms of 1 and 5, and the gate reads the header only. */
  const file = (version: number): ArrayBuffer => {
    const b = new Uint8Array(readFileSync(join(songs, version < 5 ? packed.old : packed.new)));
    b[14] = version;
    return b.buffer;
  };
  const blank = { note: 25, instrument: 1, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
  /** The notice for `change` typed over `held`, or null when the cell took it. */
  const type = (version: number, change: object, held: object = {}): string | null => {
    const was = { ...blank, ...held };
    useFormatStore.setState({ editorMode: 'classic', uadePatternLayout: null, asapFileData: null, s98FileData: null, v2mFileData: null, adplugFileData: file(version) });
    useTrackerStore.setState({ currentPatternIndex: 0, patterns: [{ id: 'p', name: 'p', length: 1, channels: [{ id: 'c', name: 'c', rows: [was], muted: false, solo: false, collapsed: false, volume: 100, pan: 0, instrumentId: null, color: null }] }] });
    const warn = vi.spyOn(notify, 'warning');
    warn.mockClear();
    useTrackerStore.getState().setCell(0, 0, change, 0);
    const cell = useTrackerStore.getState().patterns[0].channels[0].rows[0];
    const notice = warn.mock.calls.length ? String(warn.mock.calls[0][0]) : null;
    expect(cell).toMatchObject(notice ? was : { ...was, ...change });
    useFormatStore.setState({ adplugFileData: null });
    return notice;
  };

  describe.each([1, 4])('version %i', (v) => {
    it.each([
      ['global volume', { effTyp: 16, eff: 0x20 }, /cannot store this effect:/],
      ['volume slide 55', { effTyp: 10, eff: 0x55 }, /this effect with this value/],
      ['pattern delay', { effTyp: 14, eff: 0xe1 }, /this effect with this value/],
      ['a tempo', { effTyp: 15, eff: 0x7d }, /this effect with this value/],
      ['a second effect', { effTyp2: 1, eff2: 2 }, /no second effect column/],
      ['instrument 251', { instrument: 251 }, /instruments up to 250/],
    ])('refuses %s', (_n, change, reason) => expect(type(v, change)).toMatch(reason));
    it.each([
      ['a volume', { volume: 0x30 }], ['set volume', { effTyp: 12, eff: 0x20 }], ['position jump', { effTyp: 11, eff: 1 }],
      ['volume slide 50', { effTyp: 10, eff: 0x50 }], ['volume slide 05', { effTyp: 10, eff: 0x05 }], ['effect 1', { effTyp: 1, eff: 0x23 }],
      ['a note off', { note: 97 }], ['instrument 250', { instrument: 250 }],
    ])('takes %s', (_n, change) => expect(type(v, change)).toBeNull());
  });

  describe.each([5, 8])('version %i', (v) => {
    it.each([
      ['a volume beside an effect', { volume: 0x30 }, { effTyp: 1, eff: 2 }, /cannot have both/],
      ['an effect beside a volume', { effTyp: 1, eff: 2 }, { volume: 0x30 }, /cannot have both/],
      ['volume column value 60', { volume: 0x60 }, {}, /volume column value/],
      ['a tempo', { effTyp: 15, eff: 0x7d }, {}, /this effect with this value/],
      ['extended effect 00', { effTyp: 14, eff: 0 }, {}, /this effect with this value/],
      ['global volume', { effTyp: 16, eff: 0x20 }, {}, /cannot store this effect:/],
      ['a second effect', { effTyp2: 1, eff2: 2 }, {}, /no second effect column/],
      ['instrument 251', { instrument: 251 }, {}, /instruments up to 250/],
    ])('refuses %s', (_n, change, held, reason) => expect(type(v, change, held)).toMatch(reason));
    it.each([
      ['a volume', { volume: 0x30 }], ['set volume', { effTyp: 12, eff: 0x20 }], ['volume slide 05', { effTyp: 10, eff: 0x05 }],
      ['position jump', { effTyp: 11, eff: 1 }], ['volume slide 50', { effTyp: 10, eff: 0x50 }], ['a note off', { note: 97 }], ['instrument 250', { instrument: 250 }],
    ])('takes %s', (_n, change) => expect(type(v, change)).toBeNull());
  });

  it('a value the song already holds does not block another edit', () => {
    expect(type(1, { note: 27 }, { volume: 0x30, effTyp: 12, eff: 0x20, effTyp2: 1 })).toBeNull();
    expect(type(5, { instrument: 3 }, { volume: 0x30, effTyp: 1, eff: 2 })).toBeNull();
    expect(type(1, { volume: 0 }, { volume: 0x30 })).toBeNull();
  });
});
