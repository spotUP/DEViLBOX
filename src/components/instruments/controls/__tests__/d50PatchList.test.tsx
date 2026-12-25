// Owner 2026-12-25: a D-50 bank could be loaded, "but i see nowhere to select patches", and the first drawn front panel
// was removed. The editor opens on the knob panel, whose list names every patch of the loaded file; the new drawn
// panel (the same day, after the owner's photo) is its second view.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { D50Controls } from '../D50Controls';
import { hardwareUIIsDefault } from '../../hardware/HardwareUIWrapper';

vi.mock('@/engine/ToneEngine', () => ({ getToneEngine: () => ({}) }));
vi.mock('@/lib/presetImport', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/presetImport')>(),
  importPresetFiles: async () => ({
    errors: [],
    presets: [['Glass', 10], ['Choir', 20]].map(([name, b13]) => ({ name, config: { parameters: { b13 } } })),
  }),
}));
afterEach(cleanup);

describe('D-50 patch list', () => {
  it('opens on the knob panel', () => { expect(hardwareUIIsDefault('D50')).toBe(false); });

  it('plays the first patch of a loaded file and the one picked by name', async () => {
    const onChange = vi.fn();
    const { getByLabelText, getByTitle, findByText } = render(<D50Controls config={{ parameters: {} }} onChange={onChange} />);
    fireEvent.change(getByLabelText('D-50 patch file'), { target: { files: [new File([''], 'bank.syx')] } });
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith({ parameters: expect.objectContaining({ b13: 10 }) }));
    fireEvent.click(getByTitle('Patch of the loaded file'));
    fireEvent.click(await findByText('12 Choir'));
    expect(onChange).toHaveBeenLastCalledWith({ parameters: expect.objectContaining({ b13: 20 }) });
  });
});
