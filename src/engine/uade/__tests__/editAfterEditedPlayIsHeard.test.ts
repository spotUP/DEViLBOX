/**
 * Owner report 2026-12-20, AProSys cliffs.aps on UADE: an instrument edit made while the song plays was heard on the keys
 * but not in the song. Play after an earlier edit loads the edited module, while the live write compared chip RAM with the
 * opened file, did not find it and refused every edit. Followed here from the instrument store through the real UADEEngine
 * class into the real worklet and its WASM, to the audio.
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect, vi } from 'vitest';

vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});
vi.mock('@stores/useInstrumentTypeStore', () => ({
  useInstrumentTypeStore: { getState: () => ({ resetClassified: () => {}, classifyInstruments: () => {} }) },
}));
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/modland/ModlandDetector', () => ({ checkModlandFile: vi.fn(async () => ({ found: true })) }));
vi.mock('@engine/TrackerReplayer', async (orig) => {
  const replayer: object = new Proxy({}, { get: (_t, k) => (k === 'getSong' ? () => (globalThis as { __liveSong?: () => unknown }).__liveSong?.() : () => undefined) });
  return { ...(await orig<object>()), getTrackerReplayer: () => replayer, peekTrackerReplayer: () => replayer };
});

// First: loaded through UADEEngine, the store would close an import cycle and bind the unmocked replayer.
import '@/stores/useTrackerStore';
import { UADEEngine, uadeTransform } from '../UADEEngine';
import { writeEditedModuleLive } from '../liveModuleWrite';
import { UADEChipEditor } from '../UADEChipEditor';
import { getCellFileOffset } from '../UADEPatternEncoder';
import { writeCellToChipRam } from '../writeCellToChipRam';
import { INSTRUMENT_FIELDS, envelopeLevelField, readField } from '@/lib/import/formats/aProSysInstrument';
import { startWorklet, type WorkletProc } from '@/engine/__tests__/workletHarness';
import { buildMedSynthModule } from '@/engine/__tests__/medSynthFixture';
import { importSong } from '@/engine/__tests__/helpers/liveSwapCheck';

const BLOCKS_PER_SECOND = 375;
/** The instrument the owner edited. */
const INSTRUMENT = 4;

/** The real engine class on the harness worklet: only the AudioWorkletNode between them is a stand-in. */
async function engineOnWorklet(): Promise<{ engine: UADEEngine; proc: WorkletProc }> {
  const { proc, send, posted } = await startWorklet('uade', 'UADE', uadeTransform);
  class Node {
    port = {
      onmessage: null as ((e: { data: unknown }) => void) | null,
      postMessage: (m: { type: string }) => { if (m.type !== 'init') queue = queue.then(() => send(m)); },
    };
    connect(): void {}
  }
  let queue = Promise.resolve();
  vi.stubGlobal('AudioWorkletNode', Node);
  const gain = { setValueAtTime: () => {} };
  const engine = Object.assign(Object.create(UADEEngine.prototype) as object, {
    _initPromise: Promise.resolve(), audioContext: { sampleRate: 48000 }, output: { gain }, loadedModule: null,
    _readMemoryPending: new Map(), _readMemoryNextId: 0, _writeMemoryPending: new Map(), _writeMemoryNextId: 0,
    _positionCallbacks: new Set(), _channelCallbacks: new Set(), _songEndCallbacks: new Set(), _liveTickCallbacks: new Set(), _liveTickSnapshots: [],
  }) as unknown as UADEEngine;
  (engine as unknown as { createNode(): void }).createNode();
  const node = (engine as unknown as { workletNode: Node }).workletNode;
  posted.push = (...m) => { m.forEach((data) => node.port.onmessage?.({ data })); return 0; };
  return { engine, proc };
}

function render(proc: WorkletProc, seconds: number): number[] {
  const out = [[new Float32Array(128), new Float32Array(128)]];
  const left: number[] = [];
  for (let i = 0; i < seconds * BLOCKS_PER_SECOND; i++) { proc.process([], out); left.push(...out[0]![0]!); }
  return left;
}

