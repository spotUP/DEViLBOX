/**
 * The settings of a shared song: tempo, groove, instruments, mixer and automation curves. SongSyncLayer keeps the settings both sides hold and
 * sends what differs from them; the stores replace what they change, so an unchanged reference is an unchanged value.
 */
import { useTransportStore } from '@stores';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { useMixerStore } from '@/stores/useMixerStore';
import { useAutomationStore } from '@/stores/useAutomationStore';
import { instrumentToSave } from '@/lib/song/snapshotSong';
import { fromTypedJson, toTypedJson } from '@/lib/persistence/typedJson';
import type { EffectConfig, InstrumentConfig } from '@/types/instrument';
import type { MixerChainTarget } from '@/lib/mixer/mixerRouting';
import type { DataChannelMsg, MixerMsg } from './types';

export type SettingsMsg = Extract<DataChannelMsg, { type: 'bpm' | 'speed' | 'instrument' | 'instrument_delete' | 'mixer' | 'groove' | 'automation' }>;

export function readSettings() {
  const { bpm, speed, grooveTemplateId } = useTransportStore.getState();
  const { curves } = useAutomationStore.getState();
  const { instruments } = useInstrumentStore.getState();
  const { channels, sendBuses, groups, delayCompensation } = useMixerStore.getState();
  return { bpm, speed, grooveTemplateId, curves, instruments, channels, sendBuses, groups, delayCompensation };
}
export type SongSettings = ReturnType<typeof readSettings>;

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const same = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);

/** The messages that bring a peer from `was` to `now`. */
export function settingsChanges(now: SongSettings, was: SongSettings): SettingsMsg[] {
  const out: SettingsMsg[] = [];
  if (now.bpm !== was.bpm) out.push({ type: 'bpm', value: now.bpm });
  if (now.speed !== was.speed) out.push({ type: 'speed', value: now.speed });
  if (now.grooveTemplateId !== was.grooveTemplateId) out.push({ type: 'groove', value: now.grooveTemplateId });

  if (now.curves !== was.curves) {
    const before = new Map(was.curves.map((c) => [c.id, c]));
    const curves = now.curves.filter((c) => !same(c, before.get(c.id)));
    for (const c of now.curves) before.delete(c.id);
    if (curves.length > 0 || before.size > 0) out.push({ type: 'automation', curves, removed: [...before.keys()] });
  }

  if (now.instruments !== was.instruments) {
    const before = new Map(was.instruments.map((i) => [i.id, i]));
    for (const inst of now.instruments) {
      const prev = before.get(inst.id);
      before.delete(inst.id);
      if (inst === prev) continue;
      const msg = instrumentChange(inst, prev);
      if (msg) out.push(msg);
    }
    // After the added ones: a song never loses its last instrument.
    for (const id of before.keys()) out.push({ type: 'instrument_delete', id });
  }

  const mixer: MixerMsg = { type: 'mixer', channels: [] };
  now.channels.forEach((channel, ch) => {
    const prev = was.channels[ch] as typeof channel | undefined;
    if (channel === prev) return;
    const changes = Object.fromEntries(Object.entries(channel).filter(([k, v]) => !same(v, prev?.[k as keyof typeof channel])));
    if (Object.keys(changes).length > 0) mixer.channels.push({ ch, changes });
  });
  if (!same(now.sendBuses, was.sendBuses)) mixer.sendBuses = now.sendBuses;
  if (!same(now.groups, was.groups)) mixer.groups = now.groups;
  if (now.delayCompensation !== was.delayCompensation) mixer.delayCompensation = now.delayCompensation;
  if (mixer.channels.length > 0 || Object.keys(mixer).length > 2) out.push(mixer);
  return out;
}

