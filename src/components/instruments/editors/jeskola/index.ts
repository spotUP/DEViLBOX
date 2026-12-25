import React from 'react';
import type { GeneratorEditorProps } from './shared';

import { FSMKickEditor, OomekAggressorEditor } from './DrumEditors';
import { JeskolaNoiseEditor } from './OscillatorEditors';

// Re-export everything
export { FSMKickEditor, FSMKickXPEditor, OomekAggressorEditor } from './DrumEditors';
export { JeskolaTrilokEditor, JeskolaNoiseEditor, CyanPhaseDTMFEditor, ElenzilFrequencyBombEditor } from './OscillatorEditors';
export { MadBrain4FM2FEditor, MadBrainDynamite6Editor, MakkM3Editor, MakkM4Editor } from './FMEditors';
export { JeskolaDelayEditor, JeskolaCrossDelayEditor, JeskolaFreeverbEditor, JeskolaDistortionEditor } from './FXEditors';
export type { GeneratorEditorProps } from './shared';
export { SectionHeader, useBuzzmachineParam } from './shared';

type EditorComponent = React.FC<GeneratorEditorProps>;

/**
 * Panels whose knobs match the machine's own parameter table. Every other machine gets the general BuzzmachineEditor,
 * which has a knob for each parameter in BUZZMACHINE_INFO: the panels for KickXP, Trilok, M3, M4, Dynamite6, 4FM2F,
 * FrequencyBomb, DTMF, Delay, CrossDelay, Freeverb and Distortion number their knobs differently from the machine.
 */
const BUZZMACHINE_EDITORS: Record<string, EditorComponent> = {
  'FSMKick': FSMKickEditor,
  'JeskolaNoise': JeskolaNoiseEditor,
  'OomekAggressor': OomekAggressorEditor,
};

/**
 * Get the appropriate buzzmachine editor component for a machine type
 * @param machineType The buzzmachine type string
 * @returns The editor component or null if no dedicated editor exists
 */
// eslint-disable-next-line react-refresh/only-export-components
export function getJeskolaEditor(machineType: string): EditorComponent | null {
  return BUZZMACHINE_EDITORS[machineType] || null;
}
