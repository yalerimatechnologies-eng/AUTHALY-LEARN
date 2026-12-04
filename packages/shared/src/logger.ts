// AUTHALY — Safe Logger with Secret Redaction (never prints keys/tokens/passwords)
function redact(input: string): string {
  return input
    .replace(/(service_role|anon_key|supabase_anon|password|passwd|secret|token|bearer)[=: ]+[^\s&;"']+/gi, '$1=[REDACTED]')
    .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, '[JWT_REDACTED]');
}

function fmtArgs(args: unknown[]): string[] {
  return args.map((a) => {
    try {
      const s = typeof a === 'string' ? a : JSON.stringify(a);
      return redact(s ?? String(a));
    } catch {
      return '[unserializable]';
    }
  });
}

function isDev(): boolean {
  const proc = (globalThis as unknown as { process?: { env: Record<string, string | undefined> } }).process;
  return proc?.env?.['NODE_ENV'] !== 'production';
}

export const logger = {
  debug(...args: unknown[]): void {
    if (isDev()) console.debug('[authaly:debug]', ...fmtArgs(args));
  },
  info(...args: unknown[]): void {
    console.info('[authaly]', ...fmtArgs(args));
  },
  warn(...args: unknown[]): void {
    console.warn('[authaly:warn]', ...fmtArgs(args));
  },
  error(...args: unknown[]): void {
    console.error('[authaly:error]', ...fmtArgs(args));
  },
};
