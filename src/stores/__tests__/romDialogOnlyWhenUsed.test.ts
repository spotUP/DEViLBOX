/**
 * Owner 2026-12-30: the "ROM Required" dialog came up at startup over the Load Project dialog, and for the DX7
 * while SAM or the organ was on screen. It opens now only when the instrument is played, when its editor is
 * opened, or when the user asks with a "Load ROM" button. Skip is remembered until the page is left.
 * Every synth that asks for a ROM goes through this one function (the last test holds the callers to it).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CHIP_SYNTH_DEFS } from '@constants/chipParameters';
import { useInstrumentStore } from '../useInstrumentStore';
import { romEditorOpened, showRomDialogForInstrument, useRomDialogStore } from '../useRomDialogStore';

const pending = () => useRomDialogStore.getState().pendingRomRequest;
beforeEach(() => {
  useRomDialogStore.setState({ pendingRomRequest: null, missingRoms: {}, skippedThisSession: {}, openInstrumentId: null });
  useInstrumentStore.setState({ currentInstrumentId: 3 });
});
/** A played note: the store looks up the current instrument before it opens anything. */
const played = async (id: number, synthType: string) => {
  showRomDialogForInstrument(id, synthType, 'played');
  await new Promise((r) => setTimeout(r, 20));
};

/** Every chip that names a ROM, the DX7 and the DMX with it. */
const ROM_SYNTHS = [...Object.values(CHIP_SYNTH_DEFS).filter((def) => def.romConfig).map((def) => def.synthType), 'DX7'];

it('the list of ROM synths is the whole one', () => {
  expect(ROM_SYNTHS.length).toBeGreaterThanOrEqual(19);
  expect(ROM_SYNTHS).toEqual(expect.arrayContaining(['MAMETMS5220', 'MAMETR707', 'MAMERSA', 'DX7']));
});

describe.each(ROM_SYNTHS)('the ROM dialog of %s', (synthType) => {
  it('does not open when the song or the synth loads: the instrument is noted', () => {
    expect(showRomDialogForInstrument(3, synthType, 'loaded')).toBe(true);
    expect(pending()).toBeNull();
    expect(useRomDialogStore.getState().missingRoms[3]).toBe(synthType);
  });

  it('opens when the current instrument is played', async () => {
    showRomDialogForInstrument(3, synthType, 'loaded');
    showRomDialogForInstrument(3, synthType, 'played');
    await vi.waitFor(() => expect(pending()).toMatchObject({ instrumentId: 3, synthType }));
  });

  it('does not open for a note on another instrument: a song plays them all while a different synth is on screen', async () => {
    useInstrumentStore.setState({ currentInstrumentId: 9 });
    await played(3, synthType);
    expect(pending()).toBeNull();
    expect(useRomDialogStore.getState().missingRoms[3]).toBe(synthType);
    // Its editor on screen counts as the user's instrument
    romEditorOpened(3);
    expect(pending()).toMatchObject({ instrumentId: 3 });
  });

  it('a dialog still waiting goes when the editor of another instrument comes on screen', async () => {
    showRomDialogForInstrument(3, synthType, 'loaded');
    romEditorOpened(3);
    expect(pending()).toMatchObject({ instrumentId: 3 });
    romEditorOpened(4);
    expect(pending()).toBeNull();
    expect(useRomDialogStore.getState().skippedThisSession[synthType], 'that is no Skip').toBeUndefined();
  });

  it('opens when the editor of that instrument is opened, and for no other instrument', () => {
    showRomDialogForInstrument(3, synthType, 'loaded');
    romEditorOpened(4);
    expect(pending()).toBeNull();
    romEditorOpened(3);
    expect(pending()).toMatchObject({ instrumentId: 3, synthType });
  });

  it('opens when the ROM is found missing while that editor is already on screen', () => {
    romEditorOpened(3);
    expect(pending()).toBeNull();
    showRomDialogForInstrument(4, synthType, 'loaded');
    expect(pending()).toBeNull();
    showRomDialogForInstrument(3, synthType, 'loaded');
    expect(pending()).toMatchObject({ instrumentId: 3 });
  });

  it('Skip is remembered for the session: playing and opening do not ask again, the button still does', async () => {
    await played(3, synthType);
    expect(pending()).not.toBeNull();
    useRomDialogStore.getState().dismissRomDialog(true);
    await played(3, synthType);
    romEditorOpened(null);
    romEditorOpened(3);
    showRomDialogForInstrument(3, synthType, 'loaded');
    expect(pending()).toBeNull();
    expect(useRomDialogStore.getState().missingRoms[3], 'the editor can still say the ROM is missing').toBe(synthType);
    showRomDialogForInstrument(3, synthType, 'asked');
    expect(pending()).toMatchObject({ instrumentId: 3, synthType });
  });

  it('a ROM that arrived clears the note and the Skip', async () => {
    await played(3, synthType);
    useRomDialogStore.getState().dismissRomDialog(true);
    useRomDialogStore.getState().romArrived(3);
    expect(useRomDialogStore.getState().missingRoms[3]).toBeUndefined();
    expect(useRomDialogStore.getState().skippedThisSession[synthType]).toBeUndefined();
    romEditorOpened(3);
    expect(pending()).toBeNull();
  });
});

it('a synth type without a ROM is refused', () => {
  expect(showRomDialogForInstrument(3, 'TB303', 'played')).toBe(false);
  expect(pending()).toBeNull();
});

const sources = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? (['__tests__', 'node_modules'].includes(e.name) ? [] : sources(join(dir, e.name))) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []);

describe('every place that asks for a ROM', () => {
  const root = join(process.cwd(), 'src');
  const files = sources(root).map((path) => ({ name: path.slice(root.length + 1), text: readFileSync(path, 'utf-8') }));

  it('goes through showRomDialogForInstrument: nothing else opens the dialog', () => {
    const direct = files.filter((f) => f.name !== 'stores/useRomDialogStore.ts' && /\bshowRomDialog\(|pendingRomRequest:\s*\{/.test(f.text));
    expect(direct.map((f) => f.name)).toEqual([]);
  });

  it('an engine never says the user asked: only a button of the interface does', () => {
    const calls = files.flatMap((f) => [...f.text.matchAll(/showRomDialogForInstrument\([^)]*?,\s*(['"]\w+['"]|reason)\)/g)].map((m) => ({ file: f.name, reason: m[1].replace(/['"]/g, '') })));
    expect(calls.length).toBeGreaterThanOrEqual(9);
    for (const call of calls) {
      const engine = /^engine\/|Synth\.ts$/.test(call.file);
      if (engine) expect(['loaded', 'played', 'reason'], call.file).toContain(call.reason);
      else if (call.file !== 'stores/useRomDialogStore.ts') expect(call.reason, call.file).toBe('asked');
    }
  });
});
