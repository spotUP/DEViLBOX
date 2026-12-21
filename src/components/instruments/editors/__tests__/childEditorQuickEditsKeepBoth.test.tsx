// Regression: these editors write their whole config, merged into the config of the last render, so a second edit made
// before a render undid the first.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import { TFMXControls } from '@components/instruments/controls/TFMXControls';
import { WobbleBassControls } from '@components/instruments/controls/WobbleBassControls';
import { SuperColliderEditor } from '@components/instruments/SuperColliderEditor';
import { DEFAULT_WOBBLE_BASS } from '@/types/instrument';
import type { SuperColliderConfig, TFMXConfig, WobbleBassConfig } from '@/types/instrument';

vi.mock('@components/controls/Knob', async (original) => ({
  ...(await original<object>()),
  Knob: ({ label, onChange }: { label?: string; onChange: (v: number) => void }) => <button onClick={() => onChange(9)}>turn {label}</button>,
}));

describe('editors that write their whole config', () => {
  afterEach(cleanup);

  it('TFMX keeps both of two edits made before a render', () => {
    let config: TFMXConfig = {
      sndSeqsCount: 1, sndModSeqData: new Uint8Array(64), volModSeqData: new Uint8Array(64),
      sampleCount: 0, sampleHeaders: new Uint8Array(0), sampleData: new Uint8Array(0),
    };
    render(<TFMXControls config={config} onChange={(c) => { config = { ...config, ...c }; }} />);
    fireEvent.click(screen.getAllByRole('tab')[1]);
    const [speed, , vibrato] = screen.getAllByRole('spinbutton');
    act(() => {
      fireEvent.change(speed, { target: { value: '7' } });
      fireEvent.change(vibrato, { target: { value: '5' } });
    });
    expect([...config.volModSeqData.slice(0, 5)]).toEqual([7, 0, 5, 0, 0]);
  });

  it('Wobble Bass keeps both of two edits made before a render', () => {
    let config: WobbleBassConfig = DEFAULT_WOBBLE_BASS;
    render(<WobbleBassControls config={config} onChange={(c) => { config = c; }} />);
    act(() => {
      fireEvent.click(screen.getByText('turn Cutoff'));
      fireEvent.click(screen.getByText('turn Reso'));
    });
    expect(config.filter).toEqual({ ...DEFAULT_WOBBLE_BASS.filter, cutoff: 9, resonance: 9 });
  });

  it('SuperCollider keeps both of two edits made before a render', () => {
    const param = (name: string) => ({ name, value: 1, default: 1, min: 0, max: 10 });
    let config: SuperColliderConfig = { synthDefName: 'x', source: '', binary: 'AA==', params: [param('a'), param('b')] };
    render(<SuperColliderEditor config={config} onChange={(c) => { config = c; }} />);
    fireEvent.click(screen.getByText(/^Controls/i));
    const [a, b] = screen.getAllByText(/^turn/);
    act(() => { fireEvent.click(a); fireEvent.click(b); });
    expect(config.params.map((p) => p.value)).toEqual([9, 9]);
  });
});
