/**
 * UpRoughTingSoundList.tsx - the sounds a pad of Up Rough Ting can get: find one by name or number, hear it, keep it.
 * Opened from Sound on the front. Props in, callbacks out; the panel does the work.
 */
import React, { useState } from 'react';
import { Button } from '@components/ui/Button';
import { Modal } from '@components/ui/Modal';
import { ModalFooter } from '@components/ui/ModalFooter';
import { ModalHeader } from '@components/ui/ModalHeader';
import { CustomSelect } from '@components/common/CustomSelect';
import type { TingListSound } from '@engine/upRoughTing/upRoughTingKit';
import type { TingPackProject } from '@engine/upRoughTing/upRoughTingPacks';

export interface UpRoughTingSoundListProps {
  /** what the display calls the pad, as 'A 7' */
  padName: string;
  sounds: readonly TingListSound[];
  /** the sound on the pad now, 0 = none */
  current: number;
  projects: readonly TingPackProject[];
  /** puts the sound on the pad and plays the pad */
  onHear: (number: number) => void;
  onProject: (project: TingPackProject) => void;
  /** keep = the pad stays as it is now; else as it was when the list opened */
  onClose: (keep: boolean) => void;
}

const CELL = 'px-2 py-1 text-[11px]';

export const UpRoughTingSoundList: React.FC<UpRoughTingSoundListProps> = ({ padName, sounds, current, projects, onHear, onProject, onClose }) => {
  const [find, setFind] = useState('');
  const [project, setProject] = useState(projects[0]?.name ?? '');
  const words = find.trim().toLowerCase();
  const shown = words ? sounds.filter((s) => s.name.toLowerCase().includes(words) || String(s.number).startsWith(words)) : sounds;
  return (
    <Modal isOpen onClose={() => onClose(false)} size="lg">
      <ModalHeader title={`Sound for pad ${padName}`} subtitle={`${shown.length} of ${sounds.length} sounds`} onClose={() => onClose(false)} />
      <div className="p-3 flex flex-col gap-2 bg-dark-bg">
        <input
          type="text" autoFocus value={find} onChange={(e) => setFind(e.target.value)} aria-label="Find a sound by name or number" placeholder="Name or number"
          className="px-2 py-1 bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary text-[11px] focus:outline-none focus:ring-1 focus:ring-accent-primary"
        />
        {projects.length > 0 && (
          <div className="flex items-center gap-2">
            <span className="text-[10px] text-text-secondary">Project of the pack</span>
            <CustomSelect value={project} onChange={setProject} options={projects.map((p) => ({ value: p.name, label: p.name }))} />
            <Button size="sm" onClick={() => { const chosen = projects.find((p) => p.name === project); if (chosen) onProject(chosen); }}>Open project</Button>
            <span className="text-[10px] text-text-muted">All 48 pads get the sounds of the project. Its patterns and scenes go only into a song without notes.</span>
          </div>
        )}
        <div className="h-80 overflow-y-auto border border-dark-border rounded bg-dark-bgSecondary">
          <table className="w-full border-collapse">
            <thead className="sticky top-0 bg-dark-bgTertiary text-text-secondary text-left">
              <tr>{['Number', 'Name', 'Plays', 'Tempo', 'Length', ''].map((head) => <th key={head} className={`${CELL} font-normal`}>{head}</th>)}</tr>
            </thead>
            <tbody>
              {shown.map((s) => (
                // a click anywhere on the row chooses the sound; the Hear button is the same click, for the keyboard
                <tr key={s.number} onClick={() => onHear(s.number)} className={`cursor-pointer ${s.number === current ? 'bg-dark-bgActive text-text-primary' : 'text-text-primary hover:bg-dark-bgHover'}`}>
                  <td className={`${CELL} font-mono`}>{s.number}</td>
                  <td className={CELL}>{s.name}</td>
                  <td className={CELL}>{s.synth ? 'Synth' : s.loop === undefined ? '' : s.loop ? 'Loop' : 'Once'}</td>
                  <td className={`${CELL} font-mono`}>{s.tempo ? `${s.tempo} BPM` : ''}</td>
                  <td className={`${CELL} font-mono`}>{s.synth ? '' : `${s.seconds.toFixed(2)} s`}</td>
                  <td className={`${CELL} text-right`}><Button size="sm" aria-label={`Hear ${s.number} ${s.name}`}>Hear</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <span className="text-[10px] text-text-muted">A click on a row, or Hear, puts the sound on the pad and plays it. A sound marked Synth makes the pad a synth pad. Cancel puts the pad back as it was.</span>
      </div>
      <ModalFooter>
        <Button variant="ghost" onClick={() => onClose(false)}>Cancel</Button>
        <Button variant="primary" onClick={() => onClose(true)}>Use this sound</Button>
      </ModalFooter>
    </Modal>
  );
};
