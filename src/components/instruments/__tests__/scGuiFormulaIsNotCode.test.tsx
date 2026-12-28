/** A slider of a SuperCollider instrument sends the value its formula gives; the formula is never run as page code. */
import { it, expect, vi, afterEach } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { parseSCGui } from '@engine/sc/scGuiParser';
import { SCGuiRenderer } from '../SCGuiRenderer';

const g = globalThis as unknown as { __ran?: number };
afterEach(() => { cleanup(); delete g.__ran; });

const moveSlider = (formula: string) => {
  const sent = vi.fn();
  const gui = parseSCGui(`w = Window("x", Rect(0, 0, 200, 100));\nsldr = Slider(w, Rect(10, 10, 100, 20)).action_({ s.sendMsg("n_set", ~node, 'freq', ${formula}); });\nw.front;`);
  const { container } = render(<SCGuiRenderer gui={gui} onParamChange={sent} />);
  fireEvent.change(container.querySelector('input[type="range"]')!, { target: { value: '0.5' } });
  return sent;
};

it('sends the calculated value', () => {
  expect(moveSlider('((sldr.value)*(10000-50))+50')).toHaveBeenCalledWith('freq', 5025);
});

it('does not run a formula that is code, and sends nothing', () => {
  const sent = moveSlider('(globalThis.__ran = 1, sldr.value)');
  expect(g.__ran).toBeUndefined();
  expect(sent).not.toHaveBeenCalled();
});
