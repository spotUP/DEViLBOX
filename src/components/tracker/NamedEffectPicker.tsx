/**
 * NamedEffectPicker - the command list of a cell whose effect column is written by name (Amiga Hybrid).
 *
 * Two steps, both with the keyboard alone: search and pick a command or knob (Up, Down, Enter), then give each of its values
 * in the unit the grid shows (type "62%" or "1.2 kHz", or turn it with Up and Down; Enter goes on and writes the cell).
 * Escape leaves the cell as it was. The list, the words and the value laws are those of amigaHybridCommands.
 */
import React, { useMemo, useRef, useState } from 'react';
import { Modal } from '@components/ui/Modal';
import { ModalHeader } from '@components/ui/ModalHeader';
import { Button } from '@components/ui/Button';
import { useTrackerStore } from '@stores';
import { notify } from '@/stores/useNotificationStore';
import {
  hybridColumnBytes, hybridGridSlot, hybridPlacedCommand, hybridIsKnob, hybridCommandChoices, hybridCommandWords, hybridFieldValue, hybridTypedValue, withHybridFieldValue,
  type HybridCommandChoice,
} from '@/engine/amigahybrid/amigaHybridCommands';
import { columnLabel } from '@/lib/tracker/channelNames';
import { namedTrackPatch } from '@/lib/tracker/namedEffectColumn';
import { closeNamedEffectPicker, useNamedEffectPicker } from './namedEffectPickerStore';

const NO_COMMAND: HybridCommandChoice = { group: 'Commands', name: 'No Command', command: 0, fields: [] };
const INPUT = 'w-full px-2 py-1 bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs focus:outline-none focus:ring-1 focus:ring-accent-primary';

type Bytes = [p1: number, p2: number];

/** The bytes a command starts with: its parameter number, and every value at the lowest the command takes. */
function startBytes(choice: HybridCommandChoice): Bytes {
  let bytes: Bytes = [choice.parameter ?? 0, 0];
  for (const f of choice.fields) bytes = withHybridFieldValue(f, hybridFieldValue(f, bytes[0], bytes[1]), bytes[0], bytes[1]);
  return bytes;
}

