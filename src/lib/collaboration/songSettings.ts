/**
 * The settings of a shared song: tempo, groove, instruments, mixer, automation curves, the effects and settings of an
 * Amiga Hybrid song and the order data of a format (formatOrders). SongSyncLayer keeps the settings both sides hold and
 * sends what differs from them; the stores replace what they change, so an unchanged reference is an unchanged value.
 */
import { mergeValue, sameJson } from '@/lib/tracker/patternMerge';
import { useTransportStore } from '@stores';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { useMixerStore } from '@/stores/useMixerStore';
import { useAutomationStore } from '@/stores/useAutomationStore';
import { songCurves } from '@/types/automation';
import { applyHybridSongChange, loadedHybridSong } from '@/lib/song/amigaHybridSongEdits';
import { instrumentToSave } from '@/lib/song/snapshotSong';
import { fromTypedJson, toTypedJson } from '@/lib/persistence/typedJson';
import type { EffectConfig, InstrumentConfig } from '@/types/instrument';
import type { MixerChainTarget } from '@/lib/mixer/mixerRouting';
import { applyFormatOrderChange, formatOrderChanges, readFormatOrders } from './formatOrders';
import type { DataChannelMsg, MixerMsg, SettleMsg } from './types';

export type SettingsMsg = Extract<DataChannelMsg, { type: 'bpm' | 'speed' | 'instrument' | 'instrument_delete' | 'mixer' | 'groove' | 'automation' | 'hybrid_song' | 'klys_song' | 'furnace_orders' | 'track_state' }>;

export function readSettings() {
  const { bpm, speed, grooveTemplateId } = useTransportStore.getState();
  const curves = songCurves(useAutomationStore.getState().curves); // a lane drawn from the cells goes to the peer with the cells
  const { instruments } = useInstrumentStore.getState();
  const { channels, sendBuses, groups, delayCompensation } = useMixerStore.getState();
  return { bpm, speed, grooveTemplateId, curves, instruments, channels, sendBuses, groups, delayCompensation, hybridSong: loadedHybridSong(), ...readFormatOrders() };
}
export type SongSettings = ReturnType<typeof readSettings>;

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** The messages that bring a peer from `was` to `now`. */
export function settingsChanges(now: SongSettings, was: SongSettings): SettingsMsg[] {
  const out: SettingsMsg[] = [];
  if (now.bpm !== was.bpm) out.push({ type: 'bpm', value: now.bpm });
  if (now.speed !== was.speed) out.push({ type: 'speed', value: now.speed });
  if (now.grooveTemplateId !== was.grooveTemplateId) out.push({ type: 'groove', value: now.grooveTemplateId });

  if (now.curves !== was.curves) {
    const before = new Map(was.curves.map((c) => [c.id, c]));
    const curves = now.curves.filter((c) => !sameJson(c, before.get(c.id)));
    const from = curves.flatMap((c) => before.get(c.id) ?? []);
    for (const c of now.curves) before.delete(c.id);
    if (curves.length > 0 || before.size > 0) out.push({ type: 'automation', curves, removed: [...before.keys()], from });
  }

  if (now.hybridSong && was.hybridSong && !sameJson(now.hybridSong, was.hybridSong)) {
    out.push({ type: 'hybrid_song', from: was.hybridSong, to: now.hybridSong });
  }
  out.push(...formatOrderChanges(now, was));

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
    const changes = Object.fromEntries(Object.entries(channel).filter(([k, v]) => !sameJson(v, prev?.[k as keyof typeof channel])));
    if (Object.keys(changes).length > 0) mixer.channels.push({ ch, changes });
  });
  if (!sameJson(now.sendBuses, was.sendBuses)) mixer.sendBuses = now.sendBuses;
  if (!sameJson(now.groups, was.groups)) mixer.groups = now.groups;
  if (now.delayCompensation !== was.delayCompensation) mixer.delayCompensation = now.delayCompensation;
  if (mixer.channels.length > 0 || Object.keys(mixer).length > 2) out.push(mixer);
  return out;
}

/**
 * What a group or list held before the change. Of a group only the fields that changed, null for a new one: the rest reads
 * as in the change itself, so the sample data does not travel twice.
 */
