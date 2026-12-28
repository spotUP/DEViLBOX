/**
 * useEffectInput - Effect type entry, effect parameter input, volume effects.
 * Handles instrument column, volume column (VOL1/VOL2), effect type/param,
 * effect2 type/param, flag columns, and probability column.
 */

import { isMixColumn } from '@/lib/tracker/mixColumns';
import { getColumnField } from '@/lib/tracker/noteColumns';
import { columnPatchAt } from '@/lib/tracker/columnPatchAt';
import { useCallback, useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useTrackerStore, useCursorStore, useTransportStore } from '@stores';
import { useEditorStore } from '@stores/useEditorStore';
import {
  HEX_DIGITS_ALL,
  VOL1_KEY_MAP,
  IT_VOL1_KEY_MAP,
  EFFECT_TYPE_KEY_MAP,
  type TrackerInputRefs,
} from './inputConstants';
import { isKeyHandled } from '@lib/tracker/keyHandledSentinel';
import { effectNotationOf, furnaceEffectTypeAfterDigit } from '@lib/tracker/effectNotation';
import { SUNVOX_MAX_VELOCITY } from '@lib/song/sunvoxTimeline';
import { applyVolumeHighNibble, applyVolumeLowNibble } from '@lib/tracker/volumeColumnEdit';
import { useFormatStore } from '@stores/useFormatStore';
import { notify } from '@/stores/useNotificationStore';
import { hybridTypedGrid } from '@/engine/amigahybrid/amigaHybridCommands';
import { storedChipGrid } from '@/lib/tracker/storedChipGrid';
import { strcTypedEffect } from '@/lib/import/formats/commandStreamEffectGlyphs';
import { voices8TypedEffect } from '@/lib/import/formats/voices8EffectGlyphs';
import { neoGeoDroppedEffectWarning } from '@/lib/export/neogeo/neoGeoChannelEffects';

// One warning per dropped message (channel kind + effect) per session; entry is never blocked.
const warnedDroppedEffects = new Set<string>();

const activeCapabilities = activeSongCapabilities;

/** Format effect gate for typed entry: same rule as the effect picker (songCapabilities.effectFits). Warns and returns true when refused.
 *  Furnace-notation entry is not gated: those cells hold Furnace codes, and Furnace has no effectTypes list. */
export function refuseEffect(effTyp: number): boolean {
  const reason = activeCapabilities().effectReason(effTyp);
  if (reason) notify.warning(reason);
  return reason !== null;
}

// limitedEntry lives in useSongCapabilities (no hook imports), so hivelyEdit can use it without an import cycle.
import { activeSongCapabilities, limitedEntry } from '@/hooks/useSongCapabilities';
export { limitedEntry };

