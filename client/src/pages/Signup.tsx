import React, { useState, useEffect, useRef } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { api } from '../api/client';
import { PaidPlanTier, SUBSCRIPTION_PLANS } from '@onceclic/shared';
import { ArrowRight, AlertCircle, Check, Sparkles } from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';

export const Signup: React.FC = () => {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const rawPlan = (searchParams.get('plan') || '').toUpperCase();
  const initialPlan: PaidPlanTier =
    rawPlan === 'STARTER' || rawPlan === 'PRO' || rawPlan === 'BUSINESS' ? rawPlan : 'STARTER';

  const [selectedPlan] = useState<PaidPlanTier>(initialPlan);
  const [fullName, setFullName] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isExistingAccount, setIsExistingAccount] = useState(false);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const submittingRef = useRef(false);

  useEffect(() => {
    try {
      localStorage.setItem('onceclic_selected_plan', selectedPlan);
    } catch {
      // ignore localStorage errors
    }
  }, [selectedPlan]);

  const handleGoogleSignup = async () => {
    setError(null);
    setIsExistingAccount(false);
    setGoogleLoading(true);
    try {
      const res = await api.getGoogleAuthUrl('/app');
      if (res?.url) {
        window.location.href = res.url;
      } else {
        throw new Error('Failed to obtain Google authentication URL.');
      }
    } catch (err: any) {
      setError(err.message || 'Failed to initialize Google signup.');
      setGoogleLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current || loading) return;
    submittingRef.current = true;
    setError(null);
    setIsExistingAccount(false);
    setLoading(true);

    const cleanEmail = email.trim();
    const cleanFullName = fullName.trim();
    const cleanBusinessName = businessName.trim();
    let detectedTimezone = 'UTC';
    try {
      detectedTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    } catch {
      detectedTimezone = 'UTC';
    }

    try {
      await register(cleanEmail, password, cleanFullName, cleanBusinessName, detectedTimezone);
      navigate(`/verify-email?email=${encodeURIComponent(cleanEmail)}`);
    } catch (err: any) {
      const msg = err?.message || 'Registration failed. Please try again.';
      const existing =
        err?.code === 'ACCOUNT_ALREADY_EXISTS' || err?.status === 409 || /already exists/i.test(msg);
      setIsExistingAccount(existing);
      setError(msg);
    } finally {
      submittingRef.current = false;
      setLoading(false);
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
          Create your ONCEClic account
        </h1>
        <p className="mt-2 text-xs text-slate-400">
          Already have an account?{' '}
          <Link to="/login" className="font-semibold text-[#A5B4FC] hover:text-white transition">
            Sign in
          </Link>
        </p>
      </div>

      <div className="mt-6 sm:mt-8 sm:mx-auto sm:w-full sm:max-w-md min-w-0 relative">
        <div className="bg-white border border-slate-200/80 py-7 sm:py-8 px-5 sm:px-9 shadow-oc-elevated rounded-2xl space-y-5 min-w-0 text-[#080D1B]">
          {/* Selected Plan Banner */}
          <div className="bg-[#F8FAFC] border border-slate-200 rounded-xl p-3 flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <Sparkles className="w-4 h-4 text-[#6657F5] shrink-0" />
              <span className="truncate text-[#64748B]">
                Plan:{' '}
                <strong className="text-[#080D1B]">
                  {SUBSCRIPTION_PLANS[selectedPlan]?.name} (${SUBSCRIPTION_PLANS[selectedPlan]?.priceUsd}/mo)
                </strong>
              </span>
            </div>
            <span className="text-[11px] font-semibold text-[#6657F5] bg-[#6657F5]/10 px-2.5 py-0.5 rounded-full border border-[#6657F5]/20 shrink-0">
              Free Plan Included
            </span>
          </div>

          {error && (
            <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 space-y-2.5 text-xs text-rose-700">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
              {isExistingAccount && (
                <div className="pt-2 border-t border-rose-200 flex flex-wrap items-center gap-3 text-xs">
                  <Link
                    to={`/login?email=${encodeURIComponent(email.trim())}`}
                    className="font-semibold text-[#6657F5] hover:underline"
                  >
                    Sign in instead &rarr;
                  </Link>
                  <Link
                    to={`/forgot-password?email=${encodeURIComponent(email.trim())}`}
                    className="font-medium text-[#64748B] hover:text-[#080D1B] underline"
                  >
                    Forgot password?
                  </Link>
                </div>
              )}
            </div>
          )}

          {/* Google OAuth Button */}
          <button
            type="button"
            onClick={handleGoogleSignup}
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
              Or with work email
            </span>
          </div>

          <form className="space-y-4" onSubmit={handleSubmit}>
            <div>
              <label className="block text-xs font-semibold text-[#080D1B] mb-1.5">Your Full Name</label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Sarah Jenkins"
                className="w-full bg-[#F8FAFC] border border-slate-200 rounded-xl px-4 py-2.5 text-sm text-[#080D1B] placeholder-slate-400 focus:outline-none focus:border-[#6657F5] focus:bg-white transition"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#080D1B] mb-1.5">Business Name</label>
              <input
                type="text"
                required
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                placeholder="Apex Dental Clinic"
                className="w-full bg-[#F8FAFC] border border-slate-200 rounded-xl px-4 py-2.5 text-sm text-[#080D1B] placeholder-slate-400 focus:outline-none focus:border-[#6657F5] focus:bg-white transition"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#080D1B] mb-1.5">Work Email Address</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="sarah@apexdental.com"
                className="w-full bg-[#F8FAFC] border border-slate-200 rounded-xl px-4 py-2.5 text-sm text-[#080D1B] placeholder-slate-400 focus:outline-none focus:border-[#6657F5] focus:bg-white transition"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#080D1B] mb-1.5">Password</label>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 6 characters"
                className="w-full bg-[#F8FAFC] border border-slate-200 rounded-xl px-4 py-2.5 text-sm text-[#080D1B] placeholder-slate-400 focus:outline-none focus:border-[#6657F5] focus:bg-white transition"
              />
            </div>

            <div className="pt-1">
              <button
                type="submit"
                disabled={loading || googleLoading}
                className="oc-btn-primary w-full py-3 px-4 text-sm"
              >
                {loading ? (
                  <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                ) : (
                  <>
                    <span>Create Account &amp; Setup AI</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </div>

            <div className="pt-2 space-y-1.5 text-[#64748B] text-[11px]">
              <div className="flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-[#6657F5]" />
                <span>Start Free ($0/month) &bull; No credit card required</span>
              </div>
              <div className="flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-[#6657F5]" />
                <span>
                  Upgrade anytime to {SUBSCRIPTION_PLANS[selectedPlan]?.name} (${SUBSCRIPTION_PLANS[selectedPlan]?.priceUsd || 19}/mo)
                </span>
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