const PickerBody: React.FC<{ channelIndex: number; rowIndex: number; column: number; typed: string }> = ({ channelIndex, rowIndex, column, typed }) => {
  // `column` is the grid column: the knob column (0) lists the knobs, an effect column the other commands; `slot` is its command place in the row.
  const [{ choices, current, stored, slot }] = useState(() => {
    const { patterns, currentPatternIndex } = useTrackerStore.getState();
    const channel = patterns[currentPatternIndex].channels[channelIndex];
    const patch = namedTrackPatch(channel, rowIndex);
    const cell = channel.rows[rowIndex];
    const slot = hybridGridSlot(cell, column);
    const [command, p1, p2] = hybridColumnBytes(cell, slot);
    const here = hybridCommandChoices(patch).filter((c) => hybridPlacedCommand(cell, slot, [c.command, 0, 0]) !== null && hybridIsKnob(c.command) === (column === 0));
    return { choices: [NO_COMMAND, ...here], slot, stored: [p1, p2] as Bytes, current: hybridCommandWords(command, p1, p2, patch)?.choice ?? null };
  });
  // Enter or a digit on a cell that has a command goes straight to its value; a letter searches the list.
  const toValue = current !== null && !/[a-z]/i.test(typed);
  const [picked, setPicked] = useState<HybridCommandChoice | null>(toValue ? current : null);
  const [bytes, setBytes] = useState<Bytes>(toValue ? stored : [0, 0]);
  const [query, setQuery] = useState(toValue ? '' : typed);
  const [index, setIndex] = useState(0);
  /** What is typed in the value being edited; null shows the value itself. */
  const [text, setText] = useState<string | null>(toValue && typed ? typed : null);
  const [field, setField] = useState(0);
  const inputs = useRef<Array<HTMLInputElement | null>>([]);

  const shown = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return choices.filter((c) => words.every((w) => `${c.name} ${c.group}`.toLowerCase().includes(w)));
  }, [choices, query]);

  const write = (choice: HybridCommandChoice, [p1, p2]: Bytes) => {
    const { patterns, currentPatternIndex, setCell } = useTrackerStore.getState();
    const placed = slot < 0 ? null : hybridPlacedCommand(patterns[currentPatternIndex].channels[channelIndex].rows[rowIndex], slot, [choice.command, p1, p2]);
    if (placed) setCell(channelIndex, rowIndex, { ...placed, ...(slot ? {} : { effTyp2: 0 }) });
    else notify.warning('This row has no free command place: a row holds four commands.');
    closeNamedEffectPicker();
  };
  const pick = (choice: HybridCommandChoice | undefined) => {
    if (!choice) return;
    if (!choice.fields.length) { write(choice, [0, 0]); return; }
    setPicked(choice); setBytes(startBytes(choice)); setField(0); setText(null);
  };

  if (!picked) {
    return (
      <div className="p-3 flex flex-col gap-2">
        <input
          autoFocus className={INPUT} placeholder="Search commands and knobs" aria-label="Search commands and knobs" value={query}
          onChange={(e) => { setQuery(e.target.value); setIndex(0); }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setIndex((i) => Math.min(shown.length - 1, i + 1)); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setIndex((i) => Math.max(0, i - 1)); }
            else if (e.key === 'Enter') { e.preventDefault(); pick(shown[index]); }
          }}
        />
        <div className="max-h-80 overflow-y-auto flex flex-col" role="listbox" aria-label="Commands and knobs">
          {shown.map((c, i) => {
            const title = c.group !== shown[i - 1]?.group ? c.group : null;
            return (
              <div key={`${c.command}:${c.parameter ?? ''}`} ref={i === index ? (el) => { el?.scrollIntoView?.({ block: 'nearest' }); } : undefined}>
                {title && <div className="px-2 pt-2 pb-1 text-[11px] text-text-muted">{title}</div>}
                <Button
                  variant="ghost" size="sm" fullWidth role="option" aria-selected={i === index} tabIndex={-1}
                  className={`justify-start font-normal text-[11px] ${i === index ? 'bg-dark-bgActive text-text-primary' : ''}`}
                  onClick={() => pick(c)}
                >
                  {c.name}
                </Button>
              </div>
            );
          })}
          {!shown.length && <div className="px-2 py-2 text-[11px] text-text-muted">No command or knob has this name.</div>}
        </div>
      </div>
    );
  }

  /** The bytes with what is typed in value `i` taken in; null (and a warning) when it is no value of that field. */
  const taken = (i: number): Bytes | null => {
    if (text === null) return bytes;
    const f = picked.fields[i];
    const value = hybridTypedValue(f, text);
    if (value === null) { notify.warning(`"${text}" is no value of ${f.label}. It goes from ${f.text(f.min)} to ${f.text(f.max)}.`); return null; }
    return withHybridFieldValue(f, value, bytes[0], bytes[1]);
  };

  return (
    <div className="p-3 flex flex-col gap-2">
      <div className="text-xs text-text-primary">{picked.name}</div>
      {picked.fields.map((f, i) => (
        <label key={f.label} className="flex flex-col gap-1 text-[10px] text-text-secondary">
          {`${f.label} (${f.text(f.min)} to ${f.text(f.max)})`}
          <input
            ref={(el) => { inputs.current[i] = el; }} autoFocus={i === 0} className={INPUT}
            value={field === i && text !== null ? text : f.text(hybridFieldValue(f, bytes[0], bytes[1]))}
            onFocus={(e) => { setField(i); setText(null); e.target.select(); }}
            onChange={(e) => { setField(i); setText(e.target.value); }}
            onBlur={() => { const next = taken(i); if (next) setBytes(next); setText(null); }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                e.preventDefault();
                const step = (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 16 : 1);
                const from = taken(i) ?? bytes;
                setBytes(withHybridFieldValue(f, hybridFieldValue(f, from[0], from[1]) + step, from[0], from[1]));
                setText(null);
              } else if (e.key === 'Enter') {
                e.preventDefault();
                const next = taken(i);
                if (!next) return;
                setBytes(next); setText(null);
                if (i < picked.fields.length - 1) inputs.current[i + 1]?.focus();
                else write(picked, next);
              } else if (e.key === 'Backspace' && (text === '' || (text === null && e.currentTarget.value === ''))) {
                e.preventDefault(); setPicked(null); setQuery('');
              }
            }}
          />
        </label>
      ))}
      <div className="text-[10px] text-text-muted">Up and Down turn the value, Enter writes it, Backspace on an empty value goes back to the list.</div>
    </div>
  );
};

export const NamedEffectPicker: React.FC = () => {
  const { open, typed, channelIndex, rowIndex, column, opened } = useNamedEffectPicker();
  const name = useTrackerStore((s) => s.patterns[s.currentPatternIndex]?.channels[channelIndex]?.name);
  return (
    <Modal isOpen={open} onClose={closeNamedEffectPicker} size="sm" closeOnEnter={false}>
      <ModalHeader title="Command" subtitle={`${columnLabel(name, channelIndex)}, row ${rowIndex}${column ? `, effect column ${column + 1}` : ''}`} onClose={closeNamedEffectPicker} />
      {open && <PickerBody key={opened} channelIndex={channelIndex} rowIndex={rowIndex} column={column} typed={typed} />}
    </Modal>
  );
};
