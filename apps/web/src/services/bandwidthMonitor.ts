export interface BandwidthBudgetReport {
  bitrateKbps: number;
  sessionDurationMinutes: number;
  estimatedMegabytes: number;
  maxBudgetMegabytes: number;
  budgetUtilizationPercent: number;
  isWithinBudget: boolean;
  remainingMegabytes: number;
  maxSupportedHoursForBudget: number;
}

const MAX_BUDGET_MB = 50;
const DEFAULT_SESSION_MINUTES = 180; // 3 full hours target under 50 MB

export function calculateAudioBudget(
  bitrateKbps: number,
  durationMinutes: number = DEFAULT_SESSION_MINUTES,
  maxBudgetMb: number = MAX_BUDGET_MB
): BandwidthBudgetReport {
  const safeBitrate = Math.max(8, bitrateKbps);
  const safeMinutes = Math.max(1, durationMinutes);
  const totalSeconds = safeMinutes * 60;

  // Megabytes = (kilobits_per_sec * 1000 * seconds) / 8 / (1024 * 1024)
  const totalBytes = (safeBitrate * 1000 * totalSeconds) / 8;
  const estimatedMegabytes = Number((totalBytes / (1024 * 1024)).toFixed(2));

  const budgetUtilizationPercent = Math.min(
    100,
    Number(((estimatedMegabytes / maxBudgetMb) * 100).toFixed(1))
  );

  const remainingMegabytes = Number(Math.max(0, maxBudgetMb - estimatedMegabytes).toFixed(2));

  // How many hours 50 MB supports at this bitrate:
  const bytesPerHour = ((safeBitrate * 1000) / 8) * 3600;
  const mbPerHour = bytesPerHour / (1024 * 1024);
  const maxSupportedHoursForBudget = Number((maxBudgetMb / mbPerHour).toFixed(1));

  return {
    bitrateKbps: safeBitrate,
    sessionDurationMinutes: safeMinutes,
    estimatedMegabytes,
    maxBudgetMegabytes: maxBudgetMb,
    budgetUtilizationPercent,
    isWithinBudget: estimatedMegabytes <= maxBudgetMb,
    remainingMegabytes,
    maxSupportedHoursForBudget,
  };
}

export function formatDuration(seconds: number): string {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  return [hrs, mins, secs].map((v) => String(v).padStart(2, '0')).join(':');
}