function stateBefore(value: unknown, prev: unknown): unknown {
  if (Array.isArray(value) && Array.isArray(prev)) return prev;
  if (!isObject(value) || !isObject(prev)) return undefined;
  const names = [...new Set([...Object.keys(value), ...Object.keys(prev)])].filter((k) => !sameJson(value[k], prev[k]));
  return Object.fromEntries(names.map((k) => [k, prev[k] ?? null]));
}

/** The fields of an instrument that differ as saved; a decoded sample buffer alone is no change. */
function instrumentChange(inst: InstrumentConfig, prev: InstrumentConfig | undefined): SettingsMsg | null {
  const raw = inst as unknown as Record<string, unknown>;
  const rawPrev = (prev ?? {}) as Record<string, unknown>;
  const saved = instrumentToSave(inst) as unknown as Record<string, unknown>;
  const savedPrev = (prev ? instrumentToSave(prev) : {}) as Record<string, unknown>;
  const changes: Record<string, unknown> = {};
  const removed: string[] = [];
  const from: Record<string, unknown> = {};
  for (const key of new Set([...Object.keys(raw), ...Object.keys(rawPrev)])) {
    if (raw[key] === rawPrev[key]) continue;
    const value = toTypedJson(saved[key]);
    const old = toTypedJson(savedPrev[key]);
    if (sameJson(value, old)) continue;
    if (value === undefined) { removed.push(key); continue; }
    changes[key] = value;
    const before = stateBefore(value, old);
    if (before !== undefined) from[key] = before;
  }
  if (removed.length === 0 && Object.keys(changes).length === 0) return null;
  return { type: 'instrument', id: inst.id, changes, removed, added: !prev, from };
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
  else if (msg.type === 'hybrid_song') void applyHybridSongChange(msg.from, msg.to);
  else if (msg.type === 'klys_song' || msg.type === 'furnace_orders' || msg.type === 'track_state') applyFormatOrderChange(msg);
  else applyMixer(msg);
}

/**
 * A peer's change `from` -> `to` where this person may have changed another part of the same thing since `from`: both stay.
 * Where both changed the same part the peer's value is taken, as everywhere else; the settle evens that out.
 */
const keepMine = <T>(mine: T, from: T, to: T): T => mergeValue(to, from, mine);

function applyCurves({ curves, removed, from }: Extract<SettingsMsg, { type: 'automation' }>): void {
  const store = useAutomationStore.getState();
  const incoming = new Map(curves.map((c) => [c.id, c]));
  const kept = store.curves.filter((c) => !removed.includes(c.id)).map((c) => {
    const changed = incoming.get(c.id);
    incoming.delete(c.id);
    const before = from?.find((f) => f.id === c.id);
    return changed && before ? keepMine(c, before, changed) : changed ?? c;
  });
  store.restoreCurves([...kept, ...incoming.values()]);
}

/** Without the fields a saved copy holds as undefined (its sample buffer). */
const definedOnly = (v: unknown): unknown => (isObject(v) ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined)) : v);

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
  const from = fromTypedJson<Record<string, unknown>>(msg.from ?? {});
  const saved = instrumentToSave(mine as unknown as InstrumentConfig) as unknown as Record<string, unknown>;
  const update: Record<string, unknown> = Object.fromEntries(msg.removed.map((k) => [k, undefined]));
  for (const [key, sent] of Object.entries(changes)) {
    const old = mine[key];
    const before = from[key];
    const value = before === undefined || !saved[key] ? sent
      : definedOnly(keepMine(saved[key], isObject(before) && isObject(sent) ? { ...sent, ...before } : before, sent));
    if (!isObject(value) || !isObject(old)) { update[key] = value; continue; }
    // updateInstrument merges one level deep: fields the other side no longer has are cleared by name. The decoded
    // buffer never travels; it stays while it belongs to the same sample.
    const gone = Object.keys(old).filter((k) => !(k in value) && !(k === 'audioBuffer' && old.url === value.url));
    update[key] = { ...Object.fromEntries(gone.map((k) => [k, undefined])), ...value };
  }
  store.updateInstrument(msg.id, update as Partial<InstrumentConfig>, 'synthType' in changes);
}

/** The parts of the settings a message touches, as names for settledSettings; an instrument by field, `*` for all of it. */
export function touchedSettings(msg: SettingsMsg): string[] {
  if (msg.type === 'instrument_delete' || (msg.type === 'instrument' && msg.added)) return [`instrument ${msg.id} *`];
  if (msg.type === 'instrument') return [...Object.keys(msg.changes), ...msg.removed].map((k) => `instrument ${msg.id} ${k}`);
  return [msg.type];
}

