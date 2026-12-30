/**
 * Phone, upright, 30 December 2026: the section tabs of the Wobble Bass read "Wobble and enveDistortion and forMo".
 * The touch rule of the editor (index.css, `.instrument-touch button`) gives every button a minimum width of 44 px,
 * which replaces the automatic one, so tabs of equal share shrank under their names (measured: 87 px each, the
 * names 123 and 126 px). The strip scrolls sideways; a tab is as wide as its name.
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ParamSection } from '@/components/instruments/shared/ParamSection';
import { PhoneSectionTabs } from '../PhoneSectionTabs';

afterEach(cleanup);

describe('section tabs of the instrument editor on a phone held upright', () => {
  it('no tab shrinks under its name: each takes its own width and the strip scrolls', () => {
    render(
      <PhoneSectionTabs enabled>
        <div className="synth-controls-flow">
          <ParamSection title="Oscillators"><button>Wave</button></ParamSection>
          <ParamSection title="Wobble and envelope"><button>Rate</button></ParamSection>
          <ParamSection title="Distortion and formant"><button>Drive</button></ParamSection>
        </div>
      </PhoneSectionTabs>,
    );
    const strip = screen.getByRole('tablist', { name: 'Section' });
    const classes = strip.className.split(/\s+/);
    expect(classes).toContain('flex-nowrap');
    expect(classes).toContain('[&>[role=tab]]:flex-auto');
    expect(classes).toContain('[&>[role=tab]]:shrink-0');
    expect(strip.parentElement!.className).toContain('overflow-x-auto');
    for (const tab of screen.getAllByRole('tab')) expect(tab.className).toContain('whitespace-nowrap');
  });
});
