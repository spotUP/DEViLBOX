/**
 * PITCH-SLIDER-GROOVE-TOO-DARK: the groove was an inline rgba(0,0,0,0.75), so in every theme without its own
 * groove rule it was near black, darker than any colour of the theme. It takes the theme's dark edge colour.
 */
import { afterEach, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { DJPitchSlider } from '../DJPitchSlider';

afterEach(cleanup);

it('the pitch slider groove is drawn in a colour of the theme, not in fixed black', () => {
  const { container } = render(<DJPitchSlider />);
  const groove = container.querySelector<HTMLElement>('[data-ui="pitch-groove"]')!;
  expect(groove.style.background).toBe('');
  expect([...groove.classList]).toContain('bg-dark-border');
});
