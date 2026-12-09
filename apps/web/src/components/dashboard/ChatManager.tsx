import { confirmDialog } from '../../services/dialog';
import React, { useState } from 'react';
import { Download, Send, Trash2, X } from 'lucide-react';
import { ALL_CLIENTS_ID, chatEngine, type ChatMessage } from '../../services/chatService';

// A leading =, +, - or @ would run as a formula when the file is opened in a spreadsheet.
const cell = (value: string) => `"${(/^[=+\-@\t\r]/.test(value) ? `'${value}` : value).replace(/"/g, '""')}"`;

export function toCsv(messages: ChatMessage[], names: Map<string, string>): string {
  const rows = messages.map((m) =>
    [
      names.get(m.threadId) ?? m.threadId,
      m.createdAt,
      m.senderName,
      m.messageType === 'voice' ? `[voice message ${m.durationSeconds ?? 0}s]` : m.messageType === 'file' ? `[file ${m.mediaName ?? ''}]` : m.textContent ?? '',
    ].map(cell).join(',')
  );
  return ['"Chat","Time","Sender","Message"', ...rows].join('\r\n');
}

export const ChatManager: React.FC<{ clients: Array<{ id: string; fullName: string }>; onClose: () => void }> = ({ clients, onClose }) => {
  const chats = [{ id: ALL_CLIENTS_ID, fullName: 'Messages to all students' }, ...clients];
  const [picked, setPicked] = useState<string[]>([]);
  const [text, setText] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);

  const toggle = (id: string) => setPicked(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]);
  const run = async (task: () => Promise<string>) => {
    setBusy(true);
    setStatus('Working…');
    try {
      setStatus(await task());
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const download = () =>
    run(async () => {
      const messages = await chatEngine.fetchForExport(picked);
      const url = URL.createObjectURL(new Blob(['﻿' + toCsv(messages, new Map(chats.map((c) => [c.id, c.fullName])))], { type: 'text/csv;charset=utf-8' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `authaly-chats-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 10000);
      return `${messages.length} messages downloaded.`;
    });

  const remove = async () => {
    if (!(await confirmDialog({ title: 'Delete these chats?', message: `Permanently delete ${picked.length} chat(s) for you and the students? Download first if you need a copy.`, confirmLabel: 'Delete', tone: 'danger' }))) return;
    void run(async () => {
      if (!(await chatEngine.deleteThreads(picked))) return 'Could not delete.';
      setPicked([]);
      return 'Deleted.';
    });
  };

  const students = picked.filter((id) => id !== ALL_CLIENTS_ID);
  const sendToPicked = () =>
    run(async () => {
      for (const id of students) await chatEngine.sendTextMessage(id, text);
      setText('');
      return `Message sent to ${students.length} student(s). Check each chat for any marked as not sent.`;
    });

  const action = 'flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold text-white disabled:opacity-40';

  return (
    <div className="authaly-glass space-y-3 p-4">
      <div className="flex items-center justify-between">
        <h3 className="font-bold">Manage chats</h3>
        <button type="button" aria-label="Close" onClick={onClose}><X className="h-5 w-5" /></button>
      </div>
      <label className="flex items-center gap-2 text-sm font-bold">
        <input type="checkbox" data-plain checked={picked.length === chats.length} onChange={(e) => setPicked(e.target.checked ? chats.map((c) => c.id) : [])} /> Select all
      </label>
      <div className="max-h-56 space-y-1 overflow-y-auto">
        {chats.map((c) => (
          <label key={c.id} className="flex items-center gap-2 rounded-lg bg-white/70 px-3 py-2 text-sm">
            <input type="checkbox" data-plain checked={picked.includes(c.id)} onChange={() => toggle(c.id)} /> <span className="truncate">{c.fullName}</span>
          </label>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className={`${action} bg-[#0055FF]`} disabled={busy || picked.length === 0} onClick={() => void download()}><Download className="h-4 w-4" /> Download</button>
        <button type="button" className={`${action} bg-red-600`} disabled={busy || picked.length === 0} onClick={remove}><Trash2 className="h-4 w-4" /> Delete</button>
      </div>
      <div className="flex gap-2">
        <input aria-label="Message to selected students" value={text} maxLength={4000} onChange={(e) => setText(e.target.value)} placeholder="Message selected students" className="min-w-0 flex-1 rounded-xl border border-[#E2E8F0] px-3 text-sm" />
        <button type="button" aria-label="Send to selected" className={`${action} bg-[#06080C]`} disabled={busy || students.length === 0 || !text.trim()} onClick={() => void sendToPicked()}><Send className="h-4 w-4" /></button>
      </div>
      {status && <p role="status" className="text-sm">{status}</p>}
    </div>
  );
};
