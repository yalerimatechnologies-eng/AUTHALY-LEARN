import React, { useState, useRef } from 'react';
import {
  ShieldCheck, Mail, Lock, Eye, EyeOff, ArrowRight, KeyRound,
  AlertCircle, CheckCircle2, Loader2, LogOut, Copy, Check,
} from 'lucide-react';
import { SUPER_ADMIN_EMAIL, toSafeMessage, type UserRole } from '@authaly/shared';
import {
  signInSuperAdminPrimary, verifySuperAdminTotp, signOutSuperAdmin,
  type MfaEnrollmentPayload,
} from '../services/authService';

export interface AuthenticatedAdminSession {
  userId: string;
  email: string;
  roles: UserRole[];
  assurance: 'aal2';
}

interface SuperAdminLoginProps {
  onSuccess: (session: AuthenticatedAdminSession) => void;
}

export const SuperAdminLogin: React.FC<SuperAdminLoginProps> = ({ onSuccess }) => {
  const [email, setEmail] = useState<string>(SUPER_ADMIN_EMAIL);
  const [password, setPassword] = useState<string>('');
  const [showPassword, setShowPassword] = useState<boolean>(false);

  const [step, setStep] = useState<'CREDENTIALS' | 'MFA_CHALLENGE' | 'MFA_ENROLL'>('CREDENTIALS');
  const [factorId, setFactorId] = useState<string>('');
  const [enrollment, setEnrollment] = useState<MfaEnrollmentPayload | null>(null);
  const [totpCode, setTotpCode] = useState<string>('');
  const [copiedSecret, setCopiedSecret] = useState<boolean>(false);

  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const cardRef = useRef<HTMLDivElement | null>(null);
  const [tilt, setTilt] = useState<{ rx: number; ry: number }>({ rx: 0, ry: 0 });

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse' || !cardRef.current) return;
    const rect = cardRef.current.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width - 0.5;
    const y = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt({ rx: Number((-y * 6).toFixed(2)), ry: Number((x * 6).toFixed(2)) });
  };

  const handlePointerLeave = () => setTilt({ rx: 0, ry: 0 });

  const handleCredentialsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setStatusNotice(null);
    if (!email.trim() || !password) {
      setErrorMessage('Enter both administrator email and password.');
      return;
    }
    setIsLoading(true);
    try {
      const result = await signInSuperAdminPrimary(email, password);
      if (result.stage === 'AUTHENTICATED_AAL2') {
        onSuccess({ userId: result.userId, email: result.email, roles: result.roles, assurance: 'aal2' });
      } else if (result.stage === 'MFA_CHALLENGE_REQUIRED' && result.factorId) {
        setFactorId(result.factorId);
        setStep('MFA_CHALLENGE');
        setStatusNotice('Credentials verified. Enter your 6-digit TOTP code.');
      } else if (result.stage === 'MFA_ENROLL_REQUIRED' && result.factorId && result.enrollment) {
        setFactorId(result.factorId);
        setEnrollment(result.enrollment);
        setStep('MFA_ENROLL');
        setStatusNotice('Scan the QR code with your authenticator app.');
      }
    } catch (err) {
      setErrorMessage(toSafeMessage(err));
    } finally {
      setIsLoading(false);
    }
  };

  const handleMfaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    if (!factorId) {
      setErrorMessage('Missing MFA factor identifier. Please sign in again.');
      return;
    }
    setIsLoading(true);
    try {
      const verified = await verifySuperAdminTotp(factorId, totpCode);
      onSuccess(verified);
    } catch (err) {
      setErrorMessage(toSafeMessage(err));
    } finally {
      setIsLoading(false);
    }
  };

  const handleResetFlow = async () => {
    setIsLoading(true);
    await signOutSuperAdmin();
    setPassword('');
    setTotpCode('');
    setEnrollment(null);
    setFactorId('');
    setErrorMessage(null);
    setStatusNotice(null);
    setStep('CREDENTIALS');
    setIsLoading(false);
  };

  const copySecretToClipboard = async () => {
    if (!enrollment?.secret) return;
    await navigator.clipboard.writeText(enrollment.secret);
    setCopiedSecret(true);
    setTimeout(() => setCopiedSecret(false), 2000);
  };

  return (
    <div className="authaly-silver-stage min-h-screen w-full flex flex-col px-4 py-8 sm:px-6">
      <div className="authaly-orb authaly-orb-silver" aria-hidden="true" />
      <div className="authaly-orb authaly-orb-blue" aria-hidden="true" />
      <div className="authaly-orb authaly-orb-cyan" aria-hidden="true" />

      <main className="relative z-10 w-full flex-1 flex items-center justify-center authaly-perspective-stage">
        <div className="authaly-float relative w-full max-w-[440px]">
          <div className="authaly-card-shadow-plate" aria-hidden="true" />

          <div
            ref={cardRef}
            onPointerMove={handlePointerMove}
            onPointerLeave={handlePointerLeave}
            style={{ transform: `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)` }}
            className="authaly-glass-card-3d relative w-full rounded-[30px] p-7 sm:p-10"
          >
            <div className="authaly-depth-3 flex flex-col items-center text-center mb-8">
              <div className="mb-4 flex items-center justify-center rounded-2xl bg-white/95 p-4 shadow-[0_10px_24px_-8px_rgba(13,16,23,0.18),inset_0_1px_0_rgba(255,255,255,1)] ring-1 ring-silver-200/90">
                <img
                  src="/brand/autar-logo.png"
                  alt="Authaly Logo"
                  className="h-14 sm:h-16 w-auto object-contain select-none"
                  draggable={false}
                />
              </div>

              <span className="inline-flex items-center gap-1.5 rounded-full bg-silver-100 px-3 py-1 text-[11px] font-semibold uppercase tracking-widest text-charcoal-800 ring-1 ring-silver-300/80">
                <ShieldCheck className="h-3.5 w-3.5 text-electric-blue" />
                Super Administrator Portal
              </span>

              <h1 className="mt-3 text-xl sm:text-2xl font-bold tracking-tight text-charcoal-950">
                {step === 'CREDENTIALS'
                  ? 'Executive Authentication'
                  : step === 'MFA_ENROLL'
                  ? 'Configure Two-Factor Security'
                  : 'Two-Factor Verification'}
              </h1>
              <p className="mt-1 text-xs sm:text-sm text-charcoal-800/70 max-w-xs">
                {step === 'CREDENTIALS'
                  ? 'Enter your credentials to initiate a multi-factor session.'
                  : 'Verify your identity using an authenticator app (TOTP).'}
              </p>
            </div>

            {errorMessage && (
              <div role="alert" className="authaly-depth-1 mb-5 flex items-start gap-2.5 rounded-xl bg-red-50/95 p-3.5 text-xs sm:text-sm text-red-900 ring-1 ring-red-200">
                <AlertCircle className="h-4 w-4 shrink-0 text-red-600 mt-0.5" />
                <span className="leading-relaxed font-medium">{errorMessage}</span>
              </div>
            )}

            {statusNotice && !errorMessage && (
              <div className="authaly-depth-1 mb-5 flex items-start gap-2.5 rounded-xl bg-silver-100/90 p-3.5 text-xs text-charcoal-900 ring-1 ring-electric-blue/25">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-electric-blue mt-0.5" />
                <span className="leading-relaxed">{statusNotice}</span>
              </div>
            )}

            {step === 'CREDENTIALS' && (
              <form onSubmit={handleCredentialsSubmit} className="authaly-depth-1 space-y-4" noValidate>
                <div>
                  <label htmlFor="admin-email" className="block text-xs font-semibold uppercase tracking-wider text-charcoal-800 mb-1.5">
                    Administrator Email
                  </label>
                  <div className="relative">
                    <Mail className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-charcoal-800/50" />
                    <input
                      id="admin-email"
                      type="email"
                      autoComplete="username"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="admin@authaly.com"
                      className="w-full rounded-xl bg-white/95 pl-10 pr-4 py-3 text-sm text-charcoal-950 placeholder:text-charcoal-800/40 ring-1 ring-silver-300 focus:outline-none focus:ring-2 focus:ring-electric-blue focus:shadow-[0_0_0_4px_rgba(0,85,255,0.14)]"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="admin-password" className="block text-xs font-semibold uppercase tracking-wider text-charcoal-800 mb-1.5">
                    Security Password
                  </label>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-charcoal-800/50" />
                    <input
                      id="admin-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter administrator password"
                      className="w-full rounded-xl bg-white/95 pl-10 pr-11 py-3 text-sm text-charcoal-950 placeholder:text-charcoal-800/40 ring-1 ring-silver-300 focus:outline-none focus:ring-2 focus:ring-electric-blue focus:shadow-[0_0_0_4px_rgba(0,85,255,0.14)]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-charcoal-800/60 hover:text-charcoal-950"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div className="pt-2">
                  <button
                    type="submit"
                    disabled={isLoading}
                    className="authaly-btn-black w-full flex items-center justify-center gap-2 rounded-xl bg-charcoal-950 px-5 py-3.5 text-sm font-semibold text-white shadow-btn-black hover:bg-charcoal-900 active:scale-[0.99] focus:outline-none focus:ring-2 focus:ring-electric-blue disabled:opacity-60"
                  >
                    {isLoading ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin text-electric-cyan" />
                        <span>Verifying Credentials...</span>
                      </>
                    ) : (
                      <>
                        <span>Login</span>
                        <ArrowRight className="h-4 w-4 text-electric-cyan" />
                      </>
                    )}
                  </button>
                </div>
              </form>
            )}

            {(step === 'MFA_CHALLENGE' || step === 'MFA_ENROLL') && (
              <form onSubmit={handleMfaSubmit} className="authaly-depth-1 space-y-4" noValidate>
                {step === 'MFA_ENROLL' && enrollment && (
                  <div className="rounded-2xl bg-white/95 p-4 ring-1 ring-silver-300 text-center space-y-3">
                    <img
                      src={enrollment.qrCodeDataUrl}
                      alt="TOTP QR Code"
                      className="mx-auto h-40 w-40 rounded-lg border border-silver-200 p-1.5"
                    />
                    <div className="text-xs text-charcoal-800/80">
                      <p className="font-semibold text-charcoal-950 mb-1">Manual Setup Key</p>
                      <div className="flex items-center justify-center gap-2">
                        <code className="rounded bg-silver-100 px-2.5 py-1 font-mono text-[11px] text-charcoal-900 select-all">
                          {enrollment.secret}
                        </code>
                        <button
                          type="button"
                          onClick={copySecretToClipboard}
                          className="inline-flex items-center gap-1 rounded-lg bg-silver-200/80 px-2 py-1 text-[11px] font-medium text-charcoal-900 hover:bg-silver-300"
                        >
                          {copiedSecret ? <Check className="h-3.5 w-3.5 text-electric-blue" /> : <Copy className="h-3.5 w-3.5" />}
                          <span>{copiedSecret ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                <div>
                  <label htmlFor="totp-code" className="block text-xs font-semibold uppercase tracking-wider text-charcoal-800 mb-1.5">
                    6-Digit Authenticator Code
                  </label>
                  <div className="relative">
                    <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-electric-blue" />
                    <input
                      id="totp-code"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      required
                      value={totpCode}
                      onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="000000"
                      className="w-full rounded-xl bg-white/95 pl-10 pr-4 py-3 text-center font-mono text-lg tracking-[0.35em] text-charcoal-950 ring-1 ring-silver-300 focus:outline-none focus:ring-2 focus:ring-electric-blue focus:shadow-[0_0_0_4px_rgba(0,85,255,0.14)]"
                    />
                  </div>
                </div>

                <div className="pt-1 space-y-2.5">
                  <button
                    type="submit"
                    disabled={isLoading || totpCode.length !== 6}
                    className="authaly-btn-black w-full flex items-center justify-center gap-2 rounded-xl bg-charcoal-950 px-5 py-3.5 text-sm font-semibold text-white shadow-btn-black hover:bg-charcoal-900 focus:outline-none focus:ring-2 focus:ring-electric-blue disabled:opacity-50"
                  >
                    {isLoading ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin text-electric-cyan" />
                        <span>Verifying Second Factor...</span>
                      </>
                    ) : (
                      <>
                        <span>Verify & Enter Console</span>
                        <ArrowRight className="h-4 w-4 text-electric-cyan" />
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handleResetFlow}
                    className="w-full flex items-center justify-center gap-1.5 rounded-xl bg-silver-100 py-2.5 text-xs font-semibold text-charcoal-800 hover:bg-silver-200 transition"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>Cancel & Return to Login</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </main>

      <footer className="relative z-10 mt-8 text-center text-[11px] uppercase tracking-wider text-charcoal-900">
        Powered by Yalerima Technologies Limited
      </footer>
    </div>
  );
};
