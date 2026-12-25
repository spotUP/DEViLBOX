/**
 * Instrument selection -> MIDI knobs. The MIDI controller always maps to
 * whatever instrument the user is looking at in the synth editor, not just on
 * MIDI note-on events.
 *
 * Lives here, called once at app init, so neither useMIDIStore nor
 * useInstrumentStore touches the other while its module loads (the store used
 * to subscribe from a microtask and then poll for the instrument store, S2).
 */
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { useMIDIStore } from '@/stores/useMIDIStore';
import { getKnobBankForSynth } from './knobBanks';
import { knobPageOf } from './performance/synthParameterMaps';

let unsubscribe: (() => void) | null = null;

type InstrumentState = ReturnType<typeof useInstrumentStore.getState>;
const currentInstrument = (state: InstrumentState) => state.instruments.find(i => i.id === state.currentInstrumentId);
const currentPage = (state: InstrumentState) => { const instrument = currentInstrument(state); return instrument && knobPageOf(instrument); };

/** Show the first page of the current instrument's bank, whatever page the last instrument was left on. */
function showBankOf(state: InstrumentState): void {
  const instrument = currentInstrument(state);
  if (!instrument) return;

  // Defer to a microtask so the set() inside syncKnobsToSynth does not fire
  // subscribers synchronously in the middle of bulk instrument loading
  // (e.g. a song file import); it also keeps a whole song's worth of knob
  // syncs out of the import's own render pass.
  queueMicrotask(() => {
    const store = useMIDIStore.getState();
    const autoBank = getKnobBankForSynth(instrument.synthType);
    if (autoBank && store.knobBank !== autoBank) store.setKnobBank(autoBank);
    store.syncKnobsToSynth(knobPageOf(instrument));
  });
}

/**
 * Subscribe once; a second call returns the existing subscription. Returns the unsubscribe.
 * Syncs at once for the instrument already current, then when another becomes current: by selection, by a song
 * load (a new song's first instrument often has the same id) or by a new synth type. Edits leave the page alone.
 */
export function setupInstrumentSelectionSync(): () => void {
  if (unsubscribe) return unsubscribe;
  const stop = useInstrumentStore.subscribe((state, prevState) => {
    const sameInstrument = state.currentInstrumentId === prevState.currentInstrumentId
      && state.instrumentLoadVersion === prevState.instrumentLoadVersion;
    if (sameInstrument && (state.instruments === prevState.instruments
      || currentPage(state) === currentPage(prevState))) return;
    showBankOf(state);
  });
  showBankOf(useInstrumentStore.getState());
  unsubscribe = () => { stop(); unsubscribe = null; };
  return unsubscribe;
}
