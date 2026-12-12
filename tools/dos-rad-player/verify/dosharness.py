# Minimal DOS for radplay.com: runs the real program, drives INT 8 once per poll loop, logs AdLib port writes per tick.
import sys
from unicorn import *
from unicorn.x86_const import *
com, ticks = sys.argv[1], int(sys.argv[2])
SEG = 0x1000
mu = Uc(UC_ARCH_X86, UC_MODE_16)
mu.mem_map(0, 0x110000)
mu.mem_write(0xF0000, b'\xcf')                      # BIOS INT 8 stub: IRET
mu.mem_write(SEG * 16, b'\xcd\x20')                  # PSP
mu.mem_write(SEG * 16 + 0x100, open(com, 'rb').read())
for r in (UC_X86_REG_CS, UC_X86_REG_DS, UC_X86_REG_ES, UC_X86_REG_SS): mu.reg_write(r, SEG)
mu.reg_write(UC_X86_REG_SP, 0xFFFE)
st = {'vec': None, 'tick': 0, 'addr': {0x388: 0, 0x38A: 0}, 'polls': 0}
out = []
def push16(v):
    sp = (mu.reg_read(UC_X86_REG_SP) - 2) & 0xFFFF
    mu.reg_write(UC_X86_REG_SP, sp)
    mu.mem_write(mu.reg_read(UC_X86_REG_SS) * 16 + sp, (v & 0xFFFF).to_bytes(2, 'little'))
def intr(uc, no, _):
    ax = uc.reg_read(UC_X86_REG_AX); ah = ax >> 8
    if no == 0x21:
        if ax == 0x3508: uc.reg_write(UC_X86_REG_ES, 0xF000); uc.reg_write(UC_X86_REG_BX, 0)
        elif ax == 0x2508: st['vec'] = (uc.reg_read(UC_X86_REG_DS), uc.reg_read(UC_X86_REG_DX))
        elif ah == 0x4C: uc.emu_stop()
        else: raise Exception('int21 %04x' % ax)
    elif no == 0x16:
        fl = uc.reg_read(UC_X86_REG_EFLAGS)
        if ah == 1:
            if st['tick'] < ticks:
                fl |= 0x40; uc.reg_write(UC_X86_REG_EFLAGS, fl)
                # hardware IRQ0 lands here: push FLAGS/CS/IP of the next instruction, enter the hooked vector
                push16(fl | 0x200); push16(uc.reg_read(UC_X86_REG_CS)); push16(uc.reg_read(UC_X86_REG_IP))
                st['tick'] += 1
                uc.reg_write(UC_X86_REG_CS, st['vec'][0]); uc.reg_write(UC_X86_REG_IP, st['vec'][1])
            else:
                uc.reg_write(UC_X86_REG_EFLAGS, fl & ~0x40)
                st['tick'] = ticks + 1
        elif ah == 0: uc.reg_write(UC_X86_REG_AX, 0x011B)
    elif no == 0x10: pass
    elif no == 0x20: uc.emu_stop()
    else: raise Exception('int %x' % no)
def outp(uc, port, size, val, _):
    if port in (0x388, 0x38A): st['addr'][port] = val
    elif port in (0x389, 0x38B):
        b = port - 1
        out.append('%d %03x %02x' % (st['tick'], st['addr'][b] | (0x100 if b == 0x38A else 0), val))
def inp(uc, port, size, _): return 0
mu.hook_add(UC_HOOK_INTR, intr)
mu.hook_add(UC_HOOK_INSN, outp, None, 1, 0, UC_X86_INS_OUT)
mu.hook_add(UC_HOOK_INSN, inp, None, 1, 0, UC_X86_INS_IN)
mu.emu_start(SEG * 16 + 0x100, 0)
print('\n'.join(out))
vram = mu.mem_read(0xB8000, 4000)
sys.stderr.write('\n'.join(bytes(vram[r*160:(r+1)*160:2]).decode('latin1') for r in range(25)) + '\n')
