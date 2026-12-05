import { useEffect, useState } from 'react';

interface Connection extends EventTarget { effectiveType?: string; saveData?: boolean; downlink?: number }
const connection = (): Connection | undefined => (navigator as Navigator & { connection?: Connection }).connection;

export type NetworkLevel = 'offline' | 'slow' | 'good';

// Browsers without the Network Information API are treated as normal speed.
export function networkLevel(): NetworkLevel {
  if (!navigator.onLine) return 'offline';
  const c = connection();
  const slow = Boolean(c?.saveData) || /2g|3g/.test(c?.effectiveType ?? '') || (c?.downlink ?? 10) < 0.8;
  return slow ? 'slow' : 'good';
}

export function useNetwork(): NetworkLevel {
  const [level, setLevel] = useState(networkLevel);
  useEffect(() => {
    const update = () => setLevel(networkLevel());
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    connection()?.addEventListener('change', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
      connection()?.removeEventListener('change', update);
    };
  }, []);
  return level;
}
