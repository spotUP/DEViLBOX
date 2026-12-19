/**
 * Owner 2026-12-19: "i think their is audio/visual desync" (mdat.hbtitle).
 *
 * Cause: the row timeline was stamped with each report's render time and read on the display clock, whose stamps
 * are heard times (render time + output latency), so the columns ran one output latency ahead of the sound and of
 * the note flashes; and the pattern was drawn from the newest report, not from the report the rows came from.
 *
 * Now the route stamps a report with its heard time and the frame reads rows and pattern from the same report
 * (createTfmxRowTimeline.patternAt). This pins the timeline part: a frame at heard time t shows the row and the
 * pattern of the report rendered one latency earlier, and at a step change both switch in the same frame.
 */
import { describe, it, expect } from 'vitest';
import { createTfmxRowTimeline } from '@/engine/tfmx/tfmxPlayPosition';

describe('TFMX: the pattern drawn is the one of the rows drawn', () => {
  const LATENCY = 0.04, REPORT = 1024 / 44100, TICK = 0.1;
  // Reports every 1024 samples: pattern 0 runs rows 0..1 for 20 reports, then pattern 1 starts at row 0.
  const timeline = createTfmxRowTimeline();
  const rendered: { at: number; pattern: number; row: number }[] = [];
  for (let i = 0; i < 40; i++) {
    const at = i * REPORT, pattern = i < 20 ? 0 : 1, row = ((i < 20 ? i : i - 20) * REPORT) / TICK;
    rendered.push({ at, pattern, row });
    timeline.push(at + LATENCY, (row % 1), TICK, (ahead) => [row + ahead], pattern);
  }

  it('a frame shows the report rendered one output latency before it', () => {
    for (const r of rendered.slice(0, 39)) {
      const t = r.at + LATENCY + REPORT / 4;
      expect(timeline.patternAt(t)).toBe(r.pattern);
      expect(timeline.rowsAt(t)[0]).toBeCloseTo(r.row + REPORT / 4 / TICK, 6);
    }
  });

  it('the newest report is not shown until it is heard', () => {
    const fresh = createTfmxRowTimeline();
    fresh.push(0 + LATENCY, 0, TICK, () => [0], 0);
    fresh.push(1 + LATENCY, 0, TICK, () => [0], 1);
    expect(fresh.patternAt(1)).toBe(0);
    expect(fresh.patternAt(1 + LATENCY)).toBe(1);
  });

  it('no pattern before the first report', () => {
    expect(createTfmxRowTimeline().patternAt(0)).toBeUndefined();
  });
});
