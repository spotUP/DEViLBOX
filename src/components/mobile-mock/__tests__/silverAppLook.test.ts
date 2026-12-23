import { describe, it, expect } from 'vitest';
import { lightRig } from '../hardwareLight';
import { silverContrast, silverTheme } from '../silverAppLook';

const BODY_TEXT = ['text', 'textSecondary', 'textMuted', 'cellNote'];

describe('silver app look contrast', () => {
  for (const [name, light, color] of [['day', 'day', null], ['night', 'night', null], ['night, red lamp', 'colour', '#ff4040'], ['night, blue lamp', 'colour', '#4060ff']] as const) {
    it(`${name}: body text reads at 4.5:1 or more on every surface`, () => {
      const rows = silverContrast(silverTheme(light, color), light === 'day' ? null : lightRig(color));
      if (process.env.SILVER_CONTRAST_REPORT) console.log(name, rows.filter((row) => row.ratio < 4.5).map((row) => `${row.text} on ${row.surface} ${row.ratio.toFixed(2)}`).join('\n'), '\nmin', Math.min(...rows.map((row) => row.ratio)).toFixed(2), 'of', rows.length);
      for (const row of rows.filter((candidate) => BODY_TEXT.includes(candidate.text))) expect(row.ratio, `${row.text} on ${row.surface}`).toBeGreaterThanOrEqual(4.5);
      // SILVER-FULL-UI-MATCH: at night the accent print was 2.27 to 4.36 under the pool; it is lifted for the lamp in use.
      if (light !== 'day') for (const row of rows.filter((candidate) => !BODY_TEXT.includes(candidate.text) && !candidate.text.startsWith('cell') && !candidate.surface.startsWith('tracker'))) expect(row.ratio, `${row.text} on ${row.surface}`).toBeGreaterThanOrEqual(4.5);
    });
  }

  it('day: accent, warning, error and success print reads at 4.5:1 or more on every surface', () => {
    const rows = silverContrast(silverTheme('day'), null).filter((row) => !BODY_TEXT.includes(row.text));
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) expect(row.ratio, `${row.text} on ${row.surface}`).toBeGreaterThanOrEqual(4.5);
  });
});
