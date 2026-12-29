import { describe, expect, it, vi } from 'vitest';
import { createRevealGate, RESTORE_PART } from '../revealGate';

function makeGate() {
  const onReveal = vi.fn<(missed: string[]) => void>();
  let fire: () => void = () => {};
  const gate = createRevealGate({ timeoutMs: 4000, onReveal, setTimer: (fn) => { fire = fn; } });
  return { gate, onReveal, timeout: () => fire() };
}

describe('revealGate', () => {
  it('reveals once every expected part has reported', () => {
    const { gate, onReveal } = makeGate();
    gate.expect('app');
    gate.expect('pattern-grid');
    gate.report('app');
    expect(onReveal).not.toHaveBeenCalled();
    gate.report('pattern-grid');
    expect(onReveal).toHaveBeenCalledWith([]);
    expect(gate.revealed).toBe(true);
  });

  it('counts a part expected twice', () => {
    const { gate, onReveal } = makeGate();
    gate.expect('lazy-panel');
    gate.expect('lazy-panel');
    gate.report('lazy-panel');
    expect(onReveal).not.toHaveBeenCalled();
    gate.report('lazy-panel');
    expect(onReveal).toHaveBeenCalledTimes(1);
  });

  it('ignores a report for a part never expected', () => {
    const { gate, onReveal } = makeGate();
    gate.expect('app');
    gate.report('pattern-grid');
    expect(onReveal).not.toHaveBeenCalled();
  });

  it('reveals at the ceiling and names the parts that missed it', () => {
    const { gate, onReveal, timeout } = makeGate();
    gate.expect('app');
    gate.expect('pattern-grid');
    gate.report('app');
    timeout();
    expect(onReveal).toHaveBeenCalledWith(['pattern-grid']);
    gate.report('pattern-grid');
    expect(onReveal).toHaveBeenCalledTimes(1);
  });

  // The restore replaces the song and empties the undo history: an edit made on an app shown before it was lost.
  it('holds past the ceiling while the session restore runs, and shows when it ends', () => {
    const { gate, onReveal, timeout } = makeGate();
    gate.expect(RESTORE_PART);
    gate.expect('pattern-grid');
    timeout();
    expect(onReveal).not.toHaveBeenCalled();
    gate.report(RESTORE_PART);
    expect(onReveal).toHaveBeenCalledWith(['pattern-grid']);
  });

  it('shows at the last limit when the session restore hangs', () => {
    const { gate, onReveal, timeout } = makeGate();
    gate.expect(RESTORE_PART);
    timeout();
    timeout();
    expect(onReveal).toHaveBeenCalledWith([RESTORE_PART]);
  });

  it('is ready only when the late part reports, not at the ceiling', () => {
    const onReady = vi.fn();
    let ceiling: () => void = () => {};
    const gate = createRevealGate({ timeoutMs: 4000, onReveal: () => {}, onReady, setTimer: (fn) => { ceiling = fn; } });
    gate.expect('app');
    gate.expect('pattern-grid');
    gate.report('app');
    ceiling();
    expect(gate.revealed).toBe(true);
    expect(onReady).not.toHaveBeenCalled();
    gate.report('pattern-grid');
    expect(onReady).toHaveBeenCalledTimes(1);
  });

  it('ignores parts expected after the reveal', () => {
    const { gate, onReveal, timeout } = makeGate();
    gate.expect('app');
    gate.report('app');
    gate.expect('late');
    timeout();
    expect(onReveal).toHaveBeenCalledTimes(1);
  });
});
