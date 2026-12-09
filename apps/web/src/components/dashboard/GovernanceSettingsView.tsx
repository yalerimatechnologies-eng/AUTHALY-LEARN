import { ChatStylePanel } from '../ChatStylePanel';
import React, { useState } from 'react';
import {
  Sliders,
  Save,
  CheckCircle2,
  Wifi,
  Users,
  ShieldCheck,
  Lock,
} from 'lucide-react';
import {
  updateGovernanceConfig,
  type PlatformGovernanceConfig,
} from '../../services/governanceService';

interface GovernanceSettingsViewProps {
  config: PlatformGovernanceConfig;
  onConfigUpdated: (config: PlatformGovernanceConfig) => void;
}

export const GovernanceSettingsView: React.FC<GovernanceSettingsViewProps> = ({
  config,
  onConfigUpdated,
}) => {
  const [bitrate, setBitrate] = useState<16 | 24 | 32>(config.defaultAudioBitrateKbps);
  const [enforceBudget, setEnforceBudget] = useState<boolean>(config.enforceLowDataBudget);
  const [maxCapacity, setMaxCapacity] = useState<number>(config.maxPeerMeshCapacity);
  const [allowHandRaise, setAllowHandRaise] = useState<boolean>(config.allowStudentHandRaise);
  const [allowDownload, setAllowDownload] = useState<boolean>(config.allowStudentFileDownload);
  const [encryption, setEncryption] = useState<boolean>(config.sessionEncryptionEnforced);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const updated = await updateGovernanceConfig({
      defaultAudioBitrateKbps: bitrate,
      enforceLowDataBudget: enforceBudget,
      maxPeerMeshCapacity: maxCapacity,
      allowStudentHandRaise: allowHandRaise,
      allowStudentFileDownload: allowDownload,
      sessionEncryptionEnforced: encryption,
    });

    onConfigUpdated(updated);
    setSavedNotice('Governance and bandwidth parameters saved and applied.');
    setTimeout(() => setSavedNotice(null), 4000);
  };

  return (
    <form onSubmit={handleSave} className="space-y-6">
      <ChatStylePanel />
      {/* Header bar */}
      <div className="rounded-3xl bg-white p-6 border border-silver-200 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Sliders className="h-4 w-4 text-electric-blue" />
            <h3 className="text-sm font-bold uppercase tracking-wider text-charcoal-950">
              Platform Governance & Policies
            </h3>
          </div>
          <p className="text-xs text-charcoal-600 mt-1">
            Configure system-wide low-bandwidth limits, data quotas, and peer interaction policies.
          </p>
        </div>

        <button
          type="submit"
          className="inline-flex items-center gap-2 rounded-xl bg-charcoal-950 px-4 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-charcoal-900 transition active:scale-[0.98]"
        >
          <Save className="h-4 w-4 text-electric-cyan" />
          <span>Save Changes</span>
        </button>
      </div>

      {savedNotice && (
        <div className="flex items-center gap-2 text-xs text-emerald-800 bg-emerald-50 p-3 rounded-2xl border border-emerald-200">
          <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
          <span>{savedNotice}</span>
        </div>
      )}

      {/* Grid of Settings */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Bandwidth & Data Budget Policies */}
        <section className="rounded-3xl bg-white p-6 border border-silver-200 shadow-sm space-y-4">
          <div className="flex items-center gap-2 pb-3 border-b border-silver-200">
            <Wifi className="h-4 w-4 text-electric-blue" />
            <h4 className="text-xs font-bold uppercase tracking-wider text-charcoal-900">
              Low-Data Audio Policies
            </h4>
          </div>

          <div className="space-y-3">
            <div>
              <label className="text-xs font-semibold text-charcoal-900 block mb-1">
                Default Audio Bitrate Profile
              </label>
              <select
                value={bitrate}
                onChange={(e) => setBitrate(Number(e.target.value) as 16 | 24 | 32)}
                className="w-full rounded-xl bg-silver-50 px-3.5 py-2.5 text-xs text-charcoal-950 border border-silver-300 focus:outline-none focus:border-electric-blue"
              >
                <option value={16}>16 kbps Opus (Ultra Low Data — 14.4 MB / 2hr)</option>
                <option value={24}>24 kbps Opus (Standard Voice — 21.6 MB / 2hr)</option>
                <option value={32}>32 kbps Opus (High Definition — 28.8 MB / 2hr)</option>
              </select>
            </div>

            <div className="flex items-center justify-between p-3 rounded-2xl bg-silver-50 border border-silver-200">
              <div>
                <p className="text-xs font-bold text-charcoal-900">Enforce 50 MB / 2hr Ceiling</p>
                <p className="text-[11px] text-charcoal-500">Automatically throttles media to preserve student mobile data</p>
              </div>
              <input
                type="checkbox"
                checked={enforceBudget}
                onChange={(e) => setEnforceBudget(e.target.checked)}
                className="h-4 w-4 accent-electric-blue"
              />
            </div>
          </div>
        </section>

        {/* Peer Mesh & Security Configuration */}
        <section className="rounded-3xl bg-white p-6 border border-silver-200 shadow-sm space-y-4">
          <div className="flex items-center gap-2 pb-3 border-b border-silver-200">
            <Users className="h-4 w-4 text-electric-cyan" />
            <h4 className="text-xs font-bold uppercase tracking-wider text-charcoal-900">
              Peer Mesh Rules & Capacity
            </h4>
          </div>

          <div className="space-y-3">
            <div>
              <label className="text-xs font-semibold text-charcoal-900 block mb-1">
                Maximum Concurrent Peer Listeners
              </label>
              <input
                type="number"
                min="10"
                max="500"
                value={maxCapacity}
                onChange={(e) => setMaxCapacity(parseInt(e.target.value) || 50)}
                className="w-full rounded-xl bg-silver-50 px-3.5 py-2 text-xs text-charcoal-950 border border-silver-300 focus:outline-none focus:border-electric-blue"
              />
            </div>

            <div className="flex items-center justify-between p-3 rounded-2xl bg-silver-50 border border-silver-200">
              <div>
                <p className="text-xs font-bold text-charcoal-900">Allow Student Hand Raises</p>
                <p className="text-[11px] text-charcoal-500">Learners can signal for microphone or ask questions</p>
              </div>
              <input
                type="checkbox"
                checked={allowHandRaise}
                onChange={(e) => setAllowHandRaise(e.target.checked)}
                className="h-4 w-4 accent-electric-blue"
              />
            </div>

            <div className="flex items-center justify-between p-3 rounded-2xl bg-silver-50 border border-silver-200">
              <div>
                <p className="text-xs font-bold text-charcoal-900">Peer File Downloads</p>
                <p className="text-[11px] text-charcoal-500">Allow direct offline saving of vault materials</p>
              </div>
              <input
                type="checkbox"
                checked={allowDownload}
                onChange={(e) => setAllowDownload(e.target.checked)}
                className="h-4 w-4 accent-electric-blue"
              />
            </div>

            <div className="flex items-center justify-between p-3 rounded-2xl bg-silver-50 border border-silver-200">
              <div className="flex items-center gap-2">
                <Lock className="h-4 w-4 text-electric-blue" />
                <div>
                  <p className="text-xs font-bold text-charcoal-900">Enforce Room Encryption</p>
                  <p className="text-[11px] text-charcoal-500">Signaling payload validation</p>
                </div>
              </div>
              <input
                type="checkbox"
                checked={encryption}
                onChange={(e) => setEncryption(e.target.checked)}
                className="h-4 w-4 accent-electric-blue"
              />
            </div>
          </div>
        </section>
      </div>

      <div className="flex items-center gap-2 text-xs text-charcoal-500 px-2">
        <ShieldCheck className="h-4 w-4 text-emerald-600" />
        <span>Platform governance rules are verified at session startup.</span>
      </div>
    </form>
  );
};
