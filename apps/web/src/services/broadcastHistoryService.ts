import { loadConfig, saveConfig } from './configStore';

export interface BroadcastSessionRecord {
  id: string;
  roomId: string;
  startedAt: string;
  endedAt: string;
  durationMinutes: number;
  averageBitrateKbps: number;
  estimatedDataMb: number;
  peakPeerCount: number;
}

export interface BroadcastTotals {
  totalSessions: number;
  totalMinutes: number;
  totalDataMb: number;
  averagePeakPeers: number;
}

const STORAGE_KEY = 'authaly.broadcast.history.live.v2';
const CONFIG_KEY = 'broadcast_history_v2';

function readLocalHistory(): BroadcastSessionRecord[] {
  try {
    localStorage.removeItem('authaly.broadcast.history');
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as BroadcastSessionRecord[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalHistory(records: BroadcastSessionRecord[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
  } catch {
    // Ignore storage quota errors
  }
}

export async function fetchBroadcastHistory(): Promise<BroadcastSessionRecord[]> {
  const remote = await loadConfig<BroadcastSessionRecord[]>(CONFIG_KEY);
  if (Array.isArray(remote)) {
    writeLocalHistory(remote);
    return remote;
  }
  return readLocalHistory();
}

export async function recordBroadcastSession(input: {
  roomId: string;
  startedAt: string;
  endedAt: string;
  durationSeconds: number;
  averageBitrateKbps: number;
  peakPeerCount: number;
}): Promise<BroadcastSessionRecord[]> {
  const current = await fetchBroadcastHistory();
  const durationMinutes = Math.max(1, Math.round(input.durationSeconds / 60));
  const totalBits = input.averageBitrateKbps * 1000 * Math.max(1, input.durationSeconds);
  const estimatedDataMb = Number((totalBits / 8 / (1024 * 1024)).toFixed(2));

  const record: BroadcastSessionRecord = {
    id: `session-${Date.now()}`,
    roomId: input.roomId,
    startedAt: input.startedAt,
    endedAt: input.endedAt,
    durationMinutes,
    averageBitrateKbps: input.averageBitrateKbps,
    estimatedDataMb,
    peakPeerCount: input.peakPeerCount,
  };

  const updated = [record, ...current].slice(0, 100);
  writeLocalHistory(updated);

  await saveConfig(CONFIG_KEY, updated);

  return updated;
}

export function computeTotals(records: BroadcastSessionRecord[]): BroadcastTotals {
  if (records.length === 0) {
    return {
      totalSessions: 0,
      totalMinutes: 0,
      totalDataMb: 0,
      averagePeakPeers: 0,
    };
  }

  const totalMinutes = records.reduce((sum, r) => sum + r.durationMinutes, 0);
  const totalDataMb = Number(records.reduce((sum, r) => sum + r.estimatedDataMb, 0).toFixed(2));
  const averagePeakPeers = Math.round(
    records.reduce((sum, r) => sum + r.peakPeerCount, 0) / records.length
  );

  return {
    totalSessions: records.length,
    totalMinutes,
    totalDataMb,
    averagePeakPeers,
  };
}
