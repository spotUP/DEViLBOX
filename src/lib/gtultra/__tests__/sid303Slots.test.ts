import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('@engine/ToneEngine', () => import('@/test/mocks/silentToneEngine'));
import { useGTUltraStore, type GTInstrumentView } from '@/stores/useGTUltraStore';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { createSid303, createSidDrumKit, installSid303, sid303AccentCommand, findFreeSid303Slot, getSid303, upgradeSid303Instruments, DEFAULT_SID303, OLD_DEFAULT_SID303, SID303_GATETIMER, SID_DRUM_GATETIMER, SID_DRUM_KIT_SIZE } from '../sid303';

const empty = (): GTInstrumentView => ({ ad: 0, sr: 0, vibdelay: 0, gatetimer: 0, firstwave: 0, name: '', wavePtr: 0, pulsePtr: 0, filterPtr: 0, speedPtr: 0 });
const table = () => ({ left: new Uint8Array(255), right: new Uint8Array(255) });

/** Song with instruments 1-4 in use, each with a two-row wave program and a filter program. */
function loadSong(): void {
  const instrumentData = Array.from({ length: 64 }, empty);
  const wave = table(), filter = table(), pulse = table(), speed = table();
  for (let i = 1; i <= 4; i++) {
    instrumentData[i] = { ...empty(), ad: 0x0a, sr: 0xa9, firstwave: 0x41, name: `Lead ${i}`, wavePtr: i * 2 - 1, filterPtr: i * 2 - 1 };
    wave.left[i * 2 - 2] = 0x41; wave.right[i * 2 - 2] = 0x80; wave.left[i * 2 - 1] = 0xff;
    filter.left[i * 2 - 2] = 0x90; filter.right[i * 2 - 2] = 0xf1; filter.left[i * 2 - 1] = 0xff;
  }
  speed.left[0] = 0x01; speed.right[0] = 0x20; // vibrato row in use
  useGTUltraStore.setState({ engine: null, sidModel: 1, instrumentData, tableData: { wave, pulse, filter, speed }, patternData: new Map() });
}

const snapshot = () => {
  const s = useGTUltraStore.getState();
  return JSON.stringify({
    inst: s.instrumentData.slice(1, 5),
    tables: Object.fromEntries(Object.entries(s.tableData).map(([k, t]) => [k, [Array.from(t.left), Array.from(t.right)]])),
  });
};

