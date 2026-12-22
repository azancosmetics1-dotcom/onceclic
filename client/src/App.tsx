import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';

// Keep landing page eager for immediate first paint
import { Home } from './pages/Home';

// Route-based lazy loading for public marketing, legal, auth, dashboard & hosted widgets
const AIWebsiteBuilder = lazy(() => import('./pages/AIWebsiteBuilder').then((m) => ({ default: m.AIWebsiteBuilder })));
const AIReceptionistPublic = lazy(() => import('./pages/AIReceptionistPublic').then((m) => ({ default: m.AIReceptionistPublic })));
const Pricing = lazy(() => import('./pages/Pricing').then((m) => ({ default: m.Pricing })));
const Terms = lazy(() => import('./pages/Terms').then((m) => ({ default: m.Terms })));
const Privacy = lazy(() => import('./pages/Privacy').then((m) => ({ default: m.Privacy })));
const RefundPolicy = lazy(() => import('./pages/RefundPolicy').then((m) => ({ default: m.RefundPolicy })));
const CookiePolicy = lazy(() => import('./pages/CookiePolicy').then((m) => ({ default: m.CookiePolicy })));
const AcceptableUse = lazy(() => import('./pages/AcceptableUse').then((m) => ({ default: m.AcceptableUse })));
const Security = lazy(() => import('./pages/Security').then((m) => ({ default: m.Security })));
const About = lazy(() => import('./pages/About').then((m) => ({ default: m.About })));
const FAQ = lazy(() => import('./pages/FAQ').then((m) => ({ default: m.FAQ })));
const Disclaimer = lazy(() => import('./pages/Disclaimer').then((m) => ({ default: m.Disclaimer })));
const Contact = lazy(() => import('./pages/Contact').then((m) => ({ default: m.Contact })));

const Login = lazy(() => import('./pages/Login').then((m) => ({ default: m.Login })));
const Signup = lazy(() => import('./pages/Signup').then((m) => ({ default: m.Signup })));
const VerifyEmail = lazy(() => import('./pages/VerifyEmail').then((m) => ({ default: m.VerifyEmail })));
const ForgotPassword = lazy(() => import('./pages/ForgotPassword').then((m) => ({ default: m.ForgotPassword })));
const ResetPassword = lazy(() => import('./pages/ResetPassword').then((m) => ({ default: m.ResetPassword })));
const AuthCallback = lazy(() => import('./pages/AuthCallback').then((m) => ({ default: m.AuthCallback })));
const Onboarding = lazy(() => import('./pages/Onboarding').then((m) => ({ default: m.Onboarding })));
const Welcome = lazy(() => import('./pages/Welcome').then((m) => ({ default: m.Welcome })));

const AppLayout = lazy(() => import('./components/AppLayout').then((m) => ({ default: m.AppLayout })));
const Dashboard = lazy(() => import('./pages/Dashboard').then((m) => ({ default: m.Dashboard })));
const WebsitesPage = lazy(() => import('./pages/Websites').then((m) => ({ default: m.WebsitesPage })));
const WebsiteEditorPage = lazy(() => import('./pages/WebsiteEditor').then((m) => ({ default: m.WebsiteEditorPage })));
const AnalyticsPage = lazy(() => import('./pages/Analytics').then((m) => ({ default: m.AnalyticsPage })));
const IntegrationsPage = lazy(() => import('./pages/Integrations').then((m) => ({ default: m.IntegrationsPage })));
const AIEmployeePage = lazy(() => import('./pages/AIEmployee').then((m) => ({ default: m.AIEmployeePage })));
const AIReceptionistPage = lazy(() => import('./pages/AIReceptionist').then((m) => ({ default: m.AIReceptionistPage })));
const KnowledgeBase = lazy(() => import('./pages/KnowledgeBase').then((m) => ({ default: m.KnowledgeBase })));
const AppointmentsPage = lazy(() => import('./pages/Appointments').then((m) => ({ default: m.AppointmentsPage })));
const ConversationsPage = lazy(() => import('./pages/Conversations').then((m) => ({ default: m.ConversationsPage })));
const EmailPage = lazy(() => import('./pages/Email').then((m) => ({ default: m.EmailPage })));
const BillingPage = lazy(() => import('./pages/Billing').then((m) => ({ default: m.BillingPage })));
const SettingsPage = lazy(() => import('./pages/Settings').then((m) => ({ default: m.SettingsPage })));
const SalonManagement = lazy(() => import('./pages/SalonManagement').then((m) => ({ default: m.SalonManagement })));
const AdminTrialsPage = lazy(() => import('./pages/AdminTrials').then((m) => ({ default: m.AdminTrialsPage })));

const HostedChat = lazy(() => import('./pages/HostedChat').then((m) => ({ default: m.HostedChat })));
const PublicBooking = lazy(() => import('./pages/PublicBooking').then((m) => ({ default: m.PublicBooking })));
const PublicWebsite = lazy(() => import('./pages/PublicWebsite').then((m) => ({ default: m.PublicWebsite })));

