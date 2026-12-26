/**
 * "we still have two preset selectors": DX7, Pink Trombone and the TB-303 listed their presets in the panel as well as
 * in the header. The list in the header (of the editor, of the strip and of the popped-out 303) is the only one, and it does what the panel
 * lists did: a preset's effects reach the audio graph, and an earlier voice or typed text is handled as before.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { InstrumentConfig, SynthType } from '@typedefs/instrument';

const { engine } = vi.hoisted(() => ({
  engine: new Proxy({} as Record<string, unknown>, { get: (made, key: string) => (made[key] ??= vi.fn()) }),
}));
vi.mock('@engine/ToneEngine', () => ({ getToneEngine: () => engine, ToneEngine: { getInstance: () => engine } }));

import { UnifiedInstrumentEditor } from '@/components/instruments/editors/UnifiedInstrumentEditor';
import { HardwareUIPopout } from '@/components/instruments/HardwareUIPopout';
import { InstrumentKnobPanel } from '@components/tracker/InstrumentKnobPanel';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { FACTORY_PRESETS } from '@constants/factoryPresets';
import { DEFAULT_TB303 } from '@typedefs/instrument';
import { DEFAULT_PINK_TROMBONE } from '@engine/pinktrombone/PinkTromboneSynth';

const OWN: Record<string, Partial<InstrumentConfig>> = {
  TB303: { tb303: structuredClone(DEFAULT_TB303) },
  DX7: { dx7: { bank: 2, program: 5, vced: [1, 2, 3] } as unknown as InstrumentConfig['dx7'] },
  PinkTrombone: { pinkTrombone: { ...DEFAULT_PINK_TROMBONE, text: 'hello devil', speed: 90 } },
};
const TYPES = Object.keys(OWN) as SynthType[];
const stored = () => useInstrumentStore.getState().instruments[0];
const store = (synthType: SynthType) => useInstrumentStore.setState({
  instruments: [{ id: 1, name: 'x', type: 'synth', synthType, volume: -10, pan: 0, effects: [], ...structuredClone(OWN[synthType]) } as InstrumentConfig],
  currentInstrumentId: 1,
});
function Editor() {
  const instrument = useInstrumentStore((s) => s.instruments[0]);
  return <UnifiedInstrumentEditor instrument={instrument} onChange={(u) => useInstrumentStore.getState().updateInstrument(1, u)} />;
}
const HOSTS = { editor: Editor, strip: InstrumentKnobPanel, 'popped-out panel': HardwareUIPopout };
const presetFor = (synthType: SynthType) => FACTORY_PRESETS.find((p) => p.synthType === synthType
  && (synthType !== 'TB303' || (p.effects?.length ?? 0) > 0) && (synthType !== 'PinkTrombone' || p.name === 'EE') && (synthType !== 'DX7' || !!p.dx7))!;

beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => new Proxy({}, { get: () => () => {}, set: () => true }) as never);
});
afterEach(cleanup);

describe.each(Object.keys(HOSTS) as Array<keyof typeof HOSTS>)('the %s', (host) => {
  // Popped out, only the 303 panel had a preset list to replace
  it.each(host === 'popped-out panel' ? (['TB303'] as SynthType[]) : TYPES)('%s has one preset list, in the header, and a choice there is complete', { timeout: 60_000 }, async (synthType) => {
    store(synthType);
    (engine.rebuildInstrumentEffects as ReturnType<typeof vi.fn>).mockClear();
    const Host = HOSTS[host];
    const { container } = render(<Host />);
    // The editor opens the DX7 on its drawn panel; the preset lists were in the knob view
    if (host === 'editor' && synthType === 'DX7') fireEvent.click(screen.getByRole('button', { name: 'Hardware UI' }));
    const ready = { TB303: () => screen.findAllByRole('slider', { name: /^Cutoff/ }, { timeout: 30_000 }), DX7: () => waitFor(() => expect(container.querySelector('input, [role=slider]')).toBeTruthy(), { timeout: 30_000 }), PinkTrombone: () => screen.findByText(/Glottis/i, {}, { timeout: 30_000 }) };
    await ready[synthType as keyof typeof ready]();
    // In a button: the DX7 title tile carries the same icon as decoration
    expect(container.querySelectorAll('button .lucide-music')).toHaveLength(1);
    expect(screen.queryByText(/^(PRESET|Preset|Load Preset|Vowel Preset|Built-in Presets)$/)).toBeNull();

    const preset = presetFor(synthType);
    await act(async () => { fireEvent.click(container.querySelector('button .lucide-music')!.closest('button')!); });
    await act(async () => { fireEvent.click(screen.getAllByText(preset.name!).at(-1)!); });
    await waitFor(() => expect(engine.rebuildInstrumentEffects).toHaveBeenCalledWith(1, stored().effects));
    if (synthType === 'TB303') {
      await waitFor(() => expect(stored().tb303!.filter.cutoff).toBe(preset.tb303!.filter!.cutoff));
      expect(stored().effects).toHaveLength(preset.effects!.length);
    } else if (synthType === 'DX7') {
      await waitFor(() => expect(stored().dx7!.vcedPreset).toBe(preset.dx7!.vcedPreset));
      expect(stored().dx7!.bank).toBeUndefined();
      expect(stored().dx7!.program).toBeUndefined();
      expect(stored().dx7!.vced).toBeUndefined();
    } else {
      await waitFor(() => expect(stored().pinkTrombone!.preset).toBe('EE'));
      expect(stored().pinkTrombone).toMatchObject({ tongueIndex: 0.71, text: 'hello devil', speed: 90 });
    }
  });
});
