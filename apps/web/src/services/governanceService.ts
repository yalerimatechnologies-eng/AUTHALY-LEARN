import { getSupabaseClient } from './authService';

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
  const { client } = getSupabaseClient();
  try {
    if (client) {
      const { data } = await client
        .from('platform_config')
        .select('value')
        .eq('key', 'platform_governance_rules')
        .maybeSingle();

      if (data?.value && typeof data.value === 'object') {
        return data.value as PlatformGovernanceConfig;
      }
    }
  } catch (err) {
    console.warn('[governanceService] using local config:', err);
  }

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

  const { client } = getSupabaseClient();
  if (client) {
    try {
      await client.from('platform_config').upsert({
        key: 'platform_governance_rules',
        value: updated,
        description: 'Global system governance and bandwidth parameters',
      });
    } catch (err) {
      console.warn('[governanceService] cloud sync deferred:', err);
    }
  }

  return updated;
}
