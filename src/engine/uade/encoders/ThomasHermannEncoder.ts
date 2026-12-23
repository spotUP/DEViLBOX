/** ThomasHermannEncoder - registers the Thomas Hermann cell codec; the codec and its rules are in thomasHermannGrid.ts. */
import { decodeThomasHermannCell, encodeThomasHermannCell } from '@/lib/import/formats/thomasHermannGrid';
import { registerPatternEncoder } from '../UADEPatternEncoder';

export { decodeThomasHermannCell, encodeThomasHermannCell };

registerPatternEncoder('thomasHermann', () => encodeThomasHermannCell);