describe('SID 303 Create picks free slots', () => {
  beforeEach(loadSong);

  it('song with instruments 1-4: Create uses 5-8 and leaves 1-4 and their table rows byte-identical', () => {
    const before = snapshot();
    const s0 = useGTUltraStore.getState();
    const usedRows = (k: 'wave' | 'filter' | 'speed') => Array.from(s0.tableData[k].left).map((l, r) => l || s0.tableData[k].right[r] ? r : -1).filter(r => r >= 0);
    const used = { wave: usedRows('wave'), filter: usedRows('filter'), speed: usedRows('speed') };
    const made = createSid303(DEFAULT_SID303, 0);
    expect(made?.slot).toBe(5);
    const s = useGTUltraStore.getState();
    for (const k of ['wave', 'filter', 'speed'] as const) {
      for (const r of used[k]) {
        expect(s.tableData[k].left[r]).toBe(s0.tableData[k].left[r]);
        expect(s.tableData[k].right[r]).toBe(s0.tableData[k].right[r]);
      }
    }
    expect(JSON.parse(snapshot()).inst).toEqual(JSON.parse(before).inst);
    for (let i = 5; i <= 8; i++) expect(s.instrumentData[i].filterPtr).toBeGreaterThan(8); // after the song's own rows
    expect(made!.speedPtr).toBe(2); // speed row 1 belongs to the song
  });

  it('counts GoatTracker blank instruments (first wave 0x09, gate timer 2) as free', () => {
    const s = useGTUltraStore.getState();
    useGTUltraStore.setState({ instrumentData: s.instrumentData.map((x, i) => i > 4 ? { ...x, firstwave: 0x09, gatetimer: 2 } : x) });
    expect(findFreeSid303Slot()).toBe(5);
  });

  it('skips a slot a pattern plays even when its instrument data is empty', () => {
    const data = new Uint8Array(4 * 4);
    data[1] = 6; // row 0 plays instrument 6
    useGTUltraStore.setState({ patternData: new Map([[0, { length: 4, data }]]) });
    expect(findFreeSid303Slot()).toBe(7);
  });

  it('no run of four empty slots: nothing to create', () => {
    const instrumentData = useGTUltraStore.getState().instrumentData.map((x, i) => (i % 4 === 0 ? { ...x, name: 'X' } : x));
    useGTUltraStore.setState({ instrumentData });
    expect(findFreeSid303Slot()).toBe(0);
    expect(createSid303(DEFAULT_SID303, 0)).toBeNull();
  });

  it('knob values travel in the instrument names, so they are saved with the song', () => {
    const cfg = { ...DEFAULT_SID303, waveform: 'square' as const, cutoff: 0.25, resonance: 1, accent: 0.5 };
    const made = createSid303(cfg, 2)!;
    const names = useGTUltraStore.getState().instrumentData.slice(made.slot, made.slot + 4).map(i => i.name);
    for (const n of names) expect(n.length).toBeLessThanOrEqual(15);
    const back = getSid303(made.slot)!;
    expect(back.voice).toBe(2);
    expect(back.cfg.waveform).toBe('square');
    expect(back.cfg.cutoff).toBeCloseTo(0.25, 2);
    expect(back.cfg.resonance).toBe(1);
  });

  it('Create mirrors the four instruments into the instrument list (MCP get_instrument)', () => {
    const made = createSid303(DEFAULT_SID303, 0)!;
    const gt = useGTUltraStore.getState().instrumentData[made.slot + 1];
    const listed = useInstrumentStore.getState().instruments.find(i => i.id === made.slot + 1);
    expect(listed?.synthType).toBe('GTUltraSynth');
    expect(listed?.gtUltra?.ad).toBe(gt.ad);
    expect(listed?.gtUltra?.filterPtr).toBe(gt.filterPtr);
    expect(listed?.name).toBe(gt.name);
  });
});