/** The touched parts as they stand here. */
export function settledSettings(touched: Set<string>): Pick<SettleMsg, 'settings' | 'instruments'> {
  const { bpm, speed, grooveTemplateId, curves, instruments, hybridSong, klysSong, furnaceOrders, trackState, ...mixer } = readSettings();
  const settings: SettleMsg['settings'] = {
    ...(touched.has('bpm') ? { bpm } : {}),
    ...(touched.has('speed') ? { speed } : {}),
    ...(touched.has('groove') ? { grooveTemplateId } : {}),
    ...(touched.has('automation') ? { curves } : {}),
    ...(touched.has('hybrid_song') ? { hybridSong } : {}),
    ...(touched.has('klys_song') ? { klysSong } : {}),
    ...(touched.has('furnace_orders') ? { furnaceOrders } : {}),
    ...(touched.has('track_state') ? { trackState } : {}),
    ...(touched.has('mixer') ? mixer : {}),
  };
  const fields = new Map<number, string[]>();
  for (const part of touched) {
    const [kind, id, field] = part.split(' ');
    if (kind === 'instrument') fields.set(Number(id), [...(fields.get(Number(id)) ?? []), field]);
  }
  if (fields.size === 0) return { settings };
  const changed = instruments.filter((i) => fields.has(i.id)).map((inst) => {
    const saved = instrumentToSave(inst) as unknown as Record<string, unknown>;
    const names = fields.get(inst.id)!;
    const keys = names.includes('*') ? Object.keys(saved) : names;
    return {
      id: inst.id,
      changes: Object.fromEntries(keys.filter((k) => saved[k] !== undefined).map((k) => [k, toTypedJson(saved[k])])),
      removed: keys.filter((k) => saved[k] === undefined),
    };
  });
  return { settings, instruments: { ids: instruments.map((i) => i.id), changed } };
}

/** Take over the settings of a settle: only what differs is written. */
export function applySettledSettings({ settings, instruments: theirs }: SettleMsg): void {
  const mine = readSettings();
  const now: SongSettings = { ...mine, ...settings };
  if (theirs) {
    const own = new Map(mine.instruments.map((i) => [i.id, i]));
    for (const { id, changes, removed } of theirs.changed) {
      const inst = { ...own.get(id), ...fromTypedJson<Record<string, unknown>>(changes), id } as unknown as Record<string, unknown>;
      for (const k of removed) delete inst[k];
      own.set(id, inst as unknown as InstrumentConfig);
    }
    now.instruments = theirs.ids.flatMap((id) => own.get(id) ?? []);
  }
  for (const msg of settingsChanges(now, mine)) applySettingsChange(msg);
  // The messages say what is in the lists, not the sequence.
  if (settings.curves && !sameJson(settings.curves, songCurves(useAutomationStore.getState().curves))) useAutomationStore.getState().restoreCurves(settings.curves);
  const { instruments } = useInstrumentStore.getState();
  const place = new Map(theirs?.ids.map((id, i) => [id, i]));
  if (theirs && instruments.some((inst, i) => place.get(inst.id) !== i)) {
    useInstrumentStore.setState({ instruments: [...instruments].sort((a, b) => (place.get(a.id) ?? Infinity) - (place.get(b.id) ?? Infinity)) });
  }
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
      if (!sameJson(fx, old[i])) mixer.updateChainEffect(target, i, { enabled: fx.enabled, wet: fx.wet, parameters: fx.parameters });
    });
  };
  groups.forEach((g, i) => {
    const old = mixer.groups[i];
    if (sameJson(g, old)) return;
    mixer.updateGroup(g.id, { name: g.name, volume: g.volume, pan: g.pan, muted: g.muted });
    setChain({ kind: 'group', id: g.id }, g.insertEffects, old.insertEffects);
  });
  sendBuses.forEach((b, bus) => {
    const old = mixer.sendBuses[bus];
    if (!old || sameJson(b, old)) return;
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
    if (c.dubSend !== undefined) mixer.setChannelDubSend(ch, c.dubSend, { stored: true });
    if (c.dubRole !== undefined) mixer.setChannelDubRole(ch, c.dubRole);
    if (c.dubShape !== undefined || c.dubShapeValue !== undefined) mixer.setChannelDubShape(ch, now.dubShape, now.dubShapeValue, { stored: true });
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
