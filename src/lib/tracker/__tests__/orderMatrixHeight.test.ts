import { describe, it, expect } from 'vitest';
import {
  clampDawBottomPanelHeight, clampDubDeckUserHeight, clampOrderMatrixHeight, DUB_DECK_MIN_HEIGHT,
  GT_STUDIO_TABLE_MIN_HEIGHT, GT_STUDIO_TABLE_DEFAULT_SHARE, gtStudioTableRenderHeight, DAW_BOTTOM_PANEL_DEFAULT_HEIGHT, DAW_BOTTOM_PANEL_MIN_HEIGHT,
  ORDER_MATRIX_DEFAULT_HEIGHT, ORDER_MATRIX_MIN_HEIGHT, clampSidePanelWidth, clampSidePanelWidths, EDITOR_MIN_WIDTH, SIDE_PANEL_MIN_WIDTH, PATTERN_EDITOR_MIN_HEIGHT, resizeStartHeight,
} from '../orderMatrixHeight';
import { useUIStore } from '@stores/useUIStore';

describe('order matrix height', () => {
  it('clamps to the matrix minimum and leaves the pattern editor its minimum', () => {
    expect(clampOrderMatrixHeight(10)).toBe(ORDER_MATRIX_MIN_HEIGHT);
    expect(clampOrderMatrixHeight(900, 700)).toBe(700 - PATTERN_EDITOR_MIN_HEIGHT);
    expect(clampOrderMatrixHeight(333.4, 700)).toBe(333);
  });

  it('reads garbage as the default', () => {
    expect(clampOrderMatrixHeight(undefined)).toBe(ORDER_MATRIX_DEFAULT_HEIGHT);
    expect(clampOrderMatrixHeight('300')).toBe(ORDER_MATRIX_DEFAULT_HEIGHT);
    expect(clampOrderMatrixHeight(Number.NaN)).toBe(ORDER_MATRIX_DEFAULT_HEIGHT);
  });

  it('is persisted, clamped on write and on read', () => {
    const { setOrderMatrixHeight } = useUIStore.getState();
    setOrderMatrixHeight(5000, 600);
    expect(useUIStore.getState().orderMatrixHeight).toBe(600 - PATTERN_EDITOR_MIN_HEIGHT);

    const opts = useUIStore.persist.getOptions();
    const saved = opts.partialize!(useUIStore.getState()) as Record<string, unknown>;
    expect(saved.orderMatrixHeight).toBe(600 - PATTERN_EDITOR_MIN_HEIGHT);

    const current = useUIStore.getState();
    expect(opts.merge!({ orderMatrixHeight: 2 }, current).orderMatrixHeight).toBe(ORDER_MATRIX_MIN_HEIGHT);
    expect(opts.merge!({}, current).orderMatrixHeight).toBe(current.orderMatrixHeight);
    setOrderMatrixHeight(ORDER_MATRIX_DEFAULT_HEIGHT);
  });

  it('starts a drag from the rendered height, the stored one only when unmeasured', () => {
    // A short column holds a stored 400 at 250: the drag starts at 250, so the first move does not jump.
    expect(resizeStartHeight(400, 250)).toBe(250);
    expect(resizeStartHeight(400, 400)).toBe(400);
    expect(resizeStartHeight(400, 0)).toBe(400);
    expect(resizeStartHeight(400, undefined)).toBe(400);
  });
});

describe('GoatTracker Ultra DAW bottom panel height', () => {
  it('clamps to its minimum and leaves the piano roll its minimum', () => {
    expect(clampDawBottomPanelHeight(10)).toBe(DAW_BOTTOM_PANEL_MIN_HEIGHT);
    expect(clampDawBottomPanelHeight(900, 500)).toBe(500 - PATTERN_EDITOR_MIN_HEIGHT);
    expect(clampDawBottomPanelHeight(undefined)).toBe(DAW_BOTTOM_PANEL_DEFAULT_HEIGHT);
  });

  it('is persisted, clamped on write and on read', () => {
    const { setGtDawBottomPanelHeight } = useUIStore.getState();
    setGtDawBottomPanelHeight(5000, 400);
    expect(useUIStore.getState().gtDawBottomPanelHeight).toBe(400 - PATTERN_EDITOR_MIN_HEIGHT);

    const opts = useUIStore.persist.getOptions();
    const saved = opts.partialize!(useUIStore.getState()) as Record<string, unknown>;
    expect(saved.gtDawBottomPanelHeight).toBe(400 - PATTERN_EDITOR_MIN_HEIGHT);

    const current = useUIStore.getState();
    expect(opts.merge!({ gtDawBottomPanelHeight: 2 }, current).gtDawBottomPanelHeight).toBe(DAW_BOTTOM_PANEL_MIN_HEIGHT);
    // Settings saved before the field existed read as the default.
    expect(opts.merge!({}, { ...current, gtDawBottomPanelHeight: DAW_BOTTOM_PANEL_DEFAULT_HEIGHT }).gtDawBottomPanelHeight)
      .toBe(DAW_BOTTOM_PANEL_DEFAULT_HEIGHT);
    setGtDawBottomPanelHeight(DAW_BOTTOM_PANEL_DEFAULT_HEIGHT);
  });
});

