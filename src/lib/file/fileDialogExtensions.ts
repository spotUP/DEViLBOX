/** The extensions the file dialog opens. The drop route accepts the same list (GlobalDragDropHandler). */
import { getFormatExtensions } from '@/lib/import/FormatRegistry';

export const PROJECT_JSON_EXTENSIONS = ['.json', '.dbox'];

export const FILE_DIALOG_EXTENSIONS = [
  ...PROJECT_JSON_EXTENSIONS, '.dbx', '.xml', '.mid', '.midi',
  ...getFormatExtensions(),
];
