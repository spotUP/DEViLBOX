import { describe, expect, it } from 'vitest';
import { effectDisplayName } from '../unifiedEffects';

describe('effectDisplayName', () => {
  it('shows the registry label, not the type id', () => {
    expect(effectDisplayName({ type: 'EQ8Band' })).toBe('8-Band EQ');
  });
  it('shows the model name of a neural effect, never another model', () => {
    expect(effectDisplayName({ type: 'Neural', neuralModelName: 'My Amp' })).toBe('My Amp');
    expect(effectDisplayName({ type: 'Neural' })).toBe('Neural');
  });
});
