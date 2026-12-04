import { getSupabaseClient } from './authService';

export interface AuditEvent {
  id: string;
  category: string;
  action: string;
  detail: string;
  createdAt: string;
}

interface AuditRow {
  id: string;
  action: string;
  target_resource: string;
  payload: { detail?: unknown } | null;
  created_at: string;
}

const STORAGE_KEY = 'authaly.audit.live.v1';
const MAX_EVENTS = 200;

function readLocal(): AuditEvent[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as AuditEvent[]) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocal(events: AuditEvent[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(events));
  } catch {
    // Ignore storage errors
  }
}

export async function fetchAuditEvents(): Promise<AuditEvent[]> {
  const { client } = getSupabaseClient();
  if (client) {
    try {
      const { data, error } = await client
        .from('audit_logs')
        .select('id, action, target_resource, payload, created_at')
        .order('created_at', { ascending: false })
        .limit(MAX_EVENTS);
      if (!error && Array.isArray(data)) {
        return (data as AuditRow[]).map((r) => ({
          id: String(r.id),
          category: String(r.target_resource),
          action: String(r.action),
          detail: typeof r.payload?.detail === 'string' ? r.payload.detail : '',
          createdAt: String(r.created_at),
        }));
      }
    } catch {
      // fall back to local
    }
  }
  return readLocal();
}

export async function recordAuditEvent(
  category: string,
  action: string,
  detail = ''
): Promise<void> {
  try {
    const event: AuditEvent = {
      id: `audit-${Date.now()}`,
      category,
      action,
      detail,
      createdAt: new Date().toISOString(),
    };
    writeLocal([event, ...readLocal()].slice(0, MAX_EVENTS));

    const { client } = getSupabaseClient();
    if (!client) return;
    const { error } = await client.rpc('log_security_event', {
      p_action: action,
      p_target_resource: category,
      p_payload: { detail },
    });
    if (error) console.warn('[authaly:audit_rpc]', error.message);
  } catch {
    // Auditing must never break the calling action
  }
}
