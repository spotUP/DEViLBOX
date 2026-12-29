/**
 * MixerEQ - Filter + 3-band EQ with kill switches for one DJ deck
 *
 * Horizontal layout: knobs laid out in rows across both decks.
 * Each EQ band has a kill switch button that mutes the frequency range.
 */

import React, { useCallback } from 'react';
import { Knob } from '@components/controls/Knob';
import { useDJStore } from '@/stores/useDJStore';
import * as DJActions from '@/engine/dj/DJActions';
import { deckAccent, deckNumber } from '@/lib/deckIdentity';
import { useDJLayoutContext } from '@/components/dj/DJLayoutContext';

interface MixerEQProps {
  deckId: 'A' | 'B' | 'C';
}

/** Single filter knob for one deck */
export const MixerFilterKnob: React.FC<MixerEQProps & { touch?: boolean; label?: string; size?: 'sm' | 'md' }> = ({ deckId, touch = false, label, size }) => {
  const layout = useDJLayoutContext();
  const filterPosition = useDJStore((s) => s.decks[deckId].filterPosition);

  const handleChange = useCallback((value: number) => {
    DJActions.setDeckFilter(deckId, value);
  }, [deckId]);

  const formatFilter = useCallback((val: number) => {
    if (Math.abs(val) < 0.01) return 'OFF';
    if (val < 0) return 'HPF';
    return 'LPF';
  }, []);

  const deckNum = deckNumber(deckId);

  return (
    <Knob
      value={filterPosition}
      min={-1}
      max={1}
      onChange={handleChange}
      label={label ?? (touch ? 'Filter' : 'FLT')}
      size={size ?? (touch ? 'sm' : layout.mixer.knob)}
      {...(touch ? { color: deckAccent(deckId) } : { tone: 'neutral' as const })}
      bipolar
      defaultValue={0}
      formatValue={formatFilter}
      hideValue
      title={`Deck ${deckNum} Filter — left: high-pass, center: off, right: low-pass`}
      paramKey={`dj.deck${deckId}.filter`}
    />
  );
};

/** The volume of a deck as a knob, where a phone held upright has no room for two faders. */
export const MixerVolumeKnob: React.FC<MixerEQProps & { label?: string }> = ({ deckId, label = 'Volume' }) => {
  const volume = useDJStore((s) => s.decks[deckId].volume);
  const handleChange = useCallback((value: number) => { DJActions.setDeckVolume(deckId, value); }, [deckId]);
  return (
    <Knob value={volume} min={0} max={1} onChange={handleChange} label={label} size="md" color={deckAccent(deckId)} defaultValue={1} hideValue
      title={`Deck ${deckNumber(deckId)} volume: ${Math.round(volume * 100)}%`} />
  );
};

/** Single EQ band knob + kill switch for one deck */
export const MixerEQBandKnob: React.FC<{
  deckId: 'A' | 'B' | 'C';
  band: 'high' | 'mid' | 'low';
  label: string;
  side: 'left' | 'right';
}> = ({ deckId, band, label, side }) => {
  const layout = useDJLayoutContext();
  const eqValue = useDJStore((s) => s.decks[deckId][`eq${band.charAt(0).toUpperCase() + band.slice(1)}` as 'eqHigh' | 'eqMid' | 'eqLow']);
  const killKey = `eq${band.charAt(0).toUpperCase() + band.slice(1)}Kill` as 'eqHighKill' | 'eqMidKill' | 'eqLowKill';
  const killActive = useDJStore((s) => s.decks[deckId][killKey]);

  const handleChange = useCallback((dB: number) => {
    DJActions.setDeckEQ(deckId, band, dB);
  }, [deckId, band]);

  const handleKillDown = useCallback(() => {
    DJActions.setDeckEQKill(deckId, band, true);
  }, [deckId, band]);

  const handleKillUp = useCallback(() => {
    DJActions.setDeckEQKill(deckId, band, false);
  }, [deckId, band]);

  const formatEQ = useCallback((val: number) => {
    if (val === 0) return '0';
    return `${val > 0 ? '+' : ''}${val.toFixed(0)}`;
  }, []);

  const bandKey = band === 'high' ? 'eqHi' : band === 'mid' ? 'eqMid' : 'eqLow';
  const paramKey = `dj.deck${deckId}.${bandKey}`;

  const deckNum = deckNumber(deckId);
  const bandDesc = band === 'high' ? 'treble' : band === 'low' ? 'bass' : 'mid';

  const killButton = (
    <button
      onPointerDown={handleKillDown}
      onPointerUp={handleKillUp}
      onPointerLeave={handleKillUp}
      className={`
        w-4 h-4 rounded-sm text-[7px] font-black leading-none
        flex items-center justify-center flex-shrink-0
        border transition-all duration-75
        ${
          killActive
            ? 'bg-accent-primary border-accent-primary text-text-inverse shadow-glow-sm'
            : 'bg-dark-bgHover border-dark-borderLight text-text-secondary hover:bg-dark-bgActive hover:text-text-primary'
        }
      `}
      title={`Hold to kill ${label}`}
    >
      K
    </button>
  );

  return (
    <div className="flex items-center gap-0.5">
      {side === 'left' && killButton}
      <Knob
        value={eqValue}
        min={-12}
        max={12}
        onChange={handleChange}
        label={label}
        size={layout.mixer.knob}
        tone="neutral"
        bipolar
        defaultValue={0}
        formatValue={formatEQ}
        hideValue
        title={`Deck ${deckNum} EQ ${label} — ${bandDesc} (-12 to +12 dB)`}
        paramKey={paramKey}
      />
      {side === 'right' && killButton}
    </div>
  );
};

/** Full EQ column (legacy — kept for backward compat if needed) */
export const MixerEQ: React.FC<MixerEQProps> = ({ deckId }) => {
  return (
    <div className="flex flex-col items-center gap-0.5">
      <MixerFilterKnob deckId={deckId} />
      <MixerEQBandKnob deckId={deckId} band="high" label="HI" side={deckId === 'A' ? 'left' : 'right'} />
      <MixerEQBandKnob deckId={deckId} band="mid" label="MID" side={deckId === 'A' ? 'left' : 'right'} />
      <MixerEQBandKnob deckId={deckId} band="low" label="LO" side={deckId === 'A' ? 'left' : 'right'} />
    </div>
  );
};