describe('an instrument edit while an already edited song plays', () => {
  it('reaches the playing song', async () => {
    await importSong('public/data/songs/aprosys/Petter A. Urkedal/cliffs.aps');
    const { useInstrumentStore } = await import('@/stores/useInstrumentStore');
    const { useTransportStore } = await import('@/stores/useTransportStore');
    const { liveTrackerSong } = await import('@/lib/song/liveSong');
    const { playingDescriptor } = await import('@/engine/replayer/liveCellEdits');
    const { engineLoadArgs } = await import('@/engine/replayer/NativeEngineRouting');
    const { exportNativeSong } = await import('@/lib/export/nativeExportRouter');

    const { engine, proc } = await engineOnWorklet();
    const control = await engineOnWorklet();
    vi.spyOn(UADEEngine, 'getInstance').mockReturnValue(engine);
    vi.spyOn(UADEEngine, 'hasInstance').mockReturnValue(true);
    const play = async (e: UADEEngine) => {
      const song = liveTrackerSong();
      const { data, args } = await engineLoadArgs(song, playingDescriptor(song)!, false);
      await e.loadTune(data, ...(args as []));
      e.play();
      await e.readMemory(0, 1); // the messages before it are taken
    };
    const exported = async () => new Uint8Array((await exportNativeSong(liveTrackerSong()))!.data as Uint8Array);
    const inChipRam = async () => {
      const b = await engine.readMemory(0x100, 4);
      return engine.readMemory(((b[0]! << 24) | (b[1]! << 16) | (b[2]! << 8) | b[3]!) >>> 0, (await exported()).length);
    };
    const edit = (offset: number, value: number) => {
      const inst = useInstrumentStore.getState().instruments.find((i) => i.id === INSTRUMENT)!;
      const record = inst.aProSys!.record.map((b, n) => (n === offset ? value : b));
      useInstrumentStore.getState().updateInstrument(INSTRUMENT, { aProSys: { ...inst.aProSys!, record } });
    };
    const warn = vi.spyOn(console, 'warn');

    expect(playingDescriptor(liveTrackerSong())?.key).toBe('UADEEditable');
    edit(0x15, 0x30); // base volume, song stopped
    expect(await exported(), 'Play loads other bytes than the opened file').not.toEqual(new Uint8Array(liveTrackerSong().uadeEditableFileData!));
    await play(engine);
    await play(control.engine);
    expect(await inChipRam(), 'Play loads the edited module').toEqual(await exported());
    expect(render(proc, 2)).toEqual(render(control.proc, 2));

    useTransportStore.setState({ isPlaying: true });
    // The owner's edit: the speed and a level of the first envelope.
    const { aProSys } = useInstrumentStore.getState().instruments.find((i) => i.id === INSTRUMENT)!;
    const first = INSTRUMENT_FIELDS.envelopes[0]!;
    const level = envelopeLevelField(readField(aProSys!.record, 0, first.start)).bit / 8;
    const envelopes = aProSys!.envelopes.map((b, n) => (n === level ? b ^ 0x40 : b));
    useInstrumentStore.getState().updateInstrument(INSTRUMENT, { aProSys: { ...aProSys!, envelopes } });
    edit(0x10, aProSys!.record[0x10]! + 3);
    await vi.waitFor(async () => expect(await inChipRam()).toEqual(await exported()), { timeout: 10_000, interval: 200 });
    expect(warn.mock.calls.filter((c) => String(c[0]).includes('[liveModuleEdits]'))).toEqual([]);
    const [edited, plain] = [render(proc, 20), render(control.proc, 20)];
    const changed = edited.filter((v, i) => v !== plain[i]).length;
    expect(changed, 'the edit is heard in the song').toBeGreaterThan(0);

    // Stop and play again without a load: the worklet reloads the module, the live edit has to be written again.
    engine.stop();
    engine.play();
    await writeEditedModuleLive(liveTrackerSong(), await exported(), engine);
    expect(await inChipRam()).toEqual(await exported());
    useTransportStore.setState({ isPlaying: false });
  }, 240_000);
});

/**
 * A Medley song on UADE: the instrument editor writes into the song's module bytes. It used to look for them in the nuade
 * field only, so on UADE it showed and changed the standalone module and the song never heard an edit.
 */
