/**
 * The V2 Speech controls: the V2's own speech voice (Ronan) or the older SAM voice.
 * V2SpeechVoiceControls is the one copy of them; the drum pad editor (V2SpeechUI) and the instrument
 * editor (instruments/controls/V2SpeechControls) both show it.
 * Control inventory: thoughts/shared/research/v2-ronan-parameter-audit-2026-12-28.md
 */

import { Toggle } from '@components/controls/Toggle';
import { Knob } from '@components/controls/Knob';
import React, { useCallback, useEffect, useRef } from 'react';
import type { InstrumentConfig, V2Config, V2SpeechConfig } from '@typedefs/instrument';
import { DEFAULT_V2, DEFAULT_V2_SPEECH } from '@typedefs/instrument';
import { deepMerge } from '@lib/migration';
import { V2_SPEECH_PRESETS } from '@constants/v2FactoryPresets/speech';
import { V2_PRESETS } from '@constants/v2Presets';
import { CustomSelect } from '@components/common/CustomSelect';
import { presetIndexOptions } from '@lib/presets/presetGroups';

interface V2SpeechUIProps {
  config: InstrumentConfig;
  onChange: (config: Partial<InstrumentConfig>) => void;
}

/** Hover text of the phoneme hint: names in the table order of ronan.cpp (phonemtab.h) and its text marks. */
export const RONAN_PHONEME_HINT =
  'Plain English is translated. Phoneme text is used as typed:\n' +
  '! waits for a note, _ holds until the note ends, a number before a phoneme makes it longer, a space is a short silence.\n' +
  'Vowels: ih eh ae ah oh uh ax iy er aa ao uw ix\n' +
  'Double vowels: ey ay oy aw ow ia ea ua\n' +
  'Consonants: ng th sh dh zh ch ll wh el rx h p t k b d g m n f s v z l r w q y j\n' +
  'Example: !kwIH_k !br4AH_UHn !fAA_ks';

/**
 * Tone patches for the V2 voice: the V2 patches of the project. No patch = the V2's plain saw.
 * A preset names only the values it changes, so each is laid over the V2 defaults, as a V2 instrument made from it is.
 */
export const V2_SPEECH_TONES = V2_PRESETS.flatMap((p) => (p.synthType === 'V2' && p.v2
  ? [{ name: p.name ?? 'V2 patch', voice: deepMerge(DEFAULT_V2, p.v2 as Partial<V2Config>) }] : []));
const TONES = V2_SPEECH_TONES;
const PLAIN_SAW = 'saw';
const TONE_OPTIONS = [{ value: PLAIN_SAW, label: 'Plain saw' }, ...TONES.map((t, i) => ({ value: String(i), label: t.name }))];

const whole = (v: number): string => `${Math.round(v)}`;
const lineNumber = (v: number): string => `${Math.round(v) + 1}`;
const LABEL = 'text-[10px] text-text-muted';

export interface V2SpeechVoiceControlsProps {
  settings: V2SpeechConfig;
  /** Gets the whole settings with the change in them. */
  onChange: (settings: V2SpeechConfig) => void;
  /** Knob colour of the instrument editor. */
  knobColor?: string;
  /** Shown under the voice row (the drum pad's preset list). */
  children?: React.ReactNode;
}

