/** Choice of the look of Surge's own drawn editor. It holds for the app, not for the song. */
import React, { useEffect, useState } from 'react';
import { CustomSelect } from '@components/common/CustomSelect';
import { useSettingsStore } from '@stores/useSettingsStore';
import { listSurgeLooks, type SurgeLook } from '@engine/vstbridge/surgeLooks';

export const SurgeLookSelect: React.FC = () => {
  const look = useSettingsStore((s) => s.surgeLook);
  const setLook = useSettingsStore((s) => s.setSurgeLook);
  const [looks, setLooks] = useState<SurgeLook[]>([]);
  useEffect(() => {
    let closed = false;
    void listSurgeLooks().then((list) => { if (!closed) setLooks(list); });
    return () => { closed = true; };
  }, []);

  return (
    <CustomSelect
      prefix="Look"
      value={look}
      onChange={setLook}
      options={looks.map(({ id, name, author }) => ({ value: id, label: `${name} by ${author}` }))}
      title="Look of the drawn Surge editor. Looks made by users are from the Surge XT skin library, github.com/surge-synthesizer/surge-extra-content"
    />
  );
};
