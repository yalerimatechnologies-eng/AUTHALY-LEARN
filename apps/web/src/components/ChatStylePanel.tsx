import React, { useState } from 'react';
import { DEFAULT_STYLE, GLASS_COLOURS, loadStyle, saveStyle, type ChatStyle } from '../services/chatStyle';

const swatch = 'h-11 w-14 cursor-pointer rounded-xl border border-white/70 bg-transparent p-0';

// Chat background, the two bubble colours and the glass colour, all chosen separately.
export const ChatStylePanel: React.FC = () => {
  const [s, setS] = useState<ChatStyle>(loadStyle());
  const change = (patch: Partial<ChatStyle>) => { const n = { ...s, ...patch }; setS(n); saveStyle(n); };
  return (
    <section className="authaly-glass space-y-3 p-5" aria-label="Chat style">
      <h2 className="font-bold">Chat style</h2>
      <div className="authaly-chat-bg space-y-2 rounded-2xl p-3" aria-label="Preview">
        <div className="authaly-bubble-theirs w-fit max-w-[75%] rounded-[18px] rounded-bl-md px-3 py-2 text-sm shadow">Assalamu alaikum</div>
        <div className="authaly-bubble-mine ml-auto w-fit max-w-[75%] rounded-[18px] rounded-br-md px-3 py-2 text-sm shadow">Wa alaikum assalam</div>
      </div>
      <div className="flex flex-wrap items-end gap-4">
        <label className="text-xs font-semibold">Chat background<input type="color" aria-label="Chat background colour" className={`${swatch} mt-1 block`} value={s.bg ?? '#0a2a63'} onChange={(e) => change({ bg: e.target.value })} /></label>
        <label className="text-xs font-semibold">My messages<input type="color" aria-label="My message colour" className={`${swatch} mt-1 block`} value={s.mine ?? '#1f6bff'} onChange={(e) => change({ mine: e.target.value })} /></label>
        <label className="text-xs font-semibold">Their messages<input type="color" aria-label="Their message colour" className={`${swatch} mt-1 block`} value={s.theirs ?? '#ffffff'} onChange={(e) => change({ theirs: e.target.value })} /></label>
      </div>
      <div>
        <p className="mb-1 text-xs font-semibold">Glass colour (switches and cards)</p>
        <div className="flex flex-wrap gap-2">
          {GLASS_COLOURS.map(([name, v]) => (
            <button key={name} type="button" aria-label={`${name} glass`} aria-pressed={s.glass === v} onClick={() => change({ glass: v })}
              className={`h-10 w-10 rounded-full border-2 ${s.glass === v ? 'border-slate-900' : 'border-white/70'}`} style={{ background: `radial-gradient(circle at 30% 25%, #fff, rgb(${v}))` }} />
          ))}
        </div>
      </div>
      <button type="button" onClick={() => { setS(DEFAULT_STYLE); saveStyle(DEFAULT_STYLE); }} className="min-h-[44px] rounded-xl bg-white/50 px-4 text-sm font-bold">Back to the original look</button>
    </section>
  );
};
