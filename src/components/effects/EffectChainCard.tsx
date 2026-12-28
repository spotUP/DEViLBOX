/**
 * EffectChainCard - one effect in the chain column of the effects editor:
 * drag handle, name, mix knob, on/off, remove. On the master bus it also
 * carries the sidechain key and the channels the effect processes.
 */
import React, { useState } from 'react';
import { X, Cpu, Globe, ChevronDown, ChevronUp } from 'lucide-react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { effectDisplayName } from '@constants/unifiedEffects';
import { CustomSelect } from '@components/common/CustomSelect';
import { Knob } from '@components/controls/Knob';
import { EffectRegistry } from '@engine/registry/EffectRegistry';
import { SIDECHAIN_KEY_DRUMS } from '@engine/tone/sidechainKey';
import { toggleChannelTarget } from '@/lib/masterFx/quantizedChannelRouting';
import type { EffectConfig } from '@typedefs/instrument';
import { Button } from '../ui/Button';
import { effectRouteText } from './effectRouteText';
import { sidechainKeyOptions } from './sidechainKeyOptions';
import { useDetectedDrumChannels } from './useDetectedDrumChannels';
import { EFFECT_ENCLOSURE } from './VisualEffectEditors';

export interface SortableEffectItemProps {
  effect: EffectConfig;
  isSelected: boolean;
  onSelect: () => void;
  onToggle: () => void;
  onRemove: () => void;
  onWetChange: (wet: number) => void;
  onChannelSelect: (channels: number[] | undefined) => void;
  /** Aim the effect at a channel role ('nonDrums'), or clear it with undefined. */
  onChannelRole: (role: EffectConfig['channelRole']) => void;
  /** Sidechain-keyed effects only: the channel that triggers it, or -1 for its own input. */
  onKeyChange: (source: number) => void;
  numChannels: number;
  channelNames: string[];
  /** Channel select button text ("1 Drums"); the number alone when omitted. */
  channelLabels?: readonly string[];
  /** Whether the playing engine can take a channel out of the mix. */
  isolationSupported: boolean;
  /** Why not, shown beside the disabled channel buttons. */
  isolationReason?: string | null;
  /** Channel scope ("Apply to") and sidechain key. Master bus only; default true. */
  showChannelRouting?: boolean;
  /** Finger sized controls (44 px). */
  touch?: boolean;
  /**
   * Show the channel scope as one line that opens on a press, and open by itself on the chosen card.
   * Sixteen channel buttons on every card left room for two cards in the chain. Default: always open.
   */
  routingCollapsible?: boolean;
}

