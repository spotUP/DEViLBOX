import { describe, it, expect } from 'vitest';
import { contrastRatio } from '@/components/ui/controlColor';
import {
  formatColumnColor,
  resolveTheme,
  activeFormatThemeKey,
  themeSnapshot,
  instrumentGraphColors,
  snapToPalette,
  formatThemeRegistry,
  fileThemeKeys,
  orderThemeKeys,
  furChipThemeKeys,
  headerThemeKeys,
  vuMeterLookScale,
  pt23LookRegistry,
  type FormatThemeRegistry,
  stepAbove,
  brightest,
} from '../formatTheme';
import { modernTheme, themes, hardcoreThemes, type Theme, type ThemeColors } from '../useThemeStore';

// Test colours only: not palette data. Note colours read at 3:1 on the rows (THEME-GRID-CONTRAST), so the format note survives the contrast pass.
const filled = (fill: string): ThemeColors => ({
  ...modernTheme.colors,
  bg: fill, cellNote: fill, cellVolume: fill, trackerRowEven: fill, trackerRowOdd: fill, accent: fill,
});
const user: Theme = { id: 'user', name: 'User', colors: filled('#111111') };
const modern: Theme = { id: 'modern', name: 'Modern', colors: filled('#222222') };
const on = (keys: string[]) => ({ formatThemesEnabled: true, activeFormatKeys: keys });

const registry: FormatThemeRegistry = {
  platforms: {
    handheld: { roles: { rowBg: '#aaaaaa', rowAltBg: '#aaaaaa', note: '#bbbbbb' }, layers: { device: 'dmg', palette: ['#000000', '#ffffff'] } },
  },
  formats: {
    full: { platform: 'handheld', roles: { note: '#3c3c3c', volume: null }, layers: { treatments: ['strict'] } },
    plain: { fallback: 'user', platform: 'handheld', roles: { note: '#3c3c3c' } },
    reset: { fallback: 'modern', roles: { note: '#cccccc' } },
    caret: { roles: { cursorRowBg: '#dddddd', cursorBg: '#dd0044', cursorText: '#010101', cursorRowText: '#020202', effectParam: '#3344ff' } },
  },
};

describe('resolveTheme', () => {
  it('ships a registry whose formats all name a platform, and returns the user theme itself for an unknown format', () => {
    for (const d of Object.values(formatThemeRegistry.formats)) expect(formatThemeRegistry.platforms[d.platform ?? '']).toBeDefined();
    expect(resolveTheme(user, modern, on(['no-such-format']))).toBe(user);
  });

  it('returns the user theme itself when off, when no song is loaded, and for an unknown format', () => {
    expect(resolveTheme(user, modern, { formatThemesEnabled: false, activeFormatKeys: ['full'] }, registry)).toBe(user);
    expect(resolveTheme(user, modern, { formatThemesEnabled: true, activeFormatKeys: null }, registry)).toBe(user);
    expect(resolveTheme(user, modern, on(['nope']), registry)).toBe(user);
  });

  it('layers format over platform over user theme', () => {
    const t = resolveTheme(user, modern, on(['nope', 'FULL']), registry);
    expect(t.id).toBe('user');
    expect(t.colors.cellNote).toBe('#3c3c3c');        // format
    expect(t.colors.trackerNote).toBe('#3c3c3c');
    expect(t.colors.trackerRowEven).toBe('#aaaaaa');  // platform
    expect(t.colors.trackerRowOdd).toBe('#aaaaaa');
    expect(t.colors.cellVolume).toBe('#111111');      // null role falls back to the user theme
    expect(t.colors.bg).toBe('#111111');
    expect(t.layers).toEqual({ device: 'dmg', palette: ['#000000', '#ffffff'], treatments: ['strict'] });
  });

  it('applies the format theme by default and returns the user theme itself when the switch turns format themes off', () => {
    expect(resolveTheme(user, modern, on(['nope', 'FULL']), registry).colors.cellNote).toBe('#3c3c3c');
    expect(resolveTheme(user, modern, { ...on(['nope', 'FULL']), formatThemesEnabled: false }, registry)).toBe(user);
    expect(activeFormatThemeKey(['nope', 'FULL'], registry)).toBe('full');
    expect(activeFormatThemeKey(['nope'], registry)).toBeUndefined();
    expect(activeFormatThemeKey(null, registry)).toBeUndefined();
  });

  it('honours the fallback override', () => {
    const plain = resolveTheme(user, modern, on(['plain']), registry);
    expect(plain.colors.trackerRowEven).toBe('#111111'); // platform skipped
    expect(plain.layers?.device).toBeUndefined();
    const reset = resolveTheme(user, modern, on(['reset']), registry);
    expect(reset.colors.bg).toBe('#222222');             // Modern, not the user theme
    expect(reset.colors.cellNote).toBe('#cccccc');
  });

  it('returns a stable object for the same inputs', () => {
    expect(resolveTheme(user, modern, on(['full']), registry)).toBe(resolveTheme(user, modern, on(['full']), registry));
  });
});

