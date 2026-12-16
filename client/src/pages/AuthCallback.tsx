import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { api } from '../api/client';
import { AlertCircle } from 'lucide-react';
import { BrandMark } from '../components/BrandLogo';

export const AuthCallback: React.FC = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { refreshProfile } = useAuth();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const handleCallback = async () => {
      const errorParam = searchParams.get('error');
      if (errorParam) {
        setError(decodeURIComponent(errorParam));
        return;
      }

      const token = searchParams.get('token');
      const orgId = searchParams.get('orgId');
      const returnUrl = searchParams.get('returnUrl') || '/app';

      if (!token) {
        setError('No authentication token received from OAuth provider.');
        return;
      }

      try {
        api.setToken(token);
        if (orgId) {
          api.setOrgId(orgId);
        }
        await refreshProfile();
        navigate(returnUrl, { replace: true });
      } catch (err: any) {
        console.error('[AuthCallback] Failed to complete login:', err);
        setError(err.message || 'Failed to initialize session. Please try logging in again.');
      }
    };

    handleCallback();
  }, [searchParams, navigate, refreshProfile]);

  if (error) {
    return (
      <div className="min-h-screen bg-[#080D1B] flex flex-col justify-center items-center px-4 sm:px-6 lg:px-8">
        <div className="max-w-md w-full bg-white border border-rose-200 rounded-2xl p-8 text-center space-y-4 shadow-oc-elevated">
          <div className="w-12 h-12 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
            <AlertCircle className="w-6 h-6" />
          </div>
          <h2 className="text-xl font-bold text-[#080D1B]">Authentication Failed</h2>
          <p className="text-sm text-rose-600">{error}</p>
          <div className="pt-4">
            <button
              onClick={() => navigate('/login', { replace: true })}
              className="oc-btn-primary w-full py-2.5 px-4 text-sm"
            >
              Return to Sign In
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#080D1B] flex flex-col justify-center items-center px-4">
      <div className="text-center space-y-4">
        <div className="flex justify-center">
          <BrandMark size="lg" variant="dark" />
        </div>
        <div className="w-8 h-8 border-2 border-[#6657F5] border-t-transparent rounded-full animate-spin mx-auto" />
        <h2 className="text-lg font-semibold text-white">Completing Google Sign In...</h2>
        <p className="text-xs text-slate-400">Preparing your ONCEClic workspace</p>
      </div>
    </div>
  );
};