describe('GoatTracker Ultra Studio table height', () => {
  it('follows the default share until dragged, then the dragged height; the designer keeps its minimum', () => {
    expect(gtStudioTableRenderHeight(null, 600)).toBe(Math.floor(600 * GT_STUDIO_TABLE_DEFAULT_SHARE));
    expect(gtStudioTableRenderHeight(300, 600)).toBe(300);
    expect(gtStudioTableRenderHeight(900, 600)).toBe(600 - PATTERN_EDITOR_MIN_HEIGHT);
    expect(gtStudioTableRenderHeight(5, 600)).toBe(GT_STUDIO_TABLE_MIN_HEIGHT);
  });

  it('is persisted, clamped on write and on read, and resets to null', () => {
    const { setGtStudioTableHeight } = useUIStore.getState();
    setGtStudioTableHeight(5000, 500);
    expect(useUIStore.getState().gtStudioTableHeight).toBe(500 - PATTERN_EDITOR_MIN_HEIGHT);
    const opts = useUIStore.persist.getOptions();
    const saved = opts.partialize!(useUIStore.getState()) as Record<string, unknown>;
    expect(saved.gtStudioTableHeight).toBe(500 - PATTERN_EDITOR_MIN_HEIGHT);
    const current = useUIStore.getState();
    expect(opts.merge!({ gtStudioTableHeight: 2 }, current).gtStudioTableHeight).toBe(GT_STUDIO_TABLE_MIN_HEIGHT);
    expect(opts.merge!({ gtStudioTableHeight: 'x' }, current).gtStudioTableHeight).toBeNull();
    setGtStudioTableHeight(null);
    expect(useUIStore.getState().gtStudioTableHeight).toBeNull();
  });
});

describe('macro and modulator panel dragged height', () => {
  it('keeps a minimum, is persisted, drops a broken stored value and resets to null', () => {
    const { setModulationPanelHeight } = useUIStore.getState();
    setModulationPanelHeight(5);
    expect(useUIStore.getState().modulationPanelHeight).toBe(60);
    setModulationPanelHeight(321.6);
    const opts = useUIStore.persist.getOptions();
    expect((opts.partialize!(useUIStore.getState()) as Record<string, unknown>).modulationPanelHeight).toBe(322);
    expect(opts.merge!({ modulationPanelHeight: 'x' }, useUIStore.getState()).modulationPanelHeight).toBeNull();
    setModulationPanelHeight(null);
    expect(useUIStore.getState().modulationPanelHeight).toBeNull();
  });
});

describe('Dub Deck dragged height', () => {
  it('is null (content height) until dragged, clamped to its minimum, persisted, and resets to null', () => {
    expect(clampDubDeckUserHeight(undefined)).toBeNull();
    expect(clampDubDeckUserHeight(10)).toBe(DUB_DECK_MIN_HEIGHT);
    const { setDubDeckUserHeight } = useUIStore.getState();
    setDubDeckUserHeight(321.6);
    expect(useUIStore.getState().dubDeckUserHeight).toBe(322);
    const opts = useUIStore.persist.getOptions();
    expect((opts.partialize!(useUIStore.getState()) as Record<string, unknown>).dubDeckUserHeight).toBe(322);
    expect(opts.merge!({ dubDeckUserHeight: 'x' }, useUIStore.getState()).dubDeckUserHeight).toBeNull();
    setDubDeckUserHeight(null);
    expect(useUIStore.getState().dubDeckUserHeight).toBeNull();
  });
});

describe('side panel widths', () => {
  it('clamps to the panel minimum and leaves the editor its width', () => {
    expect(clampSidePanelWidth('sf2OrderMatrix', 10)).toBe(SIDE_PANEL_MIN_WIDTH.sf2OrderMatrix);
    expect(clampSidePanelWidth('instrumentList', 900, 1000)).toBe(1000 - EDITOR_MIN_WIDTH);
    expect(clampSidePanelWidth('maxTraxControls', 300.4, 1000)).toBe(300);
  });

  it('drops unknown ids and bad values from persisted widths', () => {
    expect(clampSidePanelWidths({ instrumentList: 20, bogus: 300, sf2OrderMatrix: 'x' })).toEqual({ instrumentList: SIDE_PANEL_MIN_WIDTH.instrumentList });
    expect(clampSidePanelWidths(null)).toEqual({});
  });
});