export const useEffectInput = (refs: TrackerInputRefs) => {
  const { cursorRef } = refs;

  const {
    patterns,
    currentPatternIndex,
  } = useTrackerStore(useShallow((state) => ({
    patterns: state.patterns,
    currentPatternIndex: state.currentPatternIndex,
  })));

  const recordMode = useEditorStore((state) => state.recordMode);

  const setCell = useTrackerStore((state) => state.setCell);
  // FT2 nibble-cursor post-entry move: writes a nibble then advances one nibble
  // right within the cell, jumps effTyp→effParam, or drops a row on the last
  // nibble (per edit step + behavior gate). Single source of truth in the store.
  const applyEntryAdvance = useCursorStore((state) => state.applyEntryAdvance);

  const pattern = patterns[currentPatternIndex];

  // Handle effect/data entry keydown events. Returns true if handled.
  const handleKeyDown = useCallback(
    (e: KeyboardEvent): boolean => {
      if (isKeyHandled(e)) return false;
      if (!recordMode) return false;
      // FT2 rule, same as the note column: a held key auto-repeats while the song
      // is stopped (edit mode), so holding `0` writes a column of zeros. While the
      // song plays, repeats are dropped so a held key does not spray a channel.
      if (e.repeat && useTransportStore.getState().isPlaying) return false;

      const key = e.key;
      const keyLower = key.toLowerCase();
      if (e.altKey || e.ctrlKey || e.metaKey) return false;

      const currentCell = pattern.channels[cursorRef.current.channelIndex].rows[cursorRef.current.rowIndex];

      // ---------- EFFECT in the format's own code (effectNotation 'named', Amiga Hybrid): typed like a ProTracker effect ----------
      const namedColumn = cursorRef.current.columnType;
      if ((namedColumn === 'effTyp' || namedColumn === 'effParam' || namedColumn === 'effParam2') && key.length === 1 && key !== ' '
        && effectNotationOf(pattern.channels[cursorRef.current.channelIndex].channelMeta) === 'named') {
        e.preventDefault(); // a key that says nothing here writes nothing: the tracker effect letters below are not this format's
        // The grid column the cursor is in: the knob column (0) or an effect column (useCursorStore channelColumns).
        const effectColumn = cursorRef.current.noteColumnIndex ?? 0;
        const typed = hybridTypedGrid(currentCell, effectColumn, namedColumn, cursorRef.current.digitIndex, key);
        if (typeof typed === 'string') { notify.warning(typed); return true; }
        if (!typed) return true;
        setCell(cursorRef.current.channelIndex, cursorRef.current.rowIndex, typed.patch);
        // Four digits are one value: behind the second digit the cursor goes on to the third.
        if (namedColumn === 'effParam' && cursorRef.current.digitIndex === 1 && typed.wide) {
          useCursorStore.getState().moveCursorToChannelAndColumn(cursorRef.current.channelIndex, 'effParam2', effectColumn, 0);
        } else applyEntryAdvance(namedColumn, cursorRef.current.digitIndex);
        return true;
      }

      // ---------- INSTRUMENT COLUMN (hex digits only) ----------
      if (cursorRef.current.columnType === 'instrument' && HEX_DIGITS_ALL.includes(key)) {
        e.preventDefault();
        const hexDigit = parseInt(key, 16);
        const currentValue = currentCell.instrument || 0;

        const meta = pattern.channels[cursorRef.current.channelIndex].channelMeta;
        const digits = meta?.instrumentDigits ?? 2;
        const shift = 4 * Math.max(0, digits - 1 - cursorRef.current.digitIndex);
        const typed = (currentValue & (16 ** digits - 1) & ~(0xf << shift)) | (hexDigit << shift);
        const newValue = limitedEntry('instrument', Math.min(meta?.sunvoxSource ? 16 ** digits - 1 : 128, typed)) ?? typed;
        setCell(cursorRef.current.channelIndex, cursorRef.current.rowIndex, { instrument: newValue });
        applyEntryAdvance(cursorRef.current.columnType, cursorRef.current.digitIndex);
        return true;
      }

      // ---------- NOTE COLUMN DELAY (note columns 2 and up of a channel with noteColDelay): two hex digits of delay ticks ----------
      const delayNci = cursorRef.current.noteColumnIndex ?? 0;
      if (cursorRef.current.columnType === 'volume' && delayNci > 0
        && pattern.channels[cursorRef.current.channelIndex]?.channelMeta?.noteColDelay === true && HEX_DIGITS_ALL.includes(key)) {
        e.preventDefault();
        const current = getColumnField(currentCell, delayNci, 'delay') ?? 0;
        const hexDigit = parseInt(key, 16);
        const next = cursorRef.current.digitIndex === 0 ? (hexDigit << 4) | (current & 0x0f) : (current & 0xf0) | hexDigit;
        setCell(cursorRef.current.channelIndex, cursorRef.current.rowIndex, columnPatchAt(cursorRef.current.channelIndex, cursorRef.current.rowIndex, delayNci, { delay: next }));
        applyEntryAdvance(cursorRef.current.columnType, cursorRef.current.digitIndex);
        return true;
      }

      // ---------- VOLUME AS HEX BYTE (channelMeta.volumeHex): two hex nibbles typed as they are ----------
      if (cursorRef.current.columnType === 'volume' && pattern.channels[cursorRef.current.channelIndex]?.channelMeta?.volumeHex === true && HEX_DIGITS_ALL.includes(key)) {
        e.preventDefault();
        const current = currentCell.volume || 0;
        const hexDigit = parseInt(key, 16);
        const typed = cursorRef.current.digitIndex === 0 ? (hexDigit << 4) | (current & 0x0f) : (current & 0xf0) | hexDigit;
        // A SunVox velocity ends at 81; the player writes no higher one, so the grid shows none.
        const next = pattern.channels[cursorRef.current.channelIndex].channelMeta?.sunvoxSource ? Math.min(SUNVOX_MAX_VELOCITY, typed) : typed;
        setCell(cursorRef.current.channelIndex, cursorRef.current.rowIndex, { volume: next });
        applyEntryAdvance(cursorRef.current.columnType, cursorRef.current.digitIndex);
        return true;
      }

      if (cursorRef.current.columnType === 'volume') {
        const currentValue = currentCell.volume || 0;
        // Select volume key map based on scheme (IT/OpenMPT use different keys)
        const behavior = useEditorStore.getState().activeBehavior;
        const volKeyMap = (behavior.itMaskVariables || behavior.itThreeNoteTypes) ? IT_VOL1_KEY_MAP : VOL1_KEY_MAP;

        if (cursorRef.current.digitIndex === 0) {
          const vol1Key = volKeyMap[keyLower];
          if (vol1Key !== undefined) {
            e.preventDefault();
            const newValue = limitedEntry('volumeColumn', applyVolumeHighNibble(currentValue, vol1Key));
            if (newValue === null) return true;
            setCell(cursorRef.current.channelIndex, cursorRef.current.rowIndex, { volume: newValue });
            applyEntryAdvance(cursorRef.current.columnType, cursorRef.current.digitIndex);
            return true;
          }
        } else {
          if (HEX_DIGITS_ALL.includes(key)) {
            e.preventDefault();
            const hexDigit = parseInt(key, 16);
            // FT2: the 2nd nibble replaces ONLY the value nibble and preserves
            // the existing high-nibble command class (never fabricates 0x1x).
            const newValue = limitedEntry('volumeColumn', applyVolumeLowNibble(currentValue, hexDigit));
            if (newValue === null) return true;
            setCell(cursorRef.current.channelIndex, cursorRef.current.rowIndex, { volume: newValue });
            applyEntryAdvance(cursorRef.current.columnType, cursorRef.current.digitIndex);
            return true;
          }
        }
      }

      // ---------- EFFECT TYPE in Furnace notation: two hex digits (the Furnace code) ----------
      const typeCol = cursorRef.current.columnType;
      if ((typeCol === 'effTyp' || typeCol === 'effTyp2') && HEX_DIGITS_ALL.includes(key)
        && effectNotationOf(pattern.channels[cursorRef.current.channelIndex]?.channelMeta) === 'furnace') {
        e.preventDefault();
        const current = (typeCol === 'effTyp' ? currentCell.effTyp : currentCell.effTyp2) || 0;
        const next = furnaceEffectTypeAfterDigit(current, cursorRef.current.digitIndex, parseInt(key, 16));
        setCell(cursorRef.current.channelIndex, cursorRef.current.rowIndex, typeCol === 'effTyp' ? { effTyp: next } : { effTyp2: next });
        // Second digit completes the code: warn if the Neo Geo compiler drops it on this channel kind.
        const dropped = cursorRef.current.digitIndex === 1
          ? neoGeoDroppedEffectWarning(useFormatStore.getState().furnaceNative?.chipIds, cursorRef.current.channelIndex, next) : null;
        if (dropped && !warnedDroppedEffects.has(dropped)) { warnedDroppedEffects.add(dropped); notify.warning(dropped); }
        applyEntryAdvance(typeCol, cursorRef.current.digitIndex);
        return true;
      }

      // ---------- EFFECT TYPE (EFX0): FT2 effect command keys (0-9, A-Z) ----------
      if (cursorRef.current.columnType === 'effTyp') {
        const effKey = EFFECT_TYPE_KEY_MAP[keyLower];
        if (effKey !== undefined) {
          e.preventDefault();
          const onlyEffect = useFormatStore.getState().uadePatternLayout?.onlyEffect;
          if (!onlyEffect && refuseEffect(effKey)) return true;
          const effChar = effKey < 10 ? effKey.toString() : String.fromCharCode(55 + effKey);
          const effParam = currentCell.eff || 0;
          const effectString = effChar + effParam.toString(16).padStart(2, '0').toUpperCase();
          setCell(cursorRef.current.channelIndex, cursorRef.current.rowIndex, {
            effTyp: onlyEffect ?? (storedChipGrid(useFormatStore.getState()) === 'strc' ? strcTypedEffect(effKey) : voices8TypedEffect(pattern.importMetadata?.sourceFormat, effKey)),
            effect: effectString
          });
          applyEntryAdvance(cursorRef.current.columnType, cursorRef.current.digitIndex);
          return true;
        }
      }

      // ---------- EFFECT PARAMETER (EFX1/EFX2): Hex digits only ----------
      if (cursorRef.current.columnType === 'effParam' && HEX_DIGITS_ALL.includes(key)) {
        e.preventDefault();
        const hexDigit = parseInt(key, 16);
        const currentValue = currentCell.eff || 0;

        let newValue: number;
        if (cursorRef.current.digitIndex === 0) {
          newValue = (hexDigit << 4) | (currentValue & 0x0F);
        } else {
          newValue = (currentValue & 0xF0) | hexDigit;
        }

        const effTyp = currentCell.effTyp || 0;
        newValue = limitedEntry('effectParam', newValue, effTyp) ?? newValue;
        const effChar = effTyp < 10 ? effTyp.toString() : String.fromCharCode(55 + effTyp);
        const effectString = effChar + newValue.toString(16).padStart(2, '0').toUpperCase();

        const onlyEffect = useFormatStore.getState().uadePatternLayout?.onlyEffect;
        setCell(cursorRef.current.channelIndex, cursorRef.current.rowIndex, {
          ...(onlyEffect ? { effTyp: onlyEffect } : {}),
          eff: newValue,
          effect: effectString
        });
        applyEntryAdvance(cursorRef.current.columnType, cursorRef.current.digitIndex);
        return true;
      }

      // ---------- EFFECT2 TYPE (EFX2_0): FT2 effect command keys (0-9, A-Z) ----------
      if (cursorRef.current.columnType === 'effTyp2') {
        const effKey = EFFECT_TYPE_KEY_MAP[keyLower];
        if (effKey !== undefined) {
          e.preventDefault();
          if (refuseEffect(effKey)) return true;
          const effChar = effKey < 10 ? effKey.toString() : String.fromCharCode(55 + effKey);
          const effParam = currentCell.eff2 || 0;
          const effectString = effChar + effParam.toString(16).padStart(2, '0').toUpperCase();
          setCell(cursorRef.current.channelIndex, cursorRef.current.rowIndex, {
            effTyp2: effKey,
            effect2: effectString
          });
          applyEntryAdvance(cursorRef.current.columnType, cursorRef.current.digitIndex);
          return true;
        }
      }

      // ---------- FLAG COLUMNS: 'A' for accent, 'S' for slide, 'M' for mute, 'H' for hammer, 'T' for tie, '0'/'.' to clear ----------
      if (cursorRef.current.columnType === 'flag1' || cursorRef.current.columnType === 'flag2' || cursorRef.current.columnType === 'flag3' || cursorRef.current.columnType === 'flag4') {
        const flagField = cursorRef.current.columnType;

        if (keyLower === 'a') {
          e.preventDefault();
          setCell(cursorRef.current.channelIndex, cursorRef.current.rowIndex, { [flagField]: 1 });
          applyEntryAdvance(cursorRef.current.columnType, cursorRef.current.digitIndex);
          return true;
        }
        if (keyLower === 's') {
          e.preventDefault();
          setCell(cursorRef.current.channelIndex, cursorRef.current.rowIndex, { [flagField]: 2 });
          applyEntryAdvance(cursorRef.current.columnType, cursorRef.current.digitIndex);
          return true;
        }
        if (keyLower === 'm') {
          e.preventDefault();
          setCell(cursorRef.current.channelIndex, cursorRef.current.rowIndex, { [flagField]: 3 });
          applyEntryAdvance(cursorRef.current.columnType, cursorRef.current.digitIndex);
          return true;
        }
        if (keyLower === 'h') {
          e.preventDefault();
          setCell(cursorRef.current.channelIndex, cursorRef.current.rowIndex, { [flagField]: 4 });
          applyEntryAdvance(cursorRef.current.columnType, cursorRef.current.digitIndex);
          return true;
        }
        if (keyLower === 't') {
          e.preventDefault();
          setCell(cursorRef.current.channelIndex, cursorRef.current.rowIndex, { [flagField]: 5 });
          applyEntryAdvance(cursorRef.current.columnType, cursorRef.current.digitIndex);
          return true;
        }
        if (key === '0' || key === '.') {
          e.preventDefault();
          setCell(cursorRef.current.channelIndex, cursorRef.current.rowIndex, { [flagField]: 0 });
          applyEntryAdvance(cursorRef.current.columnType, cursorRef.current.digitIndex);
          return true;
        }
      }

      // ---------- EFFECT2 PARAMETER (EFX2_1/EFX2_2): Hex digits only ----------
      if (cursorRef.current.columnType === 'effParam2' && HEX_DIGITS_ALL.includes(key)) {
        e.preventDefault();
        const hexDigit = parseInt(key, 16);
        const currentValue = currentCell.eff2 || 0;

        let newValue: number;
        if (cursorRef.current.digitIndex === 0) {
          newValue = (hexDigit << 4) | (currentValue & 0x0F);
        } else {
          newValue = (currentValue & 0xF0) | hexDigit;
        }

        const effTyp2 = currentCell.effTyp2 || 0;
        newValue = limitedEntry('effectParam', newValue, effTyp2) ?? newValue;
        const effChar = effTyp2 < 10 ? effTyp2.toString() : String.fromCharCode(55 + effTyp2);
        const effectString = effChar + newValue.toString(16).padStart(2, '0').toUpperCase();

        setCell(cursorRef.current.channelIndex, cursorRef.current.rowIndex, {
          eff2: newValue,
          effect2: effectString
        });
        applyEntryAdvance(cursorRef.current.columnType, cursorRef.current.digitIndex);
        return true;
      }

      // ---------- MIX COLUMNS (pan, send A, send B): two hex digits ----------
      const mixCol = cursorRef.current.columnType;
      if (isMixColumn(mixCol) && /^[0-9a-f]$/i.test(key)) {
        e.preventDefault();
        const digit = parseInt(key, 16);
        const value = currentCell[mixCol] ?? 0;
        const { digitIndex } = cursorRef.current;
        setCell(cursorRef.current.channelIndex, cursorRef.current.rowIndex, {
          [mixCol]: digitIndex === 0 ? (digit << 4) | (value & 0x0f) : (value & 0xf0) | digit,
        });
        applyEntryAdvance(mixCol, digitIndex);
        return true;
      }

      // ---------- PROBABILITY COLUMN: Decimal digits 0-9 (percentage 0-99) ----------
      if (cursorRef.current.columnType === 'probability' && /^[0-9]$/.test(key)) {
        e.preventDefault();
        const digit = parseInt(key, 10);
        const currentValue = currentCell.probability || 0;

        let newValue: number;
        if (cursorRef.current.digitIndex === 0) {
          newValue = (digit * 10) + (currentValue % 10);
        } else {
          newValue = (Math.floor(currentValue / 10) * 10) + digit;
        }

        newValue = Math.min(99, Math.max(0, newValue));

        setCell(cursorRef.current.channelIndex, cursorRef.current.rowIndex, { probability: newValue });
        applyEntryAdvance(cursorRef.current.columnType, cursorRef.current.digitIndex);
        return true;
      }

      // ---------- ORNAMENT COLUMN (PT3, STRC): one hex digit 0-F ----------
      // shortcut: in PT3 only lines that already store an ornament are editable (byte rewritten in place); inserting one needs an encoder that grows the line.
      if (cursorRef.current.columnType === 'ornament' && /^[0-9a-f]$/i.test(key)) {
        if ((currentCell.ornament ?? -1) < 0 && storedChipGrid(useFormatStore.getState()) !== 'strc') return false;
        e.preventDefault();
        setCell(cursorRef.current.channelIndex, cursorRef.current.rowIndex, { ornament: parseInt(key, 16) });
        applyEntryAdvance(cursorRef.current.columnType, cursorRef.current.digitIndex);
        return true;
      }

      return false;
    },
    [recordMode, pattern, setCell, applyEntryAdvance, cursorRef]
  );

  return useMemo(() => ({ handleKeyDown }), [handleKeyDown]);
};
