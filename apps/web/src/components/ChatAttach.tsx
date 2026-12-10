import React, { useEffect, useRef, useState } from 'react';
import { Download, FileText, Loader2, Paperclip, X } from 'lucide-react';
import { ACCEPT, fileProblem, isImage, sizeText } from '../services/chatFiles';
import type { ChatMessage } from '../services/chatService';

/** The paperclip. On a phone the picker offers the camera, the gallery and files. */
export const AttachButton: React.FC<{ onFile: (file: File) => Promise<string | null>; disabled?: boolean; className?: string }> = ({ onFile, disabled, className }) => {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [chosen, setChosen] = useState<{ file: File; url: string } | null>(null);
  useEffect(() => () => { if (chosen) URL.revokeObjectURL(chosen.url); }, [chosen]);
  // Choosing a file never sends it. The person sees what it is and confirms first.
  const pick = (list: FileList | null) => {
    const file = list?.[0];
    if (input.current) input.current.value = '';
    if (!file) return;
    const early = fileProblem(file);
    if (early) { setProblem(early); return; }
    setProblem('');
    setChosen({ file, url: URL.createObjectURL(file) });
  };
  const confirm = async () => {
    if (!chosen) return;
    const { file } = chosen;
    setBusy(true);
    const result = await onFile(file).catch(() => 'The file could not be sent.');
    setBusy(false);
    setChosen(null);
    if (result) setProblem(result);
  };
  return (
    <>
      <button type="button" aria-label="Attach a photo or file" disabled={disabled || busy} onClick={() => input.current?.click()} className={className}>
        {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Paperclip className="h-5 w-5" />}
      </button>
      <input ref={input} type="file" accept={ACCEPT} aria-label="Photo or file" className="sr-only" tabIndex={-1} onChange={(e) => pick(e.target.files)} />
      {chosen && (
        <div role="dialog" aria-label="Send this file?" className="fixed inset-0 z-[90] flex items-end justify-center bg-black/60 p-3 sm:items-center">
          <div className="w-full max-w-sm space-y-3 rounded-3xl bg-white p-4 text-[#0A0D14] shadow-2xl">
            <p className="text-sm font-extrabold">Send this {isImage(chosen.file.type) ? 'photo' : 'file'}?</p>
            {isImage(chosen.file.type)
              ? <img src={chosen.url} alt="Preview" className="max-h-64 w-full rounded-2xl object-contain" />
              : <div className="flex items-center gap-3 rounded-2xl bg-slate-100 p-3"><FileText className="h-8 w-8 shrink-0" /><span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{chosen.file.name}</span><span className="block text-xs text-slate-500">{sizeText(chosen.file.size)}</span></span></div>}
            <div className="grid grid-cols-2 gap-2">
              <button type="button" disabled={busy} onClick={() => setChosen(null)} className="min-h-[48px] rounded-xl border border-slate-200 text-sm font-bold">Cancel</button>
              <button type="button" disabled={busy} onClick={() => void confirm()} className="min-h-[48px] rounded-xl bg-[#0055FF] text-sm font-bold text-white">Send</button>
            </div>
          </div>
        </div>
      )}
      {problem && (
        <div role="alert" className="fixed inset-x-3 bottom-24 z-[95] flex items-start gap-2 rounded-xl bg-red-600 p-3 text-sm text-white shadow-lg">
          <span className="flex-1">{problem}</span>
          <button type="button" aria-label="Close" onClick={() => setProblem('')}><X className="h-4 w-4" /></button>
        </div>
      )}
    </>
  );
};

/** A photo shows as a picture and opens full size. Any other file shows as a card with a download link. */
export const FileBubble: React.FC<{ m: ChatMessage }> = ({ m }) => {
  const [open, setOpen] = useState(false);
  const name = m.mediaName ?? 'file';
  const caption = m.textContent && m.textContent !== m.mediaName ? m.textContent : '';
  if (isImage(m.mediaMime)) {
    return (
      <div>
        {m.fileUrl
          ? <button type="button" aria-label={`Open photo ${name}`} onClick={(e) => { e.stopPropagation(); setOpen(true); }} className="block"><img src={m.fileUrl} alt={name} loading="lazy" className="max-h-64 max-w-full rounded-xl object-cover" /></button>
          : <div className="authaly-skeleton h-40 w-52 rounded-xl" role="status" aria-label="Loading photo" />}
        {caption && <p className="mt-1 whitespace-pre-wrap text-[15px] leading-snug">{caption}</p>}
        {open && m.fileUrl && (
          <div role="dialog" aria-label="Photo" className="fixed inset-0 z-[80] flex flex-col bg-black/90" onClick={(e) => { e.stopPropagation(); setOpen(false); }}>
            <div className="flex justify-end gap-2 p-3">
              <a href={m.fileUrl} download={name} onClick={(e) => e.stopPropagation()} aria-label="Download photo" className="flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white"><Download className="h-5 w-5" /></a>
              <button type="button" aria-label="Close photo" onClick={() => setOpen(false)} className="flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white"><X className="h-5 w-5" /></button>
            </div>
            <img src={m.fileUrl} alt={name} className="min-h-0 flex-1 object-contain" />
          </div>
        )}
      </div>
    );
  }
  return (
    <div>
      <div className="flex items-center gap-3">
        <FileText className="h-8 w-8 shrink-0" aria-hidden />
        <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{name}</span><span className="block text-xs opacity-70">{sizeText(m.mediaBytes)}</span></span>
        {m.fileUrl
          ? <a href={m.fileUrl} download={name} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} aria-label={`Download ${name}`} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-black/10"><Download className="h-5 w-5" /></a>
          : <Loader2 className="h-5 w-5 animate-spin" aria-label="Loading" />}
      </div>
      {caption && <p className="mt-1 whitespace-pre-wrap text-[15px] leading-snug">{caption}</p>}
    </div>
  );
};

export const messageLabel = (m?: ChatMessage): string => (!m ? '' : m.messageType === 'voice' ? 'Voice message' : m.messageType === 'file' ? (isImage(m.mediaMime) ? 'Photo' : m.mediaName ?? 'File') : m.textContent ?? '');
