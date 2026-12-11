import { confirmDialog } from '../../services/dialog';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { listGroups, removeGroup, saveGroup, TEMPLATES, type ClassGroup, type GroupTemplate } from '../../services/groupService';
import { fetchClientDirectory, type ClientProfile } from '../../services/clientDirectoryService';
import { GroupCard } from '../GroupCard';
import { RowsSkeleton } from './SkeletonLoader';
import { PeerControls } from './PeerControls';

const COLORS = ['#0055FF', '#00A3FF', '#10B981', '#F59E0B', '#EF4444', '#8B5CF6', '#EC4899', '#0F172A'];
const blank = { name: '', className: '', level: '', capacity: 30, color: '#0055FF', template: 'classic' as GroupTemplate, members: [] as string[] };

export const GroupsView: React.FC = () => {
  const [groups, setGroups] = useState<ClassGroup[] | null>(null);
  const [students, setStudents] = useState<ClientProfile[]>([]);
  const [form, setForm] = useState<(typeof blank & { id?: string }) | null>(null);
  const [search, setSearch] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    listGroups().then(setGroups, (e: Error) => { setProblem(e.message); setGroups([]); });
  }, []);
  useEffect(() => {
    load();
    fetchClientDirectory().then(setStudents, () => undefined);
  }, [load]);

  const shown = useMemo(() => students.filter((s) => `${s.fullName} ${s.email}`.toLowerCase().includes(search.toLowerCase())), [students, search]);
  const set = (patch: Partial<typeof blank>) => setForm((f) => (f ? { ...f, ...patch } : f));
  const toggle = (id: string) => form && set({ members: form.members.includes(id) ? form.members.filter((m) => m !== id) : [...form.members, id] });

  const save = async () => {
    if (!form) return;
    if (!form.name.trim()) return setProblem('Write the group name.');
    if (form.members.length > form.capacity) return setProblem(`This group holds only ${form.capacity} students. Remove some or raise the number.`);
    setBusy(true);
    setProblem('');
    try {
      await saveGroup(form);
      setForm(null);
      load();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Could not save the group.');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (g: ClassGroup) => {
    if (!(await confirmDialog({ title: 'Delete this group?', message: `Delete the group "${g.name}"? Students stay on the platform; only the group is removed.`, confirmLabel: 'Delete group', tone: 'danger' }))) return;
    try { await removeGroup(g.id); load(); } catch (e) { setProblem(e instanceof Error ? e.message : 'Could not delete.'); }
  };

  const input = 'mt-1 w-full rounded-xl border border-silver-300 bg-silver-50 px-3 py-2 text-sm';

  return (
    <div className="space-y-4">
      <PeerControls />
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-bold">Class groups</h2>
        {!form && <button type="button" onClick={() => setForm({ ...blank })} className="flex min-h-[44px] items-center gap-2 rounded-xl bg-[#0055FF] px-4 text-sm font-bold text-white"><Plus className="h-4 w-4" /> New group</button>}
      </div>
      {problem && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{problem}</p>}

      {form && (
        <div className="space-y-4 rounded-2xl border border-silver-200 bg-white p-4">
          <h3 className="font-bold">{form.id ? 'Edit group' : 'Create a group'}</h3>
          <label className="block text-sm font-semibold">Group name
            <input className={input} value={form.name} maxLength={60} onChange={(e) => set({ name: e.target.value })} placeholder="Example: Tajweed Beginners" />
          </label>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block text-sm font-semibold">Class
              <input className={input} value={form.className} maxLength={60} onChange={(e) => set({ className: e.target.value })} placeholder="Example: Quran" />
            </label>
            <label className="block text-sm font-semibold">Level
              <input className={input} value={form.level} maxLength={40} onChange={(e) => set({ level: e.target.value })} placeholder="Example: Level 1" />
            </label>
            <label className="block text-sm font-semibold">Total people allowed
              <input className={input} type="number" min={1} max={1000} value={form.capacity} onChange={(e) => set({ capacity: Math.max(1, Math.min(1000, Number(e.target.value) || 1)) })} />
            </label>
          </div>

          <div>
            <p className="text-sm font-semibold">Colour</p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {COLORS.map((c) => (
                <button key={c} type="button" aria-label={`Colour ${c}`} aria-pressed={form.color === c} onClick={() => set({ color: c })} className={`h-9 w-9 rounded-full ${form.color === c ? 'ring-4 ring-offset-2 ring-[#00C8FF]' : ''}`} style={{ background: c }} />
              ))}
              <input aria-label="Custom colour" type="color" value={form.color} onChange={(e) => set({ color: e.target.value.toUpperCase() })} className="h-9 w-12 rounded-lg border border-silver-300 bg-transparent p-0" />
            </div>
          </div>

          <div>
            <p className="text-sm font-semibold">Look</p>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {TEMPLATES.map(([id, label]) => (
                <div key={id} className={`rounded-2xl ${form.template === id ? 'ring-4 ring-[#00C8FF]' : ''}`}>
                  <GroupCard name={label} className={form.className} level={form.level} color={form.color} template={id} count={form.members.length} capacity={form.capacity} onClick={() => set({ template: id })} />
                </div>
              ))}
            </div>
          </div>

          <div>
            <p className="text-sm font-semibold">Students in this group ({form.members.length} of {form.capacity})</p>
            <input className={input} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search students" aria-label="Search students" />
            <div className="mt-2 max-h-64 space-y-1 overflow-y-auto rounded-xl border border-silver-200 p-2">
              {students.length === 0 && <p className="p-2 text-xs text-slate-500">No students found.</p>}
              {shown.map((s) => (
                <label key={s.id} className="flex min-h-[44px] items-center gap-3 rounded-lg px-2 text-sm">
                  <input type="checkbox" checked={form.members.includes(s.id)} onChange={() => toggle(s.id)} className="h-5 w-5" />
                  <span className="min-w-0"><span className="block truncate font-semibold">{s.fullName}</span><span className="block truncate text-xs text-slate-500">{s.email}</span></span>
                </label>
              ))}
            </div>
          </div>

          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => void save()} className="min-h-[48px] flex-1 rounded-xl bg-[#0055FF] font-bold text-white disabled:opacity-50">{busy ? 'Saving…' : 'Save group'}</button>
            <button type="button" onClick={() => { setForm(null); setProblem(''); }} className="min-h-[48px] rounded-xl bg-silver-100 px-5 font-bold">Cancel</button>
          </div>
        </div>
      )}

      {groups === null ? <RowsSkeleton /> : groups.length === 0 && !form ? (
        <p className="rounded-2xl bg-white p-4 text-sm text-slate-500">No groups yet. Tap New group to make the first one.</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {groups.map((g) => (
            <GroupCard key={g.id} name={g.name} className={g.className} level={g.level} color={g.color} template={g.template} count={g.members.length} capacity={g.capacity}>
              <span className="mt-3 flex gap-2">
                <button type="button" onClick={() => setForm({ ...g })} className="flex min-h-[40px] flex-1 items-center justify-center gap-1 rounded-xl bg-white/90 text-sm font-bold text-[#0A0D14]"><Pencil className="h-4 w-4" /> Edit</button>
                <button type="button" aria-label={`Delete ${g.name}`} onClick={() => void remove(g)} className="flex min-h-[40px] w-11 items-center justify-center rounded-xl bg-white/90 text-red-600"><Trash2 className="h-4 w-4" /></button>
              </span>
            </GroupCard>
          ))}
        </div>
      )}
    </div>
  );
};

export default GroupsView;
