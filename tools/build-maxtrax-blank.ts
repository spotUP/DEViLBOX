/**
 * Regenerate public/templates/maxtrax.mxtx: the MaxTrax New Song blank.
 *
 * MaxTrax has no editor of its own we can run, so the blank is a real module with its note events removed:
 * contraptionzack-march.mxtx keeps its header (tempo, flags), sample bank and every non-note event (controllers,
 * end marker) at their original absolute ticks. startTime is a delta, so the remaining events are re-timed.
 * Encoded with encodeMaxTrax, the same writer the native export uses.
 * Run: npx tsx tools/build-maxtrax-blank.ts
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { parseMaxTrax, encodeMaxTrax } from '../src/lib/import/formats/maxtrax/maxtraxFormat';
import { absoluteTicksOf } from '../src/lib/maxtrax/maxtraxGrid';

const SRC = 'public/data/songs/maxtrax/contraptionzack-march.mxtx';
const OUT = 'public/templates/maxtrax.mxtx';

const data = parseMaxTrax(readFileSync(SRC));
data.scores = data.scores.map((score) => {
  const abs = absoluteTicksOf(score);
  let prev = 0;
  const events = score.events.flatMap((ev, i) => {
    if (ev.command <= 0x7f) return [];
    const kept = { ...ev, startTime: abs[i] - prev };
    prev = abs[i];
    return [kept];
  });
  return { events };
});
writeFileSync(OUT, encodeMaxTrax(data));
console.log(`${OUT}: ${data.scores.map((s) => s.events.length).join('/')} events per score, no notes`);