describe('a Medley instrument edit in a song that plays on UADE', () => {
  it('is written into the song, heard while it plays and again after a second edit', async () => {
    const { useSettingsStore } = await import('@/stores/useSettingsStore');
    useSettingsStore.getState().setFormatEngine('medley' as never, 'uade');
    await importSong('public/data/songs/medley/combat.mso');
    const { useTransportStore } = await import('@/stores/useTransportStore');
    const { useFormatStore } = await import('@/stores/useFormatStore');
    const { liveTrackerSong } = await import('@/lib/song/liveSong');
    const { playingDescriptor } = await import('@/engine/replayer/liveCellEdits');
    const { engineLoadArgs } = await import('@/engine/replayer/NativeEngineRouting');
    const { exportNativeSong } = await import('@/lib/export/nativeExportRouter');
    const { applyMedleyInstrumentWrites, medleyEditableModule } = await import('@/engine/medley/medleyInstrumentEdit');
    const { medleyInstrumentList } = await import('@/lib/import/formats/medleyGrid');
    const { medleyInstrumentWrite, readMedleyInstrument } = await import('@/lib/import/formats/medleyInstrument');

    expect(playingDescriptor(liveTrackerSong())?.key).toBe('UADEEditable');
    expect(useFormatStore.getState().nuadeFileData).toBeNull();
    const { engine, proc } = await engineOnWorklet();
    const control = await engineOnWorklet();
    vi.spyOn(UADEEngine, 'getInstance').mockReturnValue(engine);
    vi.spyOn(UADEEngine, 'hasInstance').mockReturnValue(true);
    const start = async (e: UADEEngine) => {
      const song = liveTrackerSong();
      const { data, args } = await engineLoadArgs(song, playingDescriptor(song)!, false);
      await e.loadTune(data, ...(args as []));
      e.play();
      await e.readMemory(0, 1);
    };
    await start(engine);
    await start(control.engine);
    expect(render(proc, 2)).toEqual(render(control.proc, 2));

    useTransportStore.setState({ isPlaying: true });
    const inChipRam = async (length: number) => {
      const b = await engine.readMemory(0x100, 4);
      return engine.readMemory(((b[0]! << 24) | (b[1]! << 16) | (b[2]! << 8) | b[3]!) >>> 0, length);
    };
    const loudness = (samples: number[]) => Math.sqrt(samples.reduce((n, v) => n + v * v, 0) / samples.length);
    let ratio = 0.9;
    for (const divide of [4, 1000]) {
      const module = medleyEditableModule()!;
      expect(module.buffer, "the editor's bytes are the song's").toBe(useFormatStore.getState().uadeEditableFileData);
      expect(applyMedleyInstrumentWrites(medleyInstrumentList(module).flatMap(({ number }) => {
        const ins = readMedleyInstrument(module, number)!;
        return (['maxLevel', 'sustainLevel'] as const).map((f) => medleyInstrumentWrite(ins.offset, f, Math.floor(ins[f] / divide)));
      }))).toBe(true);
      // All the writes, not the first: they go to the worklet one run at a time.
      await vi.waitFor(async () => expect(await inChipRam(module.length)).toEqual(module), { timeout: 10_000, interval: 100 });
      // A voice copies the instrument record at its Instrument command, so one set at the song's start plays on as it was:
      // each edit makes the song quieter than the last, not at once by the whole amount.
      // The song also ends and loops in here: the restart has to read the edited module, or the next edit finds the opened one.
      render(proc, 3); render(control.proc, 3); // the notes that sounded at the edit end
      const [edited, plain] = [loudness(render(proc, 6)), loudness(render(control.proc, 6))];
      console.log(`[medley-uade] levels / ${divide}: edited ${edited}, unedited ${plain}`);
      expect(plain).toBeGreaterThan(0.001);
      expect(edited / plain, `every level divided by ${divide}`).toBeLessThan(ratio);
      ratio = edited / plain;
    }
    expect(new Uint8Array((await exportNativeSong(liveTrackerSong()))!.data as Uint8Array), 'export carries the edit').toEqual(medleyEditableModule());
    // Stop and Play: every voice reads the edited record, and with no level left the song is silent.
    engine.stop();
    await start(engine);
    expect(loudness(render(proc, 6)), 'the next play').toBeLessThan(0.001);
    useTransportStore.setState({ isPlaying: false });
  }, 240_000);
});

