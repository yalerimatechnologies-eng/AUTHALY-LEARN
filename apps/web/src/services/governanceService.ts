import { noticeDialog } from './dialog';
import { loadConfig, saveConfig } from './configStore';

export interface PlatformGovernanceConfig {
  defaultAudioBitrateKbps: 16 | 24 | 32;
  enforceLowDataBudget: boolean; // 50MB / 2hr ceiling
  maxPeerMeshCapacity: number;
  allowStudentHandRaise: boolean;
  allowStudentFileDownload: boolean;
  sessionEncryptionEnforced: boolean;
  updatedAt: string;
}

const LOCAL_STORAGE_GOVERNANCE = 'authaly.governance.config';

const DEFAULT_CONFIG: PlatformGovernanceConfig = {
  defaultAudioBitrateKbps: 16,
  enforceLowDataBudget: true,
  maxPeerMeshCapacity: 75,
  allowStudentHandRaise: true,
  allowStudentFileDownload: true,
  sessionEncryptionEnforced: true,
  updatedAt: new Date().toISOString(),
};

export async function fetchGovernanceConfig(): Promise<PlatformGovernanceConfig> {
  // configStore handles both key/value and config_key/config_value tables.
  const remote = await loadConfig<PlatformGovernanceConfig>('platform_governance_rules');
  if (remote && typeof remote === 'object') return remote;

  const local = localStorage.getItem(LOCAL_STORAGE_GOVERNANCE);
  if (local) {
    try {
      return JSON.parse(local);
    } catch {
      // fallback
    }
  }

  localStorage.setItem(LOCAL_STORAGE_GOVERNANCE, JSON.stringify(DEFAULT_CONFIG));
  return DEFAULT_CONFIG;
}

export async function updateGovernanceConfig(
  config: Partial<PlatformGovernanceConfig>
): Promise<PlatformGovernanceConfig> {
  const current = await fetchGovernanceConfig();
  const updated: PlatformGovernanceConfig = {
    ...current,
    ...config,
    updatedAt: new Date().toISOString(),
  };

  localStorage.setItem(LOCAL_STORAGE_GOVERNANCE, JSON.stringify(updated));

  if (!(await saveConfig('platform_governance_rules', updated))) {
    void noticeDialog({ title: 'Saved on this device only', message: 'Settings were saved on this device only. Check your connection and sign in again.', tone: 'warning' });
  }

  return updated;
}
