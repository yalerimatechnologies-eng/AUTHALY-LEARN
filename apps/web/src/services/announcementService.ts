import { noticeDialog } from './dialog';
import { loadConfig, saveConfig } from './configStore';
import { recordAuditEvent } from './auditService';

export type AnnouncementPriority = 'normal' | 'important' | 'urgent';

export interface BroadcastAnnouncement {
  id: string;
  title: string;
  body: string;
  priority: AnnouncementPriority;
  createdAt: string;
  authorEmail: string;
}

export interface PlatformProgressSummary {
  publishedMaterialsCount: number;
  activeQuizzesCount: number;
  announcementsCount: number;
  estimatedPayloadKb: number;
}

const STORAGE_KEY = 'authaly.announcements.live.v2';
const CONFIG_KEY = 'live_announcements_v2';

function readLocalAnnouncements(): BroadcastAnnouncement[] {
  try {
    localStorage.removeItem('authaly.announcements.feed');
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as BroadcastAnnouncement[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalAnnouncements(items: BroadcastAnnouncement[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage errors
  }
}

async function syncAnnouncements(items: BroadcastAnnouncement[]): Promise<void> {
  writeLocalAnnouncements(items);
  if (!(await saveConfig(CONFIG_KEY, items))) {
    void noticeDialog({ title: 'Saved on this device only', message: 'Announcements were saved on this device only. Learners cannot see the change. Check your connection and sign in again.', tone: 'warning' });
  }
}

export async function fetchAnnouncements(): Promise<BroadcastAnnouncement[]> {
  const remote = await loadConfig<BroadcastAnnouncement[]>(CONFIG_KEY);
  if (Array.isArray(remote)) {
    writeLocalAnnouncements(remote);
    return remote;
  }
  return readLocalAnnouncements();
}

export async function createAnnouncement(input: {
  title: string;
  body: string;
  priority: AnnouncementPriority;
  authorEmail: string;
}): Promise<BroadcastAnnouncement[]> {
  const current = await fetchAnnouncements();
  const next: BroadcastAnnouncement = {
    id: `ann-${Date.now()}`,
    title: input.title.trim(),
    body: input.body.trim(),
    priority: input.priority,
    createdAt: new Date().toISOString(),
    authorEmail: input.authorEmail,
  };
  const updated = [next, ...current];
  await syncAnnouncements(updated);
  await recordAuditEvent('broadcast', `Announcement posted: ${next.title}`, `Priority: ${next.priority}`);
  return updated;
}

export async function deleteAnnouncement(id: string): Promise<BroadcastAnnouncement[]> {
  const current = await fetchAnnouncements();
  const updated = current.filter((item) => item.id !== id);
  await syncAnnouncements(updated);
  return updated;
}

export function fetchProgressSummary(params: {
  materialsCount: number;
  quizzesCount: number;
  announcementsCount: number;
}): PlatformProgressSummary {
  const estimatedPayloadKb =
    params.materialsCount * 42 + params.quizzesCount * 4 + params.announcementsCount * 2;
  return {
    publishedMaterialsCount: params.materialsCount,
    activeQuizzesCount: params.quizzesCount,
    announcementsCount: params.announcementsCount,
    estimatedPayloadKb,
  };
}

// Backward-compatible alias for existing imports
export type Announcement = BroadcastAnnouncement;
