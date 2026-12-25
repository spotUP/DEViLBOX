/**
 * GoogleFontPicker - the opened "Google Fonts" part of the cover designer: search, category and the list, each
 * visible name in its own font. Mount it only when the visitor opens the part: mounted, it asks Google for previews.
 */
import React, { useEffect, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Button } from '@components/ui/Button';
import { CustomSelect } from '@components/common/CustomSelect';
import { fetchGoogleFamilies, googleFontValue, loadGooglePreview, titleWeight, type GoogleFamily } from './googleFonts';
import { INPUT, SELECT } from './designerClasses';

const ROW_HEIGHT = 28;
/** A row scrolled past faster than this asks for no preview. */
const PREVIEW_DELAY_MS = 150;
const ALL = 'all';

const FamilyRow: React.FC<{ family: GoogleFamily; selected: boolean; onPick: () => void }> = ({ family, selected, onPick }) => {
  const [alias, setAlias] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const timer = setTimeout(() => {
      // Without its preview the row shows the name in the app's font; picking it still reports a failure.
      loadGooglePreview(family).then((name) => { if (live) setAlias(name); }, () => {});
    }, PREVIEW_DELAY_MS);
    return () => { live = false; clearTimeout(timer); };
  }, [family]);
  return (
    <Button variant="ghost" size="sm" fullWidth aria-pressed={selected} title={`${family.family}, ${family.category}`} onClick={onPick}
      className={`!justify-start text-left h-7 overflow-hidden ${selected ? 'bg-dark-bgActive' : ''}`}>
      <span className="truncate text-sm leading-6 text-text-primary" style={alias ? { fontFamily: `"${alias}", sans-serif`, fontWeight: titleWeight(family.weights) } : undefined}>{family.family}</span>
    </Button>
  );
};

export interface GoogleFontPickerProps {
  /** The font value of the design. */
  value: string;
  onPick: (value: string) => void;
}

export const GoogleFontPicker: React.FC<GoogleFontPickerProps> = ({ value, onPick }) => {
  const [families, setFamilies] = useState<GoogleFamily[] | null>(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState(ALL);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    fetchGoogleFamilies().then(
      (list) => { if (live) setFamilies(list); },
      (e: unknown) => { if (live) setError(e instanceof Error ? e.message : String(e)); },
    );
    return () => { live = false; };
  }, []);

  const wanted = query.trim().toLowerCase();
  const shown = (families ?? []).filter((f) => (category === ALL || f.category === category) && f.family.toLowerCase().includes(wanted));
  const categories = [...new Set((families ?? []).map((f) => f.category))].sort();

  const virtualizer = useVirtualizer({
    count: shown.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 0,
  });
  const toTop = () => { if (scrollRef.current) scrollRef.current.scrollTop = 0; };

  if (error) {
    return <p role="alert" className="rounded bg-dark-bgTertiary px-2.5 py-2 text-[11px] text-text-secondary">{`The Google Fonts list did not load: ${error}. The fonts in the Font list above still work.`}</p>;
  }
  return (
    <div className="flex flex-col gap-2">
      <input className={INPUT} type="search" aria-label="Search Google Fonts" placeholder="Search" value={query} onChange={(e) => { setQuery(e.target.value); toTop(); }} />
      <CustomSelect prefix="Category" value={category} onChange={(v) => { setCategory(v); toTop(); }}
        options={[{ value: ALL, label: 'All' }, ...categories.map((c) => ({ value: c, label: c }))]} className={`${SELECT} w-full`} />
      <div ref={scrollRef} data-testid="google-font-list" className="h-56 overflow-y-auto rounded border border-dark-border bg-dark-bg">
        <div className="relative" style={{ height: virtualizer.getTotalSize() }}>
          {virtualizer.getVirtualItems().map((item) => {
            const family = shown[item.index];
            const familyValue = googleFontValue({ family: family.family, weight: titleWeight(family.weights) });
            return (
              <div key={family.family} className="absolute inset-x-0 top-0" style={{ height: ROW_HEIGHT, transform: `translateY(${item.start}px)` }}>
                <FamilyRow family={family} selected={familyValue === value} onPick={() => onPick(familyValue)} />
              </div>
            );
          })}
        </div>
      </div>
      <p className="text-[10px] text-text-muted">{families ? `${shown.length} of ${families.length} fonts` : 'Loading the font list'}</p>
    </div>
  );
};