/** Cell and instrument-field edits write chip RAM; the core reads the song file again at the loop, so they were gone there. */
describe('edits in a song that plays on UADE from chip RAM', () => {
  it('are still in the song after it loops, after a subsong switch and after stop and play', async () => {
    await importSong('public/data/songs/custommade/the_plague_game_end.cm');
    const { liveTrackerSong } = await import('@/lib/song/liveSong');
    const { liveEditRoute, playingDescriptor } = await import('@/engine/replayer/liveCellEdits');
    const { engineLoadArgs } = await import('@/engine/replayer/NativeEngineRouting');
    const song = liveTrackerSong();
    expect(liveEditRoute(song)).toEqual({ route: 'chip-ram', engine: 'UADEEditable' });
    const { engine, proc } = await engineOnWorklet();
    vi.spyOn(UADEEngine, 'getInstance').mockReturnValue(engine);
    vi.spyOn(UADEEngine, 'hasInstance').mockReturnValue(true);
    const { data, args } = await engineLoadArgs(song, playingDescriptor(song)!, false);
    await engine.loadTune(data, ...(args as []));
    engine.play();
    const editor = new UADEChipEditor(engine);
    const base = await editor.getModuleBase();
    const byteAt = async (offset: number) => (await engine.readMemory(base + offset, 1))[0]!;

    const cell = song.patterns[0]!.channels[0]!.rows[0]!;
    const noteAt = getCellFileOffset(song.uadePatternLayout!, 0, 0, 0);
    const openedNote = await byteAt(noteAt);
    await writeCellToChipRam(song, 0, 0, 0, { ...cell, note: cell.note - 1 });
    expect(await byteAt(noteAt)).toBe(openedNote - 1);
    // A write that knows only its address, as the instrument editors make it: the module's last byte.
    const fieldAt = engine.loadedModule!.length - 1;
    const field = (await byteAt(fieldAt)) ^ 0x01;
    await editor.writeU8(base + fieldAt, field);
    // The sampler's write, on the byte before it.
    const pcm = (await byteAt(fieldAt - 1)) ^ 0x01;
    engine.setInstrumentSample(base + fieldAt - 1, new Uint8Array([pcm]));
    const edits = async () => [await byteAt(noteAt), await byteAt(fieldAt), await byteAt(fieldAt - 1)];
    expect(await edits(), 'before the loop').toEqual([openedNote - 1, field, pcm]);

    // The loop is seen by the core reading the song file again.
    const opened = vi.spyOn((proc as unknown as { _wasm: { FS: { open: (path: unknown) => unknown } } })._wasm.FS, 'open');
    render(proc, 80);
    expect(opened.mock.calls.some(([path]) => String(path).includes('the_plague_game_end')), 'the song looped').toBe(true);
    expect(await edits(), 'after the loop').toEqual([openedNote - 1, field, pcm]);

    engine.setSubsong(0);
    render(proc, 1);
    expect(await edits(), 'after a subsong switch').toEqual([openedNote - 1, field, pcm]);

    engine.stop();
    expect(engine.loadedModule![noteAt], 'the engine knows what the next play loads').toBe(openedNote - 1);
    engine.play();
    expect(await edits(), 'after stop and play').toEqual([openedNote - 1, field, pcm]);
  }, 240_000);

  it('are kept in a module whose player writes sample addresses into it at the start', async () => {
    await importSong('public/data/songs/future-composer-bsi/song.bsi');
    const { liveTrackerSong } = await import('@/lib/song/liveSong');
    const { playingDescriptor } = await import('@/engine/replayer/liveCellEdits');
    const { engineLoadArgs } = await import('@/engine/replayer/NativeEngineRouting');
    const song = liveTrackerSong();
    const { engine, proc } = await engineOnWorklet();
    const { data, args } = await engineLoadArgs(song, playingDescriptor(song)!, false);
    await engine.loadTune(data, ...(args as []));
    engine.play();
    const editor = new UADEChipEditor(engine);
    const base = await editor.getModuleBase();
    const at = (offset: number, length: number) => engine.readMemory(base + offset, length);
    const RECORDS = 0x4408, SAMPLES = 0x47fc; // the player's init: 64 records of 16 bytes, the sample address first
    const file = new Uint8Array(data as ArrayBuffer).slice();
    const pointer = [...await at(RECORDS, 4)];
    expect(pointer, 'the player wrote the address').not.toEqual([...file.subarray(RECORDS, RECORDS + 4)]);

    const field = file[RECORDS + 15]! ^ 0x01, pcm = file[SAMPLES + 2]! ^ 0x01;
    await editor.writeU8(base + RECORDS + 15, field);
    engine.setInstrumentSample(base + SAMPLES + 2, new Uint8Array([pcm]));
    await editor.writeU8(base + RECORDS + 3, pointer[3]!); // an address: never into the file

    engine.stop(); // the next play reads the song file again, as the loop does
    engine.play();
    render(proc, 1);
    expect([(await at(RECORDS + 15, 1))[0], (await at(SAMPLES + 2, 1))[0]], 'after stop and play').toEqual([field, pcm]);
    expect([...await at(RECORDS, 4)]).toEqual(pointer);
    const kept = (proc as unknown as { _lastData: Uint8Array })._lastData;
    file[RECORDS + 15] = field; file[SAMPLES + 2] = pcm;
    expect(new Uint8Array(kept), 'the song file differs by the two edits only').toEqual(file);
  }, 240_000);

  it('of an AM instrument, whose bank is a file beside the song, are kept as well', async () => {
    const file = 'public/data/songs/startrekker-am/shortsong1.mod';
    await importSong(file, [file + '.nt']);
    const { useFormatStore } = await import('@/stores/useFormatStore');
    const { liveTrackerSong } = await import('@/lib/song/liveSong');
    const { playingDescriptor } = await import('@/engine/replayer/liveCellEdits');
    const { engineLoadArgs } = await import('@/engine/replayer/NativeEngineRouting');
    const { applyAMEditToSong } = await import('@/engine/startrekker-am/amLiveEdit');
    const { ntBlockOffset, NT_HEADER_SIZE, NT_INSTR_SIZE } = await import('@/engine/startrekker-am/stamNtBlock');
    const { findOnceInChipRam } = await import('../liveModuleWrite');
    const song = liveTrackerSong();
    const SONG_SECONDS = song.songPositions.length * 64 * 6 / 50; // 64 rows of 6 ticks at 50 Hz, the longest without a tempo command
    expect(playingDescriptor(song)?.key).toMatch(/^UADE/);
    const { engine, proc } = await engineOnWorklet();
    vi.spyOn(UADEEngine, 'getInstance').mockReturnValue(engine);
    vi.spyOn(UADEEngine, 'hasInstance').mockReturnValue(true);
    const { data, args } = await engineLoadArgs(song, playingDescriptor(song)!, false);
    await engine.loadTune(data, ...(args as []));
    engine.play();
    render(proc, 1);

    const bankFile = () => new Uint8Array([...useFormatStore.getState().uadeCompanionFiles!].find(([n]) => n.endsWith('.nt'))![1]);
    const opened = bankFile().slice();
    const n = song.instruments.findIndex((i) => i.synthType === 'StartrekkerAMSynth') + 1;
    const am = song.instruments[n - 1]!.startrekkerAM!;
    const at = ntBlockOffset(n);
    const block = async () => {
      const base = await findOnceInChipRam(engine, opened.subarray(0, NT_HEADER_SIZE + NT_INSTR_SIZE));
      return base === null ? null : engine.readMemory(base + at, NT_INSTR_SIZE);
    };
    await applyAMEditToSong(n, { ...am, attackTarget: am.attackTarget ^ 0x55, vibAmplitude: am.vibAmplitude ^ 0x11 });
    const edited = bankFile().slice(at, at + NT_INSTR_SIZE);
    expect(edited).not.toEqual(opened.slice(at, at + NT_INSTR_SIZE));
    expect(await block(), 'before the loop').toEqual(edited);

    // This player wraps inside chip RAM and never reports a song end, so the core reads no file here.
    const open = vi.spyOn((proc as unknown as { _wasm: { FS: { open: (path: unknown) => unknown } } })._wasm.FS, 'open');
    const bankReads = () => open.mock.calls.filter(([path]) => String(path).endsWith('.nt')).length;
    render(proc, SONG_SECONDS * 2);
    expect(await block(), 'after the song wrapped').toEqual(edited);
    expect(bankReads()).toBe(0);

    // The next play reads the bank file, the same file a restart at a reported song end reads.
    engine.stop();
    engine.play();
    render(proc, 1);
    expect(await block(), 'after stop and play').toEqual(edited);
    expect(bankReads(), 'the bank was read again').toBeGreaterThan(0);
  }, 240_000);
});

