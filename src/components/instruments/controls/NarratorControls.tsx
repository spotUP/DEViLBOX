/**
 * Amiga Narrator editor: text, voice parameters and the Workbench ADF upload
 * that unlocks the original narrator.device 33.2 voice.
 */
import React, { useEffect, useRef } from 'react';
import type { NarratorConfig } from '@/types/instrument';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { CustomSelect } from '@components/common/CustomSelect';
import { Button } from '@components/ui/Button';
import { notify } from '@stores/useNotificationStore';
import { useNarratorVoiceStore } from '@/stores/useNarratorVoiceStore';
import { narratorPhonemes } from '@/engine/narrator/narratorRender';
import { useInstrumentColors } from '@/hooks/useInstrumentColors';

export interface NarratorControlsProps {
  config: NarratorConfig;
  onChange: (updates: Partial<NarratorConfig>) => void;
}

const SEX_OPTIONS = [{ value: '0', label: 'Male' }, { value: '1', label: 'Female' }];
const MODE_OPTIONS = [{ value: '0', label: 'Natural' }, { value: '1', label: 'Robotic' }];

/** Hidden file input + Button that reads a Workbench ADF into the narrator voice store. */
const MALE_PITCH = 110;
const FEMALE_PITCH = 200;

export const NarratorAdfUpload: React.FC<{ onLoaded?: () => void }> = ({ onLoaded }) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const amigaVoice = useNarratorVoiceStore((s) => s.amigaVoice);
  const onFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      useNarratorVoiceStore.getState().loadAdf(new Uint8Array(await file.arrayBuffer()));
      notify.success('Amiga narrator voice loaded from Workbench disk');
      onLoaded?.();
    } catch (e) {
      notify.error(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <div className="flex items-center gap-2">
      <input ref={inputRef} type="file" accept=".adf" className="hidden"
        onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ''; }} />
      <Button variant="default" size="sm" onClick={() => inputRef.current?.click()}>Load Workbench Disk (ADF)</Button>
      <span className="text-[10px] font-mono text-text-muted">
        {amigaVoice ? `Amiga voice: ${amigaVoice.source}` : 'Amiga voice not loaded (Workbench 1.2 or 1.3 disk)'}
      </span>
    </div>
  );
};

export const NarratorControls: React.FC<NarratorControlsProps> = ({ config, onChange }) => {
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; });
  const { knob: knobColor, panelBg, panelStyle } = useInstrumentColors('#ffcc33');
  const amigaVoice = useNarratorVoiceStore((s) => s.amigaVoice);
  const set = (u: Partial<NarratorConfig>) => onChange({ ...configRef.current, ...u });
  // English text the phonemes came from, so switching phonetic off gives it back.
  const plainTextRef = useRef<string | null>(null);
  // Phonetic mode reads the text as phoneme codes; English text there is a SpeakError and silence, so translate it on the way in.
  const setPhonetic = (on: boolean) => {
    const cur = configRef.current;
    if (on === cur.phonetic) return;
    if (on) {
      plainTextRef.current = cur.text;
      set({ phonetic: true, text: narratorPhonemes(cur).trim() });
    } else {
      set({ phonetic: false, text: plainTextRef.current ?? cur.text });
      plainTextRef.current = null;
    }
  };

  return (
    <div className="flex flex-col gap-2 p-2 h-full overflow-y-auto scrollbar-modern">
      <div className={`p-2 rounded-lg border ${panelBg} flex flex-col gap-2`} style={panelStyle}>
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-mono text-text-secondary uppercase">Speech Text</span>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <Toggle label="Phonetic" value={config.phonetic} onChange={setPhonetic} size="sm" hideLabel />
            <span className="text-[10px] font-mono text-text-muted">Phonetic</span>
          </label>
        </div>
        <input
          type="text"
          value={config.text}
          onChange={(e) => set({ text: e.target.value })}
          className="bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs px-2 py-1 focus:ring-1 focus:ring-accent-primary outline-none"
          placeholder={config.phonetic ? 'HEH4LOW.' : 'Hello, I am the Amiga narrator.'}
        />
      </div>

      <div className={`p-2 rounded-lg border ${panelBg} flex flex-wrap items-end gap-4`} style={panelStyle}>
        <Knob value={config.pitch} min={65} max={320} onChange={(v) => set({ pitch: Math.round(v) })} label="Pitch" unit="Hz" color={knobColor} />
        <Knob value={config.rate} min={40} max={400} onChange={(v) => set({ rate: Math.round(v) })} label="Rate" unit="WPM" color={knobColor} />
        <Knob value={config.sampfreq} min={5000} max={28000} onChange={(v) => set({ sampfreq: Math.round(v) })} label="Sample Rate" unit="Hz" color={knobColor} />
        <div className="flex flex-col gap-1">
          <span className="text-[10px] font-mono text-text-muted">Sex</span>
          <CustomSelect value={String(config.sex)} options={SEX_OPTIONS} onChange={(v) => {
              const sex = v === '1' ? 1 : 0;
              // The device only moves formants for sex; Amiga programs raised pitch by hand. Swap the default pitch along, keep a custom one.
              const cur = configRef.current.pitch;
              const pitch = cur === FEMALE_PITCH && sex === 0 ? MALE_PITCH : cur === MALE_PITCH && sex === 1 ? FEMALE_PITCH : cur;
              set({ sex, pitch });
            }}
            className="bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs px-2 py-1" />
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-[10px] font-mono text-text-muted">Mode</span>
          <CustomSelect value={String(config.mode)} options={MODE_OPTIONS} onChange={(v) => set({ mode: v === '1' ? 1 : 0 })}
            className="bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs px-2 py-1" />
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-[10px] font-mono text-text-muted">Voice</span>
          <CustomSelect value={config.voice}
            options={[{ value: 'free', label: 'Free (built in)' }, { value: 'amiga', label: 'Amiga 33.2 (from disk)', disabled: !amigaVoice }]}
            onChange={(v) => set({ voice: v === 'amiga' ? 'amiga' : 'free' })}
            className="bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs px-2 py-1" />
        </div>
      </div>

      <div className={`p-2 rounded-lg border ${panelBg}`} style={panelStyle}>
        <NarratorAdfUpload onLoaded={() => set({ voice: 'amiga' })} />
      </div>
    </div>
  );
};
