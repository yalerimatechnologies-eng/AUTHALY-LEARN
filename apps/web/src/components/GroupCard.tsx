import React from 'react';
import { Users } from 'lucide-react';
import type { GroupTemplate } from '../services/groupService';

// One group card in five looks. The colour is chosen by the teacher.
export const GroupCard: React.FC<{ name: string; className?: string; level?: string; color: string; template: GroupTemplate; count: number; capacity?: number; onClick?: () => void; children?: React.ReactNode }> = ({ name, className, level, color, template, count, capacity, onClick, children }) => {
  const sub = [className, level].filter(Boolean).join(' · ');
  const people = `${count}${capacity ? ` of ${capacity}` : ''} students`;
  const base = 'w-full rounded-2xl p-4 text-left';
  const look: Record<GroupTemplate, { box: string; style: React.CSSProperties; text: string }> = {
    classic: { box: 'bg-white border-t-4 shadow-sm', style: { borderTopColor: color }, text: 'text-[#0A0D14]' },
    glass: { box: 'backdrop-blur', style: { background: `linear-gradient(150deg, ${color}55, ${color}15)`, border: `1px solid ${color}66` }, text: 'text-[#0A0D14]' },
    bold: { box: 'shadow-md', style: { background: color }, text: 'text-white' },
    minimal: { box: 'bg-transparent', style: { border: `2px solid ${color}` }, text: 'text-[#0A0D14]' },
    night: { box: 'shadow-md', style: { background: '#0B1220', border: `1px solid ${color}` }, text: 'text-white' },
  };
  const l = look[template] ?? look.classic;
  const inner = (
    <>
      <span className="flex items-center gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white" style={{ background: template === 'bold' ? 'rgba(255,255,255,0.25)' : color }}><Users className="h-5 w-5" /></span>
        <span className="min-w-0">
          <span className="block truncate font-bold">{name || 'Group name'}</span>
          {sub && <span className="block truncate text-xs opacity-80">{sub}</span>}
          <span className="block text-xs opacity-80">{people}</span>
        </span>
      </span>
      {children}
    </>
  );
  const cls = `${base} ${l.box} ${l.text}`;
  return onClick ? (
    <button type="button" onClick={onClick} className={cls} style={l.style}>{inner}</button>
  ) : (
    <div className={cls} style={l.style}>{inner}</div>
  );
};

export default GroupCard;
