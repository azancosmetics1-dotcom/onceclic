import React, { useState, useEffect } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { api } from '../api/client';
import { ArrowRight, AlertCircle } from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';

export const Login: React.FC = () => {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [email, setEmail] = useState(() => searchParams.get('email') || '');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isUnverified, setIsUnverified] = useState(false);
  const [resendStatus, setResendStatus] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);

  useEffect(() => {
    const emailParam = searchParams.get('email');
    if (emailParam) {
      setEmail(emailParam);
    }
    const errorParam = searchParams.get('error');
    if (errorParam) {
      setError(decodeURIComponent(errorParam));
    }
  }, [searchParams]);

  const handleGoogleLogin = async () => {
    setError(null);
    setGoogleLoading(true);
    try {
      const res = await api.getGoogleAuthUrl('/app');
      if (res?.url) {
        window.location.href = res.url;
      } else {
        throw new Error('Failed to obtain Google authentication URL.');
      }
    } catch (err: any) {
      setError(err.message || 'Failed to initialize Google login.');
      setGoogleLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsUnverified(false);
    setResendStatus(null);
    setLoading(true);

    try {
      await login(email, password);
      navigate('/app');
    } catch (err: any) {
      if (err.code === 'EMAIL_NOT_VERIFIED' || err.status === 403) {
        setIsUnverified(true);
        setError('Please verify your email before accessing ONCEClic.');
      } else {
        setError(err.message || 'Login failed. Please verify your email and password.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    if (!email) return;
    try {
      const res = await api.resendVerification(email);
      setResendStatus(res.message || 'Verification link sent to your email.');
    } catch {
      setResendStatus('Failed to send verification email. Please try again.');
    }
  };

  return (
    <div className="min-h-screen bg-[#080D1B] oc-grid-dark flex flex-col justify-center py-8 sm:py-12 px-4 sm:px-6 lg:px-8 min-w-0 relative overflow-hidden">
      <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[520px] h-[240px] bg-[#6657F5]/15 blur-[120px] pointer-events-none" />

      <div className="sm:mx-auto sm:w-full sm:max-w-md text-center min-w-0 relative">
        <Link to="/" className="inline-block mb-6">
          <BrandLogo variant="dark" size="lg" />
        </Link>
        <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white">
          Sign in to your account
        </h1>
        <p className="mt-2 text-xs text-slate-400">
          Or{' '}
          <Link to="/signup" className="font-semibold text-[#A5B4FC] hover:text-white transition">
            start your 14-day free trial
          </Link>
        </p>
      </div>

      <div className="mt-6 sm:mt-8 sm:mx-auto sm:w-full sm:max-w-md min-w-0 relative">
        <div className="bg-white border border-slate-200/80 py-7 sm:py-8 px-5 sm:px-9 shadow-oc-elevated rounded-2xl space-y-6 min-w-0 text-[#080D1B]">
          {error && (
            <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 space-y-2 text-xs text-rose-700">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
              {isUnverified && (
                <div className="pt-2 border-t border-rose-200 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={handleResend}
                    className="font-semibold text-[#6657F5] hover:underline"
                  >
                    Resend verification email
                  </button>
                  <Link
                    to={`/verify-email?email=${encodeURIComponent(email)}`}
                    className="text-[#64748B] hover:text-[#080D1B] font-medium"
                  >
                    Verify account &rarr;
                  </Link>
                </div>
              )}
              {resendStatus && (
                <div className="text-emerald-700 font-medium pt-1">{resendStatus}</div>
              )}
            </div>
          )}

          {/* Google OAuth Button */}
          <button
            type="button"
            onClick={handleGoogleLogin}
            disabled={googleLoading || loading}
            className="w-full flex items-center justify-center gap-3 py-2.5 px-4 bg-white hover:bg-slate-50 border border-slate-200 hover:border-slate-300 rounded-xl text-sm font-semibold text-[#080D1B] shadow-oc-sm transition disabled:opacity-50"
          >
            {googleLoading ? (
              <div className="w-5 h-5 border-2 border-[#6657F5] border-t-transparent rounded-full animate-spin" />
            ) : (
              <>
                <svg className="w-5 h-5" viewBox="0 0 24 24">
                  <path
                    fill="#4285F4"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                  />
                </svg>
                <span>Continue with Google</span>
              </>
            )}
          </button>

          {/* Divider */}
          <div className="relative flex items-center justify-center">
            <div className="border-t border-slate-200 w-full" />
            <span className="bg-white px-3 text-[11px] font-medium uppercase tracking-wider text-[#64748B] absolute">
              Or with email
            </span>
          </div>

          <form className="space-y-4" onSubmit={handleSubmit}>
            <div>
              <label className="block text-xs font-semibold text-[#080D1B] mb-1.5">Email address</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
                className="w-full bg-[#F8FAFC] border border-slate-200 rounded-xl px-4 py-2.5 text-sm text-[#080D1B] placeholder-slate-400 focus:outline-none focus:border-[#6657F5] focus:bg-white transition"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-xs font-semibold text-[#080D1B]">Password</label>
                <Link
                  to="/forgot-password"
                  className="text-xs font-semibold text-[#6657F5] hover:text-[#5546E8] transition"
                >
                  Forgot password?
                </Link>
              </div>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full bg-[#F8FAFC] border border-slate-200 rounded-xl px-4 py-2.5 text-sm text-[#080D1B] placeholder-slate-400 focus:outline-none focus:border-[#6657F5] focus:bg-white transition"
              />
            </div>

            <button
              type="submit"
              disabled={loading || googleLoading}
              className="oc-btn-primary w-full py-3 px-4 text-sm"
            >
              {loading ? (
                <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
              ) : (
                <>
                  <span>Sign In</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
