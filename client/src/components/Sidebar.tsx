import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  BarChart3,
  Bot,
  BookOpen,
  Calendar,
  MessageSquare,
  Mail,
  Phone,
  Sparkles,
  Layers,
  CreditCard,
  Settings,
  LogOut,
  Building2,
  ExternalLink,
  ShieldCheck,
  X,
  Globe,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { BrandLogo } from './BrandLogo';

interface SidebarProps {
  isOpen?: boolean;
  onClose?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({ isOpen = false, onClose }) => {
  const { user, organization, role, logout } = useAuth();
  const location = useLocation();

  const navGroups = [
    {
      heading: 'Overview',
      items: [
        { label: 'Dashboard', path: '/app', icon: LayoutDashboard },
        { label: 'Website Builder', path: '/app/websites', icon: Globe, badge: 'NEW' },
        { label: 'Analytics', path: '/app/analytics', icon: BarChart3 },
      ],
    },
    {
      heading: 'AI & Channels',
      items: [
        { label: 'AI Voice Receptionist', path: '/app/ai-receptionist', icon: Sparkles, badge: 'LIVE' },
        { label: 'AI Employee', path: '/app/ai-employee', icon: Bot },
        { label: 'Knowledge Base', path: '/app/knowledge', icon: BookOpen },
        { label: 'Integrations', path: '/app/integrations', icon: Layers },
        { label: 'Phone Numbers', path: '/app/ai-receptionist?tab=phone', icon: Phone, badge: 'SOON' },
        { label: 'Email Answering', path: '/app/email', icon: Mail, badge: 'SOON' },
      ],
    },
    {
      heading: 'Operations',
      items: [
        { label: 'Appointments', path: '/app/appointments', icon: Calendar },
        { label: 'Conversations', path: '/app/conversations', icon: MessageSquare },
      ],
    },
    {
      heading: 'Workspace',
      items: [
        { label: 'Billing & Plan', path: '/app/billing', icon: CreditCard },
        { label: 'Settings', path: '/app/settings', icon: Settings },
        ...(user?.isPlatformAdmin
          ? [{ label: 'Admin: Trial Users', path: '/app/admin/trials', icon: ShieldCheck, badge: 'ADMIN' }]
          : []),
      ],
    },
  ];

  const isActive = (path: string) => {
    if (path === '/app') return location.pathname === '/app';
    if (path.includes('?tab=phone')) {
      return location.pathname === '/app/ai-receptionist' && location.search.includes('tab=phone');
    }
    if (path === '/app/ai-receptionist') {
      return location.pathname === '/app/ai-receptionist' && !location.search.includes('tab=phone');
    }
    return location.pathname.startsWith(path);
  };

  const handleNavClick = () => {
    if (onClose) onClose();
  };

  return (
    <>
      {/* Mobile Drawer Backdrop */}
      {isOpen && (
        <div
          className="fixed inset-0 bg-[#080D1B]/70 backdrop-blur-sm z-40 lg:hidden transition-opacity"
          onClick={onClose}
          aria-hidden="true"
        />
      )}

      <aside
        className={`w-64 bg-[#080D1B] border-r border-white/10 flex flex-col h-screen fixed top-0 left-0 z-50 transition-transform duration-300 ease-in-out lg:translate-x-0 ${
          isOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full'
        }`}
      >
        {/* Brand Header */}
        <div className="h-16 px-5 flex items-center justify-between border-b border-white/10 shrink-0">
          <Link to="/app" onClick={handleNavClick} className="focus:outline-none">
            <BrandLogo variant="dark" size="sm" />
          </Link>
          <button
            type="button"
            onClick={onClose}
            className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition"
            aria-label="Close navigation menu"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Organization Badge */}
        <div className="p-3 border-b border-white/10">
          <div className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-[#111A2D] border border-white/10">
            <div className="w-8 h-8 rounded-lg bg-[#6657F5]/20 text-[#A5B4FC] flex items-center justify-center shrink-0">
              <Building2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-white truncate">
                {organization?.name || 'My Organization'}
              </p>
              <p className="text-[10px] text-slate-400 capitalize">{role?.toLowerCase() || 'Member'}</p>
            </div>
          </div>
        </div>

        {/* Navigation Groups */}
        <nav className="flex-1 px-3 py-4 space-y-5 overflow-y-auto" aria-label="Dashboard navigation">
          {navGroups.map((group) => (
            <div key={group.heading} className="space-y-1">
              <p className="px-3 text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                {group.heading}
              </p>
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = isActive(item.path);

                return (
                  <Link
                    key={item.path}
                    to={item.path}
                    onClick={handleNavClick}
                    className={`flex items-center justify-between px-3 py-2 rounded-xl text-[13px] font-medium transition-all ${
                      active
                        ? 'bg-[#6657F5] text-white shadow-oc-indigo font-semibold'
                        : 'text-slate-300 hover:text-white hover:bg-white/[0.06]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          active ? 'text-white' : 'text-slate-400'
                        }`}
                      />
                      <span className="truncate">{item.label}</span>
                    </div>
                    {item.badge && (
                      <span
                        className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wide shrink-0 ${
                          active
                            ? 'bg-white/20 text-white'
                            : item.badge === 'LIVE'
                            ? 'bg-[#22D3EE]/15 text-[#22D3EE] border border-[#22D3EE]/25'
                            : item.badge === 'ADMIN'
                            ? 'bg-[#A5B4FC]/15 text-[#A5B4FC] border border-[#A5B4FC]/25'
                            : 'bg-white/[0.06] text-slate-400 border border-white/10'
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        {/* Preview Public Chat Link */}
        {organization?.slug && (
          <div className="px-3 pb-3">
            <a
              href={`/chat/${organization.slug}`}
              target="_blank"
              rel="noreferrer"
              className="flex items-center justify-between px-3 py-2.5 text-xs font-semibold text-[#22D3EE] bg-[#111A2D] border border-white/10 rounded-xl hover:border-[#22D3EE]/40 transition"
            >
              <span>Preview Live Chat</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        )}

        {/* User Footer */}
        <div className="p-3 border-t border-white/10 bg-[#080D1B]">
          <div className="flex items-center justify-between px-2 py-1.5">
            <div className="min-w-0 pr-2">
              <p className="text-xs font-semibold text-white truncate">{user?.fullName || 'User'}</p>
              <p className="text-[11px] text-slate-400 truncate">{user?.email}</p>
            </div>
            <button
              onClick={logout}
              title="Sign Out"
              aria-label="Sign Out"
              className="p-2 text-slate-400 hover:text-rose-400 hover:bg-white/[0.06] rounded-lg transition shrink-0"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>
    </>
  );
};
