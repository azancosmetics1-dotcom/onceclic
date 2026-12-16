import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api/client';
import { ArrowRight, AlertCircle, CheckCircle2, RotateCcw } from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';

export const ResetPassword: React.FC = () => {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') || '';

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!token.trim()) {
      setError('Missing or invalid reset token. Please request a new password reset link.');
      return;
    }

    if (password.length < 6) {
      setError('Password must be at least 6 characters long.');
      return;
    }

    if (password !== confirmPassword) {
      setError('Passwords do not match. Please ensure both fields are identical.');
      return;
    }

    setLoading(true);

    try {
      await api.resetPassword(token.trim(), password);
      setSuccess(true);
    } catch (err: any) {
      setError(
        err.message || 'This password reset link is invalid or has expired. Please request a new link.'
      );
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
          Create a new password
        </h1>
        <p className="mt-2 text-xs sm:text-sm text-slate-400 max-w-sm mx-auto">
          Please enter your new password below to regain secure access to your account.
        </p>
      </div>

      <div className="mt-6 sm:mt-8 sm:mx-auto sm:w-full sm:max-w-md min-w-0 relative">
        <div className="bg-white border border-slate-200/80 py-7 sm:py-8 px-5 sm:px-9 shadow-oc-elevated rounded-2xl space-y-6 min-w-0 text-[#080D1B]">
          {!token.trim() && !success && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 space-y-3 text-xs text-amber-800">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>No reset token was found in the link. Please request a fresh password reset link.</span>
              </div>
              <Link
                to="/forgot-password"
                className="inline-flex items-center gap-1.5 font-semibold text-[#6657F5] hover:underline"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Request password reset</span>
              </Link>
            </div>
          )}

          {error && (
            <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 space-y-2 text-xs text-rose-700">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
              <div className="pt-2 border-t border-rose-200">
                <Link
                  to="/forgot-password"
                  className="font-semibold text-[#6657F5] hover:underline inline-flex items-center gap-1"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Request a new reset link</span>
                </Link>
              </div>
            </div>
          )}

          {success ? (
            <div className="space-y-6">
              <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-4 flex items-start gap-2.5 text-xs text-[#080D1B] leading-relaxed">
                <CheckCircle2 className="w-4 h-4 text-[#6657F5] shrink-0 mt-0.5" />
                <span>
                  Your password has been reset successfully. Sign in with your new password to access your account.
                </span>
              </div>

              <Link to="/login" className="oc-btn-primary w-full py-3 px-4 text-sm">
                <span>Sign In to ONCEClic</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          ) : (
            <form className="space-y-4" onSubmit={handleSubmit}>
              <div>
                <label className="block text-xs font-semibold text-[#080D1B] mb-1.5">New password</label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 6 characters"
                  minLength={6}
                  autoComplete="new-password"
                  className="w-full bg-[#F8FAFC] border border-slate-200 rounded-xl px-4 py-2.5 text-sm text-[#080D1B] placeholder-slate-400 focus:outline-none focus:border-[#6657F5] focus:bg-white transition"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#080D1B] mb-1.5">
                  Confirm new password
                </label>
                <input
                  type="password"
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Repeat new password"
                  minLength={6}
                  autoComplete="new-password"
                  className="w-full bg-[#F8FAFC] border border-slate-200 rounded-xl px-4 py-2.5 text-sm text-[#080D1B] placeholder-slate-400 focus:outline-none focus:border-[#6657F5] focus:bg-white transition"
                />
              </div>

              <button
                type="submit"
                disabled={loading || !token.trim()}
                className="oc-btn-primary w-full py-3 px-4 text-sm"
              >
                {loading ? (
                  <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                ) : (
                  <>
                    <span>Reset Password</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>

              <div className="pt-2 text-center">
                <Link to="/login" className="text-xs font-semibold text-[#64748B] hover:text-[#6657F5] transition">
                  Back to Login
                </Link>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