describe('SID 303 sets from older songs', () => {
  beforeEach(loadSong);

  it('filter owner rule: with a SID 303 in the song the kit has no filter program, in either create order', () => {
    const kitFilters = () => useGTUltraStore.getState().instrumentData.filter(x => x.name.startsWith('SID ') && x.filterPtr).map(x => x.name);
    const alone = createSidDrumKit()!;
    expect(kitFilters()).toEqual(['SID Kick', 'SID Clap']); // no 303: the kit keeps its own filter programs
    createSid303(DEFAULT_SID303, 0);
    expect(kitFilters()).toEqual([]);
    expect(useGTUltraStore.getState().instrumentData[alone.slot].wavePtr).toBeGreaterThan(0);
    createSidDrumKit();
    expect(kitFilters()).toEqual([]);
  });

  it('accent command A follows the accent filter program when a reinstall moves it; other A commands stay', () => {
    const made = createSid303(DEFAULT_SID303, 0)!;
    const accent = sid303AccentCommand(made.slot)!;
    expect(accent).toEqual({ command: 0x0a, data: useGTUltraStore.getState().instrumentData[made.slot + 1].filterPtr });
    expect(sid303AccentCommand(made.slot, true)).toBeUndefined(); // slide wins
    expect(sid303AccentCommand(1)).toBeUndefined(); // not a SID 303 set
    const data = new Uint8Array([0x78, made.slot, accent.command, accent.data, 0x78, 1, 0x0a, 1, 0x78, made.slot, 3, made.speedPtr]);
    useGTUltraStore.setState({ patternData: new Map([[0, { length: 3, data }]]) });
    installSid303(made.slot, { ...DEFAULT_SID303, decay: 1 }, 0);
    const moved = useGTUltraStore.getState().instrumentData[made.slot + 1].filterPtr;
    expect(moved).not.toBe(accent.data);
    // The slide keeps command 3; its speed row is the per-interval one retimeSid303Slides gives it.
    expect(Array.from(useGTUltraStore.getState().patternData.get(0)!.data).slice(0, 11)).toEqual([0x78, made.slot, 0x0a, moved, 0x78, 1, 0x0a, 1, 0x78, made.slot, 3]);
  });

  it('Accent Volume: off keeps the old names; on adds one digit, switches the accent effect to command 8 and follows the accent wave program', () => {
    const off = createSid303(DEFAULT_SID303, 0)!;
    const offName = useGTUltraStore.getState().instrumentData[off.slot].name;
    installSid303(off.slot, { ...DEFAULT_SID303, accentVolume: 0 }, 0);
    expect(useGTUltraStore.getState().instrumentData[off.slot].name).toBe(offName);
    expect(getSid303(off.slot)!.cfg.accentVolume).toBeUndefined();
    const on = createSid303({ ...DEFAULT_SID303, accentVolume: 4 / 14 }, 0)!;
    const names = useGTUltraStore.getState().instrumentData.slice(on.slot, on.slot + 4).map(i => i.name);
    for (const n of names) expect(n.length).toBeLessThanOrEqual(15);
    expect(getSid303(on.slot)!.cfg.accentVolume).toBeCloseTo(4 / 14, 5);
    expect(upgradeSid303Instruments()).toEqual([]);
    const ins = () => useGTUltraStore.getState().instrumentData;
    expect(ins().slice(on.slot, on.slot + 4).map(x => x.gatetimer)).toEqual([1, 1, 1, 1]);
    const accent = sid303AccentCommand(on.slot)!;
    expect(accent).toEqual({ command: 0x08, data: ins()[on.slot + 1].wavePtr });
    const faRow = () => { const w = useGTUltraStore.getState().tableData.wave; const r = ins()[on.slot + 1].wavePtr - 1; return [w.left[r], w.right[r]]; };
    expect(faRow()).toEqual([0xfa, ins()[on.slot + 1].filterPtr]);
    const data = new Uint8Array([0x78, on.slot, accent.command, accent.data, 0x78, 1, 0x08, 1]);
    useGTUltraStore.setState({ patternData: new Map([[0, { length: 2, data }]]) });
    installSid303(on.slot, { ...DEFAULT_SID303, accentVolume: 4 / 14, decay: 1, gateLength: 0.5 }, 0);
    expect(ins()[on.slot + 1].wavePtr).not.toBe(accent.data);
    expect(faRow()).toEqual([0xfa, ins()[on.slot + 1].filterPtr]);
    expect(Array.from(useGTUltraStore.getState().patternData.get(0)!.data)).toEqual([0x78, on.slot, 0x08, ins()[on.slot + 1].wavePtr, 0x78, 1, 0x08, 1]);
  });

  it('a set saved with gatetimer 0x40 and gate-on first wave is reinstalled on load, a current set is left alone', () => {
    const made = createSid303(DEFAULT_SID303, 0)!;
    expect(upgradeSid303Instruments()).toEqual([]); // current patch: nothing to do
    const s = useGTUltraStore.getState();
    useGTUltraStore.setState({ instrumentData: s.instrumentData.map((x, i) => i >= made.slot && i < made.slot + 4 ? { ...x, gatetimer: 0x40, firstwave: 0x21 } : x) });
    expect(upgradeSid303Instruments()).toEqual([made.slot]);
    const after = useGTUltraStore.getState().instrumentData.slice(made.slot, made.slot + 4);
    for (const x of after) {
      expect(x.gatetimer).toBe(SID303_GATETIMER);
      expect(x.firstwave).toBe(0x21);
    }
    expect(useGTUltraStore.getState().instrumentData.slice(1, 5).map(x => x.gatetimer)).toEqual([0, 0, 0, 0]); // the song's own instruments untouched
  });

  it('an untouched pre-LMan default set (gatetimer 0x41, old default names) becomes the LMan default; a tuned set keeps its knobs', () => {
    const made = createSid303(OLD_DEFAULT_SID303, 0)!;
    const tuned = createSid303({ ...OLD_DEFAULT_SID303, cutoff: 0.5 }, 1)!;
    const s = useGTUltraStore.getState();
    const isSet = (i: number) => (i >= made.slot && i < made.slot + 4) || (i >= tuned.slot && i < tuned.slot + 4);
    useGTUltraStore.setState({ instrumentData: s.instrumentData.map((x, i) => (isSet(i) ? { ...x, gatetimer: 0x41, firstwave: 0x20 } : x)) });
    expect(upgradeSid303Instruments()).toEqual([made.slot, tuned.slot]);
    const now = getSid303(made.slot)!.cfg;
    expect(now.cutoff).toBeCloseTo(DEFAULT_SID303.cutoff, 2);
    expect(now.envMod).toBeCloseTo(DEFAULT_SID303.envMod, 2);
    expect(now.gateLength).toBeCloseTo(DEFAULT_SID303.gateLength, 2);
    const kept = getSid303(tuned.slot)!.cfg;
    expect(kept.cutoff).toBeCloseTo(0.5, 2);
    expect(kept.envMod).toBeCloseTo(OLD_DEFAULT_SID303.envMod, 2);
    for (const slot of [made.slot, tuned.slot]) {
      const x = useGTUltraStore.getState().instrumentData[slot];
      expect([x.gatetimer, x.firstwave, x.ad, x.sr]).toEqual([SID303_GATETIMER, 0x21, 0x00, 0xe4]);
    }
    expect(upgradeSid303Instruments()).toEqual([]);
  });

  it('a drum kit saved before the hard restart (gatetimer 0x41) gets 0x02 on load; look-alike user instruments stay', () => {
    const made = createSidDrumKit()!;
    const kitSlots = Array.from({ length: SID_DRUM_KIT_SIZE }, (_, i) => made.slot + i);
    expect(upgradeSid303Instruments()).toEqual([]); // current kit: nothing to do
    // Pre-62cdace857 kit: identical bytes, gatetimer 0x41. Slot 1 is a user copy of the kick with one table row changed,
    // slot 2 a user instrument named like the hat with its own envelope, slot 3 a 0x41 instrument with no kit name.
    const s = useGTUltraStore.getState();
    const kick = s.instrumentData[made.slot];
    const wave = { left: s.tableData.wave.left.slice(), right: s.tableData.wave.right.slice() };
    const len = 6;
    wave.left.set(wave.left.slice(kick.wavePtr - 1, kick.wavePtr - 1 + len), 200);
    wave.right.set(wave.right.slice(kick.wavePtr - 1, kick.wavePtr - 1 + len), 200);
    wave.right[201] ^= 1;
    useGTUltraStore.setState({
      tableData: { ...s.tableData, wave },
      instrumentData: s.instrumentData.map((x, i) => {
        if (kitSlots.includes(i)) return { ...x, gatetimer: 0x41 };
        if (i === 1) return { ...kick, gatetimer: 0x41, wavePtr: 201 };
        if (i === 2) return { ...s.instrumentData[made.slot + 1], gatetimer: 0x41, ad: 0xa2 };
        if (i === 3) return { ...x, gatetimer: 0x41 };
        return x;
      }),
    });
    expect(upgradeSid303Instruments()).toEqual(kitSlots);
    const after = useGTUltraStore.getState().instrumentData;
    for (const i of kitSlots) expect(after[i].gatetimer).toBe(SID_DRUM_GATETIMER);
    expect([1, 2, 3].map(i => after[i].gatetimer)).toEqual([0x41, 0x41, 0x41]);
  });
});
