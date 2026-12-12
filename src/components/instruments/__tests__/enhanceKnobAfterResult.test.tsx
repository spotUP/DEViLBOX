import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup, act, fireEvent, screen, waitFor } from '@testing-library/react';

const result = { buffer: { tag: 'exciter-result' }, dataUrl: 'data:' };
const estimate = { tag: 'estimate' };
vi.mock('../../../utils/audio/SampleProcessing', () => ({
  applySpectralExciter: vi.fn(async () => result),
  applyDenoise: vi.fn(), applyPseudoStereo: vi.fn(), applyTransientSharpening: vi.fn(),
  applyNormalization: vi.fn(), applyTrimSilence: vi.fn(), applyReverse: vi.fn(),
}));
vi.mock('../../../lib/audio/enhancePreview', () => ({ previewEnhanceBuffer: vi.fn(() => estimate) }));
vi.mock('../../../utils/audio/NeuralEnhancerWorker', () => ({ runNeuralEnhancement: vi.fn() }));

import { SampleEnhancerPanel, type EnhanceWaveView } from '../SampleEnhancerPanel';

afterEach(cleanup);

describe('Enhance knobs after a rendered result', () => {
  it('moving Drive while a result waits for Apply shows the live estimate again', async () => {
    const views: (EnhanceWaveView | null)[] = [];
    const source = { tag: 'source' } as unknown as AudioBuffer;
    render(<SampleEnhancerPanel audioBuffer={source} isLoading={false} onBufferProcessed={() => {}} onWaveView={(v) => views.push(v)} />);

    await act(async () => { fireEvent.click(screen.getByText('Apply Exciter')); });
    await waitFor(() => expect(views.at(-1)?.buffer).toBe(result.buffer));

    fireEvent.keyDown(screen.getByRole('slider', { name: 'DRIVE' }), { key: 'ArrowUp' });
    await waitFor(() => expect(views.at(-1)?.label).toBe('Preview (estimate)'));
    expect(views.at(-1)?.buffer).toBe(estimate);
  });
});
