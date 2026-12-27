/** Open a file picker for `accept` (for example '.xi') and hand the chosen file's bytes and name to `onBytes`. */
export function pickFileBytes(accept: string, onBytes: (buffer: ArrayBuffer, name: string) => Promise<void> | void): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = accept;
  input.onchange = async () => {
    const file = input.files?.[0];
    if (file) await onBytes(await file.arrayBuffer(), file.name);
  };
  input.click();
}
