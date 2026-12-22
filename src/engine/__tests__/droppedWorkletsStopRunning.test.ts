/**
 * Opening song after song left every earlier 303 running: 12 alive for a song
 * that uses 2, and the audio thread overloaded until the app went silent
 * (WORKLET-LEAK, 2026-12-22). Chrome runs a dropped AudioWorkletNode until its
 * process() returns false, so the owner must say so: endWorklet().
 */
import { describe, it, expect, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

vi.mock('@/utils/audio-context', async (orig) => ({
  ...(await orig<object>()),
  getDevilboxAudioContext: () => ({ createGain: () => ({ gain: {}, connect() {}, disconnect() {} }) }),
}));
import { DB303Synth } from '@/engine/db303/DB303Synth';
import { endWorklet } from '@/engine/audio/endWorklet';
import { disposeVoiceNodes } from '@/engine/tone/ChannelRouting';

const ROOT = resolve(__dirname, '../../..');
const fakeWorklet = () => {
  const log: string[] = [];
  return { log, port: { postMessage: (m: { type: string }) => log.push(m.type) }, disconnect: () => log.push('disconnect') };
};

/** Owners that keep their node for the life of the page, or hand it to a caller that ends it. */
const KEPT: Record<string, string> = {
  'src/lib/voice/micCapture.ts': 'closes its own AudioContext',
  'src/engine/tone/nativeContextWorklets.ts': 'factory for Tone, the effect that asked ends the node',
  'src/engine/vstbridge/vstbridge-loader.ts': 'factory, VSTBridgeSynth ends the node',
  'src/engine/mame/mame-wasm-loader.ts': 'factory, MAMEBaseSynth ends the node',
  'src/engine/buzzmachines/BuzzmachineEngine.ts': 'factory, BuzzmachineSynth and BuzzmachineGenerator end the node',
  'src/engine/audio/workletProfiler.ts': 'one per page, on request',
  'src/engine/audio/signalPresence.ts': 'one per page',
  'src/engine/modular/modularWorklets.ts': 'its processor returns false on { disposed: 1 }',
};

describe('a dropped worklet stops running', () => {
  it('ends the 303 when its instrument is disposed', () => {
    const node = fakeWorklet();
    const synth = Object.assign(Object.create(DB303Synth.prototype), { workletNode: node, headroom: null, output: { disconnect() {} } });
    synth.dispose();
    expect(node.log).toEqual(['dispose', 'disconnect']);
  });

  // A live port keeps its handler, and through it the disposed effect with all its gains.
  it('lets go of the owner when the node is ended', () => {
    const node = fakeWorklet();
    const port = Object.assign(node.port, { onmessage: () => {} });
    endWorklet(node as unknown as AudioWorkletNode);
    expect(port.onmessage).toBeNull();
  });

  // Every hand-written disposal that forgets the handler leaks its owner: 485 EQ8 gains after 14 songs.
  it('every dispose message also clears the handler', () => {
    const files = execFileSync('git', ['grep', '-lE', '--untracked', "postMessage\\(\\{ (type|cmd): 'dispose' \\}\\)", '--', 'src/*.ts', 'src/*.tsx'], { cwd: ROOT, encoding: 'utf8' })
      .split('\n').filter((f) => f && !f.includes('__tests__'));
    expect(files).toContain('src/engine/audio/endWorklet.ts');
    expect(files.filter((f) => !/port\.onmessage = null/.test(readFileSync(resolve(ROOT, f), 'utf8')))).toEqual([]);
  });

  it('ends the filter of an IT voice when the note is over', () => {
    vi.useFakeTimers();
    const filter = fakeWorklet();
    const node = { dispose() {} };
    disposeVoiceNodes({ nodes: { gain: node, panner: node, filter } } as unknown as Parameters<typeof disposeVoiceNodes>[0]);
    vi.runAllTimers();
    vi.useRealTimers();
    expect(filter.log).toEqual(['dispose', 'disconnect']);
  });

  it('every file that creates a worklet node also ends it', () => {
    const files = execFileSync('git', ['grep', '-l', '--untracked', 'new AudioWorkletNode(', '--', 'src/*.ts', 'src/*.tsx'], { cwd: ROOT, encoding: 'utf8' })
      .split('\n').filter((f) => f && !f.includes('__tests__'));
    expect(files.length).toBeGreaterThan(200);
    const never = files.filter((f) => !(f in KEPT)
      && !/endWorklet\(|(type|cmd): *['"]dispose['"]|extends WASM(SingletonBase|ChannelOutputsEngine)\b/.test(readFileSync(resolve(ROOT, f), 'utf8')));
    expect(never).toEqual([]);
  });

  // The guard for new synths: a bare workletNode.disconnect() is the mistake that leaked the 303.
  it('no owner only disconnects its worklet', () => {
    const RECONNECTED = ['src/engine/v2/V2RealtimeSynth.ts']; // disconnect() there unplugs a synth that is plugged in again
    const files = execFileSync('git', ['grep', '-lE', '--untracked', '[wW]orklet[A-Za-z]*[!?]*\\.disconnect\\(\\)', '--', 'src/*.ts', 'src/*.tsx'], { cwd: ROOT, encoding: 'utf8' })
      .split('\n').filter((f) => f && !f.includes('__tests__'));
    const bare = files.filter((f) => !RECONNECTED.includes(f)).flatMap((f) => {
      const lines = readFileSync(resolve(ROOT, f), 'utf8').split('\n');
      return lines.flatMap((line, i) => /\w*[wW]orklet\w*[!?]*\.disconnect\(\)/.test(line)
        && !/['"]dispose['"]/.test(lines.slice(Math.max(0, i - 6), i + 4).join('\n')) ? [`${f}:${i + 1} use endWorklet()`] : []);
    });
    expect(bare).toEqual([]);
  });
});
