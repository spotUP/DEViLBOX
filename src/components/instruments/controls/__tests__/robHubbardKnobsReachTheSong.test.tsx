/** The knobs of an imported Rob Hubbard instrument wrote nothing, or the volume into the wrong word, of the playing module. */
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';

const { writes } = vi.hoisted(() => ({ writes: [] as Array<{ address: number; bytes: number[]; inFile?: number }> }));
const BASE = 0x20000;
vi.mock('@/engine/uade/UADEChipEditor', () => ({
  UADEChipEditor: class {
    getModuleBase = async () => BASE;
    writeBytes = async (address: number, bytes: Uint8Array, inFile?: number) => { writes.push({ address, bytes: [...bytes], inFile }); };
  },
}));
vi.mock('@/engine/uade/UADEEngine', () => ({ UADEEngine: { getInstance: () => ({}), hasInstance: () => true } }));
vi.mock('@components/controls/Knob', () => ({
  Knob: ({ label, value, onChange }: { label?: string; value: number; onChange: (v: number) => void }) =>
    <button onClick={() => onChange(value + 1)}>{label}</button>,
}));

import { RobHubbardControls } from '../RobHubbardControls';
import { parseRobHubbardFile } from '@/lib/import/formats/RobHubbardParser';

afterEach(cleanup);

it('each knob writes its word of the instrument record the player reads', async () => {
  const file = new Uint8Array(readFileSync('public/data/songs/rob-hubbard/budokan.rh'));
  const inst = (await parseRobHubbardFile(file.slice().buffer as ArrayBuffer, 'budokan.rh')).instruments[15];
  const { getByText } = render(<RobHubbardControls config={inst.robHubbard!} onChange={() => {}} uadeChipRam={inst.uadeChipRam} />);
  const word = (at: number) => (file[at] << 8) | file[at + 1];
  // record 15 of the table at 0x468; offsets of rh_module.c. Upper Bound stops at the last byte of the 16-byte wave.
  const record = 0x468 + 15 * 32;
  for (const [label, offset, sent] of [['Volume', 0x0e, 41], ['Depth Divisor', 0x10, 81], ['Start Index', 0x12, 1], ['Upper Bound', 0x14, 15], ['Lower Bound', 0x16, 9]] as const) {
    writes.length = 0;
    fireEvent.click(getByText(label));
    await waitFor(() => expect(writes, label).toHaveLength(1));
    expect(writes[0], label).toEqual({ address: BASE + record + offset, bytes: [0, sent], inFile: record + offset });
  }
  expect([word(record + 0x0e), word(record + 0x10)]).toEqual([40, 80]);
});