export const V2SpeechVoiceControls: React.FC<V2SpeechVoiceControlsProps> = ({ settings, onChange, knobColor, children }) => {
  const v2: V2SpeechConfig = { ...DEFAULT_V2_SPEECH, ...settings };
  const isV2Voice = v2.engine === 'ronan';

  // Knob callbacks read the settings of now, never of the render they were made in (docs/CONTROL_PATTERNS.md)
  const v2Ref = useRef(v2);
  useEffect(() => { v2Ref.current = v2; });
  const set = useCallback((updates: Partial<V2SpeechConfig>) => onChange({ ...v2Ref.current, ...updates }), [onChange]);

  const setSpeed = useCallback((speed: number) => set({ speed }), [set]);
  const setPitch = useCallback((pitch: number) => set({ pitch }), [set]);
  const setFormantShift = useCallback((formantShift: number) => set({ formantShift }), [set]);
  const setTextNumber = useCallback((textNumber: number) => set({ textNumber }), [set]);

  const voiceJson = v2.voice ? JSON.stringify(v2.voice) : '';
  const tone = !v2.voice ? PLAIN_SAW : String(TONES.findIndex((t) => JSON.stringify(t.voice) === voiceJson));

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-3">
        <div className="flex flex-col gap-1">
          <label className={LABEL}>Voice</label>
          <CustomSelect
            value={isV2Voice ? 'ronan' : 'sam'}
            onChange={(val) => set({ engine: val === 'ronan' ? 'ronan' : undefined })}
            zIndex={100000}
            options={[{ value: 'ronan', label: 'V2 (farbrausch speech)' }, { value: 'sam', label: 'SAM' }]}
          />
        </div>

        {isV2Voice && (
          <div className="flex flex-col gap-1">
            <label className={LABEL}>Tone Patch</label>
            <CustomSelect
              value={tone}
              onChange={(val) => set({ voice: val === PLAIN_SAW ? undefined : structuredClone(TONES[parseInt(val)].voice) })}
              placeholder="Own patch"
              zIndex={100000}
              options={TONE_OPTIONS}
            />
          </div>
        )}
      </div>

      {children}

      <div className="flex flex-wrap items-start gap-4">
        {isV2Voice ? (
          <>
            <Knob color={knobColor} label="Text Line" title="Which line of the text is sung (line 1 to 63)" size="sm" min={0} max={62} step={1}
              defaultValue={0} value={v2.textNumber ?? 0} onChange={setTextNumber} formatValue={lineNumber} paramKey="v2Speech.textNumber" />
            <Knob color={knobColor} label="Speed" title="64 is the fastest speech, 127 the slowest" size="sm" min={64} max={127} step={1}
              defaultValue={64} value={Math.max(64, v2.speed)} onChange={setSpeed} formatValue={whole} paramKey="v2Speech.ronanSpeed" />
          </>
        ) : (
          <>
            <Knob color={knobColor} label="Speed" size="sm" min={0} max={127} step={1} defaultValue={64}
              value={v2.speed} onChange={setSpeed} formatValue={whole} paramKey="v2Speech.speed" />
            <Knob color={knobColor} label="Pitch" size="sm" min={0} max={127} step={1} defaultValue={64}
              value={v2.pitch} onChange={setPitch} formatValue={whole} paramKey="v2Speech.pitch" />
          </>
        )}
        <Knob color={knobColor} label="Formant Shift" title="Voice colour: low is a larger mouth, high a smaller one" size="sm" min={0} max={127} step={1}
          defaultValue={64} value={v2.formantShift} onChange={setFormantShift} formatValue={whole} paramKey="v2Speech.formantShift" />
      </div>

      <div className="flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-1 text-[11px] text-text-primary cursor-pointer">
          <Toggle label="Sing Mode" hideLabel size="sm" value={v2.singMode} onChange={(singMode) => set({ singMode })} />
          <span>Sing Mode</span>
        </label>
        {!isV2Voice && (
          <label className="flex items-center gap-1 text-[11px] text-text-primary cursor-pointer">
            <Toggle label="Loop Single Vowel" hideLabel size="sm" value={v2.vowelLoopSingle ?? true} onChange={(vowelLoopSingle) => set({ vowelLoopSingle })} />
            <span>Loop Single Vowel</span>
          </label>
        )}
      </div>

      <div className="p-3 bg-dark-bg rounded border border-dark-borderLight flex flex-col gap-2">
        {isV2Voice ? (
          <>
            <p className={LABEL}>
              {v2.singMode
                ? 'How to sing: each note takes the next syllable of the line. Stop starts the line again.'
                : 'Sing Mode off: one note speaks the whole line.'}
            </p>
            <p className={LABEL}>
              <span tabIndex={0} title={RONAN_PHONEME_HINT} className="text-text-secondary underline decoration-dotted cursor-help">
                Phoneme names
              </span>
              {' '}(hover to read them). One text a line, up to 63 lines.
            </p>
          </>
        ) : (
          <p className={LABEL}>SAM voice. Sing Mode makes the voice follow the played note.</p>
        )}
      </div>
    </div>
  );
};

export const V2SpeechUI: React.FC<V2SpeechUIProps> = ({ config, onChange }) => {
  const settings: V2SpeechConfig = { ...DEFAULT_V2_SPEECH, ...config.v2Speech };
  const set = useCallback((v2Speech: V2SpeechConfig) => onChange({ v2Speech }), [onChange]);

  const handlePresetChange = (presetIndex: number) => {
    const preset = V2_SPEECH_PRESETS[presetIndex]?.v2Speech;
    if (!preset) return;
    set({
      ...settings,
      text: preset.text || '',
      speed: preset.speed ?? 64,
      pitch: preset.pitch ?? 64,
      formantShift: preset.formantShift ?? 64,
      singMode: preset.singMode ?? false,
    });
  };

  return (
    <div className="flex flex-col gap-3">
      <h3 className="text-[11px] font-medium text-text-primary border-b border-dark-borderLight pb-2">
        V2 Speech Synthesizer (farbrausch)
      </h3>
      <V2SpeechVoiceControls settings={settings} onChange={set}>
        <div className="flex flex-col gap-1">
          <label className={LABEL}>Preset</label>
          <CustomSelect
            value=""
            onChange={(val) => handlePresetChange(parseInt(val))}
            placeholder="Select a preset..."
            zIndex={100000}
            options={presetIndexOptions(V2_SPEECH_PRESETS.map((preset, idx) => ({ name: preset.name || `Preset ${idx + 1}` })))}
          />
        </div>
      </V2SpeechVoiceControls>
    </div>
  );
};
