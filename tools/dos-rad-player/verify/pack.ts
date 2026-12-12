import { readFileSync, writeFileSync } from 'fs';
import { packDosRad } from '../../../src/lib/export/dos/dosRadExport';
const [, , rad, out, title, author] = process.argv;
writeFileSync(out, packDosRad(readFileSync(new URL('../../../public/dos/radplay.com', import.meta.url)), readFileSync(rad), { title, author }));
