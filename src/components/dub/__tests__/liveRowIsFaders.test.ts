import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** T21-LIVE-ROW-SLIDERS (owner 2026-11-28): FX WET, INTENSITY, VINYL, ECHO and mic gain are horizontal Faders. */
const DECK = readFileSync(join(process.cwd(), 'src/components/dub/DubDeckStrip.tsx'), 'utf-8');
const start = DECK.indexOf('Mic controls');
const ROW = DECK.slice(start, DECK.indexOf('SHAPE</span>', start));

describe('the live row is horizontal Faders', () => {
  it('has no raw range input and five horizontal Faders', () => {
    expect(start).toBeGreaterThan(-1);
    expect(ROW).not.toContain('type="range"');
    expect((ROW.match(/<Fader\s+orientation="horizontal"/g) ?? []).length).toBe(5);
  });
  it('wires the store setters and keeps INTENSITY usable with Auto Dub off', () => {
    expect(ROW).toContain('onChange={(v) => setDubBus({ returnGain: v })}');
    expect(ROW).toContain('onChange={(v) => setDubBus({ echoIntensity: v })}');
    expect(ROW).toContain('onChange={setAutoDubIntensity}');
    expect(ROW).not.toContain('disabled={!autoDubEnabled}');
  });
  it('stretches the four live sliders to their slot so each readout sits against its own slider', () => {
    // A fixed length={96} left the spare width between INTENSITY's fader and
    // its "%" readout, which then read as the VINYL slider's value (2026-12-05).
    expect(ROW).not.toContain('length={96}');
    expect((ROW.match(/<Fader\s+orientation="horizontal" size="sm" fillWidth/g) ?? []).length).toBe(4);
  });
});