describe('themeSnapshot', () => {
  it('keeps the pre-format-theme mapping for a plain theme', () => {
    const s = themeSnapshot({ ...user, colors: { ...user.colors, textSecondary: '#333333', textMuted: '#444444', accentSecondary: '#555555', trackerRowHighlight: '#101010' } });
    expect(s.textNote).toBe('#333333');
    expect(s.lineNumber).toBe('#444444');
    expect(s.lineNumberHighlight).toBe('#555555');
    expect(s.rowSecondaryHighlight).toBe('#242424');
  });

  it('uses format roles and snaps derived shades to a strict palette', () => {
    const s = themeSnapshot(resolveTheme(user, modern, on(['full']), registry));
    expect(s.textNote).toBe('#3c3c3c');
    expect(s.bg).toBe('#aaaaaa');
    expect(s.rowSecondaryHighlight).toBe('#ffffff'); // the light alt row's derived shade, snapped
    expect(snapToPalette('#f0f0f0', ['#000000', '#ffffff'])).toBe('#ffffff');
    expect(snapToPalette('#f0f0f0', undefined)).toBe('#f0f0f0');
  });
});

describe('themeSnapshot cursor roles', () => {
  it('leaves them unset for a plain theme so the grid keeps accent (glyph in inverse text on the solid caret), and carries a palette that has them', () => {
    const plain = themeSnapshot(user);
    expect([plain.cursorBg, plain.cursorText, plain.cursorRowText, plain.textEffectParam]).toEqual([undefined, user.colors.textInverse, undefined, undefined]);
    const s = themeSnapshot(resolveTheme(user, modern, on(['caret']), registry));
    expect([s.cursorBg, s.cursorText, s.cursorRowText, s.textEffectParam]).toEqual(['#dd0044', '#010101', '#020202', '#3344ff']);
  });
  it('draws the edit-row band in the palette cursor-row colour, not the user theme glow', () => {
    const reg: FormatThemeRegistry = { platforms: {}, formats: { bar: { roles: { cursorRowBg: '#1a4d80' } } } };
    expect(themeSnapshot(resolveTheme(user, modern, on(['bar']), reg)).rowCurrent).toBe('#1a4d80');
  });
  it('gives every app theme a solid bar that differs from the rows', () => {
    for (const t of [...themes, ...hardcoreThemes]) {
      const s = themeSnapshot(t);
      expect(s.rowCurrent, t.id).toMatch(/^#[0-9a-f]{6}$/i);
      expect([s.bg, s.rowNormal, s.rowHighlight, s.rowSecondaryHighlight], t.id).not.toContain(s.rowCurrent);
    }
  });
  it('gives every format look a solid bar that differs from the plain rows', () => {
    for (const key of Object.keys(formatThemeRegistry.formats)) {
      const s = themeSnapshot(resolveTheme(modernTheme, modernTheme, on([key])));
      expect(s.rowCurrent, key).toMatch(/^#[0-9a-f]{6}$/i);
      expect([s.bg, s.rowNormal].map(c => c.toLowerCase()), key).not.toContain(s.rowCurrent.toLowerCase());
    }
  });
  it('shows the caret box on the edit-row bar in every format look (StarTrekker, PreTracker, klystrack)', () => {
    const bad: string[] = [];
    for (const reg of [formatThemeRegistry, pt23LookRegistry()]) {
      for (const key of Object.keys(reg.formats)) {
        const s = themeSnapshot(resolveTheme(modernTheme, modernTheme, on([key]), reg));
        if ((s.cursorBg ?? s.accent).toLowerCase() === s.rowCurrent.toLowerCase()) bad.push(key);
      }
    }
    expect(bad).toEqual([]);
  });
});

describe('themeSnapshot edit-row bar bevel', () => {
  const bevelOf = (key: string, reg = pt23LookRegistry()) => themeSnapshot(resolveTheme(modernTheme, modernTheme, on([key]), reg)).rowBevel;
  const keyOf = (platform: string) => Object.entries(pt23LookRegistry().formats).find(([, d]) => d.platform === platform)![0];

  it('raises the bar in the ProTracker 2.3 look', () => {
    expect(bevelOf(keyOf('protracker-2-3-devilbox-layout'))).toEqual({ light: expect.any(String), dark: expect.any(String) });
  });
  it('raises the bar in the MusicLine look with its button bevel, in the button face tone', () => {
    expect(bevelOf('musicline')).toEqual({ light: '#e6e6e6', dark: '#7f7f7f' });
  });
  it('lights the bar from the top right in the OctaMED look', () => {
    expect(bevelOf(keyOf('octamed'))?.topRight).toBe(true);
  });
  it('leaves flat looks and flat app themes without a bevel', () => {
    for (const key of Object.keys(formatThemeRegistry.formats)) {
      const t = resolveTheme(modernTheme, modernTheme, on([key]));
      if (t.layers?.treatments?.includes('flat') && !t.layers.cssVars?.['--ft-bar-light']) expect(themeSnapshot(t).rowBevel, key).toBeUndefined();
    }
    expect(themeSnapshot(modernTheme).rowBevel).toBeUndefined();
  });
  it('raises the bar in the bevelled app themes', () => {
    const bevelled = [...themes, ...hardcoreThemes].filter(t => t.colors.buttonStyle === 'beveled');
    expect(bevelled.length).toBeGreaterThan(0);
    for (const t of bevelled) expect(themeSnapshot(t).rowBevel, t.id).toEqual({ light: t.colors.borderLight, dark: t.colors.border });
  });
});

describe('instrumentGraphColors', () => {
  it('falls back to existing tokens and takes format overrides', () => {
    expect(instrumentGraphColors(user).line).toBe('#111111');
    expect(instrumentGraphColors({ ...user, colors: { ...user.colors, graphLine: '#dddddd' } }).line).toBe('#dddddd');
  });
});

describe('format chrome', () => {
  const chromeRegistry: FormatThemeRegistry = {
    platforms: {},
    formats: {
      bars: { roles: { channelHeaderBg: '#113355', channelHeaderText: '#ffffff', cursorBg: '#aaccee', cursorText: '#000000', note: '#aaccee', instrument: '#00ff00' } },
      measured: { roles: { cursorBg: '#888888' }, chrome: { panel: '#888888', bevelLight: '#bbbbbb', bevelDark: '#555555', text: '#000000' } },
    },
  };

  it('derives panel, text, accent and VU tokens from the palette', () => {
    const c = resolveTheme(user, modern, on(['bars']), chromeRegistry).colors;
    expect([c.bgSecondary, c.bg, c.text, c.accent, c.vuMeter, c.textInverse]).toEqual(['#113355', '#0b2d4f', '#ffffff', '#aaccee', '#aaccee', '#000000']);
    const m = resolveTheme(user, modern, on(['measured']), chromeRegistry).colors;
    // Borders start as the panel's tonal bevel (#5f5f5f / #969696), then stepped until they read on every panel.
    expect([m.border, m.borderLight, m.vuMeter]).toEqual(['#585858', '#b8b8b8', '#888888']);
    // A caret the colour of the panel is no accent: the user accent (#111111) stays, darkened until it reads on the grey panels.
    expect(m.accent).toBe('#090909');
  });

  it('leaves chrome alone without a panel and text pair', () => {
    const c = resolveTheme(user, modern, on(['caret']), registry).colors;
    expect(c.bgSecondary).toBe(user.colors.bgSecondary);
    expect(c.vuMeter).toBe('#dd0044');
  });

  it('gives format-editor columns the palette colour only while a palette is active', () => {
    const themed = resolveTheme(user, modern, on(['bars']), chromeRegistry);
    expect(formatColumnColor(themed, { key: 'note', type: 'note' })).toBe('#aaccee');
    expect(formatColumnColor(themed, { key: 'instrument', type: 'hex' })).toBe('#00ff00');
    expect(formatColumnColor(user, { key: 'note', type: 'note' })).toBeUndefined();
  });
});

describe('song theme keys: the editor that wrote the file beats the sound chip', () => {
  const NES = furChipThemeKeys(8); // FurnaceDispatchPlatform.NES
  const pick = (name: string, nameKey: string, furnaceLoaded: boolean) =>
    formatThemeRegistry.formats[activeFormatThemeKey(orderThemeKeys(NES, [], fileThemeKeys(nameKey, name, furnaceLoaded)))!]?.platform;

  it('a FamiTracker .ftm (Furnace loader) gets the FamiTracker card, not Face the Music', () => {
    expect(pick('kremlantis_vrc7.ftm', 'faceTheMusic', true)).toBe('famitracker');
    expect(pick('rock.ftm', 'faceTheMusic', false)).toBe('face-the-music');
  });

  it('.0cc and .dnm get the FamiTracker card even when a chip key has a card', () => {
    const registry: FormatThemeRegistry = { ...formatThemeRegistry, formats: { ...formatThemeRegistry.formats, 'fur.chip8': { platform: 'famicom' } } };
    for (const name of ['a.0cc', 'a.dnm', 'a.ftm']) {
      const keys = orderThemeKeys(NES, [], fileThemeKeys(name.endsWith('.ftm') ? 'faceTheMusic' : 'famitracker', name, true));
      expect(registry.formats[activeFormatThemeKey(keys, registry)!].platform).toBe('famitracker');
    }
  });

  it('a Renoise .xrns gets the Renoise card with the colours the design card draws', () => {
    expect(pick('song.xrns', 'xrns', false)).toBe('renoise');
    // index.html Renoise card: bg, vol, fx, head.
    expect(formatThemeRegistry.platforms.renoise.roles).toMatchObject({ rowBg: '#151515', volume: '#d4ce2a', effect: '#fd9715', channelHeaderBg: '#3d3d3d' });
  });

  it('fur and vgm stay keyed by chip first', () => {
    expect(orderThemeKeys(['fur.chip8'], [], fileThemeKeys('fur', 'a.fur', true))[0]).toBe('fur.chip8');
    expect(orderThemeKeys(['vgm.x'], [], fileThemeKeys('vgm', 'a.vgm', false))[0]).toBe('vgm.x');
    expect(orderThemeKeys(['fur.chip8'], [], [])).toEqual(['fur.chip8']);
  });
});

describe('furChipThemeKeys discriminators', () => {
  it('an AY chip on the Vectrex clock gets fur.chip17.vectrex first; other AY clocks stay generic', () => {
    expect(furChipThemeKeys(17, 'clockSel=4\nchipType=0\n')).toEqual(['fur.chip17.vectrex', 'fur.chip17']);
    expect(furChipThemeKeys(17, 'chipType=0\nclockSel=0\n')).toEqual(['fur.chip17']);
    expect(furChipThemeKeys(17, 'clockSel=40\n')).toEqual(['fur.chip17']);
  });
  it('the Vectrex key resolves to the Vectrex card', () => {
    expect(formatThemeRegistry.formats['fur.chip17.vectrex']?.platform).toBe('vectrex');
  });
});

describe('vuMeterLookScale', () => {
  it('keeps the modern look (no bitmap font, 24-unit row) at 1', () => {
    expect(vuMeterLookScale(undefined)).toBe(1);
    expect(vuMeterLookScale({ cellPx: 8 })).toBe(1);
  });
  it('scales a Topaz look (cellPx 8, rowPx 8 = 10-unit row) by 10/24', () => {
    expect(vuMeterLookScale({ cellPx: 8, rowPx: 8 })).toBeCloseTo(10 / 24);
  });
});

describe('OctaMED MMD1 song theme', () => {
  // funky nightmare.mmd1: the keys useFormatStore builds from the file name and its 'MMD1' header.
  const header = new TextEncoder().encode('MMD1').buffer;
  const fileKeys = fileThemeKeys('med', 'funky nightmare.mmd1', false);
  const keys = orderThemeKeys([], headerThemeKeys('med', header), fileKeys);
  const theme = resolveTheme(modernTheme, modernTheme, on(keys));
  it('loads the OctaMED card for an MMD1 song', () => {
    expect(formatThemeRegistry.formats[activeFormatThemeKey(keys) ?? '']?.platform).toBe('octamed');
    expect(theme.colors.bgSecondary).toBe('#9999aa');
  });
  it('takes the v4 pen-swap black as the primary colour, not the red cursor pen', () => {
    // v4 highlights by pen swap (black on SHINE); no hue reaches 4.5:1 on the #9999aa panel (red was fitted to #470000).
    expect(theme.colors.accent).toBe('#000000');
    expect(theme.colors.textInverse).toBe('#cccccc');
    expect(theme.colors.vuMeter).toBe('#e4b4b8');
    expect(theme.colors.trackerCursorBg).toBe('#ff0000');
  });
});

describe('muted text of a format look', () => {
  it('reads at 4.5:1 on the panels in every look, while the grid keeps the dim empty-cell colour', () => {
    const low: string[] = [];
    for (const reg of [formatThemeRegistry, pt23LookRegistry()]) {
      for (const key of Object.keys(reg.formats)) {
        const t = resolveTheme(modernTheme, modernTheme, on([key]), reg);
        if (contrastRatio(t.colors.textMuted, t.colors.bgSecondary) < 4.5) low.push(key);
        expect(themeSnapshot(t).textMuted, key).toBe(t.colors.cellEmpty);
      }
    }
    expect(low).toEqual([]);
  });
});

describe('button face against a lifted panel (owner 2026-12-20: "the buttons can not be darker than the bg")', () => {
  const look = (key: string) => resolveTheme(modernTheme, modernTheme, { formatThemesEnabled: true, activeFormatKeys: [key] }, formatThemeRegistry);
  it('lifts the Syntracker button with its panel, blue tint kept', () => {
    const t = look('uade_synmod');
    const face = t.layers!.cssVars!['--ft-btn-bg']!;
    expect(brightest(face)).toBeGreaterThan(brightest(t.colors.bgSecondary));
    expect(parseInt(face.slice(5, 7), 16)).toBeGreaterThan(parseInt(face.slice(1, 3), 16));
  });
  it('keeps a button the look itself draws darker than its panel', () => {
    expect(stepAbove('#383a37', '#a69255', '#a69255')).toBe('#383a37');
  });
});
