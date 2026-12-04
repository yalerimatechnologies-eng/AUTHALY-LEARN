// AUTHALY — Safe Errors: user-safe message + hidden technical detail
export type AuthalyErrorCode =
  | 'CONFIG_MISSING'
  | 'AUTH_FAILED'
  | 'MFA_REQUIRED'
  | 'MFA_INVALID'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'NETWORK'
  | 'DB'
  | 'UNKNOWN';

export class AuthalyError extends Error {
  readonly code: AuthalyErrorCode;
  readonly safeMessage: string;
  readonly technicalDetail?: string;

  constructor(code: AuthalyErrorCode, safeMessage: string, technicalDetail?: string) {
    super(safeMessage);
    this.name = 'AuthalyError';
    this.code = code;
    this.safeMessage = safeMessage;
    this.technicalDetail = technicalDetail;
  }
}

export class AuthalyConfigError extends AuthalyError {
  constructor(safeMessage: string, technicalDetail?: string) {
    super('CONFIG_MISSING', safeMessage, technicalDetail);
    this.name = 'AuthalyConfigError';
  }
}

export function toSafeMessage(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (err instanceof AuthalyError) return err.safeMessage;
  if (err instanceof Error) {
    // Never leak raw DB/Auth internals to UI
    if (/invalid login|invalid credentials/i.test(err.message)) return 'Invalid email or password.';
    if (/expired/i.test(err.message)) return 'Your session expired. Please sign in again.';
    if (/network|fetch|timeout/i.test(err.message)) return 'Network error. Check connection and retry.';
  }
  return fallback;
}
