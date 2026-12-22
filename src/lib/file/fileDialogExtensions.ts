/** The extensions the file dialog opens. The drop route accepts the same list (GlobalDragDropHandler). */
import { getFormatExtensions } from '@/lib/import/FormatRegistry';

export const PROJECT_JSON_EXTENSIONS = ['.json', '.dbox'];

export const FILE_DIALOG_EXTENSIONS = [
  ...PROJECT_JSON_EXTENSIONS, '.dbx', '.xml', '.mid', '.midi', '.dbpat',
  ...getFormatExtensions(),
];

/** The same list for showOpenFilePicker, which throws on an extension with other characters or over 16 long. */
export const NATIVE_PICKER_EXTENSIONS = FILE_DIALOG_EXTENSIONS.filter((e) => /^\.[a-z0-9+.]{0,14}[a-z0-9+]$/i.test(e));