/** The fields of an instrument that differ as saved; a decoded sample buffer alone is no change. */
function instrumentChange(inst: InstrumentConfig, prev: InstrumentConfig | undefined): SettingsMsg | null {
  const raw = inst as unknown as Record<string, unknown>;
  const rawPrev = (prev ?? {}) as Record<string, unknown>;
  const saved = instrumentToSave(inst) as unknown as Record<string, unknown>;
  const savedPrev = (prev ? instrumentToSave(prev) : {}) as Record<string, unknown>;
  const changes: Record<string, unknown> = {};
  const removed: string[] = [];
  for (const key of new Set([...Object.keys(raw), ...Object.keys(rawPrev)])) {
    if (raw[key] === rawPrev[key]) continue;
    const value = toTypedJson(saved[key]);
    if (same(value, toTypedJson(savedPrev[key]))) continue;
    if (value === undefined) removed.push(key);
    else changes[key] = value;
  }
  if (removed.length === 0 && Object.keys(changes).length === 0) return null;
  return { type: 'instrument', id: inst.id, changes, removed, added: !prev };
}

/** Write a peer's change into the stores and the engines. */
export function applySettingsChange(msg: SettingsMsg): void {
  if (msg.type === 'bpm') useTransportStore.getState().setBPM(msg.value);
  else if (msg.type === 'speed') useTransportStore.getState().setSpeed(msg.value);
  else if (msg.type === 'instrument') applyInstrument(msg);
  else if (msg.type === 'instrument_delete') useInstrumentStore.getState().deleteInstrument(msg.id);
  else if (msg.type === 'groove') {
    // Not setGrooveTemplate: it asks this person about the format limit the other one has answered already.
    useTransportStore.setState((s) => {
      s.grooveTemplateId = msg.value;
      if (msg.value === 'straight') s.swing = 0;
    });
  } else if (msg.type === 'automation') applyCurves(msg);
  else applyMixer(msg);
}

function applyCurves({ curves, removed }: Extract<SettingsMsg, { type: 'automation' }>): void {
  const store = useAutomationStore.getState();
  const incoming = new Map(curves.map((c) => [c.id, c]));
  const kept = store.curves.filter((c) => !removed.includes(c.id)).map((c) => {
    const changed = incoming.get(c.id);
    incoming.delete(c.id);
    return changed ?? c;
  });
  store.restoreCurves([...kept, ...incoming.values()]);
}

function applyInstrument(msg: Extract<SettingsMsg, { type: 'instrument' }>): void {
  const store = useInstrumentStore.getState();
  const changes = fromTypedJson<Record<string, unknown>>(msg.changes);
  const mine = store.instruments.find((i) => i.id === msg.id) as unknown as Record<string, unknown> | undefined;
  if (!mine) {
    if (!msg.added) return;
    store.addInstrument(changes as unknown as InstrumentConfig);
    // Adding selects the new instrument; the one this person works on stays selected.
    useInstrumentStore.setState({ currentInstrumentId: store.currentInstrumentId });
    return;
  }
  const update: Record<string, unknown> = Object.fromEntries(msg.removed.map((k) => [k, undefined]));
  for (const [key, value] of Object.entries(changes)) {
    const old = mine[key];
    if (!isObject(value) || !isObject(old)) { update[key] = value; continue; }
    // updateInstrument merges one level deep: fields the other side no longer has are cleared by name. The decoded
    // buffer never travels; it stays while it belongs to the same sample.
    const gone = Object.keys(old).filter((k) => !(k in value) && !(k === 'audioBuffer' && old.url === value.url));
    update[key] = { ...Object.fromEntries(gone.map((k) => [k, undefined])), ...value };
  }
  store.updateInstrument(msg.id, update as Partial<InstrumentConfig>, 'synthType' in changes);
}

/** All of an effect that a running effect cannot take over: another id, type or side-chain needs the chain built again. */
const fixedPart = (fx: EffectConfig): string => JSON.stringify({ ...fx, enabled: null, wet: null, parameters: null });
const sameChain = (a: EffectConfig[], b: EffectConfig[]): boolean =>
  a.length === b.length && a.every((fx, i) => fixedPart(fx) === fixedPart(b[i]));

