import React from 'react';
import { Link } from 'react-router-dom';
import { Mail, ShieldCheck } from 'lucide-react';
import { BrandLogo } from './BrandLogo';

export const Footer: React.FC = () => {
  return (
    <footer className="bg-[#080D1B] text-slate-400 border-t border-white/10 mt-auto">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-10 lg:gap-8 mb-12">
          {/* Brand & Positioning */}
          <div className="lg:col-span-2 space-y-4">
            <Link to="/" className="inline-block">
              <BrandLogo variant="dark" size="md" subtitle="Intelligent Business Platform" />
            </Link>
            <p className="text-slate-400 text-sm max-w-sm leading-relaxed">
              ONCEClic is an intelligent business platform helping businesses build their online presence and engage website visitors 24/7 through AI.
            </p>
            <div className="pt-2 flex flex-col space-y-2.5 text-xs">
              <a
                href="mailto:kamiabc007@gmail.com"
                className="inline-flex items-center gap-2 text-slate-300 hover:text-[#22D3EE] transition w-fit"
              >
                <Mail className="w-4 h-4 text-[#A5B4FC]" />
                <span>kamiabc007@gmail.com</span>
              </a>
              <div className="inline-flex items-center gap-2 text-slate-400">
                <ShieldCheck className="w-4 h-4 text-[#22D3EE]" />
                <span>Merchant of Record: Creem</span>
              </div>
            </div>
          </div>

          {/* Products Column */}
          <div className="space-y-3.5">
            <h4 className="text-xs font-bold uppercase tracking-wider text-white">Products</h4>
            <ul className="space-y-2.5 text-xs">
              <li>
                <Link to="/ai-website-builder" className="hover:text-white transition inline-flex items-center gap-1.5">
                  <span>AI Website Builder</span>
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/10 text-[#A5B4FC] font-medium">
                    Planned
                  </span>
                </Link>
              </li>
              <li>
                <Link to="/ai-receptionist" className="hover:text-white transition inline-flex items-center gap-1.5">
                  <span>AI Receptionist</span>
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#22D3EE]/15 text-[#22D3EE] font-medium">
                    Live
                  </span>
                </Link>
              </li>
              <li>
                <Link to="/pricing" className="hover:text-white transition inline-flex items-center gap-1.5">
                  <span>Pricing</span>
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#6657F5]/20 text-[#A5B4FC] font-semibold">
                    From $19/mo
                  </span>
                </Link>
              </li>
              <li>
                <Link to="/security" className="hover:text-white transition">
                  Security &amp; Trust
                </Link>
              </li>
            </ul>
          </div>

          {/* Company & Support Column */}
          <div className="space-y-3.5">
            <h4 className="text-xs font-bold uppercase tracking-wider text-white">Company</h4>
            <ul className="space-y-2.5 text-xs">
              <li>
                <Link to="/about" className="hover:text-white transition">
                  About ONCEClic
                </Link>
              </li>
              <li>
                <Link to="/faq" className="hover:text-white transition">
                  FAQ
                </Link>
              </li>
              <li>
                <Link to="/contact" className="hover:text-white transition">
                  Contact Support
                </Link>
              </li>
              <li>
                <Link to="/signup" className="text-[#A5B4FC] hover:text-white transition font-medium">
                  Start 14-Day Free Trial
                </Link>
              </li>
              <li>
                <Link to="/login" className="hover:text-white transition">
                  Customer Login
                </Link>
              </li>
            </ul>
          </div>

          {/* Legal & Policies Column */}
          <div className="space-y-3.5">
            <h4 className="text-xs font-bold uppercase tracking-wider text-white">Legal &amp; Policies</h4>
            <ul className="space-y-2.5 text-xs">
              <li>
                <Link to="/terms" className="hover:text-white transition">
                  Terms of Service
                </Link>
              </li>
              <li>
                <Link to="/privacy-policy" className="hover:text-white transition">
                  Privacy Policy
                </Link>
              </li>
              <li>
                <Link to="/refund-policy" className="hover:text-white transition">
                  Refund Policy
                </Link>
              </li>
              <li>
                <Link to="/cookie-policy" className="hover:text-white transition">
                  Cookie Policy
                </Link>
              </li>
              <li>
                <Link to="/acceptable-use" className="hover:text-white transition">
                  Acceptable Use
                </Link>
              </li>
              <li>
                <Link to="/disclaimer" className="hover:text-white transition">
                  Disclaimer
                </Link>
              </li>
            </ul>
          </div>
        </div>

        {/* Bottom Copyright Bar */}
        <div className="pt-8 border-t border-white/10 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-400">
          <p>&copy; {new Date().getFullYear()} ONCEClic (onceclic.com). All rights reserved.</p>
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
            <span>Payments &amp; Billing powered by Creem</span>
            <span className="text-slate-600">&bull;</span>
            <Link to="/privacy-policy" className="hover:text-white transition">
              Privacy
            </Link>
            <span className="text-slate-600">&bull;</span>
            <Link to="/terms" className="hover:text-white transition">
              Terms
            </Link>
            <span className="text-slate-600">&bull;</span>
            <Link to="/refund-policy" className="hover:text-white transition">
              Refunds
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
};
