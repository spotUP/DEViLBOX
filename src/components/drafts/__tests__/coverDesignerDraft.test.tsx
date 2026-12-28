/** The cover designer draft: it renders its four mockups, every style draws the typed text, and the cover button changes nothing. */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import CoverDesignerDraft from '../CoverDesignerDraft';
import { CoverArt } from '../coverDesignerArt';
import {
  COVER_MOCKUPS, COVER_STYLES, DEFAULT_COVER_DESIGN, demoPatternRow, hexRows, pictureFileName,
} from '../coverDesignerDraftState';

afterEach(cleanup);

describe('cover designer draft', () => {
  it('draws the four mockups, each holding the cover', () => {
    render(<CoverDesignerDraft />);
    for (const { value, label } of COVER_MOCKUPS) {
      const mockup = screen.getByTestId(`mockup-${value}`);
      expect(mockup.getAttribute('aria-label')).toBe(label);
      expect(mockup.querySelector('[data-testid="cover-art"]')).not.toBeNull();
      expect(mockup.textContent).toContain(DEFAULT_COVER_DESIGN.title);
    }
  });

  it('a typed title reaches every mockup', () => {
    render(<CoverDesignerDraft />);
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Copper Nights' } });
    for (const { value } of COVER_MOCKUPS) {
      const text = screen.getByTestId(`mockup-${value}`).textContent;
      expect(text).toContain('Copper Nights');
      expect(text).not.toContain(DEFAULT_COVER_DESIGN.title);
    }
  });

  it('"Use as song cover" only says that it is not wired', () => {
    render(<CoverDesignerDraft />);
    const before = screen.getByTestId('mockup-flat').innerHTML;
    fireEvent.click(screen.getByRole('button', { name: 'Use as song cover' }));
    expect(screen.getByTestId('cover-status').textContent).toContain('Not wired');
    expect(screen.getByTestId('mockup-flat').innerHTML).toBe(before);
    expect(screen.getByRole('button', { name: 'Save picture' })).not.toBeNull();
  });

  it('every style draws the title and the artist, on every background', () => {
    for (const { value: style } of COVER_STYLES) {
      for (const background of ['plain', 'pattern', 'waveform', 'picture'] as const) {
        const { container, unmount } = render(<svg><CoverArt id="t" design={{ ...DEFAULT_COVER_DESIGN, style, background, title: 'Zz Title', artist: 'Zz Artist' }} /></svg>);
        expect(container.querySelector('[data-testid="cover-art"]')?.getAttribute('data-style')).toBe(style);
        expect(container.textContent).toContain('Zz Title');
        expect(container.textContent).toContain('Zz Artist');
        unmount();
      }
    }
  });

  it('builds the hex rows from the real bytes of the text, and stable demo rows and file names', () => {
    const rows = hexRows(['AB', 'c'], 2, 4);
    expect(rows).toEqual([
      { offset: '0000', bytes: [0x41, 0x42, 0x00, 0x63], ascii: 'AB.c' },
      { offset: '0004', bytes: [0, 0, 0, 0], ascii: '....' },
    ]);
    expect(demoPatternRow(0)).toBe('00 C-2 01 C40 C-2 02 A04 C-4 03 ... --- .. ...');
    expect(demoPatternRow(64)).toBe(demoPatternRow(0));
    expect(pictureFileName(' Midnight Raster! ', 'vinyl')).toBe('midnight-raster-vinyl.png');
    expect(pictureFileName('', 'flat')).toBe('cover-flat.png');
  });
});
