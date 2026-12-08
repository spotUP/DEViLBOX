import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { useUIStore } from '@stores/useUIStore';
import { SongOrderMatrix } from '@/components/shared/SongOrderMatrix';

/**
 * "the matrix editor needs to be collapsible like the dub bus to leave more room for pattern editing
 * but it should collapse upwards" (2026-12-08).
 */
describe('the order matrix above the pattern editor collapses upward', () => {
  it('starts expanded and toggles through one shared store flag', () => {
    expect(useUIStore.getState().orderMatrixCollapsed).toBe(false);
    useUIStore.getState().toggleOrderMatrixCollapsed();
    expect(useUIStore.getState().orderMatrixCollapsed).toBe(true);
    useUIStore.getState().toggleOrderMatrixCollapsed();
    expect(useUIStore.getState().orderMatrixCollapsed).toBe(false);
  });

  it('collapsed, only the handle is left, with an expand button', () => {
    const html = renderToStaticMarkup(
      <SongOrderMatrix label="Orders" formatColumns={[]} formatChannels={[]} collapsed onToggleCollapse={() => {}} />,
    );
    expect(html).toContain('title="Expand Orders"');
    expect(html).not.toContain('[expand]');
  });

  it('expanded, the handle sits on the bottom edge, under the matrix', () => {
    const src = readFileSync(join(process.cwd(), 'src/components/shared/SongOrderMatrix.tsx'), 'utf-8');
    const expanded = src.slice(src.indexOf('// ── Expanded state'));
    expect(expanded.indexOf('{handle}')).toBeGreaterThan(expanded.indexOf('<PatternEditorCanvas'));
    expect(src).not.toContain('[collapse]');
  });

  it('every view with a matrix above the pattern editor reads the shared flag', () => {
    for (const f of [
      'hively/HivelyView', 'tfmx/TFMXView', 'suntronic/SunTronicView', 'furnace/FurnaceView', 'gtultra/GTUltraView',
      'shared/SongPositionTable', 'klystrack/KlysPositionEditor', 'tracker/MusicLineTrackTableEditor',
    ]) {
      const src = readFileSync(join(process.cwd(), `src/components/${f}.tsx`), 'utf-8');
      expect(src, f).toContain('toggleOrderMatrixCollapsed');
    }
  });
});
