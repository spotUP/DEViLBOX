/**
 * EDITOR-CONTROLS-RAW-BUTTONS: the Voice and Rec controls render through
 * the design-system Button (its base class carries `focus-visible:ring-accent-primary`
 * and the compact variant class `btn-compact`) and still fire their handlers.
 * Find/Replace, Cleanup and Advanced Edit left the toolbar for the context menus.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, fireEvent, cleanup, screen } from '@testing-library/react';

const handleToggleRecord = vi.fn();

vi.mock('@hooks/views/useEditorControls', () => ({
  useEditorControls: () => ({
    channelCount: 4,
    fps: { quality: 'good', averageFps: 60 },
    grooveActive: false,
    grooveTemplateId: 'none',
    handleHardwarePresetChange: vi.fn(),
    handleShowAutoEditor: vi.fn(),
    handleToggleMute: vi.fn(),
    handleToggleRecord,
    maskDisplay: '',
    masterMuted: false,
    recordMode: false,
    statusMessage: '',
  }),
}));

import { EditorControlsBar } from '../EditorControlsBar';
import { useAudioStore } from '@stores/useAudioStore';
import { useUIStore } from '@stores/useUIStore';

afterEach(cleanup);

describe('EditorControlsBar uses the design-system Button', () => {
  it('renders Voice and Rec as Buttons, with no Find, Cleanup or Edit button and fires their handlers', () => {
    const onToggleVoicePanel = vi.fn();
    render(
      <EditorControlsBar
        viewMode="tracker"
        onViewModeChange={() => {}}
        gridChannelIndex={0}
        onGridChannelChange={() => {}}
        onToggleVoicePanel={onToggleVoicePanel}
      />,
    );
    const voice = screen.getByTitle('Record your voice and turn it into notes');
    const rec = screen.getByTitle('Record notes and knob moves into the pattern (Space)');
    for (const el of [voice, rec]) {
      expect(el.className).toContain('btn-compact');
      expect(el.className).toContain('focus-visible:ring-accent-primary');
    }
    fireEvent.click(voice);
    fireEvent.click(rec);
    expect(onToggleVoicePanel).toHaveBeenCalledTimes(1);
    expect(screen.queryByTitle('Find & replace (Ctrl+F)')).toBeNull();
    expect(screen.queryByText('Cleanup')).toBeNull();
    expect(screen.queryByTitle('Toggle Advanced Edit Panel')).toBeNull();
    expect(handleToggleRecord).toHaveBeenCalledTimes(1);
  });
});

describe('the Master FX switch with an empty chain', () => {
  it.each([true, false])('one click turns it on and opens the panel to add an effect (remembered off: %s)', (off) => {
    useAudioStore.getState().setMasterEffects([], 0);
    useAudioStore.getState().setMasterEffectsBypassed(off);
    useUIStore.getState().closeModal();
    render(<EditorControlsBar viewMode="tracker" onViewModeChange={() => {}} gridChannelIndex={0} onGridChannelChange={() => {}} onToggleVoicePanel={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Master effects' }));
    expect(useAudioStore.getState().masterEffectsBypassed).toBe(false);
    expect(useUIStore.getState().modalOpen).toBe('masterFx');
  });
});
