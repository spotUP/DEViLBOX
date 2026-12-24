// @vitest-environment node
/** A disposed Tone effect must leave nothing connected to the context's constant source, which never stops. */
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { installRealWebAudio } from '@/test/audio/realWebAudio';

let Tone: typeof import('tone');

beforeAll(async () => {
  installRealWebAudio();
  Tone = await import('tone');
  const { installReleaseConstantOnDispose } = await import('../releaseConstantOnDispose');
  installReleaseConstantOnDispose();
  installReleaseConstantOnDispose();
}, 300000);

describe('a disposed effect lets go of the constant source', () => {
  it.each(['CrossFade', 'Chorus', 'StereoWidener'] as const)('%s', (name) => {
    const context = new Tone.OfflineContext(2, 0.1, 48000);
    const constant = context.getConstant(1);
    const connect = vi.spyOn(constant, 'connect');
    const disconnect = vi.spyOn(constant, 'disconnect');
    const effect = new Tone[name]({ context } as never);
    const fed = connect.mock.calls.map(([node]) => node);
    expect(fed.length).toBeGreaterThan(0);
    effect.dispose();
    const released = disconnect.mock.calls.map((call) => (call as unknown[])[0]);
    expect(released).toEqual(expect.arrayContaining(fed));
    expect(released).toHaveLength(fed.length);
  });

  it('a crossfader disposed twice does not throw', () => {
    const fade = new Tone.CrossFade({ context: new Tone.OfflineContext(2, 0.1, 48000) });
    fade.dispose();
    expect(() => fade.dispose()).not.toThrow();
  });
});