function applyMixer(msg: MixerMsg): void {
  const mixer = useMixerStore.getState();
  const strips = msg.channels.filter(({ ch }) => mixer.channels[ch]);
  const { sendBuses = mixer.sendBuses, groups = mixer.groups, delayCompensation = mixer.delayCompensation } = msg;

  const rebuild = strips.some(({ ch, changes }) => changes.insertEffects && !sameChain(changes.insertEffects, mixer.channels[ch].insertEffects))
    || sendBuses.some((b, i) => !sameChain(b.effects, mixer.sendBuses[i]?.effects ?? []))
    || groups.length !== mixer.groups.length
    || groups.some((g, i) => g.id !== mixer.groups[i].id || !sameChain(g.insertEffects, mixer.groups[i].insertEffects));
  if (rebuild) {
    const channels = mixer.channels.map((c, i) => ({ ...c, ...strips.find(({ ch }) => ch === i)?.changes }));
    mixer.loadMixerState({ channels, sendBuses, groups, delayCompensation });
    return;
  }

  // Everything else goes through the setters: a load builds every effect again, which is heard at each step of a knob.
  const setChain = (target: MixerChainTarget, chain: EffectConfig[], old: EffectConfig[]): void => {
    chain.forEach((fx, i) => {
      if (!same(fx, old[i])) mixer.updateChainEffect(target, i, { enabled: fx.enabled, wet: fx.wet, parameters: fx.parameters });
    });
  };
  groups.forEach((g, i) => {
    const old = mixer.groups[i];
    if (same(g, old)) return;
    mixer.updateGroup(g.id, { name: g.name, volume: g.volume, pan: g.pan, muted: g.muted });
    setChain({ kind: 'group', id: g.id }, g.insertEffects, old.insertEffects);
  });
  sendBuses.forEach((b, bus) => {
    const old = mixer.sendBuses[bus];
    if (!old || same(b, old)) return;
    if (b.volume !== old.volume) mixer.setSendBusVolume(bus, b.volume);
    if (b.muted !== old.muted) mixer.setSendBusMute(bus, b.muted);
    setChain({ kind: 'send', bus }, b.effects, old.effects);
  });
  if (delayCompensation !== mixer.delayCompensation) mixer.setDelayCompensation(delayCompensation);
  for (const { ch, changes: c } of strips) {
    const now = { ...mixer.channels[ch], ...c };
    if (c.volume !== undefined) mixer.setChannelVolume(ch, c.volume);
    if (c.pan !== undefined) mixer.setChannelPan(ch, c.pan);
    if (c.muted !== undefined) mixer.setChannelMute(ch, c.muted);
    if (c.outputGroup !== undefined) mixer.setChannelOutput(ch, c.outputGroup);
    if (c.insertEffects) setChain({ kind: 'channel', channel: ch }, c.insertEffects, mixer.channels[ch].insertEffects);
    c.sendLevels?.forEach((level, bus) => { if (level !== mixer.channels[ch].sendLevels[bus]) mixer.setChannelSendLevel(ch, bus, level); });
    if (c.dubSend !== undefined) mixer.setChannelDubSend(ch, c.dubSend);
    if (c.dubRole !== undefined) mixer.setChannelDubRole(ch, c.dubRole);
    if (c.dubShape !== undefined || c.dubShapeValue !== undefined) mixer.setChannelDubShape(ch, now.dubShape, now.dubShapeValue);
    if (c.dubReverbSend !== undefined) mixer.setChannelDubReverbSend(ch, c.dubReverbSend);
    if (c.dubSweepAmount !== undefined) mixer.setChannelDubSweepAmount(ch, c.dubSweepAmount);
    if (c.dubSweepRateHz !== undefined || c.dubSweepDepthMs !== undefined || c.dubSweepFeedback !== undefined) {
      mixer.setChannelDubSweepParams(ch, now.dubSweepRateHz, now.dubSweepDepthMs, now.dubSweepFeedback);
    }
  }
  // Exclusive in the setters, so what is no longer soloed goes first.
  for (const on of [false, true]) {
    for (const { ch, changes } of strips) if (changes.soloed === on) mixer.setChannelSolo(ch, on);
    groups.forEach((g, i) => { if (g.soloed === on && mixer.groups[i].soloed !== on) mixer.updateGroup(g.id, { soloed: on }); });
  }
  // Some setters write the store a frame later: put the peer's values in at once, so they are not taken for edits made here.
  useMixerStore.setState((s) => {
    for (const { ch, changes } of strips) Object.assign(s.channels[ch], changes);
    s.sendBuses = sendBuses;
    s.groups = groups;
  });
}
