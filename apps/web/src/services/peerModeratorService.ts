import { getSupabaseClient } from './authService';
import type { RealtimeChannel } from '@supabase/supabase-js';

export type HandRaiseStatus = 'pending' | 'approved' | 'dismissed';

export interface HandRaiseRequest {
  id: string;
  studentName: string;
  topic: string;
  raisedAt: string;
  networkMode: string;
  status: HandRaiseStatus;
}

type ModeratorListener = (requests: HandRaiseRequest[]) => void;

class PeerModeratorService {
  private requests: HandRaiseRequest[] = [];
  private listeners: Set<ModeratorListener> = new Set();
  private channel: RealtimeChannel | null = null;

  constructor() {
    this.connectLiveSignaling();
  }

  private connectLiveSignaling(): void {
    const { client: supabase } = getSupabaseClient();
    if (!supabase || this.channel) return;

    this.channel = supabase.channel('p2p-hand-raise-signaling');
    this.channel
      .on('broadcast', { event: 'student-hand-raise' }, ({ payload }) => {
        if (!payload || typeof payload !== 'object') return;
        const incoming = payload as Partial<HandRaiseRequest>;
        if (!incoming.id || !incoming.studentName) return;

        const exists = this.requests.some((r) => r.id === incoming.id);
        if (exists) return;

        const nextReq: HandRaiseRequest = {
          id: incoming.id,
          studentName: incoming.studentName,
          topic: incoming.topic || 'Live Audio Question',
          raisedAt: incoming.raisedAt || new Date().toISOString(),
          networkMode: incoming.networkMode || '16 kbps Low-Data',
          status: 'pending',
        };
        this.requests = [nextReq, ...this.requests];
        this.notify();
      })
      .subscribe();
  }

  public subscribe(listener: ModeratorListener): () => void {
    this.listeners.add(listener);
    listener([...this.requests]);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    const snapshot = [...this.requests];
    this.listeners.forEach((listener) => listener(snapshot));
  }

  public approveRequest(id: string): void {
    this.requests = this.requests.map((req) =>
      req.id === id ? { ...req, status: 'approved' } : req
    );
    this.notify();
  }

  public dismissRequest(id: string): void {
    this.requests = this.requests.filter((req) => req.id !== id);
    this.notify();
  }
}

export const peerModerator = new PeerModeratorService();
