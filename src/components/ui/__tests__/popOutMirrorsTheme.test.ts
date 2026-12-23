/**
 * The pop-out window follows the active theme: the theme attributes on <html> (the Silver 303 themes select on
 * `data-silver-look`), the token variables and the hidden svg paints reach its document, and leave it again.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { mirrorLook } from '../PopOutWindow';

const SVG = 'http://www.w3.org/2000/svg';
afterEach(() => {
  document.documentElement.removeAttribute('data-theme');
  document.documentElement.removeAttribute('data-silver-look');
  document.documentElement.style.cssText = '';
  document.body.innerHTML = '';
});

describe('pop-out window follows the active theme', () => {
  it('carries the Silver attribute, the token variables and the knob paints over, and drops the attribute with the theme', () => {
    const popup = document.implementation.createHTMLDocument('popout');
    document.documentElement.setAttribute('data-silver-look', 'night');
    document.documentElement.style.setProperty('--color-bg', '#c6c6d2');
    const svg = document.body.appendChild(document.createElementNS(SVG, 'svg'));
    svg.setAttribute('width', '0');
    svg.setAttribute('height', '0');
    svg.appendChild(document.createElementNS(SVG, 'linearGradient')).setAttribute('id', 'db303-cap');

    mirrorLook(document, popup);
    expect(popup.documentElement.getAttribute('data-silver-look')).toBe('night');
    expect(popup.documentElement.style.getPropertyValue('--color-bg')).toBe('#c6c6d2');
    expect(popup.querySelector('#db303-cap')).not.toBeNull();

    mirrorLook(document, popup);
    expect(popup.querySelectorAll('#db303-cap').length, 'paints are not cloned twice').toBe(1);

    document.documentElement.removeAttribute('data-silver-look');
    mirrorLook(document, popup);
    expect(popup.documentElement.hasAttribute('data-silver-look')).toBe(false);
  });

  it('carries a retro theme over and follows the next theme', () => {
    const popup = document.implementation.createHTMLDocument('popout');
    const root = document.documentElement;
    for (const [theme, background] of [['hardcore-wb13', '#0055aa'], ['modern', '#101010']]) {
      root.setAttribute('data-theme', theme);
      root.style.setProperty('--color-bg', background);
      mirrorLook(document, popup);
      expect(popup.documentElement.getAttribute('data-theme')).toBe(theme);
      expect(popup.documentElement.style.getPropertyValue('--color-bg')).toBe(background);
      expect(popup.documentElement.hasAttribute('data-silver-look')).toBe(false);
    }
  });
});
