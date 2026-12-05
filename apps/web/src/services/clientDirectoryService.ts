import { getSupabaseClient } from './authService';
import { recordAuditEvent } from './auditService';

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
  accountStatus: string;
  emailVerified: boolean;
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
  auth_user_id: string;
  account_status?: string;
  email_verified?: boolean;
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
    id: row.auth_user_id,
    accountStatus: row.account_status ?? 'unknown',
    emailVerified: Boolean(row.email_verified),
    fullName: row.full_name,
    email: row.email,
    // Presence expires if the learner app stops sending its 60s heartbeat.
    isOnline: Boolean(row.is_online) && Date.now() - Date.parse(row.last_seen_at) < 150000,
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

  const { client: supabase, configError } = getSupabaseClient();
  if (!supabase) throw new Error(configError ?? 'Supabase is not configured.');

  // Paged so the total is not silently capped by the API row limit.
  const rows: ClientDirectoryRow[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from('client_directory')
      .select('*')
      .not('auth_user_id', 'is', null)
      .order('created_at', { ascending: false })
      .order('id')
      .range(from, from + 999);
    if (error) throw new Error(`Client directory could not be loaded: ${error.message}`);
    rows.push(...(data as ClientDirectoryRow[]));
    if (data.length < 1000) break;
  }
  return rows.map(mapRowToClient);
}

// RLS allows this only for a super admin with MFA; the database blocks suspended accounts.
export async function setClientStatus(userId: string, status: 'active' | 'suspended'): Promise<void> {
  const { client: supabase } = getSupabaseClient();
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase.from('profiles').update({ status }).eq('id', userId).select('id');
  if (error) throw new Error(error.message);
  if (!data?.length) throw new Error('Status was not changed. Sign in again with two-factor verification.');
  await recordAuditEvent('client', status === 'suspended' ? 'Client suspended' : 'Client reactivated', userId);
}

export function subscribeToClientDirectory(
  onUpdate: (clients: ClientProfile[]) => void,
  onError: (message: string) => void = (m) => console.warn('[authaly:directory]', m)
): () => void {
  const { client: supabase } = getSupabaseClient();
  if (!supabase) return () => {};

  const refresh = () => {
    fetchClientDirectory().then(onUpdate, (e: Error) => onError(e.message));
  };
  const channel = supabase
    .channel(`client-directory-${Math.random().toString(36).slice(2)}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'client_directory' }, refresh)
    .subscribe();
  // Fallback if realtime is unavailable.
  const timer = window.setInterval(refresh, 60000);

  return () => {
    window.clearInterval(timer);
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
