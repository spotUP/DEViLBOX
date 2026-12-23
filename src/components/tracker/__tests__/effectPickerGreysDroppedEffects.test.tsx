/** EffectPicker greys out (never hides) effects outside `allowedEffects`, with the Neo Geo compiler tooltip. */
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { proTracker4SubEffects } from '@/lib/song/protracker4EffectDescription';
import { EffectPicker, DROPPED_EFFECT_TOOLTIP } from '../EffectPicker';

afterEach(cleanup);

describe('EffectPicker allowedEffects', () => {
  it('greys out entries the target drops and keeps the rest normal', () => {
    const { container } = render(
      <EffectPicker isOpen onSelect={() => {}} onClose={() => {}} allowedEffects={new Set([0x03])} />,
    );
    const porta = [...container.querySelectorAll('button')].find((b) => b.textContent?.startsWith('3xx'));
    expect(porta).toBeDefined();
    expect(porta!.hasAttribute('data-dropped')).toBe(false);
    const dropped = container.querySelectorAll('button[data-dropped]');
    expect(dropped.length).toBeGreaterThan(0);
    expect((dropped[0] as HTMLElement).title).toBe(DROPPED_EFFECT_TOOLTIP);
  });

  it('greys nothing without allowedEffects', () => {
    const { container } = render(<EffectPicker isOpen onSelect={() => {}} onClose={() => {}} />);
    expect(container.querySelectorAll('button[data-dropped]').length).toBe(0);
  });
  it('hides effects the song format cannot store (MOD: no Gxx), shows them without a format check', () => {
    const labels = (r: ReturnType<typeof render>) => [...r.container.querySelectorAll('button')].map((b) => b.textContent ?? '');
    const mod = render(<EffectPicker isOpen onSelect={() => {}} onClose={() => {}} effectFits={(t) => t <= 15} />);
    expect(labels(mod).some((t) => t.startsWith('Gxx'))).toBe(false);
    expect(labels(mod).some((t) => t.startsWith('3xx'))).toBe(true);
    cleanup();
    const xm = render(<EffectPicker isOpen onSelect={() => {}} onClose={() => {}} />);
    expect(labels(xm).some((t) => t.startsWith('Gxx'))).toBe(true);
  });

  it('offers the ProTracker 4 sub-effects 81y to 87y instead of panning, and writes the picked one', () => {
    const picked: number[][] = [];
    const subEffects = proTracker4SubEffects({ formatId: 'pt41', numChannels: 8 });
    const { container } = render(<EffectPicker isOpen onSelect={(t, e) => picked.push([t, e])} onClose={() => {}} subEffects={subEffects} />);
    const buttons = [...container.querySelectorAll('button')];
    expect(buttons.some((b) => b.textContent?.startsWith('8xx'))).toBe(false);
    for (const x of [1, 2, 3, 4, 6, 7]) fireEvent.click(buttons.find((b) => b.textContent?.startsWith(`8${x}y`))!);
    expect(picked).toEqual([[8, 0x10], [8, 0x20], [8, 0x30], [8, 0x40], [8, 0x60], [8, 0x70]]);
    // 9 or more channels: 8xx is panning there. A plain MOD has none of them.
    expect(proTracker4SubEffects({ formatId: 'pt41', numChannels: 9 })).toBeUndefined();
    expect(proTracker4SubEffects({ formatId: 'mod', numChannels: 8 })).toBeUndefined();
  });
});
