/**
 * FindReplaceDialog - Dialog for finding and replacing notes/instruments/effects
 */

import React, { useState } from 'react';
import { Search, Replace } from 'lucide-react';
import { CustomSelect } from '@components/common/CustomSelect';
import { useTrackerStore, useCursorStore } from '@stores';
import { Modal } from '@components/ui/Modal';
import { ModalHeader } from '@components/ui/ModalHeader';
import { ModalFooter } from '@components/ui/ModalFooter';
import { Button } from '@components/ui/Button';
import { xmNoteToString, xmEffectToString, stringNoteToXM, effectStringToXM } from '@/lib/xmConversions';
import { useDialogKeyboard } from '@hooks/useDialogKeyboard';

interface FindReplaceDialogProps {
  isOpen: boolean;
  onClose: () => void;
}

type SearchType = 'note' | 'instrument' | 'effect';
type SearchScope = 'selection' | 'pattern' | 'all';

export const FindReplaceDialog: React.FC<FindReplaceDialogProps> = ({ isOpen, onClose }) => {
  const patterns = useTrackerStore((s) => s.patterns);
  const currentPatternIndex = useTrackerStore((s) => s.currentPatternIndex);
  const selection = useCursorStore((s) => s.selection);
  const [searchType, setSearchType] = useState<SearchType>('note');
  const [scope, setScope] = useState<SearchScope>('pattern');
  const [findValue, setFindValue] = useState('');
  const [replaceValue, setReplaceValue] = useState('');
  const [matchCount, setMatchCount] = useState<number | null>(null);
  const [replaceCount, setReplaceCount] = useState<number | null>(null);

  const pattern = patterns[currentPatternIndex];

  const handleFind = () => {
    let count = 0;
    const patternsToSearch = scope === 'all' ? patterns : [pattern];

    for (const p of patternsToSearch) {
      for (const channel of p.channels) {
        for (let row = 0; row < p.length; row++) {
          // Skip if scope is selection and this row/channel is outside selection
          if (scope === 'selection' && selection) {
            const minCh = Math.min(selection.startChannel, selection.endChannel);
            const maxCh = Math.max(selection.startChannel, selection.endChannel);
            const minRow = Math.min(selection.startRow, selection.endRow);
            const maxRow = Math.max(selection.startRow, selection.endRow);
            const chIdx = p.channels.indexOf(channel);
            if (chIdx < minCh || chIdx > maxCh || row < minRow || row > maxRow) continue;
          }

          const cell = channel.rows[row];
          if (searchType === 'note' && cell.note && cell.note !== 0 && cell.note !== 97) {
            // Convert XM note to string for comparison
            const noteStr = xmNoteToString(cell.note);
            if (noteStr.toLowerCase().includes(findValue.toLowerCase())) {
              count++;
            }
          } else if (searchType === 'instrument' && cell.instrument !== 0) {
            const instHex = cell.instrument.toString(16).toUpperCase().padStart(2, '0');
            if (instHex.includes(findValue.toUpperCase())) count++;
          } else if (searchType === 'effect' && (cell.effTyp !== 0 || cell.eff !== 0)) {
            // Convert XM effect to string for comparison
            const effectStr = xmEffectToString(cell.effTyp, cell.eff);
            if (effectStr.toLowerCase().includes(findValue.toLowerCase())) {
              count++;
            }
          }
        }
      }
    }

    setMatchCount(count);
    setReplaceCount(null);
  };

  const handleReplace = () => {
    if (!findValue) return;

    let count = 0;

    useTrackerStore.setState((state) => {
      const patternsToModify = scope === 'all' ? state.patterns : [state.patterns[currentPatternIndex]];

      for (const p of patternsToModify) {
        for (let chIdx = 0; chIdx < p.channels.length; chIdx++) {
          const channel = p.channels[chIdx];
          for (let row = 0; row < p.length; row++) {
            // Skip if scope is selection and this row/channel is outside selection
            if (scope === 'selection' && selection) {
              const minCh = Math.min(selection.startChannel, selection.endChannel);
              const maxCh = Math.max(selection.startChannel, selection.endChannel);
              const minRow = Math.min(selection.startRow, selection.endRow);
              const maxRow = Math.max(selection.startRow, selection.endRow);
              if (chIdx < minCh || chIdx > maxCh || row < minRow || row > maxRow) continue;
            }

            const cell = channel.rows[row];

            if (searchType === 'note' && cell.note && cell.note !== 0 && cell.note !== 97) {
              const noteStr = xmNoteToString(cell.note);
              if (noteStr.toLowerCase().includes(findValue.toLowerCase())) {
                if (replaceValue === '') {
                  cell.note = 0; // XM format: 0 = no note
                } else {
                  cell.note = stringNoteToXM(replaceValue.toUpperCase());
                }
                count++;
              }
            } else if (searchType === 'instrument' && cell.instrument !== 0) {
              const instHex = cell.instrument.toString(16).toUpperCase().padStart(2, '0');
              if (instHex.includes(findValue.toUpperCase())) {
                if (replaceValue === '') {
                  cell.instrument = 0; // XM format: 0 = no instrument
                } else {
                  cell.instrument = parseInt(replaceValue, 16) || 0;
                }
                count++;
              }
            } else if (searchType === 'effect' && (cell.effTyp !== 0 || cell.eff !== 0)) {
              const effectStr = xmEffectToString(cell.effTyp, cell.eff);
              if (effectStr.toLowerCase().includes(findValue.toLowerCase())) {
                if (replaceValue === '') {
                  cell.effTyp = 0; // XM format: 0 = no effect
                  cell.eff = 0;    // XM format: 0x00 = no parameter
                } else {
                  const [newEffTyp, newEff] = effectStringToXM(replaceValue.toUpperCase());
                  cell.effTyp = newEffTyp;
                  cell.eff = newEff;
                }
                count++;
              }
            }
          }
        }
      }
    });

    setReplaceCount(count);
    setMatchCount(null);
  };

  // Enhanced keyboard controls: Enter = Find, Ctrl+Enter = Replace All
  useDialogKeyboard({
    isOpen,
    onConfirm: handleFind, // Enter triggers Find
    onCancel: onClose,
    onCtrlEnter: handleReplace, // Ctrl+Enter triggers Replace All
    confirmDisabled: !findValue,
    ctrlEnterDisabled: !findValue,
  });

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      size="sm"
      theme="modern"
      backdropOpacity="medium"
      closeOnBackdropClick={true}
      closeOnEscape={true}
    >
      <ModalHeader
        title="Find & Replace"
        icon={<Search size={18} />}
        onClose={onClose}
        theme="modern"
      />

      {/* Body */}
      <div className="p-4 space-y-4">
        {/* Search type */}
        <div className="flex gap-2">
          {(['note', 'instrument', 'effect'] as SearchType[]).map(type => (
            <Button variant="default" size="sm"
              key={type}
              onClick={() => setSearchType(type)}
              className={`flex-1 px-3 py-2 text-xs rounded transition-colors ${
                searchType === type
                  ? 'bg-accent-primary text-text-inverse'
                  : 'bg-dark-bg text-text-secondary hover:text-text-primary'
              }`}
            >
              {type.charAt(0).toUpperCase() + type.slice(1)}
            </Button>
          ))}
        </div>

        {/* Scope */}
        <div>
          <label className="block text-xs text-text-muted mb-1">Scope</label>
          <CustomSelect
            value={scope}
            onChange={(v) => setScope(v as SearchScope)}
            options={[
              { value: 'selection', label: `Selection ${!selection ? '(none)' : ''}`, disabled: !selection },
              { value: 'pattern', label: 'Current Pattern' },
              { value: 'all', label: 'All Patterns' },
            ]}
            className="w-full px-3 py-2 bg-dark-bg border border-dark-border rounded text-sm text-text-primary"
          />
        </div>

        {/* Find value */}
        <div>
          <label className="block text-xs text-text-muted mb-1">Find</label>
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
            <input
              type="text"
              value={findValue}
              onChange={(e) => setFindValue(e.target.value)}
              placeholder={searchType === 'note' ? 'e.g., C-4' : searchType === 'instrument' ? 'e.g., 01' : 'e.g., A0F'}
              className="w-full pl-9 pr-3 py-2 bg-dark-bg border border-dark-border rounded text-sm text-text-primary font-mono focus:outline-none focus:border-accent-primary"
            />
          </div>
        </div>

        {/* Replace value */}
        <div>
          <label className="block text-xs text-text-muted mb-1">Replace with (empty to clear)</label>
          <div className="relative">
            <Replace size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
            <input
              type="text"
              value={replaceValue}
              onChange={(e) => setReplaceValue(e.target.value)}
              placeholder="Leave empty to clear"
              className="w-full pl-9 pr-3 py-2 bg-dark-bg border border-dark-border rounded text-sm text-text-primary font-mono focus:outline-none focus:border-accent-primary"
            />
          </div>
        </div>

        {/* Results */}
        {matchCount !== null && (
          <p className="text-xs text-accent-primary">Found {matchCount} match{matchCount !== 1 ? 'es' : ''}</p>
        )}
        {replaceCount !== null && (
          <p className="text-xs text-accent-success">Replaced {replaceCount} occurrence{replaceCount !== 1 ? 's' : ''}</p>
        )}
      </div>

      <ModalFooter theme="modern" align="right">
        <Button variant="ghost" onClick={onClose}>
          Close <span className="text-xs opacity-70 ml-2">Esc</span>
        </Button>
        <Button
          variant="default"
          onClick={handleFind}
          disabled={!findValue}
        >
          Find {!findValue ? null : <span className="text-xs opacity-70 ml-2">⏎</span>}
        </Button>
        <Button
          variant="primary"
          onClick={handleReplace}
          disabled={!findValue}
        >
          Replace All {!findValue ? null : <span className="text-xs opacity-70 ml-2">Ctrl+⏎</span>}
        </Button>
      </ModalFooter>
    </Modal>
  );
};
