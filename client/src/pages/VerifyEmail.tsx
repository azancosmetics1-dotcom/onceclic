import React, { useState, useEffect } from 'react';
import { useSearchParams, useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { api } from '../api/client';
import { Mail, CheckCircle2, AlertTriangle, XCircle, ArrowRight, RefreshCw } from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';

type VerificationState = 'loading' | 'waiting' | 'success' | 'expired' | 'invalid';

export const VerifyEmail: React.FC = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user, organization, refreshProfile } = useAuth();
  const token = searchParams.get('token');
  const emailParam = searchParams.get('email') || '';

  const [state, setState] = useState<VerificationState>(token ? 'loading' : 'waiting');
  const [email, setEmail] = useState(emailParam);
  const [message, setMessage] = useState('');
  const [resending, setResending] = useState(false);
  const [resendStatus, setResendStatus] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (!token) {
      setState('waiting');
      return;
    }

    const performVerification = async () => {
      try {
        const res = await api.verifyEmail(token);
        setMessage(res.message || 'Email verified successfully.');
        if (localStorage.getItem('onceclic_token')) {
          await refreshProfile().catch(() => {});
        }
        setState('success');
      } catch (err: any) {
        if (err.code === 'TOKEN_EXPIRED') {
          setState('expired');
          setMessage(err.message || 'This verification link has expired.');
        } else {
          setState('invalid');
          setMessage(err.message || 'This verification link is invalid or has already been used.');
        }
      }
    };

    performVerification();
  }, [token]);

  const handleContinueAfterVerify = () => {
    if (!user && !localStorage.getItem('onceclic_token')) {
      navigate(email ? `/login?email=${encodeURIComponent(email)}` : '/login');
      return;
    }
    if (organization?.businessType === 'ONBOARDING_REQUIRED') {
      navigate('/onboarding');
      return;
    }
    navigate('/app');
  };

  const handleResend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email) return;

    setResending(true);
    setResendStatus(null);
    try {
      const res = await api.resendVerification(email);
      setResendStatus({
        type: 'success',
        text: res.message || 'A new verification link has been sent to your email address.',
      });
    } catch (err: any) {
      setResendStatus({
        type: 'error',
        text: err.message || 'Failed to send verification email. Please try again.',
      });
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#080D1B] oc-grid-dark flex flex-col justify-center py-12 px-4 sm:px-6 lg:px-8 relative overflow-hidden">
      <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[520px] h-[240px] bg-[#6657F5]/15 blur-[120px] pointer-events-none" />

      <div className="sm:mx-auto sm:w-full sm:max-w-md text-center relative z-10 mb-6">
        <Link to="/" className="inline-block">
          <BrandLogo variant="dark" size="lg" />
        </Link>
      </div>

      <div className="sm:mx-auto sm:w-full sm:max-w-md relative z-10">
        <div className="bg-white py-8 px-6 sm:px-9 shadow-oc-elevated border border-slate-200/80 rounded-2xl text-[#080D1B]">
          {state === 'loading' && (
            <div className="text-center py-6">
              <div className="w-12 h-12 border-4 border-[#6657F5]/20 border-t-[#6657F5] rounded-full animate-spin mx-auto mb-4" />
              <h2 className="text-xl font-bold mb-2">Verifying your email...</h2>
              <p className="text-[#64748B] text-sm">Please wait while we confirm your account.</p>
            </div>
          )}

          {state === 'waiting' && (
            <div className="text-center py-2">
              <div className="w-14 h-14 bg-[#6657F5]/10 border border-[#6657F5]/20 rounded-2xl flex items-center justify-center mx-auto mb-5 text-[#6657F5]">
                <Mail className="w-7 h-7" />
              </div>
              <h2 className="text-2xl font-extrabold mb-2">Verify your email</h2>
              <p className="text-[#64748B] text-sm leading-relaxed mb-6">
                Check your email to verify your ONCEClic account. Click the link in the message to activate your account and access your AI Receptionist.
              </p>

              <form onSubmit={handleResend} className="space-y-4 pt-4 border-t border-slate-100">
                <div className="text-left">
                  <label className="block text-xs font-semibold text-[#080D1B] mb-1.5">
                    Didn&apos;t receive the email? Enter your email address to resend:
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full bg-[#F8FAFC] border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm text-[#080D1B] placeholder-slate-400 focus:outline-none focus:border-[#6657F5] focus:bg-white transition"
                  />
                </div>

                {resendStatus && (
                  <div
                    className={`p-3 rounded-xl text-xs leading-relaxed ${
                      resendStatus.type === 'success'
                        ? 'bg-emerald-50 border border-emerald-200 text-emerald-700'
                        : 'bg-rose-50 border border-rose-200 text-rose-700'
                    }`}
                  >
                    {resendStatus.text}
                  </div>
                )}

                <button type="submit" disabled={resending} className="oc-btn-secondary-light w-full py-2.5 px-4 text-sm">
                  <RefreshCw className={`w-4 h-4 ${resending ? 'animate-spin' : ''}`} />
                  <span>Resend verification email</span>
                </button>
              </form>

              <div className="mt-6 pt-4 text-center">
                <Link to="/login" className="text-sm text-[#6657F5] hover:underline font-semibold">
                  Return to login
                </Link>
              </div>
            </div>
          )}

          {state === 'success' && (
            <div className="text-center py-2">
              <div className="w-14 h-14 bg-[#6657F5]/10 border border-[#6657F5]/20 rounded-2xl flex items-center justify-center mx-auto mb-5 text-[#6657F5]">
                <CheckCircle2 className="w-7 h-7" />
              </div>
              <h2 className="text-2xl font-extrabold mb-2">Email verified successfully</h2>
              <p className="text-[#64748B] text-sm leading-relaxed mb-6">
                Your ONCEClic account is verified. You can now access your dashboard and configure your AI Receptionist.
              </p>

              <button onClick={handleContinueAfterVerify} className="oc-btn-primary w-full py-3 px-4 text-sm">
                <span>Continue to ONCEClic</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          )}

          {state === 'expired' && (
            <div className="text-center py-2">
              <div className="w-14 h-14 bg-amber-50 border border-amber-200 rounded-2xl flex items-center justify-center mx-auto mb-5 text-amber-600">
                <AlertTriangle className="w-7 h-7" />
              </div>
              <h2 className="text-2xl font-extrabold mb-2">Link Expired</h2>
              <p className="text-[#64748B] text-sm leading-relaxed mb-6">
                This verification link has expired for your security. Please request a new verification email below.
              </p>

              <form onSubmit={handleResend} className="space-y-4">
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Enter your account email"
                  className="w-full bg-[#F8FAFC] border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm text-[#080D1B] placeholder-slate-400 focus:outline-none focus:border-[#6657F5] focus:bg-white transition"
                />

                {resendStatus && (
                  <div
                    className={`p-3 rounded-xl text-xs leading-relaxed ${
                      resendStatus.type === 'success'
                        ? 'bg-emerald-50 border border-emerald-200 text-emerald-700'
                        : 'bg-rose-50 border border-rose-200 text-rose-700'
                    }`}
                  >
                    {resendStatus.text}
                  </div>
                )}

                <button type="submit" disabled={resending} className="oc-btn-primary w-full py-2.5 px-4 text-sm">
                  <RefreshCw className={`w-4 h-4 ${resending ? 'animate-spin' : ''}`} />
                  <span>Send new verification email</span>
                </button>
              </form>

              <div className="mt-6 pt-4 border-t border-slate-100 text-center">
                <Link to="/login" className="text-sm text-[#6657F5] hover:underline font-semibold">
                  Return to login
                </Link>
              </div>
            </div>
          )}

          {state === 'invalid' && (
            <div className="text-center py-2">
              <div className="w-14 h-14 bg-rose-50 border border-rose-200 rounded-2xl flex items-center justify-center mx-auto mb-5 text-rose-600">
                <XCircle className="w-7 h-7" />
              </div>
              <h2 className="text-2xl font-extrabold mb-2">Invalid Verification Link</h2>
              <p className="text-[#64748B] text-sm leading-relaxed mb-6">
                This verification link is invalid or has already been used. You can request a fresh verification link or try logging in.
              </p>

              <form onSubmit={handleResend} className="space-y-4">
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Enter your account email"
                  className="w-full bg-[#F8FAFC] border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm text-[#080D1B] placeholder-slate-400 focus:outline-none focus:border-[#6657F5] focus:bg-white transition"
                />

                {resendStatus && (
                  <div
                    className={`p-3 rounded-xl text-xs leading-relaxed ${
                      resendStatus.type === 'success'
                        ? 'bg-emerald-50 border border-emerald-200 text-emerald-700'
                        : 'bg-rose-50 border border-rose-200 text-rose-700'
                    }`}
                  >
                    {resendStatus.text}
                  </div>
                )}

                <button type="submit" disabled={resending} className="oc-btn-secondary-light w-full py-2.5 px-4 text-sm">
                  <RefreshCw className={`w-4 h-4 ${resending ? 'animate-spin' : ''}`} />
                  <span>Send fresh verification email</span>
                </button>
              </form>

              <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between text-sm">
                <Link to="/login" className="text-[#6657F5] hover:underline font-semibold">
                  Go to login
                </Link>
                <Link to="/signup" className="text-[#64748B] hover:text-[#080D1B]">
                  Create new account
                </Link>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
