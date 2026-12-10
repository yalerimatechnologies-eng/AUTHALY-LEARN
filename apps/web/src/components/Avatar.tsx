import React, { useEffect, useRef, useState } from 'react';
import { Camera } from 'lucide-react';
import { setKnownAvatar, useAvatarOf } from '../services/avatarCache';
import { PRESETS, isPicture, loadAvatar, pictureFrom, presetOf, saveAvatar } from '../services/avatar';

export const AvatarImage: React.FC<{ value: string | null; name: string; size?: number }> = ({ value, name, size = 72 }) => {
  const p = presetOf(value);
  const style: React.CSSProperties = { width: size, height: size, fontSize: size * 0.45 };
  const ring = 'flex shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-white/80 shadow-lg';
  if (isPicture(value)) return <img src={value} alt={name} style={style} className={`${ring} object-cover`} />;
  if (p) return <span role="img" aria-label={name} style={{ ...style, background: `linear-gradient(135deg, ${p.from}, ${p.to})` }} className={ring}>{p.face}</span>;
  return <span role="img" aria-label={name} style={{ ...style, background: 'linear-gradient(135deg, rgb(var(--glass-tint)), #0a2a63)' }} className={`${ring} font-bold text-white`}>{name.trim().slice(0, 1).toUpperCase() || '?'}</span>;
};

/** Anyone's picture, looked up by their id. Shows initials until it arrives or if they have none. */
export const UserAvatar: React.FC<{ id: string; name: string; size?: number }> = ({ id, name, size = 36 }) => <AvatarImage value={useAvatarOf(id)} name={name} size={size} />;

export const AvatarPicker: React.FC<{ userId: string; name: string }> = ({ userId, name }) => {
  const [value, setValue] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => { void loadAvatar(userId).then(setValue).catch(() => undefined); }, [userId]);
  const choose = async (next: string | null) => {
    setBusy(true); setMsg(null);
    try { await saveAvatar(userId, next); setValue(next); setKnownAvatar(userId, next); setMsg({ ok: true, text: 'Picture saved.' }); }
    catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : 'Could not save the picture.' }); }
    finally { setBusy(false); }
  };
  const upload = async (f: File | undefined) => {
    if (file.current) file.current.value = '';
    if (!f) return;
    try { await choose(await pictureFrom(f)); } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : 'Could not use that picture.' }); }
  };
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3">
        <AvatarImage value={value} name={name} />
        <div className="space-y-1">
          <button type="button" disabled={busy} onClick={() => file.current?.click()} className="flex min-h-[44px] items-center gap-2 rounded-xl bg-white/50 px-4 text-sm font-bold"><Camera className="h-4 w-4" /> Upload a photo</button>
          {value && <button type="button" disabled={busy} onClick={() => void choose(null)} className="block text-xs font-bold text-red-600">Remove picture</button>}
        </div>
        <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" aria-label="Profile photo" className="sr-only" tabIndex={-1} onChange={(e) => void upload(e.target.files?.[0])} />
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Choose an avatar">
        {PRESETS.map((p) => (
          <button key={p.id} type="button" aria-label={`Avatar ${p.face}`} aria-pressed={value === p.id} disabled={busy} onClick={() => void choose(p.id)}
            className={`rounded-full ${value === p.id ? 'ring-4 ring-[rgb(var(--glass-tint))]' : ''}`}><AvatarImage value={p.id} name={p.face} size={44} /></button>
        ))}
      </div>
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={`text-sm ${msg.ok ? 'text-emerald-700' : 'text-red-700'}`}>{msg.text}</p>}
    </div>
  );
};
