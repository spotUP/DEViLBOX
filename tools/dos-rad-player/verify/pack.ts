import { readFileSync, writeFileSync } from 'fs';
import { packDosRad, packDosA2m } from '../../../src/lib/export/dos/dosRadExport';
const [, , song, out, title, author] = process.argv;
const a2m = /\.a2[mt]$/i.test(song);
const driver = readFileSync(new URL(`../../../public/dos/${a2m ? 'a2mplay.exe' : 'radplay.com'}`, import.meta.url));
writeFileSync(out, (a2m ? packDosA2m : packDosRad)(driver, readFileSync(song), { title, author }));
