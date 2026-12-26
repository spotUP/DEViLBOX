/** The pad menu gave every DJ one-shot the siren's key C3, one octave low; the setup wizard gave the sirens C4, which replaces their pitch. */
import { describe, it, expect, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';

vi.mock('@engine/ToneEngine', () => import('@/test/mocks/silentToneEngine'));
import type { MenuItemType } from '@/components/common/ContextMenu';
import { DJ_ONE_SHOT_PRESETS } from '@/constants/djOneShotPresets';
import { useDrumPadStore } from '@stores/useDrumPadStore';
import { usePadContextMenu } from '../usePadContextMenu';
import { usePadSetupWizard } from '../usePadSetupWizard';

const pads = () => {
  const { currentProgramId, programs } = useDrumPadStore.getState();
  return programs.get(currentProgramId)!.pads;
};
const own = (synthType?: string) => (synthType === 'DubSiren' ? 'C3' : 'C4');

function click(items: MenuItemType[], id: string): boolean {
  return (items as Array<{ id?: string; onClick?: () => void; submenu?: MenuItemType[] }>).some((item) => {
    if (item.id === id && item.onClick) { item.onClick(); return true; }
    return !!item.submenu && click(item.submenu, id);
  });
}

describe('a DJ one-shot on a pad plays in its own octave', () => {
  it('from the pad menu', () => {
    const { id } = pads()[0];
    const { result } = renderHook(() => usePadContextMenu(id, { onEdit: () => {}, onPreview: () => {} }));
    const items = result.current;
    DJ_ONE_SHOT_PRESETS.forEach((preset, i) => {
      act(() => { expect(click(items, `os-${i}`), preset.name).toBe(true); });
      expect(pads()[0].instrumentNote, preset.name).toBe(own(preset.synthType));
    });
  });

  it('from the setup wizard', () => {
    const { result } = renderHook(() => usePadSetupWizard());
    DJ_ONE_SHOT_PRESETS.forEach((preset, i) => {
      act(() => result.current.open(pads()[0].id));
      act(() => result.current.selectOneShot(i, preset.name!, 'Sirens'));
      expect(pads()[0].instrumentNote, preset.name).toBe(own(preset.synthType));
    });
  });

  it('none is set below its key: that switch did nothing when these sounds were made', () => {
    for (const preset of DJ_ONE_SHOT_PRESETS) expect(preset.oscillator?.octave ?? 0, preset.name).toBeGreaterThanOrEqual(0);
  });
});
