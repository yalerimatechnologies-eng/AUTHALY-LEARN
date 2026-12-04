import { getSupabaseClient } from './authService';

export type NetworkQuality = 'excellent' | 'good' | 'weak';

export interface ClientProfile {
  id: string;
  fullName: string;
  email: string;
  isOnline: boolean;
  listeningMinutes: number;
  completedQuizzes: number;
  downloadedMaterials: number;
  networkQuality: NetworkQuality;
  networkSpeedMbps: number;
  lastSeenAt: string;
}

export interface NetworkAnalyticsSummary {
  totalClients: number;
  onlineClients: number;
  excellentCount: number;
  goodCount: number;
  weakCount: number;
  weakPercentage: number;
  averageSpeedMbps: number;
}

interface ClientDirectoryRow {
  id: string;
  full_name: string;
  email: string;
  is_online: boolean;
  listening_minutes: number;
  completed_quizzes: number;
  downloaded_materials: number;
  network_quality: string;
  network_speed_mbps: number | string;
  last_seen_at: string;
}

function mapRowToClient(row: ClientDirectoryRow): ClientProfile {
  const quality: NetworkQuality =
    row.network_quality === 'excellent' || row.network_quality === 'good' || row.network_quality === 'weak'
      ? row.network_quality
      : 'good';

  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    isOnline: Boolean(row.is_online),
    listeningMinutes: Number(row.listening_minutes ?? 0),
    completedQuizzes: Number(row.completed_quizzes ?? 0),
    downloadedMaterials: Number(row.downloaded_materials ?? 0),
    networkQuality: quality,
    networkSpeedMbps: Number(row.network_speed_mbps ?? 0),
    lastSeenAt: row.last_seen_at ?? new Date().toISOString(),
  };
}

export async function fetchClientDirectory(): Promise<ClientProfile[]> {
  try {
    localStorage.removeItem('authaly.client.directory');
  } catch {
    // ignore storage errors
  }

  const { client: supabase } = getSupabaseClient();
  if (!supabase) return [];

  try {
    const { data, error } = await supabase
      .from('client_directory')
      .select('*')
      .order('is_online', { ascending: false })
      .order('last_seen_at', { ascending: false });

    if (error || !data) return [];
    return (data as ClientDirectoryRow[]).map(mapRowToClient);
  } catch {
    return [];
  }
}

export function subscribeToClientDirectory(onUpdate: (clients: ClientProfile[]) => void): () => void {
  const { client: supabase } = getSupabaseClient();
  if (!supabase) return () => {};

  const channel = supabase
    .channel('live-client-directory-sync')
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'client_directory' },
      () => {
        void fetchClientDirectory().then(onUpdate);
      }
    )
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}

export function computeNetworkAnalytics(clients: ClientProfile[]): NetworkAnalyticsSummary {
  const totalClients = clients.length;
  if (totalClients === 0) {
    return {
      totalClients: 0,
      onlineClients: 0,
      excellentCount: 0,
      goodCount: 0,
      weakCount: 0,
      weakPercentage: 0,
      averageSpeedMbps: 0,
    };
  }

  const onlineClients = clients.filter((c) => c.isOnline).length;
  const excellentCount = clients.filter((c) => c.networkQuality === 'excellent').length;
  const goodCount = clients.filter((c) => c.networkQuality === 'good').length;
  const weakCount = clients.filter((c) => c.networkQuality === 'weak').length;
  const weakPercentage = Math.round((weakCount / totalClients) * 100);
  const totalSpeed = clients.reduce((acc, c) => acc + c.networkSpeedMbps, 0);
  const averageSpeedMbps = Number((totalSpeed / totalClients).toFixed(2));

  return {
    totalClients,
    onlineClients,
    excellentCount,
    goodCount,
    weakCount,
    weakPercentage,
    averageSpeedMbps,
  };
}
