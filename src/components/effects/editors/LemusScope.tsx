/** Input and output of a lemus effect. Apart from its editor: the scope draws 30 times a second, the controls need not. */
import React from 'react';
import { useEffectAnalyser } from '@hooks/useEffectAnalyser';
import { EffectOscilloscope } from '../EffectVisualizer';
import { MODULE_COLOR } from './useModule';

export const LemusScope: React.FC<{ effectId: string }> = ({ effectId }) => {
  const { pre, post } = useEffectAnalyser(effectId, 'waveform');
  return <EffectOscilloscope pre={pre} post={post} color={MODULE_COLOR} />;
};
