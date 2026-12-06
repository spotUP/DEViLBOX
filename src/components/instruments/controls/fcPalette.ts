/**
 * Future Composer 1.3 editor palette, measured from the original Amiga editor.
 * Intentional decorative palette (CLAUDE.md exception): only the FC instrument editor uses it.
 */
export const FC_PALETTE = {
  background: '#000000', // window and grid background
  face: '#888888',       // panel faces and buttons
  text: '#cccccc',       // bright labels and body text
  frame: '#444444',      // bevels, frames, dim lines
  header: '#5566cc',     // row numbers and column headers
  value: '#8899dd',      // table digits
  field: '#004422',      // value fields and row tint
  title: ['#885599', '#8866aa', '#8877bb'] as const, // section-header gradient and cursor row accent
} as const;

/** CSS gradient for FC section headers. */
export const FC_TITLE_GRADIENT = `linear-gradient(to right, ${FC_PALETTE.title.join(', ')})`;
