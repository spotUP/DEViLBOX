/**
 * The dub siren sits at its programme-referenced level while held, and its
 * echo rings out after release.
 *
 * Reported 2026-12-05: "the siren is still too loud and it doesnt leave a long
 * enough echo tail". Real DubBus on node-web-audio-api, siren held 0.05..2.05 s,
 * released, rendered to 6 s.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { loadDubBus, makeDubBusRig, releaseDubBusRigClock, RIG_SAMPLE_RATE } from '@/test/audio/dubBusRig';

beforeAll(async () => { await loadDubBus(); }, 120_000);
afterAll(() => releaseDubBusRigClock());

const db = (v: number): number => 20 * Math.log10(Math.max(v, 1e-12));
function rmsOf(buf: AudioBuffer, from: number, to: number): number {
  const y = buf.getChannelData(0);
  const a = Math.round(from * RIG_SAMPLE_RATE), b = Math.min(y.length, Math.round(to * RIG_SAMPLE_RATE));
  let s = 0;
  for (let i = a; i < b; i++) s += y[i] * y[i];
  return Math.sqrt(s / Math.max(1, b - a));
}

const HOLD_END = 2.05;
const ECHO_SEC = 0.3;

describe('dub siren level and tail', () => {
  it('held level stays near its target, and the echo rings for several repeats after release', async () => {
    const rig = await makeDubBusRig(6);
    rig.bus.setSettings({ enabled: true, echoRateMs: ECHO_SEC * 1000 });
    // Build the synth before the render: its async build otherwise lands at a wall-clock time, not an audio one.
    await (rig.bus as unknown as { _ensureSirenSynth(): Promise<unknown> })._ensureSirenSynth();
    const instant = vi.spyOn((rig.bus as unknown as { echo: { setIntensityInstant(v: number): void } }).echo, 'setIntensityInstant');
    let stop = () => {};
    const buf = await rig.render([
      { at: 0.05, run: () => { stop = rig.bus.startSiren(); } },
      { at: HOLD_END, run: () => stop() },
    ]);
    // The siren's own target: a square at generatedPeak('siren') has that RMS.
    // Imported after the rig installs real Web Audio: programmeReference reaches Tone.
    const { generatedPeak } = await import('../programmeReference');
    const target = generatedPeak('siren');
    const hold = rmsOf(buf, 1.0, HOLD_END);
    const holdDb = db(hold) - db(target);
    const tail: number[] = [];
    for (let k = 0; k < 10; k++) {
      const t0 = HOLD_END + 0.05 + k * ECHO_SEC;
      tail.push(db(rmsOf(buf, t0, t0 + ECHO_SEC)) - db(hold));
    }
    console.log(`[siren] hold ${holdDb.toFixed(1)} dB re target; tail per repeat re hold: ${tail.map((v) => v.toFixed(1)).join(' ')}`);
    // Held: the echo build-up may add to the direct tone, never run away.
    expect(holdDb).toBeLessThanOrEqual(6);
    // ...and is actually sounding.
    expect(holdDb).toBeGreaterThan(-20);
    // Tail: the fourth repeat is at -11 dB re hold. The idle drain dug a hole
    // here (-17 dB) and the echo came back louder at the fifth repeat.
    expect(tail[3]).toBeGreaterThan(-14);
    // The siren is the last held move here, so its release also reaches the idle
    // drain. That drain zeroed the echo and spring under the ringing tail
    // ("the dub siren echo feels cut off", 2026-12-21).
    expect(instant).not.toHaveBeenCalled();
  }, 120_000);
});