export function SortableEffectItem({ effect, isSelected, onSelect, onToggle, onRemove, onWetChange, onChannelSelect, onChannelRole, onKeyChange, numChannels, channelNames, channelLabels, isolationSupported, isolationReason = null, showChannelRouting = true, touch = false, routingCollapsible = false }: SortableEffectItemProps) {
  const [routingChoice, setRoutingChoice] = useState<boolean | null>(null);
  const routingOpen = !routingCollapsible || (routingChoice ?? isSelected);
  const routeText = effect.channelRole === 'nonDrums' ? 'All but drums (auto)' : effectRouteText(effect.selectedChannels, effect.label);
  const sidechainKeyed = EffectRegistry.get(effect.type)?.sidechainKeyed === true;
  const nonDrums = effect.channelRole === 'nonDrums';
  const allChannels = !nonDrums && !Array.isArray(effect.selectedChannels);
  const keySource = Math.round(Number(effect.parameters?.sidechainSource ?? -1));
  const detected = useDetectedDrumChannels(showChannelRouting && nonDrums, showChannelRouting && sidechainKeyed && keySource === SIDECHAIN_KEY_DRUMS);
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: effect.id,
  });

  // Neural effects take the look's secondary accent; the rest take its primary accent
  const enc = effect.category === 'neural'
    ? { ...EFFECT_ENCLOSURE, accent: 'var(--color-accent-secondary)' }
    : EFFECT_ENCLOSURE;

  // 44 px for a finger, a tight icon button for a mouse.
  const hit = touch ? 'min-w-[44px] min-h-[44px] p-0' : 'p-1.5';

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : effect.enabled ? 1 : 0.55,
    background: enc.bg,
    border: isSelected ? `1px solid ${enc.accent}` : `1px solid ${enc.border}`,
    // Format looks drop the soft shadows (--ft-soft-shadow, treatment-tokens.css)
    boxShadow: isDragging
      ? `var(--ft-soft-shadow, 0 8px 24px rgba(0,0,0,0.5), 0 0 0 2px ${enc.accent})`
      : isSelected
        ? `var(--ft-soft-shadow, 0 4px 12px rgba(0,0,0,0.4), 0 0 12px color-mix(in srgb, ${enc.accent} 13%, transparent))`
        : 'var(--ft-soft-shadow, 0 2px 6px rgba(0,0,0,0.3), inset 0 1px 0 rgba(255,255,255,0.04))',
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className="rounded-lg p-3 mb-2 cursor-pointer select-none"
      data-testid="fx-chain-card"
      aria-current={isSelected ? 'true' : undefined}
      onClick={onSelect}
    >
      <div className="flex items-center gap-3">
        {/* Drag Handle */}
        <Button variant="ghost" size="sm"
          {...attributes}
          {...listeners}
          className={`cursor-grab active:cursor-grabbing opacity-40 hover:opacity-70 transition-opacity touch-none ${hit}`}
          aria-label="Drag to reorder"
          style={{ color: enc.accent }}
          title="Drag to reorder"
          onClick={(e) => e.stopPropagation()}
        >
          <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
            <circle cx="4" cy="4" r="1.5" />
            <circle cx="4" cy="8" r="1.5" />
            <circle cx="4" cy="12" r="1.5" />
            <circle cx="10" cy="4" r="1.5" />
            <circle cx="10" cy="8" r="1.5" />
            <circle cx="10" cy="12" r="1.5" />
          </svg>
        </Button>

        {/* LED indicator */}
        <div
          style={{
            width: 7,
            height: 7,
            borderRadius: '50%',
            backgroundColor: effect.enabled ? 'var(--color-success)' : `${enc.bg}`,
            boxShadow: effect.enabled
              ? 'var(--ft-soft-shadow, 0 0 4px 1px color-mix(in srgb, var(--color-success) 50%, transparent))'
              : 'var(--ft-soft-shadow, inset 0 1px 2px rgba(0,0,0,0.5))',
            transition: 'all 0.3s ease',
            flexShrink: 0,
          }}
        />

        {/* Effect Info */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-medium text-[11px] text-text-primary truncate">
              {effect.label ? `${effect.label} ${effectDisplayName(effect)}` : effectDisplayName(effect)}
            </span>
            {effect.category === 'neural' && (
              <span data-ui="badge" className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px]"
                style={{
                  background: `color-mix(in srgb, ${enc.accent} 8%, transparent)`,
                  border: `1px solid color-mix(in srgb, ${enc.accent} 19%, transparent)`,
                  color: `color-mix(in srgb, ${enc.accent} 80%, transparent)`,
                }}
              >
                <Cpu size={8} />
                Neural
              </span>
            )}
            {effect.category === 'wam' && (
              <span data-ui="badge" className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px]"
                style={{
                  background: `color-mix(in srgb, ${enc.accent} 8%, transparent)`,
                  border: `1px solid color-mix(in srgb, ${enc.accent} 19%, transparent)`,
                  color: `color-mix(in srgb, ${enc.accent} 80%, transparent)`,
                }}
              >
                <Globe size={8} />
                WAM
              </span>
            )}
          </div>
          <div className="text-[10px] mt-0.5 text-text-muted">
            {effect.enabled ? 'On' : 'Off'}, mix <span className="font-mono">{effect.wet}%</span>
          </div>
        </div>

        {/* Controls */}
        <div className="flex items-center gap-1.5">
          {/* Wet/Dry knob; pointer events stay here so they do not start a drag */}
          <div onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
            <Knob
              value={effect.wet} min={0} max={100} step={1}
              onChange={onWetChange}
              size="xs" color={enc.accent} hideValue
              title={`Mix: ${effect.wet}%`}
            />
          </div>

          {/* On/Off Toggle */}
          <Button variant="default" size="sm"
            onClick={(e) => {
              e.stopPropagation();
              onToggle();
            }}
            aria-pressed={effect.enabled}
            className={`rounded transition-colors hover:bg-dark-bgHover ${hit}`}
            style={{ color: effect.enabled ? 'var(--color-success)' : 'var(--color-text-muted)' }}
            title={effect.enabled ? 'Switch off' : 'Switch on'}
            aria-label={`${effectDisplayName(effect)} on`}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <path d="M18.36 6.64a9 9 0 1 1-12.73 0" />
              <line x1="12" y1="2" x2="12" y2="12" />
            </svg>
          </Button>

          {/* Remove Button */}
          <Button variant="default" size="sm"
            onClick={(e) => {
              e.stopPropagation();
              onRemove();
            }}
            className={`rounded transition-colors hover:bg-dark-bgHover ${hit}`}
            style={{ color: 'color-mix(in srgb, var(--color-error) 40%, transparent)' }}
            title="Remove effect"
            aria-label={`Remove ${effectDisplayName(effect)}`}
          >
            <X size={14} />
          </Button>
        </div>
      </div>

      {/* Sidechain key: the channel that triggers the effect. It is the defining
          setting of a sidechain effect, so it sits on the card, apart from
          "Apply to" (which channels the effect processes). Both used to be
          channel pickers with nothing to tell them apart, and the one on the
          card was the wrong one (2026-09-29). */}
      {showChannelRouting && sidechainKeyed && routingOpen && (
        <div className="mt-2 pt-2 border-t flex items-center gap-2" style={{ borderColor: `${enc.border}` }}>
          <span
            className="text-[10px] text-text-muted"
            title="The channel that triggers this effect: every hit on it ducks the channels below"
          >
            Key
          </span>
          <span className="flex-1" onClick={(e) => e.stopPropagation()}>
          <CustomSelect
            value={String(keySource)}
            onChange={(v) => onKeyChange(Number(v))}
            options={sidechainKeyOptions(numChannels, channelNames, detected.drumKey)}
            className="w-full bg-dark-bgTertiary border border-dark-borderLight rounded px-2 py-0.5 text-[10px] font-mono text-text-primary"
          />
          </span>
        </div>
      )}

      {/* Channel routing selector — only for formats with multi-output isolation */}
      {/* Only the controls stop the click: the row's empty space selects the
          card like the rest of it. The whole row used to swallow clicks, so
          the lower half of every card did nothing (2026-09-29). */}
      {showChannelRouting && !routingOpen && (
        <div className="mt-2 pt-1 border-t flex items-center gap-1.5" style={{ borderColor: `${enc.border}` }}>
          <span className="text-[10px] text-text-muted">Apply to</span>
          <Button variant="ghost" size="sm"
            onClick={(e) => { e.stopPropagation(); setRoutingChoice(true); }}
            aria-expanded={false}
            title="Choose the channels this effect processes"
            className={`ml-auto min-w-0 !px-1 text-[10px] font-normal text-text-secondary ${touch ? 'min-h-[44px]' : ''}`}
          >
            <span className="truncate">{routeText}</span> <ChevronDown size={12} className="shrink-0" />
          </Button>
        </div>
      )}
      {showChannelRouting && routingOpen && (
      <div className="mt-2 pt-2 border-t" style={{ borderColor: `${enc.border}` }}>
        <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
          <span
            className="text-[10px] text-text-muted"
            title="The channels this effect processes"
          >
            Apply to
          </span>
          <Button variant="default" size="sm"
            onClick={(e) => { e.stopPropagation(); onChannelSelect(undefined); }}
            disabled={!isolationSupported}
            className={`px-1.5 py-0.5 text-[10px] font-normal rounded transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${touch ? 'min-h-[44px] min-w-[44px] ' : ''}${
              allChannels
                ? 'text-text-primary border'
                : 'text-text-muted hover:text-text-secondary border border-transparent'
            }`}
            style={allChannels ? { background: `color-mix(in srgb, ${enc.accent} 19%, transparent)`, borderColor: `color-mix(in srgb, ${enc.accent} 38%, transparent)` } : {}}
          >
            All
          </Button>
          <Button variant="default" size="sm"
            onClick={(e) => { e.stopPropagation(); onChannelRole(nonDrums ? undefined : 'nonDrums'); }}
            disabled={!isolationSupported}
            className={`px-1.5 py-0.5 text-[10px] font-normal rounded transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${touch ? 'min-h-[44px] min-w-[44px] ' : ''}${
              nonDrums
                ? 'text-text-primary border'
                : 'text-text-muted hover:text-text-secondary border border-transparent'
            }`}
            style={nonDrums ? { background: `color-mix(in srgb, ${enc.accent} 19%, transparent)`, borderColor: `color-mix(in srgb, ${enc.accent} 38%, transparent)` } : {}}
            title="Every channel except the drums, found for each song"
          >
            No drums
          </Button>
          <span className="text-[10px] ml-auto text-text-muted">{routeText}</span>
          {routingCollapsible && (
            <Button variant="ghost" size="sm"
              onClick={(e) => { e.stopPropagation(); setRoutingChoice(false); }}
              aria-expanded
              aria-label="Hide the channel buttons"
              title="Hide the channel buttons"
              className={`!px-1 text-text-muted ${touch ? 'min-w-[44px] min-h-[44px]' : ''}`}
            >
              <ChevronUp size={12} />
            </Button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {Array.from({ length: numChannels }, (_, i) => {
            // NO DRUMS lights the channels the classifier left in; a click
            // turns that set into an explicit selection.
            const sel = nonDrums ? (detected.nonDrumChannels ?? undefined) : effect.selectedChannels;
            const isOn = Array.isArray(sel) && sel.includes(i);
            return (
              <Button variant="ghost" size="sm"
                key={i}
                onClick={(e) => {
                  e.stopPropagation();
                  onChannelSelect(toggleChannelTarget(sel, i, numChannels));
                }}
                disabled={!isolationSupported}
                className={`px-1.5 whitespace-nowrap text-[10px] font-normal rounded transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${touch ? 'min-h-[44px] min-w-[44px]' : 'h-5'}`}
                style={{
                  background: isOn ? `color-mix(in srgb, ${enc.accent} 19%, transparent)` : 'var(--color-bg-tertiary)',
                  border: isOn ? `1px solid color-mix(in srgb, ${enc.accent} 38%, transparent)` : '1px solid var(--color-border-light)',
                  color: isOn ? `${enc.accent}` : 'var(--color-text-secondary)',
                }}
                title={`Channel ${channelLabels?.[i] ?? i + 1}`}
              >
                {channelLabels?.[i] ?? i + 1}
              </Button>
            );
          })}
        </div>
        {!isolationSupported && isolationReason && (
          <p className="mt-1.5 text-[10px] text-accent-warning">{isolationReason}</p>
        )}
      </div>
      )}
    </div>
  );
}

