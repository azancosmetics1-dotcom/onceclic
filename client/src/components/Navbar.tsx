import React, { useState, useRef, useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  ArrowRight,
  Menu,
  X,
  ChevronDown,
  Globe,
  Mic,
  Layers,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { BrandLogo } from './BrandLogo';

export const Navbar: React.FC = () => {
  const { user } = useAuth();
  const location = useLocation();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [productsOpen, setProductsOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const isCurrent = (path: string) => location.pathname === path;

  useEffect(() => {
    setMobileMenuOpen(false);
    setProductsOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setProductsOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setProductsOpen(false);
        setMobileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const navLinkClass = (active: boolean) =>
    `px-3 py-2 rounded-lg text-sm font-medium whitespace-nowrap transition-colors ${
      active
        ? 'text-white bg-white/10'
        : 'text-slate-300 hover:text-white hover:bg-white/[0.06]'
    }`;

  return (
    <header className="sticky top-0 z-50 bg-[#080D1B]/95 backdrop-blur-md border-b border-white/10">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16 gap-4">
          {/* Brand Logo */}
          <Link to="/" className="shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6657F5] rounded-lg">
            <BrandLogo variant="dark" size="md" />
          </Link>

          {/* Desktop Navigation */}
          <nav className="hidden lg:flex items-center gap-1" aria-label="Main navigation">
            {/* Products Dropdown */}
            <div className="relative" ref={dropdownRef}>
              <button
                type="button"
                onClick={() => setProductsOpen((prev) => !prev)}
                aria-expanded={productsOpen}
                aria-haspopup="true"
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium whitespace-nowrap transition-colors ${
                  productsOpen ||
                  isCurrent('/ai-website-builder') ||
                  isCurrent('/ai-receptionist')
                    ? 'text-white bg-white/10'
                    : 'text-slate-300 hover:text-white hover:bg-white/[0.06]'
                }`}
              >
                <span>Products</span>
                <ChevronDown
                  className={`w-4 h-4 text-slate-400 transition-transform duration-150 ${
                    productsOpen ? 'rotate-180 text-[#A5B4FC]' : ''
                  }`}
                />
              </button>

              {productsOpen && (
                <div className="absolute left-0 mt-2 w-80 rounded-2xl bg-[#111A2D] border border-white/15 shadow-oc-elevated p-2 z-50">
                  <Link
                    to="/ai-website-builder"
                    className="flex items-start gap-3 p-3 rounded-xl hover:bg-white/[0.06] transition group"
                  >
                    <div className="w-9 h-9 rounded-lg bg-[#6657F5]/15 border border-[#6657F5]/30 text-[#A5B4FC] flex items-center justify-center shrink-0 mt-0.5">
                      <Globe className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-white group-hover:text-[#A5B4FC] transition">
                          AI Website Builder
                        </span>
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wide bg-white/10 text-[#A5B4FC] border border-white/10">
                          Planned
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                        Create and manage your business website within ONCEClic.
                      </p>
                    </div>
                  </Link>

                  <Link
                    to="/ai-receptionist"
                    className="flex items-start gap-3 p-3 rounded-xl hover:bg-white/[0.06] transition group"
                  >
                    <div className="w-9 h-9 rounded-lg bg-[#22D3EE]/10 border border-[#22D3EE]/25 text-[#22D3EE] flex items-center justify-center shrink-0 mt-0.5">
                      <Mic className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-white group-hover:text-[#22D3EE] transition">
                          AI Receptionist
                        </span>
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wide bg-[#22D3EE]/15 text-[#22D3EE] border border-[#22D3EE]/30">
                          Available
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                        Website-embedded voice &amp; chat assistant with booking.
                      </p>
                    </div>
                  </Link>

                  <div className="my-1 border-t border-white/10" />

                  <Link
                    to="/#combined-workflow"
                    onClick={() => setProductsOpen(false)}
                    className="flex items-start gap-3 p-3 rounded-xl hover:bg-white/[0.06] transition group"
                  >
                    <div className="w-9 h-9 rounded-lg bg-white/5 border border-white/10 text-slate-300 flex items-center justify-center shrink-0 mt-0.5">
                      <Layers className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <span className="text-sm font-semibold text-white group-hover:text-[#A5B4FC] transition block">
                        Combined Solution
                      </span>
                      <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                        How your website and AI receptionist connect in one platform.
                      </p>
                    </div>
                  </Link>
                </div>
              )}
            </div>

            <Link to="/ai-website-builder" className={navLinkClass(isCurrent('/ai-website-builder'))}>
              AI Website Builder
            </Link>
            <Link to="/ai-receptionist" className={navLinkClass(isCurrent('/ai-receptionist'))}>
              AI Receptionist
            </Link>
            <Link to="/pricing" className={navLinkClass(isCurrent('/pricing'))}>
              Pricing
            </Link>
            <Link to="/about" className={navLinkClass(isCurrent('/about'))}>
              About
            </Link>
          </nav>

          {/* Desktop Auth CTAs */}
          <div className="hidden lg:flex items-center gap-3 shrink-0">
            {user ? (
              <Link
                to="/app"
                className="oc-btn-primary px-4 py-2 text-sm"
              >
                <span>Dashboard</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            ) : (
              <>
                <Link
                  to="/login"
                  className="px-3.5 py-2 text-sm font-medium text-slate-300 hover:text-white transition whitespace-nowrap"
                >
                  Login
                </Link>
                <Link
                  to="/signup"
                  className="oc-btn-primary px-4 py-2 text-sm whitespace-nowrap"
                >
                  <span>Get Started</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
              </>
            )}
          </div>

          {/* Mobile / Tablet Toggle */}
          <div className="lg:hidden flex items-center gap-2">
            {!user && (
              <Link
                to="/signup"
                className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#6657F5] hover:bg-[#5546E8] text-white text-xs font-semibold transition"
              >
                <span>Get Started</span>
              </Link>
            )}
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              className="p-2 rounded-lg bg-[#111A2D] border border-white/10 text-slate-200 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6657F5]"
              aria-label="Toggle navigation menu"
              aria-expanded={mobileMenuOpen}
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>
      </div>

      {/* Mobile / Tablet Drawer */}
      {mobileMenuOpen && (
        <div className="lg:hidden bg-[#080D1B] border-b border-white/10 px-4 pt-3 pb-6 space-y-4">
          <div className="space-y-1">
            <div className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Products
            </div>
            <Link
              to="/ai-website-builder"
              className={`flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium ${
                isCurrent('/ai-website-builder')
                  ? 'bg-[#6657F5]/15 text-white'
                  : 'text-slate-200 hover:bg-white/[0.06]'
              }`}
            >
              <span>AI Website Builder</span>
              <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-white/10 text-[#A5B4FC]">
                Planned
              </span>
            </Link>
            <Link
              to="/ai-receptionist"
              className={`flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium ${
                isCurrent('/ai-receptionist')
                  ? 'bg-[#6657F5]/15 text-white'
                  : 'text-slate-200 hover:bg-white/[0.06]'
              }`}
            >
              <span>AI Receptionist</span>
              <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-[#22D3EE]/15 text-[#22D3EE]">
                Available
              </span>
            </Link>
          </div>

          <div className="border-t border-white/10 pt-3 space-y-1">
            <Link
              to="/pricing"
              className={`block px-3 py-2.5 rounded-xl text-sm font-medium ${
                isCurrent('/pricing')
                  ? 'bg-[#6657F5]/15 text-white'
                  : 'text-slate-200 hover:bg-white/[0.06]'
              }`}
            >
              Pricing
            </Link>
            <Link
              to="/about"
              className={`block px-3 py-2.5 rounded-xl text-sm font-medium ${
                isCurrent('/about')
                  ? 'bg-[#6657F5]/15 text-white'
                  : 'text-slate-200 hover:bg-white/[0.06]'
              }`}
            >
              About
            </Link>
            <Link
              to="/faq"
              className={`block px-3 py-2.5 rounded-xl text-sm font-medium ${
                isCurrent('/faq')
                  ? 'bg-[#6657F5]/15 text-white'
                  : 'text-slate-200 hover:bg-white/[0.06]'
              }`}
            >
              FAQ
            </Link>
            <Link
              to="/security"
              className={`block px-3 py-2.5 rounded-xl text-sm font-medium ${
                isCurrent('/security')
                  ? 'bg-[#6657F5]/15 text-white'
                  : 'text-slate-200 hover:bg-white/[0.06]'
              }`}
            >
              Security
            </Link>
            <Link
              to="/contact"
              className={`block px-3 py-2.5 rounded-xl text-sm font-medium ${
                isCurrent('/contact')
                  ? 'bg-[#6657F5]/15 text-white'
                  : 'text-slate-200 hover:bg-white/[0.06]'
              }`}
            >
              Contact
            </Link>
          </div>

          <div className="pt-3 border-t border-white/10 flex flex-col gap-2">
            {user ? (
              <Link to="/app" className="oc-btn-primary w-full py-2.5 px-4 text-sm">
                <span>Go to Dashboard</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            ) : (
              <>
                <Link to="/signup" className="oc-btn-primary w-full py-2.5 px-4 text-sm">
                  <span>Get Started</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
                <Link
                  to="/login"
                  className="oc-btn-secondary-dark w-full py-2.5 px-4 text-sm"
                >
                  Login
                </Link>
              </>
            )}
          </div>
        </div>
      )}
    </header>
  );
};
