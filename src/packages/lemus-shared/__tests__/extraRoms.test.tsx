/** Optional ROM files stay loadable once a machine has the files it needs: a button beside a control, until all are there. */
import { createHash } from 'node:crypto';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useRomDialogStore } from '@stores/useRomDialogStore';
import { R100Controls } from '../../lemus-r100/Controls';
import { R100 } from '../../lemus-r100/machine';
import { TR909 } from '../../lemus-tr909/machine';
import { DRUMULATOR } from '../../lemus-drumulator/machine';
import { HR16, HR16B } from '../../lemus-hr16/machine';
import { RY30 } from '../../lemus-ry30/machine';
import { SP12 } from '../../lemus-sp12/machine';
import { TR606 } from '../../lemus-tr606/machine';
import { TR707 } from '../../lemus-tr707/machine';
import { TR808 } from '../../lemus-tr808/machine';
import { lemusRom, type LemusRoms } from '../machine';

const store = vi.hoisted(() => ({ image: null as Uint8Array | null }));
vi.mock('@engine/mame/MAMEROMStore', async (real) => ({ ...await real<object>(), loadROM: async () => store.image }));

const files = R100.roms!.files, needed = files.flatMap((f, i) => (f.extra ? [] : [i])), extras = files.flatMap((f, i) => (f.extra ? [i] : []));
const image = (there: readonly number[]): Uint8Array => {
  const whole = new Uint8Array(files.reduce((n, f) => n + f.size, 0));
  let at = 0;
  files.forEach(({ size }, i) => { if (there.includes(i)) whole.fill(i + 1, at, at + size); at += size; });
  return whole;
};
const open = async (there: readonly number[]) => {
  store.image = image(there);
  const view = render(<R100Controls config={{}} onChange={() => undefined} instrumentId={7} />);
  // The note goes, or names what is missing, when the store has answered
  await waitFor(() => { expect(view.container.querySelector('[data-lemus-rom="missing"]') === null).toBe(needed.every((i) => there.includes(i))); });
  return { ...view, button: () => view.container.querySelector<HTMLButtonElement>('[data-lemus-rom="extras"]') };
};

beforeEach(() => { useRomDialogStore.setState({ pendingRomRequest: null }); });
afterEach(cleanup);

describe('the optional ROMs of the R-100', () => {
  it.each(extras)('can be loaded with only file %i missing, the ones it needs being there', async (missing) => {
    const { button } = await open(files.map((_, i) => i).filter((i) => i !== missing));
    await waitFor(() => expect(button()?.textContent).toBe('Load kits'));
    expect(button()!.title).toContain(files[missing].file);
    for (const i of extras) if (i !== missing) expect(button()!.title).not.toContain(files[i].file);
    // Right after the Kit control
    expect(button()!.previousElementSibling?.textContent).toContain('Kit');
    fireEvent.click(button()!);
    expect(useRomDialogStore.getState().pendingRomRequest).toMatchObject({ instrumentId: 7, synthType: 'LemusR100' });
    expect(useRomDialogStore.getState().pendingRomRequest!.requiredZip).toContain(files[missing].file);
  });

  it('need no button once all are there', async () => {
    const { button, container } = await open(files.map((_, i) => i));
    await waitFor(() => expect(container.querySelector('[aria-label*="needs ROM"]')).toBeNull());
    expect(button()).toBeNull();
  });

  it.each(extras)('goes beside the files already stored, and changes none of them (file %i)', async (extra) => {
    const data = new Uint8Array(files[extra].size).fill(0x55);
    const roms: LemusRoms = { ...R100.roms!, files: files.map((f, i) => (i === extra ? { ...f, sha1: createHash('sha1').update(data).digest('hex') } : f)) };
    store.image = image(needed);
    const made = await lemusRom(roms).read('my dump.bin', data.buffer);
    const want = image(needed);
    want.set(data, files.slice(0, extra).reduce((n, f) => n + f.size, 0));
    expect(Buffer.compare(made, want)).toBe(0);
  });
});

describe('every lemus drum machine', () => {
  it.each([TR808, TR909, TR606, TR707, DRUMULATOR, SP12, HR16, HR16B, RY30, R100].map((m) => [m.id, m] as const))('%s: an optional file has a control its button stands beside', (_id, { params, roms }) => {
    const optional = roms!.files.some((f) => f.extra);
    expect(roms!.extras !== undefined).toBe(optional);
    if (optional) expect(params.map((p) => p.key)).toContain(roms!.extras!.beside);
  });
});
