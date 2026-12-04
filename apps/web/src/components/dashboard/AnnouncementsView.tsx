import React, { useEffect, useState } from 'react';
import {
  Bell,
  Send,
  CheckCircle2,
  Trash2,
  FileText,
  ClipboardList,
  HardDrive,
} from 'lucide-react';
import { EmptyState } from './EmptyState';
import {
  createAnnouncement,
  deleteAnnouncement,
  fetchProgressSummary,
  type Announcement,
} from '../../services/announcementService';
import { getSupabaseClient } from '../../services/authService';
import { fetchMaterials } from '../../services/materialService';
import { fetchQuizzes } from '../../services/quizService';

interface AnnouncementsViewProps {
  announcements: Announcement[];
  onAnnouncementsUpdated: (announcements: Announcement[]) => void;
}

export const AnnouncementsView: React.FC<AnnouncementsViewProps> = ({
  announcements,
  onAnnouncementsUpdated,
}) => {
  const [title, setTitle] = useState<string>('');
  const [message, setMessage] = useState<string>('');
  const [priority, setPriority] = useState<'normal' | 'urgent'>('normal');
  const [notice, setNotice] = useState<string | null>(null);

  const [counts, setCounts] = useState({ materials: 0, quizzes: 0 });

  useEffect(() => {
    let alive = true;
    Promise.all([fetchMaterials(), fetchQuizzes()])
      .then(([m, q]) => {
        if (alive) setCounts({ materials: m.length, quizzes: q.filter((x) => x.isPublished).length });
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  const progress = fetchProgressSummary({
    materialsCount: counts.materials,
    quizzesCount: counts.quizzes,
    announcementsCount: announcements.length,
  });

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !message.trim()) return;

    let authorEmail = 'admin';
    const { client } = getSupabaseClient();
    if (client) {
      const { data } = await client.auth.getUser();
      authorEmail = data.user?.email ?? authorEmail;
    }
    const updated = await createAnnouncement({ title, body: message, priority, authorEmail });
    onAnnouncementsUpdated(updated);
    setTitle('');
    setMessage('');
    setNotice(`Announcement "${updated[0]?.title ?? title}" published.`);
    setTimeout(() => setNotice(null), 4000);
  };

  const handleDelete = async (id: string) => {
    await deleteAnnouncement(id);
    onAnnouncementsUpdated(announcements.filter((a) => a.id !== id));
  };

  return (
    <div className="space-y-6">
      {/* Learning Progress Summary Strip */}
      <section className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-2xl bg-white p-4 border border-silver-200 shadow-sm">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-charcoal-600">
            <FileText className="h-3.5 w-3.5 text-electric-blue" />
            <span>Published Materials</span>
          </div>
          <p className="mt-1 text-xl font-bold text-charcoal-950">{progress.publishedMaterialsCount}</p>
        </div>

        <div className="rounded-2xl bg-white p-4 border border-silver-200 shadow-sm">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-charcoal-600">
            <ClipboardList className="h-3.5 w-3.5 text-emerald-600" />
            <span>Active Quizzes</span>
          </div>
          <p className="mt-1 text-xl font-bold text-charcoal-950">{progress.activeQuizzesCount}</p>
        </div>

        <div className="rounded-2xl bg-white p-4 border border-silver-200 shadow-sm">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-charcoal-600">
            <Bell className="h-3.5 w-3.5 text-electric-cyan" />
            <span>Announcements</span>
          </div>
          <p className="mt-1 text-xl font-bold text-charcoal-950">{progress.announcementsCount}</p>
        </div>

        <div className="rounded-2xl bg-white p-4 border border-silver-200 shadow-sm">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-charcoal-600">
            <HardDrive className="h-3.5 w-3.5 text-electric-blue" />
            <span>Est. Payload</span>
          </div>
          <p className="mt-1 text-xl font-bold text-charcoal-950">{progress.estimatedPayloadKb} KB</p>
        </div>
      </section>

      {/* Broadcast Form */}
      <section className="rounded-3xl bg-white p-6 border border-silver-200 shadow-sm space-y-4">
        <div className="flex items-center gap-2 pb-3 border-b border-silver-200">
          <Bell className="h-4 w-4 text-electric-blue" />
          <h4 className="text-xs font-bold uppercase tracking-wider text-charcoal-900">
            Broadcast Live Announcement
          </h4>
        </div>

        <form onSubmit={handlePublish} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Announcement Headline"
              className="sm:col-span-2 rounded-xl bg-silver-50 px-3.5 py-2 text-xs text-charcoal-950 border border-silver-300 focus:outline-none focus:border-electric-blue"
            />
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value as 'normal' | 'urgent')}
              className="rounded-xl bg-silver-50 px-3 py-2 text-xs text-charcoal-950 border border-silver-300 focus:outline-none focus:border-electric-blue"
            >
              <option value="normal">Standard Priority</option>
              <option value="urgent">Urgent Announcement</option>
            </select>
          </div>

          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            rows={2}
            placeholder="Message content transmitted immediately to student clients..."
            className="w-full rounded-xl bg-silver-50 px-3.5 py-2 text-xs text-charcoal-950 border border-silver-300 focus:outline-none focus:border-electric-blue"
          />

          <button
            type="submit"
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-charcoal-950 px-4 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-charcoal-900 transition active:scale-[0.98]"
          >
            <Send className="h-3.5 w-3.5 text-electric-cyan" />
            <span>Transmit Announcement</span>
          </button>
        </form>

        {notice && (
          <div className="flex items-center gap-2 text-xs text-emerald-800 bg-emerald-50 p-2.5 rounded-xl border border-emerald-200">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
            <span>{notice}</span>
          </div>
        )}
      </section>

      {/* Announcements Stream */}
      <section className="rounded-3xl bg-white p-6 border border-silver-200 shadow-sm space-y-3">
        <h4 className="text-xs font-bold uppercase tracking-wider text-charcoal-900 pb-2 border-b border-silver-200">
          Published Announcements ({announcements.length})
        </h4>

        {announcements.length === 0 ? (
          <EmptyState
            icon={Bell}
            title="No announcements broadcast yet"
            description="Send an announcement above to communicate schedules and assignments to participants."
          />
        ) : (
          <div className="space-y-3">
            {announcements.map((ann) => (
              <div
                key={ann.id}
                className="flex items-center justify-between p-4 rounded-2xl bg-silver-50 border border-silver-200"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2">
                    <span
                      className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded ${
                        ann.priority === 'urgent'
                          ? 'bg-red-100 text-red-700'
                          : 'bg-silver-200 text-charcoal-700'
                      }`}
                    >
                      {ann.priority}
                    </span>
                    <h5 className="text-xs font-bold text-charcoal-950 truncate">{ann.title}</h5>
                  </div>
                  <p className="text-xs text-charcoal-600">{ann.body}</p>
                </div>

                <button
                  onClick={() => handleDelete(ann.id)}
                  className="p-1.5 text-charcoal-400 hover:text-red-600 transition shrink-0 ml-3"
                  title="Delete announcement"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
