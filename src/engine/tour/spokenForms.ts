/**
 * Spoken forms for acronyms and names in the tour narration.
 * Pure module: shared by the DECtalk path (TourEngine) and the Kokoro
 * build-time renderer (tools/render-tour-narration.ts), so one table feeds
 * both narrators. Narrator-specific respellings live with that narrator.
 */
export const SPOKEN_FORMS: Record<string, string> = {
  // App / project names
  'DEViLBOX':     'devil box',
  'devilbox':     'devil box',
  'Modland':      'modd land',
  'HVSC':         'H V S C',
  'modland':      'modd land',
  // Synth names
  'TB-303':       'T B three oh three',
  'TB303':        'T B three oh three',
  'TR-808':       'T R eight oh eight',
  'TR808':        'T R eight oh eight',
  'TR-909':       'T R nine oh nine',
  'TR909':        'T R nine oh nine',
  'DX7':          'D X seven',
  'DECtalk':      'deck talk',
  // Tech terms
  'NKS2':         'N K S two',
  'NKS':          'N K S',
  'BPM':          'B P M',
  'VJ':           'V J',
  'FX':           'effects',
  'EQ':           'E Q',
  'DJ':           'D J',
  'CC':           'C C',
};

/** Replace every whole-word key of `table` in `text` (case-sensitive, table order). */
export function applySpokenForms(text: string, table: Record<string, string> = SPOKEN_FORMS): string {
  let result = text;
  for (const [word, replacement] of Object.entries(table)) {
    result = result.replace(new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'g'), replacement);
  }
  return result;
}
