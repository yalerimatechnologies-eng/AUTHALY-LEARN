import { getSupabaseClient } from './authService';

export type GroupTemplate = 'classic' | 'glass' | 'bold' | 'minimal' | 'night';
export const TEMPLATES: Array<[GroupTemplate, string]> = [['classic', 'Classic'], ['glass', 'Glass'], ['bold', 'Bold'], ['minimal', 'Minimal'], ['night', 'Night']];

export interface ClassGroup {
  id: string;
  name: string;
  className: string;
  level: string;
  capacity: number;
  color: string;
  template: GroupTemplate;
  members: string[];
}
export interface MyGroup { id: string; name: string; className: string; level: string; color: string; template: GroupTemplate; count: number }

const db = () => {
  const { client, configError } = getSupabaseClient();
  if (!client) throw new Error(configError ?? 'Supabase is not configured.');
  return client;
};

export async function listGroups(): Promise<ClassGroup[]> {
  const { data, error } = await db().rpc('admin_groups');
  if (error) throw new Error(error.message);
  return (data ?? []) as ClassGroup[];
}

export async function saveGroup(g: Omit<ClassGroup, 'id'> & { id?: string }): Promise<void> {
  const { error } = await db().rpc('group_save', {
    p_id: g.id ?? null, p_name: g.name, p_class: g.className, p_level: g.level,
    p_capacity: g.capacity, p_color: g.color, p_template: g.template, p_members: g.members,
  });
  if (error) throw new Error(error.message);
}

export async function removeGroup(id: string): Promise<void> {
  const { error } = await db().rpc('group_delete', { p_id: id });
  if (error) throw new Error(error.message);
}

export async function myGroups(): Promise<MyGroup[]> {
  const { data, error } = await db().rpc('my_groups');
  if (error) throw new Error(error.message);
  return (data ?? []) as MyGroup[];
}
