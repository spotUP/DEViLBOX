/**
 * MASTER-FX-P2-FREEZE: a one-key parameter write (the automation lane flush on
 * stop/seek writes only `frequency`) must merge into the effect's parameters,
 * never replace the whole map.
 */
import { describe, it, expect, vi, beforeAll } from 'vitest';
import type { EffectConfig } from '@typedefs/instrument';

beforeAll(() => {
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { cb(0); return 0; });
});

describe('useAudioStore.updateMasterEffect', () => {
  it('keeps the other parameters when one parameter is written', async () => {
    const { useAudioStore } = await import('@stores/useAudioStore');
    const filter: EffectConfig = {
      id: 'fx-filter', category: 'tonejs', type: 'Filter', enabled: true, wet: 100,
      parameters: { type: 'highpass', frequency: 5000, rolloff: -24, Q: 7 },
    };
    useAudioStore.setState({ masterEffects: [filter], toneEngineInstance: null });

    useAudioStore.getState().updateMasterEffect('fx-filter', { parameters: { frequency: 226 } });

    const params = useAudioStore.getState().masterEffects[0].parameters;
    expect(params).toMatchObject({ type: 'highpass', frequency: 226, rolloff: -24, Q: 7 });
  });
});
