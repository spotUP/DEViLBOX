/** EffectPicker greys out (never hides) effects outside `allowedEffects`, with the Neo Geo compiler tooltip. */
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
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
});