const RouteFallback: React.FC = () => (
  <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center">
    <div className="w-8 h-8 border-2 border-[#6657F5] border-t-transparent rounded-full animate-spin" />
  </div>
);

const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, loading } = useAuth();

  if (loading) {
    return <RouteFallback />;
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return <>{children}</>;
};

const PLATFORM_APP_HOSTS = new Set([
  'onceclic.com',
  'www.onceclic.com',
  'api.onceclic.com',
  'onceclic.netlify.app',
  'localhost',
  '127.0.0.1',
  '0.0.0.0',
]);

export function isCustomOrSubdomainHost(hostname: string): boolean {
  const host = (hostname || '').toLowerCase().trim().replace(/:\d+$/, '');
  if (!host) return false;
  if (PLATFORM_APP_HOSTS.has(host)) return false;
  if (host.endsWith('.netlify.app')) return false;
  return true;
}

export const App: React.FC = () => {
  const currentHost = typeof window !== 'undefined' ? window.location.hostname : '';
  const isHostedSiteDomain = isCustomOrSubdomainHost(currentHost);

  return (
    <AuthProvider>
      <BrowserRouter>
        <Suspense fallback={<RouteFallback />}>
          {isHostedSiteDomain ? (
            <Routes>
              <Route path="*" element={<PublicWebsite hostMode hostname={currentHost} />} />
            </Routes>
          ) : (
          <Routes>
          {/* Public Marketing & Legal */}
          <Route path="/" element={<Home />} />
          <Route path="/ai-website-builder" element={<AIWebsiteBuilder />} />
          <Route path="/ai-receptionist" element={<AIReceptionistPublic />} />
          <Route path="/pricing" element={<Pricing />} />
          <Route path="/terms" element={<Terms />} />
          <Route path="/privacy-policy" element={<Privacy />} />
          <Route path="/privacy" element={<Navigate to="/privacy-policy" replace />} />
          <Route path="/refund-policy" element={<RefundPolicy />} />
          <Route path="/refund" element={<Navigate to="/refund-policy" replace />} />
          <Route path="/cookie-policy" element={<CookiePolicy />} />
          <Route path="/cookies" element={<Navigate to="/cookie-policy" replace />} />
          <Route path="/acceptable-use" element={<AcceptableUse />} />
          <Route path="/security" element={<Security />} />
          <Route path="/about" element={<About />} />
          <Route path="/faq" element={<FAQ />} />
          <Route path="/disclaimer" element={<Disclaimer />} />
          <Route path="/contact" element={<Contact />} />

          {/* Auth & Verification */}
          <Route path="/login" element={<Login />} />
          <Route path="/signup" element={<Signup />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route path="/verify-email" element={<VerifyEmail />} />
          <Route path="/auth/callback" element={<AuthCallback />} />

          {/* Onboarding & Welcome */}
          <Route
            path="/onboarding"
            element={
              <ProtectedRoute>
                <Onboarding />
              </ProtectedRoute>
            }
          />
          <Route
            path="/welcome"
            element={
              <ProtectedRoute>
                <Welcome />
              </ProtectedRoute>
            }
          />

          {/* SaaS Dashboard App */}
          <Route
            path="/app"
            element={
              <ProtectedRoute>
                <AppLayout />
              </ProtectedRoute>
            }
          >
            <Route index element={<Dashboard />} />
            <Route path="websites" element={<WebsitesPage />} />
            <Route path="websites/:websiteId/edit" element={<WebsiteEditorPage />} />
            <Route path="analytics" element={<AnalyticsPage />} />
            <Route path="integrations" element={<IntegrationsPage />} />
            <Route path="ai-employee" element={<AIEmployeePage />} />
            <Route path="ai-receptionist" element={<AIReceptionistPage />} />
            <Route path="knowledge" element={<KnowledgeBase />} />
            <Route path="appointments" element={<AppointmentsPage />} />
            <Route path="conversations" element={<ConversationsPage />} />
            <Route path="email" element={<EmailPage />} />
            <Route path="billing" element={<BillingPage />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="salon" element={<SalonManagement />} />
            <Route path="admin/trials" element={<AdminTrialsPage />} />
          </Route>

          {/* Public Hosted Chat for Visitors */}
          <Route path="/chat/:orgSlug" element={<HostedChat />} />

          {/* Public Dedicated Booking & Reservation Page */}
          <Route path="/book/:orgSlug" element={<PublicBooking />} />

          {/* Public Published Website Renderer */}
          <Route path="/site/:slug" element={<PublicWebsite />} />
          <Route path="/site/:slug/*" element={<PublicWebsite />} />

          {/* Fallback */}
          <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          )}
        </Suspense>
      </BrowserRouter>
    </AuthProvider>
  );
};
