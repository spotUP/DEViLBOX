/** The edit actions of the phone tracker, one list for the dock under the grid and the box of the sideways bar. */
import { undo } from '@engine/keyboard/commands/history';
import { deleteAndPull, insertRow } from '@engine/keyboard/commands/edit';
import { transposeDown, transposeUp } from '@engine/keyboard/commands/transpose';

export interface CellClipboard { onCopy: () => void; onCut: () => void; onPaste: () => void }

export const cellEditActions = ({ onCopy, onCut, onPaste }: CellClipboard): ReadonlyArray<{ label: string; run: () => void }> => [
  { label: 'Undo', run: undo },
  { label: 'Copy', run: onCopy },
  { label: 'Cut', run: onCut },
  { label: 'Paste', run: onPaste },
  { label: 'Insert row', run: insertRow },
  { label: 'Delete row', run: deleteAndPull },
  { label: 'Transpose up', run: transposeUp },
  { label: 'Transpose down', run: transposeDown },
];
