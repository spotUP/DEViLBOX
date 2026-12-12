import { readFileSync, writeFileSync } from 'fs';
import { packMsxRad } from '../../../src/lib/export/msx/msxRadExport';
const [, , song, out, title, author] = process.argv;
const driver = readFileSync(new URL('../../../public/msx/radplay.bin', import.meta.url));
writeFileSync(out, packMsxRad(driver, readFileSync(song), { title, author }));
