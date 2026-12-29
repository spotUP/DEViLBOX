/**
 * What the panel tests of the lemus effects share: a real LemusEffect on an offline context, the effect slot of the app around
 * its editor, and what reached the worklet. The caller mocks '@engine/ToneEngine' so that getEffectNodes answers `live.nodes`.
 */
import React, { useState } from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, expect, vi } from 'vitest';
import type { EffectConfig } from '@typedefs/instrument';
import { installRealWebAudio, resolveWorkletsFromPublic, servePublicToFetch } from '@/test/audio/realWebAudio';
import { LEMUS_EFFECTS, type LemusEffectType } from '@engine/lemus/lemusEffects';
import type { LemusEffect } from '@engine/lemus/LemusEffect';
import type { VisualEffectEditorProps } from '../../editors/shared';

type Message = { type: string; index?: number; value?: number; values?: number[] };
type Inside = { node: { port: { postMessage: (m: Message) => void; onmessage: (e: { data: unknown }) => void } } | null; ready: boolean };

export function lemusPanelRig(type: LemusEffectType, route: string, live: { nodes: unknown[] }, load: () => Promise<React.FC<VisualEffectEditorProps>>) {
  const { params, machine } = LEMUS_EFFECTS[type];
  let Editor: React.FC<VisualEffectEditorProps>;
  let applyDiff: typeof import('@engine/tone/EffectParameterEngine').applyEffectParametersDiff;
  let createEffect: typeof import('@engine/factories/EffectFactory').createEffect;
  let routeTo: typeof import('@/midi/performance/parameterRouter').routeParameterToEngine;
  let store: typeof import('@stores/useInstrumentStore').useInstrumentStore;
  let effect: LemusEffect;
  let sent: Message[] = [];
  let stored: Record<string, number | string> = {};
  const inside = () => effect as unknown as Inside;
  const config = (parameters: Record<string, number | string>): EffectConfig => ({ id: 'fx', category: 'wasm', type, enabled: true, wet: 100, parameters });

  beforeAll(async () => {
    installRealWebAudio();
    resolveWorkletsFromPublic();
    servePublicToFetch();
    const Tone = await import('tone');
    Tone.setContext(new Tone.Context(new OfflineAudioContext(2, 48000, 48000) as unknown as AudioContext));
    await import('@engine/registry/effects');
    ({ createEffect } = await import('@engine/factories/EffectFactory'));
    ({ applyEffectParametersDiff: applyDiff } = await import('@engine/tone/EffectParameterEngine'));
    ({ routeParameterToEngine: routeTo } = await import('@/midi/performance/parameterRouter'));
    ({ useInstrumentStore: store } = await import('@stores/useInstrumentStore'));
    Editor = await load();
  }, 120000);
  beforeEach(async () => {
    effect = await createEffect(config({})) as unknown as LemusEffect;
    await vi.waitFor(() => expect(inside().ready).toBe(true), { timeout: 30000 });
    sent = [];
    stored = {};
    vi.spyOn(inside().node!.port, 'postMessage').mockImplementation((m) => { sent.push(m); });
    live.nodes = [effect];
  }, 60000);
  afterEach(() => { cleanup(); effect.dispose(); live.nodes = []; });

  /** The effect slot of the app: an edit is stored, and what changed goes to the running machine */
  const Slot: React.FC<{ parameters?: Record<string, number> }> = ({ parameters = {} }) => {
    const [values, setValues] = useState<Record<string, number | string>>(parameters);
    return (
      <Editor
        effect={config(values)}
        onUpdateParameter={(key, value) => {
          stored = { ...stored, [key]: value };
          setValues((v) => ({ ...v, [key]: value }));
          applyDiff(effect, type, { [key]: value });
        }}
        onUpdateWet={() => undefined}
      />
    );
  };

  return {
    Slot,
    effect: () => effect,
    stored: () => stored,
    find: (key: string) => params.find((p) => p.key === key)!,
    /** The machine reports, as the worklet posts it */
    report: (data: unknown) => act(() => inside().node!.port.onmessage({ data })),
    /** `value` is stored, held by the effect and sent to the worklet */
    reached(key: string, value: number) {
      expect(stored[key], key).toBe(value);
      expect(effect.getParam(key), key).toBe(value);
      expect(sent.at(-1)).toEqual({ type: 'setParam', index: machine.findIndex((p) => p.key === key), value });
    },
    /**
     * The unit's own switch `key` is always on: an effect stored with it at 0 starts the machine with 1, and no later
     * message, stored change or MIDI route turns it off. No view shows it. (A song with the BBE 362 stored at power 0
     * made the whole tracker silent, 29 December 2026.)
     */
    async heldOn(key: string) {
      const index = machine.findIndex((p) => p.key === key);
      expect(index, 'still a parameter of the wasm').toBeGreaterThanOrEqual(0);
      expect(params.some((p) => p.key === key), 'in no list the user sees').toBe(false);
      const posted: Message[] = [];
      const Real = globalThis.AudioWorkletNode;
      globalThis.AudioWorkletNode = class extends Real {
        constructor(...args: ConstructorParameters<typeof AudioWorkletNode>) {
          super(...args);
          const post = this.port.postMessage.bind(this.port);
          this.port.postMessage = (m: Message, ...rest: unknown[]) => { posted.push(m); (post as (...a: unknown[]) => void)(m, ...rest); };
        }
      };
      const made = await createEffect(config({ [key]: 0 })) as unknown as LemusEffect;
      try {
        await vi.waitFor(() => expect((made as unknown as Inside).ready).toBe(true), { timeout: 30000 });
        expect(posted.find((m) => m.type === 'setParams')!.values![index]).toBe(1);
        posted.length = 0;
        made.setParam(key, 0);
        applyDiff(made, type, { [key]: 0 });
        expect(posted).toEqual([]);
        expect(made.getParam(key)).toBe(1);
      } finally {
        made.dispose();
        globalThis.AudioWorkletNode = Real;
      }
      const updateEffect = vi.fn();
      store.setState({ instruments: [{ id: 1, name: 'Test', synthType: 'Synth', effects: [config({})] } as never], currentInstrumentId: 1, updateEffect });
      routeTo(`${route}.${key}`, 0, 1);
      expect(updateEffect).not.toHaveBeenCalled();
      const { container, getByText } = render(<Slot parameters={{ [key]: 0 }} />);
      expect(container.querySelector(`[data-param="${key}"]`)).toBeNull();
      expect(container.querySelector('[data-plate-state]')).toBeNull();
      fireEvent.click(getByText('Show Knobs'));
      expect(container.querySelector(`[aria-label="${machine[index].label}"]`)).toBeNull();
    },
    /** A MIDI controller at full sets the effect of the instrument */
    routes(key: string, max: number) {
      const updateEffect = vi.fn();
      store.setState({ instruments: [{ id: 1, name: 'Test', synthType: 'Synth', effects: [config({})] } as never], currentInstrumentId: 1, updateEffect });
      routeTo(`${route}.${key}`, 1, 1);
      expect(updateEffect).toHaveBeenCalledWith(1, 'fx', { parameters: { [key]: max } });
    },
  };
}

export const control = (container: HTMLElement, key: string) => container.querySelector<SVGElement>(`svg [data-param="${key}"]`)!;
