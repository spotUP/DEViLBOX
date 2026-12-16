/**
 * Owner 2026-12-16: the FT2 panel's Position is the one order-position control. CheeseCutter and SID Factory II
 * keep their edit position in their own store, so FT2 Position writes that store, and the views lost their
 * Prev / Next buttons, position readout and channel count readout.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setFormatOrderCursor } from '../formatOrderPosition';
import { useCheeseCutterStore } from '@stores/useCheeseCutterStore';
import { useSF2Store } from '@stores/useSF2Store';

const src = (p: string) => readFileSync(resolve(__dirname, '../../../', p), 'utf8');

describe('FT2 Position owns the CheeseCutter and SID Factory II order position', () => {
  it('writes the format store that owns the position, and nothing for other formats', () => {
    useCheeseCutterStore.setState({ orderCursor: 0 });
    useSF2Store.setState({ orderCursor: 0 });
    setFormatOrderCursor('cheesecutter', 4);
    setFormatOrderCursor('sidfactory2', 7);
    setFormatOrderCursor('classic', 9);
    expect(useCheeseCutterStore.getState().orderCursor).toBe(4);
    expect(useSF2Store.getState().orderCursor).toBe(7);
  });

  it('the FT2 toolbar routes Position through the format store', () => {
    const ft2 = src('components/tracker/FT2Toolbar/FT2Toolbar.tsx');
    expect(ft2).toMatch(/setFormatOrderCursor\(editorMode, newPos\)/);
    expect(ft2).toMatch(/useFormatOrderCursor\(editorMode\)/);
  });

  it('the CheeseCutter and SID Factory II views carry no Prev / Next, position or channel readout', () => {
    for (const view of ['components/cheesecut/CheeseCutterView.tsx', 'components/sidfactory2/SF2View.tsx']) {
      const s = src(view);
      expect(s).not.toMatch(/handlePrevPos|handleNextPos|\{orderCursor \+ 1\}\/\{maxOlLen\}/);
      expect(s).not.toMatch(/>3ch<|\{trackCount\}ch/);
    }
  });
});
