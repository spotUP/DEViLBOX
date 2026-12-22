/**
 * DJ-KEYLOCK-SOUND (owner 2026-12-21: "sound dont change"): with Key Lock on, the pitch slider moves the
 * tempo of the audio itself. The real DeckEngine.setPitch / setKeyLock drive the real DeckAudioPlayer on a
 * rendered (offline, silent) audio context; the tempo is read from the clicks that come out. The stretcher
 * behind the player keeps time (keyLockedDeckStaysOnTheBeat), so only its read-ahead is modelled here.
 * Fader Lock is the one state that holds the tempo.
 */
import { describe, it, expect, vi } from 'vitest';
import { installRealWebAudio } from '@/test/audio/realWebAudio';

vi.hoisted(() => { (globalThis as { __vitestRealAudio?: boolean }).__vitestRealAudio = true; });
vi.mock('@/engine/dj/DJEngine', () => ({ getDJEngine: () => { throw new Error('no engine'); }, getDJEngineIfActive: () => null }));
installRealWebAudio();

const SR = 44100;
const CLICK_SEC = 0.25;

type Deck = { setPitch(s: number): void; setKeyLock(on: boolean): void; setRepitchLock(on: boolean): void };

/** Click spacing heard after 1.5 s, when `act` runs on the playing deck at 1 s. */
async function heardClickSpacing(act: (deck: Deck) => void): Promise<number> {
  const Tone = await import('tone');
  await import('@/engine/dj/DJEngine');
  const { DeckAudioPlayer } = await import('../DeckAudioPlayer');
  const { DeckEngine } = await import('../DeckEngine');
  const previous = Tone.getContext();
  const raw = new OfflineAudioContext(1, SR * 5, SR);
  Tone.setContext(raw as unknown as AudioContext);
  try {
    const buffer = raw.createBuffer(1, SR * 20, SR);
    const data = buffer.getChannelData(0);
    for (let t = 0; t < 20; t += CLICK_SEC) data.fill(0.9, Math.round(t * SR), Math.round(t * SR) + 40);
    const player = new DeckAudioPlayer(new Tone.Gain(1).toDestination());
    await player.loadDecodedBuffer(buffer, null, new Float32Array(1));
    const silentPart = { setTempoMultiplier() {}, setPitchMultiplier() {}, setDetuneCents() {}, setPlaybackRate() {} };
    const deck = Object.assign(Object.create(DeckEngine.prototype), {
      _playbackMode: 'audio', _currentPitchSemitones: 0, _repitchLocked: false, keyLockEnabled: false, audioPlayer: player, stemPlayer: silentPart, replayer: silentPart,
      keyLock: { setPitchSemiTones() {}, setActive: (on: boolean) => player.setReadAhead(on ? 0.1 : 0) },
    }) as Deck;
    (player as unknown as { player: { start(t: number, o: number): void } }).player.start(0, 0);
    const suspended = raw.suspend(1).then(() => { act(deck); return raw.resume(); });
    const out = (await raw.startRendering()).getChannelData(0);
    await suspended;
    const clicks: number[] = [];
    for (let i = Math.round(1.5 * SR); i < out.length; i++) if (Math.abs(out[i]) > 0.4 && (!clicks.length || i - clicks[clicks.length - 1] > SR * 0.05)) clicks.push(i);
    expect(clicks.length).toBeGreaterThan(8);
    return (clicks[clicks.length - 1] - clicks[1]) / (clicks.length - 2) / SR;
  } finally { Tone.setContext(previous); }
}

describe('the pitch slider changes the heard tempo with Key Lock on', () => {
  it.each([[4], [-4]])('%i semitones, Key Lock on', async (semitones) => {
    const spacing = await heardClickSpacing((d) => { d.setKeyLock(true); d.setPitch(semitones); });
    expect(spacing).toBeCloseTo(CLICK_SEC / 2 ** (semitones / 12), 3);
  }, 60_000);

  it('Key Lock switched on after the slider moved keeps the moved tempo', async () => {
    expect(await heardClickSpacing((d) => { d.setPitch(4); d.setKeyLock(true); })).toBeCloseTo(CLICK_SEC / 2 ** (4 / 12), 3);
  }, 60_000);

  it('Fader Lock holds the tempo until it is released', async () => {
    expect(await heardClickSpacing((d) => { d.setKeyLock(true); d.setRepitchLock(true); d.setPitch(4); })).toBeCloseTo(CLICK_SEC, 3);
    expect(await heardClickSpacing((d) => { d.setRepitchLock(true); d.setPitch(4); d.setRepitchLock(false); })).toBeCloseTo(CLICK_SEC / 2 ** (4 / 12), 3);
  }, 60_000);
});

describe('set replay', () => {
  it('a recorded Key Lock press goes through the deck action, not the store alone', async () => {
    const actions = await import('../DJActions');
    const spy = vi.spyOn(actions, 'setDeckKeyLock').mockImplementation(() => {});
    const { DJSetPlayer } = await import('../recording/DJSetPlayer');
    const player = Object.create(DJSetPlayer.prototype) as { _dispatch(event: unknown): void };
    player._dispatch({ type: 'keyLock', deck: 'A', values: { enabled: true }, timestamp: 0 });
    expect(spy).toHaveBeenCalledWith('A', true);
  });
});
