import { confirmDialog, noticeDialog } from '../../services/dialog';
import React, { useEffect, useState } from 'react';
import {
  Users,
  Wifi,
  WifiOff,
  Search,
  Signal,
  ArrowUpRight,
  Clock,
  RefreshCw,
} from 'lucide-react';
import {
  type ClientProfile,
  fetchClientDirectory,
  subscribeToClientDirectory,
  setClientStatus,
  computeNetworkAnalytics,
} from '../../services/clientDirectoryService';
import NetworkBadge from './NetworkBadge';

export const ClientDirectoryView: React.FC = () => {
  const [clients, setClients] = useState<ClientProfile[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterQuality, setFilterQuality] = useState<'all' | 'weak' | 'good' | 'excellent'>('all');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');

  const loadDirectory = async () => {
    setIsRefreshing(true);
    try {
      setClients(await fetchClientDirectory());
      setLoadError('');
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : String(e));
    } finally {
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    void loadDirectory();
    const unsubscribe = subscribeToClientDirectory((updated) => {
      setClients(updated);
      setLoadError('');
    }, setLoadError);
    return () => {
      unsubscribe();
    };
  }, []);

  const changeStatus = async (client: ClientProfile) => {
    const next = client.accountStatus === 'suspended' ? 'active' : 'suspended';
    if (!(await confirmDialog({ title: next === 'suspended' ? 'Suspend this account?' : 'Reactivate this account?', message: client.email, confirmLabel: next === 'suspended' ? 'Suspend' : 'Reactivate', tone: next === 'suspended' ? 'danger' : 'normal' }))) return;
    try {
      await setClientStatus(client.id, next);
      await loadDirectory();
    } catch (e) {
      void noticeDialog({ title: 'The account was not changed', message: e instanceof Error ? e.message : String(e), tone: 'error' });
    }
  };

  const analytics = computeNetworkAnalytics(clients);

  const filteredClients = clients.filter((c) => {
    const matchesSearch =
      c.fullName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      c.email.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesQuality = filterQuality === 'all' || c.networkQuality === filterQuality;
    return matchesSearch && matchesQuality;
  });

  return (
    <div className="space-y-6">
      {loadError && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {loadError} Figures below may be out of date. Use refresh to retry.
        </p>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-[#E2E8F0] p-5 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">
              Total Registered Clients
            </span>
            <div className="w-9 h-9 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] flex items-center justify-center text-[#0A0D14]">
              <Users className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-[#0A0D14]">{analytics.totalClients}</div>
          <p className="text-xs text-[#64748B] mt-1">
            {analytics.onlineClients} online now
          </p>
          <p className="text-xs text-[#64748B]">
            {clients.filter((c) => c.accountStatus === 'active').length} active ·{' '}
            {clients.filter((c) => c.accountStatus === 'suspended').length} suspended
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-[#E2E8F0] p-5 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">
              Network Weakness Rate
            </span>
            <div className="w-9 h-9 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600">
              <WifiOff className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-[#0A0D14]">{analytics.weakPercentage}%</div>
          <p className="text-xs text-amber-700 mt-1">
            {analytics.weakCount} clients protected by 16 kbps Opus mode
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-[#E2E8F0] p-5 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">
              Strong / Improved Links
            </span>
            <div className="w-9 h-9 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600">
              <Wifi className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-[#0A0D14]">
            {analytics.excellentCount + analytics.goodCount}
          </div>
          <p className="text-xs text-emerald-700 mt-1">
            Avg throughput: {analytics.averageSpeedMbps} Mbps
          </p>
        </div>

        <div className="bg-[#06080C] text-white rounded-2xl p-5 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
              3-Hour 50 MB Optimization
            </span>
            <div className="w-9 h-9 rounded-xl bg-white/10 flex items-center justify-center text-[#00C8FF]">
              <Signal className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-white">20.6 MB / 3h</div>
          <p className="text-xs text-[#94A3B8] mt-1 flex items-center gap-1">
            <ArrowUpRight className="w-3.5 h-3.5 text-[#00C8FF]" />
            Crystal Voice DSP active on all nodes
          </p>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-[#E2E8F0] shadow-sm overflow-hidden">
        <div className="p-5 border-b border-[#E2E8F0] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-bold text-[#0A0D14]">Live Registered Client Roster</h3>
            <p className="text-xs text-[#64748B]">
              Real-time client telemetry synced directly from Supabase
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search client..."
                className="pl-9 pr-3 py-2 text-xs rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] text-[#0A0D14] focus:outline-none focus:border-[#0055FF]"
              />
            </div>

            {(['all', 'weak', 'good', 'excellent'] as const).map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => setFilterQuality(q)}
                className={`px-3 py-2 rounded-xl text-xs font-semibold capitalize transition ${
                  filterQuality === q
                    ? 'bg-[#06080C] text-white'
                    : 'bg-[#F8FAFC] text-[#475569] border border-[#E2E8F0] hover:bg-[#F1F5F9]'
                }`}
              >
                {q}
              </button>
            ))}

            <button
              type="button"
              onClick={() => void loadDirectory()}
              className="p-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] text-[#0A0D14] hover:bg-[#F1F5F9] transition"
              title="Refresh Live Directory"
            >
              <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin text-[#0055FF]' : ''}`} />
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                <th className="py-3.5 px-5">Client Identity</th>
                <th className="py-3.5 px-4">Presence</th>
                <th className="py-3.5 px-4">Network Status</th>
                <th className="py-3.5 px-4">Bandwidth Speed</th>
                <th className="py-3.5 px-4">Listening Time</th>
                <th className="py-3.5 px-4">Quizzes / Vault</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0] text-sm">
              {filteredClients.map((client) => (
                <tr key={client.id} className="hover:bg-[#F8FAFC]/80 transition">
                  <td className="py-3.5 px-5">
                    <div className="font-semibold text-[#0A0D14]">{client.fullName}</div>
                    <div className="text-xs text-[#64748B]">{client.email}</div>
                    <div className="text-[11px] text-[#64748B]">
                      {client.accountStatus}{' '}
                      <button type="button" className="ml-2 font-bold text-[#0055FF] underline" onClick={() => void changeStatus(client)}>
                        {client.accountStatus === 'suspended' ? 'Reactivate' : 'Suspend'}
                      </button>
                    </div>
                  </td>
                  <td className="py-3.5 px-4">
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium ${
                        client.isOnline
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          client.isOnline ? 'bg-emerald-500' : 'bg-slate-400'
                        }`}
                      />
                      {client.isOnline ? 'Online' : 'Offline'}
                    </span>
                  </td>
                  <td className="py-3.5 px-4">
                    <NetworkBadge quality={client.networkQuality} />
                  </td>
                  <td className="py-3.5 px-4 font-mono text-xs text-[#334155]">
                    {client.networkSpeedMbps.toFixed(1)} Mbps
                  </td>
                  <td className="py-3.5 px-4">
                    <span className="inline-flex items-center gap-1 text-xs text-[#334155]">
                      <Clock className="w-3.5 h-3.5 text-[#64748B]" />
                      {client.listeningMinutes} mins
                    </span>
                  </td>
                  <td className="py-3.5 px-4 text-xs text-[#334155]">
                    {client.completedQuizzes} quizzes · {client.downloadedMaterials} files
                  </td>
                </tr>
              ))}
              {filteredClients.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-sm text-[#64748B]">
                    No registered clients found in the live database yet. Clients will appear here automatically as they create accounts.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default ClientDirectoryView;
