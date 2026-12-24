/**
 * An AM instrument edit heard in the running song. A StarTrekker AM (.mod + .nt) or Audio Sculpture (.adsc + .as)
 * song plays on UADE, whose 68k player reads the instrument's block of the companion bank from chip RAM on every
 * note. So the edit is the block, written by writeAMBlock (the one writer of the layout), put where chip RAM holds
 * the bank, and kept in the song's companion so the next play loads it too.
 */
import type { StartrekkerAMConfig } from '@typedefs/instrument/exotic';
import { ntBlockOffset, writeAMBlock, NT_HEADER_SIZE, NT_INSTR_SIZE } from './stamNtBlock';
import { findOnceInChipRam, type ChipRamPort } from '@/engine/uade/liveModuleWrite';

/** Header + block 0: never edited (MOD instruments are 1..31), so they find the bank before and after any edit. */
const ANCHOR = NT_HEADER_SIZE + NT_INSTR_SIZE;

/** Write block `instr` of the edited bank `bank` into chip RAM where the player holds the bank. False when not placed. */
export async function writeAMBlockToChipRam(bank: Uint8Array, instr: number, port: ChipRamPort): Promise<boolean> {
  const off = ntBlockOffset(instr);
  if (off + NT_INSTR_SIZE > bank.length) return false;
  const base = await findOnceInChipRam(port, bank.subarray(0, ANCHOR));
  if (base === null) return false;
  await port.writeMemory(base + off, bank.slice(off, off + NT_INSTR_SIZE));
  return true;
}

const isBankName = (name: string): boolean => /\.(nt|as)$/i.test(name);

/** The song's bank with instrument `instr` set to `config`: stored as its companion, written into a running UADE. */
export async function applyAMEditToSong(instr: number, config: StartrekkerAMConfig): Promise<void> {
  if (instr < 1 || instr > 31) return;
  const { useFormatStore } = await import('@/stores/useFormatStore');
  const companions = useFormatStore.getState().uadeCompanionFiles;
  const name = companions ? [...companions.keys()].find(isBankName) : undefined;
  if (!companions || !name) return;
  const bank = new Uint8Array(companions.get(name)!).slice();
  if (ntBlockOffset(instr) + NT_INSTR_SIZE > bank.length) return;
  writeAMBlock(bank, instr, config);
  useFormatStore.setState({ uadeCompanionFiles: new Map(companions).set(name, bank.buffer) });
  const { UADEEngine } = await import('@/engine/uade/UADEEngine');
  if (!UADEEngine.hasInstance()) return;
  const engine = UADEEngine.getInstance();
  // Before the chip RAM write: a loop between the two already reads the edited bank
  engine.replaceCompanion(name, bank);
  if (!await writeAMBlockToChipRam(bank, instr, engine)) {
    console.warn(`[amLiveEdit] ${name}: chip RAM does not hold the bank once; the next play carries the edit`);
  }
}