/**
 * An OctaMED synth instrument in a song that plays on UADE. The panel wrote its values to file offsets taken for chip-RAM
 * addresses, six bytes off besides, so the song never heard a knob; Play and Save dropped the edit too.
 */
describe('an OctaMED synth instrument edit in a song that plays on UADE', () => {
  it('is heard while it plays, and is in the module the next Play loads', async () => {
    const saw = Int8Array.from({ length: 64 }, (_, i) => i * 4 - 128);
    const module = buildMedSynthModule({ waveforms: [saw], voltbl: [64, 0xff], wftbl: [0, 0xff], volSpeed: 1, wfSpeed: 1, note: 25, everyLines: 8 });
    const file = join(mkdtempSync(join(tmpdir(), 'med-')), 'knob.mmd0');
    writeFileSync(file, module);
    await importSong(file);
    const { useInstrumentStore } = await import('@/stores/useInstrumentStore');
    const { useTransportStore } = await import('@/stores/useTransportStore');
    const { liveTrackerSong } = await import('@/lib/song/liveSong');
    const { playingDescriptor } = await import('@/engine/replayer/liveCellEdits');
    const { engineLoadArgs } = await import('@/engine/replayer/NativeEngineRouting');

    const { engine, proc } = await engineOnWorklet();
    const next = await engineOnWorklet();
    vi.spyOn(UADEEngine, 'getInstance').mockReturnValue(engine);
    vi.spyOn(UADEEngine, 'hasInstance').mockReturnValue(true);
    const play = async (e: UADEEngine) => {
      const song = liveTrackerSong();
      const { data, args } = await engineLoadArgs(song, playingDescriptor(song)!, false);
      await e.loadTune(data, ...(args as []));
      e.play();
      await e.readMemory(0, 1); // the messages before it are taken
      return new Uint8Array(data as ArrayBuffer);
    };
    const level = (x: number[]) => Math.sqrt(x.reduce((sum, v) => sum + v * v, 0) / x.length);

    expect(await play(engine), 'unedited: the file').toEqual(module);
    const full = level(render(proc, 2));
    expect(full, 'the instrument sounds').toBeGreaterThan(0.01);

    useTransportStore.setState({ isPlaying: true });
    const octamed = useInstrumentStore.getState().instruments[0]!.octamed!;
    const voltbl = Uint8Array.from(octamed.voltbl);
    voltbl[0] = 16; // a quarter of the volume
    useInstrumentStore.getState().updateInstrument(1, { octamed: { ...octamed, voltbl } });
    await vi.waitFor(async () => {
      const b = await engine.readMemory(0x100, 4);
      const base = ((b[0]! << 24) | (b[1]! << 16) | (b[2]! << 8) | b[3]!) >>> 0;
      const at = useInstrumentStore.getState().instruments[0]!.uadeChipRam!.sections.voltbl!;
      expect((await engine.readMemory(base + at, 1))[0]).toBe(16);
    }, { timeout: 10_000, interval: 200 });
    render(proc, 1); // the note that sounded, to its end
    expect(level(render(proc, 2)) / full, 'the playing song').toBeCloseTo(0.25, 1);

    await play(next.engine);
    expect(level(render(next.proc, 2)) / full, 'the next Play').toBeCloseTo(0.25, 1);
    useTransportStore.setState({ isPlaying: false });
  }, 240_000);
});
