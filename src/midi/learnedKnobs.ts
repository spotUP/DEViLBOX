/**
 * Knobs of the current instrument that MIDI Learn gave to a controller. The mappings are those of CCMapManager, with the
 * value as a 0-1 turn; like the eight bank knobs they turn the instrument on screen, and only if it has that knob.
 */
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { getCCMapManager } from './CCMapManager';
import { TB303_PARAMETERS } from './controllerProfiles';
import { knobsToLearn, routeParameterToEngine } from './performance/parameterRouter';

function ownerOf(knob: string): number | null {
  const { instruments, currentInstrumentId } = useInstrumentStore.getState();
  const instrument = instruments.find((i) => i.id === currentInstrumentId);
  return instrument && knobsToLearn(instrument).some((k) => k.id === knob) ? instrument.id : null;
}

export function routeLearnedKnob(knob: string, turn: number): void {
  const id = ownerOf(knob);
  if (id !== null) routeParameterToEngine(knob, turn, id);
}

/** Learn waits for this controller, or it turns a learned knob of the current instrument: the knob bank leaves it alone. */
export function isLearnedController(cc: number, channel: number): boolean {
  const manager = getCCMapManager();
  return manager.isLearning() || manager.getAllMappings().some((m) => (
    m.ccNumber === cc && (m.midiChannel === undefined || m.midiChannel === channel) && !(m.parameterPath in TB303_PARAMETERS) && ownerOf(m.parameterPath) !== null));
}
