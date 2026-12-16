import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api/client';
import { ArrowLeft, Send, AlertCircle, CheckCircle2 } from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';

export const ForgotPassword: React.FC = () => {
  const [searchParams] = useSearchParams();
  const [email, setEmail] = useState(() => searchParams.get('email') || '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMessage(null);

    const trimmed = email.trim();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!trimmed || !emailRegex.test(trimmed)) {
      setError('Please enter a valid email address.');
      return;
    }

    setLoading(true);

    try {
      const res = await api.forgotPassword(trimmed);
      setSuccessMessage(
        res.message ||
          "If an account exists for that email, we've sent a password reset link. Please check your inbox."
      );
    } catch (err: any) {
      if (err.status === 429) {
        setError(err.message || 'Too many requests. Please wait a few minutes before trying again.');
      } else {
        setError(err.message || 'Failed to request password reset. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#080D1B] oc-grid-dark flex flex-col justify-center py-8 sm:py-12 px-4 sm:px-6 lg:px-8 min-w-0 relative overflow-hidden">
      <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[500px] h-[220px] bg-[#6657F5]/15 blur-[120px] pointer-events-none" />

      <div className="sm:mx-auto sm:w-full sm:max-w-md text-center min-w-0 relative">
        <Link to="/" className="inline-block mb-6">
          <BrandLogo variant="dark" size="lg" />
        </Link>
        <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white">
          Forgot your password?
        </h1>
        <p className="mt-2 text-xs sm:text-sm text-slate-400 max-w-sm mx-auto leading-relaxed">
          Enter the email address associated with your ONCEClic account and we&apos;ll send a secure reset link.
        </p>
      </div>

      <div className="mt-6 sm:mt-8 sm:mx-auto sm:w-full sm:max-w-md min-w-0 relative">
        <div className="bg-white border border-slate-200/80 py-7 sm:py-8 px-5 sm:px-9 shadow-oc-elevated rounded-2xl space-y-6 min-w-0 text-[#080D1B]">
          {error && (
            <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 flex items-start gap-2.5 text-xs text-rose-700">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {successMessage ? (
            <div className="space-y-5">
              <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-4 flex items-start gap-2.5 text-xs text-[#080D1B] leading-relaxed">
                <CheckCircle2 className="w-4 h-4 text-[#6657F5] shrink-0 mt-0.5" />
                <span>{successMessage}</span>
              </div>
              <p className="text-xs text-[#64748B] text-center">
                Didn&apos;t receive the email? Check your spam folder or wait a few minutes before trying again.
              </p>
              <Link to="/login" className="oc-btn-secondary-light w-full py-3 px-4 text-sm">
                <ArrowLeft className="w-4 h-4" />
                <span>Back to Login</span>
              </Link>
            </div>
          ) : (
            <form className="space-y-4" onSubmit={handleSubmit}>
              <div>
                <label className="block text-xs font-semibold text-[#080D1B] mb-1.5">Email address</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@company.com"
                  autoComplete="email"
                  className="w-full bg-[#F8FAFC] border border-slate-200 rounded-xl px-4 py-2.5 text-sm text-[#080D1B] placeholder-slate-400 focus:outline-none focus:border-[#6657F5] focus:bg-white transition"
                />
              </div>

              <button type="submit" disabled={loading} className="oc-btn-primary w-full py-3 px-4 text-sm">
                {loading ? (
                  <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                ) : (
                  <>
                    <span>Send Reset Link</span>
                    <Send className="w-4 h-4" />
                  </>
                )}
              </button>

              <div className="pt-2 text-center">
                <Link
                  to="/login"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#64748B] hover:text-[#6657F5] transition"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back to Login</span>
                </Link>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
