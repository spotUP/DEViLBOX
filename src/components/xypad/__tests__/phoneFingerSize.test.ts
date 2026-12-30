/**
 * Phone tour faults F14 and F15: the Effect pad was a wall of 20 to 24 px controls and the Dub Deck had 20 to 26 px
 * buttons in a panel so low that two rows of them showed. Both take the finger size of the dialogs on a phone
 * (`phone-touch`: 44 px for every button, field, select and tab), and the deck may take the column but for a few
 * rows of the pattern.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const source = (path: string) => readFileSync(join(process.cwd(), 'src', path), 'utf-8');

describe('finger size on a phone', () => {
  it('the stylesheet gives it to a `phone-touch` panel as to a dialog, and only on a phone', () => {
    const css = source('index.css');
    const at = css.indexOf(':where(html[data-phone] :is(.dialog-screen, .phone-touch))\n  :where(button, input:not(');
    expect(at).toBeGreaterThan(-1);
    expect(css.slice(at, css.indexOf('}', at))).toContain('min-height: 44px;');
    const icons = css.indexOf(':where(html[data-phone] :is(.dialog-screen, .phone-touch))\n  :where(button:has(> svg:only-child))');
    expect(css.slice(icons, css.indexOf('}', icons))).toContain('min-width: 44px;');
  });

  it('a knob of such a panel is finger size where it is turned', () => {
    const css = source('index.css');
    const at = css.indexOf(':where(html[data-phone] .phone-touch) :where(.knob-body)');
    expect(at).toBeGreaterThan(-1);
    const rule = css.slice(at, css.indexOf('}', at));
    expect(rule).toContain('min-width: 44px;');
    expect(rule).toContain('min-height: 44px;');
    expect(source('components/controls/Knob.tsx')).toMatch(/className=\{?[`"'][^`"']*knob-body/);
  });

  it('the Effect pad carries the class', () => {
    expect(/data-testid="pad-bar" className="([^"]*)"/.exec(source('components/xypad/XyPadBar.tsx'))?.[1].split(' ')).toContain('phone-touch');
  });

  it('the two bars of the Launcher carry the class (its selects, Stop all, the scene name and the scene buttons were 20 to 28 px)', () => {
    const launcher = source('components/launcher/ClipLauncherView.tsx');
    for (const bar of ['top', 'scene']) {
      expect(new RegExp(`data-launcher-bar="${bar}" className="([^"]*)"`).exec(launcher)?.[1].split(' '), bar).toContain('phone-touch');
    }
    // Every control of the Launcher outside its grid of clips is in one of the two bars
    const outside = launcher.slice(launcher.indexOf('return (\n    <div className="flex-1 min-h-0 flex flex-col')).split(/data-launcher-bar="(?:top|scene)"/)[0];
    expect(outside).not.toMatch(/<(Button|CustomSelect|input)\b/);
  });

  it('the Dub Deck carries the class and is higher on a phone than the desktop cap of its panel', () => {
    const deck = /: '([^']*overflow-y-auto[^']*)' \+ BOTTOM_PANEL_MAX_HEIGHT/.exec(source('components/dub/DubDeckStrip.tsx'))?.[1].split(' ') ?? [];
    expect(deck).toContain('phone-touch');
    expect(deck).toContain('[html[data-phone]_&]:!max-h-[max(10rem,calc(100cqh-9rem))]');
  });
});
