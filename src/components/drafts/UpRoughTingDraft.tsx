/**
 * UpRoughTingDraft.tsx - the drawn front of Up Rough Ting with local state only: nothing here makes sound.
 * Every control answers and the display says what it would do, so the layout can be judged before the core exists.
 */
import React, { useState } from 'react';
import {
  TING_FADER_TARGETS, TING_GROUPS, TING_MODES, UpRoughTingHardware, type TingMode,
} from '@components/instruments/hardware/up-rough-ting/UpRoughTingFront';

const percent = (value: number): string => `${Math.round(value * 100)}%`;

const UpRoughTingDraft: React.FC = () => {
  const [group, setGroup] = useState(0);
  const [mode, setMode] = useState<TingMode>('sound');
  const [faderTarget, setFaderTarget] = useState(0);
  const [choosingTarget, setChoosingTarget] = useState(false);
  const [keys, setKeys] = useState(false);
  const [fine, setFine] = useState(false);
  const [recording, setRecording] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [volume, setVolume] = useState(0.8);
  const [x, setX] = useState(0.5);
  const [y, setY] = useState(0.5);
  const [fader, setFader] = useState(0.6);
  const [litPads, setLitPads] = useState<number[]>([]);
  const [sound, setSound] = useState(1);
  const [voice, setVoice] = useState({ preset: 0, slot: 1, playing: false, microphone: false, shaking: false, level: 1, handle: 0 });

  const names: { label: string; x?: string; y?: string } = TING_MODES[mode];
  const screen = [
    `${TING_GROUPS[group]}  sound ${sound}  ${names.label}${keys ? '  Keys' : ''}${fine ? '  Fine' : ''}`,
    `X ${names.x ?? '-'} ${percent(x)}   Y ${names.y ?? '-'} ${percent(y)}`,
    choosingTarget ? 'Press a pad: what the fader moves' : `Fader ${TING_FADER_TARGETS[faderTarget]} ${percent(fader)}`,
    `${playing ? 'Playing' : 'Stopped'}${recording ? '  Recording' : ''}   Volume ${percent(volume)}`,
  ];

  return (
    <UpRoughTingHardware
      group={group} mode={mode} faderTarget={faderTarget} choosingTarget={choosingTarget} keys={keys} fine={fine}
      recording={recording} playing={playing} volume={volume} x={x} y={y} fader={fader} litPads={litPads}
      // the draft has no sound core: digits follow its own counter, levels and the sound marks stay off
      display={{ lines: screen, readout: String(sound), readoutKind: 'Sound', page: 0, pages: 1, groupLevels: [], groupSounding: [], loaded: false, noSoundYet: false }}
      onGroup={setGroup} onMode={setMode}
      onPad={(pad, down) => setLitPads((lit) => (down ? [...lit, pad] : lit.filter((p) => p !== pad)))}
      onFaderTarget={(target) => { setFaderTarget(target); setChoosingTarget(false); }}
      onChoosingTarget={setChoosingTarget} onKeys={setKeys} onFine={setFine}
      onRecord={() => setRecording((on) => !on)} onPlay={() => setPlaying((on) => !on)}
      onStep={(direction) => setSound((n) => Math.max(1, n + direction))}
      onVolume={setVolume} onX={setX} onY={setY} onFader={setFader}
      voice={{
        ...voice, onPreset: () => setVoice((v) => ({ ...v, preset: (v.preset + 1) % 5 })), onSlot: () => setVoice((v) => ({ ...v, slot: v.slot % 4 + 1 })),
        onPlay: (playing) => setVoice((v) => ({ ...v, playing })), onMicrophone: () => setVoice((v) => ({ ...v, microphone: !v.microphone })),
        onShake: (shaking) => setVoice((v) => ({ ...v, shaking })), onLevel: (level) => setVoice((v) => ({ ...v, level })), onHandle: (handle) => setVoice((v) => ({ ...v, handle })),
      }}
    />
  );
};

export default UpRoughTingDraft;
