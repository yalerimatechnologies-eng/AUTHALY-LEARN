import React, { useEffect, useState } from 'react';
import { myGroups, type MyGroup } from '../../services/groupService';
import { GroupCard } from '../GroupCard';

// Shows the groups the teacher put this student in. Shows nothing when there are none.
export const MyGroups: React.FC = () => {
  const [groups, setGroups] = useState<MyGroup[]>([]);
  useEffect(() => { myGroups().then(setGroups, () => undefined); }, []);
  if (groups.length === 0) return null;
  return (
    <section aria-label="My groups" className="space-y-2">
      <h3 className="font-bold">My groups</h3>
      {groups.map((g) => <GroupCard key={g.id} name={g.name} className={g.className} level={g.level} color={g.color} template={g.template} count={g.count} />)}
    </section>
  );
};

export default MyGroups;
