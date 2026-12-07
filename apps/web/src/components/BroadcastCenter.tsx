import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FileText, Megaphone, X } from 'lucide-react';
import { listenLive, myBroadcasts, postFileUrl, type Post } from '../services/noticeService';
import { showAlert } from '../services/alerts';

const SEEN = 'authaly.posts.seen';
const when = (iso: string) => new Date(iso).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

const PostFile: React.FC<{ post: Post }> = ({ post }) => {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let off = false;
    if (post.filePath) void postFileUrl(post.filePath).then((u) => { if (off) return; if (u) setUrl(u); else setFailed(true); });
    return () => { off = true; };
  }, [post.filePath]);
  if (!post.filePath) return null;
  if (failed) return <p className="mt-2 text-xs text-red-600">The file could not be opened right now.</p>;
  if (!url) return <div className="authaly-skeleton mt-2 h-24 rounded-xl" role="status" aria-label="Loading file" />;
  return post.fileType?.startsWith('image/')
    ? <img src={url} alt={post.fileName ?? post.title} loading="lazy" />
    : <a href={url} target="_blank" rel="noreferrer" className="mt-2 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-100 px-4 text-sm font-bold text-[#0055FF]"><FileText className="h-4 w-4" /> Open {post.fileName ?? 'file'}</a>;
};

// Posts from the owner. A new post shows up here the moment it is sent, with no refresh.
export const BroadcastCenter: React.FC = () => {
  const [posts, setPosts] = useState<Post[]>([]);
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState(() => { try { return localStorage.getItem(SEEN) ?? ''; } catch { return ''; } });

  const known = useRef<Set<string> | null>(null);
  const load = useCallback(() => {
    myBroadcasts().then((list) => {
      if (known.current) list.filter((p) => !known.current?.has(p.id)).forEach((p) => showAlert(p.title, p.body || 'New update from Authaly', `post-${p.id}`));
      known.current = new Set(list.map((p) => p.id));
      setPosts(list);
    }, () => undefined);
  }, []);
  useEffect(() => {
    load();
    const timer = window.setInterval(load, 120000);
    const stop = listenLive((e) => { if (e === 'broadcast') load(); });
    return () => { window.clearInterval(timer); stop(); };
  }, [load]);

  const unread = posts.filter((p) => !seen || p.at > seen);
  const close = () => {
    setOpen(false);
    const newest = posts[0]?.at ?? '';
    setSeen(newest);
    try { localStorage.setItem(SEEN, newest); } catch { /* optional */ }
  };
  if (posts.length === 0) return null;

  return (
    <>
      {unread.length > 0 ? (
        <div role="status" className="bc-bar">
          <Megaphone className="h-4 w-4 shrink-0" />
          <span className="truncate">{unread.length === 1 ? unread[0].title : `${unread.length} new updates`}</span>
          <button type="button" onClick={() => setOpen(true)}>Read</button>
        </div>
      ) : (
        <div className="flex justify-end px-4 pt-1"><button type="button" onClick={() => setOpen(true)} className="min-h-[32px] text-xs font-semibold text-slate-500 underline">Past updates</button></div>
      )}
      {open && (
        <div className="bc-back" onClick={close}>
          <section role="dialog" aria-modal="true" aria-label="Updates from Authaly" className="bc-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-lg font-extrabold"><Megaphone className="h-5 w-5 text-[#0055FF]" /> Updates</h2>
              <button type="button" aria-label="Close updates" onClick={close} className="p-2"><X className="h-5 w-5" /></button>
            </div>
            {posts.map((p) => (
              <article key={p.id} className="bc-post">
                <h3 className="font-bold">{p.title}{!seen || p.at > seen ? <span className="ml-2 rounded-full bg-[#0055FF] px-2 py-0.5 text-[10px] font-bold text-white">NEW</span> : null}</h3>
                <p className="text-xs text-slate-500">{when(p.at)}</p>
                {p.body && <p className="mt-1 whitespace-pre-line text-sm">{p.body}</p>}
                <PostFile post={p} />
              </article>
            ))}
          </section>
        </div>
      )}
    </>
  );
};
export default BroadcastCenter;
