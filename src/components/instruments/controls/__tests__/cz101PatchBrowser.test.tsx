import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { CZ101PatchBrowser } from '../CZ101PatchBrowser';
import { CZ101_PRESET_BANK } from '@engine/cz101/cz101Presets';
import { CZ101_TONE_PARAM, encodeCzSysex } from '@engine/cz101/cz101Sysex';
import { usePresetStore } from '@stores/usePresetStore';
import { listCz101Patches } from '@stores/cz101UserPatches';

describe('CZ-101 patch browser (the Simple UI)', () => {
  it('offers the SysEx load button, and a loaded .syx becomes a User patch that is selected', async () => {
    usePresetStore.setState({ userPresets: [] });
    const changes: Array<[string, number]> = [];
    const texts: Array<[string, string]> = [];
    render(<CZ101PatchBrowser parameters={{}} onParamChange={(k, v) => changes.push([k, v])} onTextParamChange={(k, v) => texts.push([k, v])} />);
    fireEvent.click(screen.getByRole('button', { name: /Load SysEx File/i }));
    const bytes = encodeCzSysex(CZ101_PRESET_BANK[0].patch);
    const file = new File([bytes.slice().buffer], 'My Patch.syx');
    // The load button opens the in-app browser; its From Disk input is the OS-file route.
    const input = await screen.findByTestId('patch-from-disk-input');
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => expect(listCz101Patches().length).toBe(1));
    expect(texts.some(([k, v]) => k === CZ101_TONE_PARAM && v.length > 0), 'the imported patch becomes the instrument\'s own sound').toBe(true);
    expect(changes.some(([k]) => k === 'waveform1'), 'and moves the knobs it implies').toBe(true);
    expect(await screen.findByRole('button', { name: /My Patch/i })).toBeTruthy();
  });
});
