import { noticeDialog } from './dialog';
import { loadConfig, saveConfig } from './configStore';
import { recordAuditEvent } from './auditService';

export interface LearningMaterial {
  id: string;
  title: string;
  category: 'document' | 'voice_note' | 'worksheet';
  sizeBytes: number;
  mimeType: string;
  uploadedAt: string;
  dataUrl?: string;
  durationSeconds?: number;
}

const STORAGE_KEY = 'authaly.materials.live.v2';
const CONFIG_KEY = 'live_learning_materials_v2';

function readLocalMaterials(): LearningMaterial[] {
  try {
    localStorage.removeItem('authaly.materials.vault');
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as LearningMaterial[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalMaterials(items: LearningMaterial[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

export async function fetchMaterials(): Promise<LearningMaterial[]> {
  const remote = await loadConfig<LearningMaterial[]>(CONFIG_KEY);
  if (Array.isArray(remote)) {
    writeLocalMaterials(remote);
    return remote;
  }
  return readLocalMaterials();
}

async function syncMaterialsToCloud(items: LearningMaterial[]): Promise<void> {
  writeLocalMaterials(items);
  if (!(await saveConfig(CONFIG_KEY, items))) {
    void noticeDialog({ title: 'Saved on this device only', message: 'Materials were saved on this device only. Learners cannot see the change. Check your connection and sign in again.', tone: 'warning' });
  }
}

export async function uploadLearningMaterial(input: {
  title: string;
  category: 'document' | 'voice_note' | 'worksheet';
  sizeBytes: number;
  mimeType: string;
  dataUrl?: string;
  durationSeconds?: number;
}): Promise<LearningMaterial[]> {
  const current = await fetchMaterials();
  const nextItem: LearningMaterial = {
    id: `mat-${Date.now()}`,
    title: input.title.trim(),
    category: input.category,
    sizeBytes: input.sizeBytes,
    mimeType: input.mimeType,
    uploadedAt: new Date().toISOString(),
    dataUrl: input.dataUrl,
    durationSeconds: input.durationSeconds,
  };
  const updated = [nextItem, ...current];
  await syncMaterialsToCloud(updated);
  await recordAuditEvent(
    'vault',
    `Published material: ${nextItem.title}`,
    `Category: ${nextItem.category} (${formatBytes(nextItem.sizeBytes)})`
  );
  return updated;
}

export async function deleteLearningMaterial(id: string): Promise<LearningMaterial[]> {
  const current = await fetchMaterials();
  const target = current.find((item) => item.id === id);
  const updated = current.filter((item) => item.id !== id);
  await syncMaterialsToCloud(updated);
  if (target) {
    await recordAuditEvent('vault', `Removed material: ${target.title}`, `ID: ${target.id}`);
  }
  return updated;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(2)} MB`;
}

// Backward-compatible alias for existing imports
export const fetchPublishedMaterials = fetchMaterials;
