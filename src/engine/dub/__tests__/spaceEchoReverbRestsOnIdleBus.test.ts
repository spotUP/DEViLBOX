/**
 * The Space Echo's reverb is fed in every mode (a live mode switch brings its tail), so on a bus that is on but silent
 * it must get nothing the convolver counts as sound (public/convolver/Convolver.worklet.js: 1e-7), or it never rests.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { feedTone, makeDubBusRig, releaseDubBusRigClock } from '@/test/audio/dubBusRig';

afterAll(() => { releaseDubBusRigClock(); });

describe('Space Echo on an idle dub bus', () => {
  it('feeds its reverb the send, and silence once the send is quiet', async () => {
    const rig = await makeDubBusRig(14);
    rig.bus.setSettings({ echoEngine: 'spaceEcho', enabled: true });
    feedTone(rig);
    const tap = rig.ctx.createAnalyser();
    tap.fftSize = 32768;
    const peaks: Record<number, number> = {};
    const read = (at: number) => ({ at, run: () => {
      const data = new Float32Array(tap.fftSize);
      tap.getFloatTimeDomainData(data);
      peaks[at] = data.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    } });
    const echo = rig.node<{ input: { input: AudioNode } }>('echo');
    echo.input.input.connect(tap);
    tap.connect(rig.ctx.destination);
    const send = rig.node<GainNode>('input');
    await rig.render([read(1), { at: 1.5, run: () => { send.gain.cancelScheduledValues(0); send.gain.value = 0; } }, read(5), read(9), read(13)]);
    expect(peaks[1]).toBeGreaterThan(1e-3);
    expect(peaks[13]).toBeLessThan(1e-7);
  }, 300000);
});
