// Regression: exporters read loopEnd <= loopStart (0/0, SampleConfig "whole sample") as no loop, and some wrote a loop the switch had turned off.
import { expect, it } from 'vitest';
import { exportLoopPoints } from '../exportLoopPoints';

it('a whole-sample loop (0/0) exports as start 0, end = sample length', () => {
  expect(exportLoopPoints({ loop: true, loopStart: 0, loopEnd: 0 }, 1000)).toEqual({ loopStart: 0, loopEnd: 1000 });
});

it('an end before the start loops to the sample end', () => {
  expect(exportLoopPoints({ loop: true, loopStart: 200, loopEnd: 100 }, 1000)).toEqual({ loopStart: 200, loopEnd: 1000 });
});

it('a set loop exports as set', () => {
  expect(exportLoopPoints({ loop: true, loopStart: 10, loopEnd: 100 }, 1000)).toEqual({ loopStart: 10, loopEnd: 100 });
});

it('a loop switched off stays off, whatever the points say', () => {
  expect(exportLoopPoints({ loop: false, loopStart: 0, loopEnd: 1000 }, 1000)).toEqual({ loopStart: 0, loopEnd: 0 });
  expect(exportLoopPoints(undefined, 1000)).toEqual({ loopStart: 0, loopEnd: 0 });
});
