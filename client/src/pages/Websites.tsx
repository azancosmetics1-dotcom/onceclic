import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { Badge } from '../components/Badge';
import { WebsiteRenderer } from '../components/WebsiteRenderer';
import {
  DEFAULT_WEBSITE_THEME,
  WebsiteBusinessInput,
  WebsiteRecord,
  WebsiteStylePreset,
  WebsiteUsageSummary,
} from '@onceclic/shared';
import {
  Globe,
  Plus,
  Sparkles,
  Monitor,
  Smartphone,
  Trash2,
  Eye,
  Save,
  ArrowLeft,
  ArrowRight,
  Loader2,
  AlertCircle,
  CheckCircle2,
  Palette,
  Building2,
  Sliders,
  ExternalLink,
} from 'lucide-react';

const STYLE_OPTIONS: Array<{
  id: WebsiteStylePreset;
  name: string;
  desc: string;
  swatch: string[];
}> = [
  {
    id: 'modern_minimal',
    name: 'Modern Minimal',
    desc: 'Crisp typography, Midnight Navy hero, Electric Indigo actions, and Cloud White sections.',
    swatch: ['#080D1B', '#6657F5', '#F8FAFC'],
  },
  {
    id: 'warm_editorial',
    name: 'Warm Editorial',
    desc: 'Classic serif headings, warm neutral surfaces, and refined hospitality tone.',
    swatch: ['#1C1917', '#B45309', '#FFFDF9'],
  },
  {
    id: 'bold_studio',
    name: 'Bold Studio',
    desc: 'High-contrast geometric framing with sharp corners and structured cards.',
    swatch: ['#0F172A', '#4F46E5', '#F1F5F9'],
  },
  {
    id: 'clinical_trust',
    name: 'Clinical Trust',
    desc: 'Calm, trustworthy layout tailored for clinics, dental practices, and wellness providers.',
    swatch: ['#0F172A', '#0284C7', '#F0F9FF'],
  },
];

const EMPTY_BUSINESS_INPUT: WebsiteBusinessInput = {
  businessName: '',
  businessCategory: '',
  shortDescription: '',
  locationAndServiceArea: '',
  services: [{ name: '', description: '', price: '' }],
  contact: { phone: '', email: '', address: '', website: '' },
  businessHoursSummary: '',
  targetCustomers: '',
  preferredStyle: 'modern_minimal',
  preferredColors: { primaryColor: '#6657F5' },
  additionalInstructions: '',
};

type BuilderStep = 1 | 2 | 3 | 4 | 5;

export const WebsitesPage: React.FC = () => {
  const [websites, setWebsites] = useState<WebsiteRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [quota, setQuota] = useState<{ usedInWindow: number; limitInWindow: number } | null>(null);
  const [usageSummary, setUsageSummary] = useState<WebsiteUsageSummary | null>(null);
  const [activeSite, setActiveSite] = useState<WebsiteRecord | null>(null);
  const [step, setStep] = useState<BuilderStep>(1);
  const [viewport, setViewport] = useState<'desktop' | 'mobile'>('desktop');

  const [siteName, setSiteName] = useState('');
  const [siteSlug, setSiteSlug] = useState('');
  const [businessInput, setBusinessInput] = useState<WebsiteBusinessInput>(EMPTY_BUSINESS_INPUT);

  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const loadList = async () => {
    setLoading(true);
    setError(null);
    try {
      const [list, prefillRes, usageRes] = await Promise.all([
        api.getWebsites(),
        api.getWebsitePrefill().catch(() => null),
        api.getWebsiteUsage().catch(() => null),
      ]);
      setWebsites(list || []);
      if (prefillRes?.quota) {
        setQuota(prefillRes.quota);
      }
      if (usageRes) {
        setUsageSummary(usageRes);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to load website projects.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadList();
  }, []);

  const startNewWebsiteFlow = async () => {
    setError(null);
    setNotice(null);
    try {
      const { prefill, quota: q } = await api.getWebsitePrefill();
      if (q) setQuota(q);

      const merged: WebsiteBusinessInput = {
        ...EMPTY_BUSINESS_INPUT,
        ...prefill,
        services:
          prefill?.services && prefill.services.length > 0
            ? prefill.services
            : [{ name: '', description: '', price: '' }],
        contact: {
          ...EMPTY_BUSINESS_INPUT.contact,
          ...(prefill?.contact || {}),
        },
      };

      setActiveSite(null);
      setSiteName(merged.businessName ? `${merged.businessName} Website` : 'My Business Website');
      setSiteSlug('');
      setBusinessInput(merged);
      setStep(1);
    } catch (err: any) {
      setError(err?.message || 'Failed to prepare new website.');
    }
  };

  const openExistingWebsite = async (site: WebsiteRecord, targetStep?: BuilderStep) => {
    setError(null);
    setNotice(null);
    try {
      const full = await api.getWebsite(site.id);
      setActiveSite(full);
      setSiteName(full.name);
      setSiteSlug(full.slug);
      setBusinessInput(
        full.businessInput
          ? {
              ...EMPTY_BUSINESS_INPUT,
              ...full.businessInput,
              services:
                full.businessInput.services?.length > 0
                  ? full.businessInput.services
                  : [{ name: '', description: '', price: '' }],
              contact: { ...EMPTY_BUSINESS_INPUT.contact, ...(full.businessInput.contact || {}) },
            }
          : EMPTY_BUSINESS_INPUT
      );
      setStep(targetStep || (full.generatedSiteData ? 4 : 1));
    } catch (err: any) {
      setError(err?.message || 'Failed to open website draft.');
    }
  };

  const handleGenerate = async () => {
    setError(null);
    setNotice(null);
    setGenerating(true);
    setStep(3);

    try {
      const cleanServices = businessInput.services.filter((s) => s.name.trim().length > 0);
      const payloadInput: WebsiteBusinessInput = {
        ...businessInput,
        services: cleanServices,
      };

      let targetId = activeSite?.id;
      if (!targetId) {
        const created = await api.createWebsite({
          name: siteName.trim() || payloadInput.businessName || 'Business Website',
          slug: siteSlug.trim() || undefined,
          businessInput: payloadInput,
          themeConfig: {
            ...DEFAULT_WEBSITE_THEME,
            stylePreset: payloadInput.preferredStyle,
            ...(payloadInput.preferredColors?.primaryColor
              ? { primaryColor: payloadInput.preferredColors.primaryColor }
              : {}),
          },
        });
        targetId = created.id;
        setActiveSite(created);
      }

      const res = await api.generateWebsite(targetId, payloadInput);
      setActiveSite(res.website);
      setSiteName(res.website.name);
      setSiteSlug(res.website.slug);
      setQuota(res.quota);
      setStep(4);
      setNotice('Website draft generated and saved securely.');
      await loadList();
    } catch (err: any) {
      setError(err?.message || 'AI website generation failed. Your existing draft was preserved.');
      setStep(2);
    } finally {
      setGenerating(false);
    }
  };

  const handleSaveDraft = async () => {
    if (!activeSite) return;
    setSaving(true);
    setError(null);
    setNotice(null);

    try {
      const updated = await api.updateWebsite(activeSite.id, {
        name: siteName.trim() || activeSite.name,
        slug: siteSlug.trim() || activeSite.slug,
        businessInput: {
          ...businessInput,
          services: businessInput.services.filter((s) => s.name.trim().length > 0),
        },
        themeConfig: {
          ...activeSite.themeConfig,
          stylePreset: businessInput.preferredStyle,
          ...(businessInput.preferredColors?.primaryColor
            ? { primaryColor: businessInput.preferredColors.primaryColor }
            : {}),
        },
      });
      setActiveSite(updated);
      setStep(5);
      setNotice('Draft saved to your organization.');
      await loadList();
    } catch (err: any) {
      setError(err?.message || 'Failed to save draft.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteDraft = async (id: string) => {
    setDeletingId(id);
    setError(null);
    try {
      await api.deleteWebsite(id);
      if (activeSite?.id === id) {
        setActiveSite(null);
      }
      setWebsites((prev) => prev.filter((w) => w.id !== id));
      setNotice('Draft deleted.');
    } catch (err: any) {
      setError(err?.message || 'Failed to delete draft.');
    } finally {
      setDeletingId(null);
    }
  };

  const [inFlow, setInFlow] = useState(false);

  const enterFlowNew = async () => {
    await startNewWebsiteFlow();
    setInFlow(true);
  };

  const enterFlowEdit = async (site: WebsiteRecord, targetStep?: BuilderStep) => {
    await openExistingWebsite(site, targetStep);
    setInFlow(true);
  };

  return (
    <div className="space-y-6 min-w-0">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-extrabold text-[#080D1B] tracking-tight">Website Builder</h1>
            <Badge variant="info">{usageSummary?.entitlements.tier || 'FREE'}</Badge>
          </div>
          <p className="text-sm text-[#64748B] mt-1">
            Generate a factual, structured business website draft from your ONCEClic profile and preview it on desktop and mobile.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {quota && (
            <span className="text-xs font-medium px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-[#64748B]">
              Generations (24h): <strong className="text-[#080D1B]">{quota.usedInWindow}/{quota.limitInWindow}</strong>
            </span>
          )}
          {inFlow ? (
            <button
              type="button"
              onClick={() => setInFlow(false)}
              className="oc-btn-secondary-light px-4 py-2 text-xs"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>All Websites</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={enterFlowNew}
              className="oc-btn-primary px-4 py-2.5 text-sm"
            >
              <Plus className="w-4 h-4" />
              <span>Create Website</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-2.5">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
          <span>{notice}</span>
        </div>
      )}

      {/* Usage & Plan Entitlements Strip */}
      {!inFlow && usageSummary && (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
          <div className="oc-card-light p-3.5">
            <div className="text-[#64748B]">Websites</div>
            <div className="font-bold text-[#080D1B] text-base mt-0.5">
              {usageSummary.usage.websites} / {usageSummary.entitlements.maxWebsites}
            </div>
          </div>
          <div className="oc-card-light p-3.5">
            <div className="text-[#64748B]">Pages</div>
            <div className="font-bold text-[#080D1B] text-base mt-0.5">
              {usageSummary.usage.totalPages} ({usageSummary.entitlements.maxPagesPerSite}/site)
            </div>
          </div>
          <div className="oc-card-light p-3.5">
            <div className="text-[#64748B]">AI Generations (30d)</div>
            <div className="font-bold text-[#080D1B] text-base mt-0.5">
              {usageSummary.usage.monthlyGenerations} / {usageSummary.entitlements.monthlyAiGenerations}
            </div>
          </div>
          <div className="oc-card-light p-3.5">
            <div className="text-[#64748B]">Media Storage</div>
            <div className="font-bold text-[#080D1B] text-base mt-0.5">
              {(usageSummary.usage.storageBytes / (1024 * 1024)).toFixed(1)} MB /{' '}
              {Math.round(usageSummary.entitlements.maxStorageBytes / (1024 * 1024))} MB
            </div>
          </div>
          <div className="oc-card-light p-3.5">
            <div className="text-[#64748B]">Custom Domains</div>
            <div className="font-bold text-[#080D1B] text-base mt-0.5">
              {usageSummary.entitlements.customDomainAllowed
                ? `${usageSummary.usage.customDomains} connected`
                : 'Subdomain Only'}
            </div>
          </div>
        </div>
      )}

      {/* Project List View */}
      {!inFlow && (
        <>
          {loading ? (
            <div className="oc-card-light p-12 flex items-center justify-center">
              <Loader2 className="w-6 h-6 animate-spin text-[#6657F5]" />
            </div>
          ) : websites.length === 0 ? (
            <div className="oc-card-light p-10 text-center space-y-4 max-w-2xl mx-auto">
              <div className="w-12 h-12 rounded-2xl bg-[#6657F5]/10 text-[#6657F5] flex items-center justify-center mx-auto">
                <Globe className="w-6 h-6" />
              </div>
              <h2 className="text-lg font-bold text-[#080D1B]">No website drafts yet</h2>
              <p className="text-sm text-[#64748B] max-w-md mx-auto">
                Create your first AI-generated website draft using your verified ONCEClic business details, preview it across desktop and mobile, and save it for upcoming editing and publishing.
              </p>
              <button type="button" onClick={enterFlowNew} className="oc-btn-primary px-6 py-3 text-sm">
                <Sparkles className="w-4 h-4" />
                <span>Create Your First Website</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {websites.map((site) => (
                <div key={site.id} className="oc-card-light p-6 flex flex-col justify-between space-y-4">
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-bold text-[#080D1B] text-base truncate">{site.name}</h3>
                      <Badge variant={site.status === 'PUBLISHED' ? 'success' : 'warning'}>
                        {site.status}
                      </Badge>
                    </div>
                    <p className="text-xs font-mono text-[#64748B] truncate">/{site.slug}</p>
                    <p className="text-xs text-[#64748B]">
                      Last updated: {new Date(site.updatedAt).toLocaleString()}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                    {site.generatedSiteData ? (
                      <Link
                        to={`/app/websites/${site.id}/edit`}
                        className="flex-1 oc-btn-primary px-3 py-2 text-xs justify-center"
                      >
                        <Sliders className="w-3.5 h-3.5" />
                        <span>Visual Editor</span>
                      </Link>
                    ) : (
                      <button
                        type="button"
                        onClick={() => enterFlowEdit(site, 1)}
                        className="flex-1 oc-btn-secondary-light px-3 py-2 text-xs justify-center"
                      >
                        <Eye className="w-3.5 h-3.5 text-[#6657F5]" />
                        <span>Continue Setup</span>
                      </button>
                    )}
                    {site.status === 'PUBLISHED' && (
                      <a
                        href={`/site/${site.slug}`}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={`Open live ${site.name}`}
                        className="p-2 rounded-xl border border-slate-200 text-[#6657F5] hover:bg-slate-50 transition"
                      >
                        <ExternalLink className="w-4 h-4" />
                      </a>
                    )}
                    {site.status === 'DRAFT' && (
                      <button
                        type="button"
                        onClick={() => handleDeleteDraft(site.id)}
                        disabled={deletingId === site.id}
                        aria-label={`Delete ${site.name}`}
                        className="p-2 rounded-xl border border-slate-200 text-slate-400 hover:text-rose-600 hover:border-rose-200 transition"
                      >
                        {deletingId === site.id ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Trash2 className="w-4 h-4" />
                        )}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {/* 5-Step Generation & Preview Flow */}
      {inFlow && (
        <div className="space-y-6">
          {/* Stepper Bar */}
          <div className="oc-card-light p-4 flex flex-wrap items-center gap-2 sm:gap-4 text-xs">
            {[
              { n: 1, label: '1. Business Info' },
              { n: 2, label: '2. Style & Brand' },
              { n: 3, label: '3. Generate' },
              { n: 4, label: '4. Preview' },
              { n: 5, label: '5. Saved Draft' },
            ].map((item) => (
              <button
                key={item.n}
                type="button"
                disabled={generating || (item.n >= 4 && !activeSite?.generatedSiteData)}
                onClick={() => setStep(item.n as BuilderStep)}
                className={`px-3 py-1.5 rounded-lg font-semibold transition ${
                  step === item.n
                    ? 'bg-[#6657F5] text-white'
                    : 'bg-slate-100 text-[#64748B] hover:text-[#080D1B] disabled:opacity-40'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {/* Step 1: Business Information */}
          {step === 1 && (
            <div className="oc-card-light p-6 sm:p-8 space-y-6">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#6657F5]">
                <Building2 className="w-4 h-4" />
                <span>Step 1 — Verify Business Information</span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                <div>
                  <label className="block font-semibold text-[#080D1B] mb-1">Project Name *</label>
                  <input
                    type="text"
                    value={siteName}
                    onChange={(e) => setSiteName(e.target.value)}
                    placeholder="My Business Website"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm focus:outline-none focus:border-[#6657F5]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#080D1B] mb-1">Site Slug (optional)</label>
                  <input
                    type="text"
                    value={siteSlug}
                    onChange={(e) => setSiteSlug(e.target.value)}
                    placeholder="my-business"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-mono focus:outline-none focus:border-[#6657F5]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#080D1B] mb-1">Business Name *</label>
                  <input
                    type="text"
                    value={businessInput.businessName}
                    onChange={(e) => setBusinessInput({ ...businessInput, businessName: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm focus:outline-none focus:border-[#6657F5]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#080D1B] mb-1">Business Category *</label>
                  <input
                    type="text"
                    value={businessInput.businessCategory}
                    onChange={(e) => setBusinessInput({ ...businessInput, businessCategory: e.target.value })}
                    placeholder="Dental Clinic, Hair Salon, Plumbing, Law Firm..."
                    className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm focus:outline-none focus:border-[#6657F5]"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block font-semibold text-[#080D1B] mb-1">Short Business Description *</label>
                  <textarea
                    rows={3}
                    value={businessInput.shortDescription}
                    onChange={(e) => setBusinessInput({ ...businessInput, shortDescription: e.target.value })}
                    placeholder="Describe what your business actually offers without unverified claims."
                    className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm focus:outline-none focus:border-[#6657F5]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#080D1B] mb-1">Location &amp; Service Area</label>
                  <input
                    type="text"
                    value={businessInput.locationAndServiceArea}
                    onChange={(e) => setBusinessInput({ ...businessInput, locationAndServiceArea: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm focus:outline-none focus:border-[#6657F5]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#080D1B] mb-1">Target Customers</label>
                  <input
                    type="text"
                    value={businessInput.targetCustomers}
                    onChange={(e) => setBusinessInput({ ...businessInput, targetCustomers: e.target.value })}
                    placeholder="Local families, commercial clients..."
                    className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm focus:outline-none focus:border-[#6657F5]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#080D1B] mb-1">Contact Phone</label>
                  <input
                    type="text"
                    value={businessInput.contact.phone || ''}
                    onChange={(e) =>
                      setBusinessInput({
                        ...businessInput,
                        contact: { ...businessInput.contact, phone: e.target.value },
                      })
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm focus:outline-none focus:border-[#6657F5]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#080D1B] mb-1">Contact Email</label>
                  <input
                    type="email"
                    value={businessInput.contact.email || ''}
                    onChange={(e) =>
                      setBusinessInput({
                        ...businessInput,
                        contact: { ...businessInput.contact, email: e.target.value },
                      })
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm focus:outline-none focus:border-[#6657F5]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#080D1B] mb-1">Address</label>
                  <input
                    type="text"
                    value={businessInput.contact.address || ''}
                    onChange={(e) =>
                      setBusinessInput({
                        ...businessInput,
                        contact: { ...businessInput.contact, address: e.target.value },
                      })
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm focus:outline-none focus:border-[#6657F5]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#080D1B] mb-1">Business Hours</label>
                  <input
                    type="text"
                    value={businessInput.businessHoursSummary}
                    onChange={(e) => setBusinessInput({ ...businessInput, businessHoursSummary: e.target.value })}
                    placeholder="Mon-Fri 9:00 AM - 6:00 PM"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm focus:outline-none focus:border-[#6657F5]"
                  />
                </div>
              </div>

              {/* Services Editor */}
              <div className="space-y-3 pt-2 border-t border-slate-100">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#080D1B]">Confirmed Services</span>
                  <button
                    type="button"
                    onClick={() =>
                      setBusinessInput({
                        ...businessInput,
                        services: [...businessInput.services, { name: '', description: '', price: '' }],
                      })
                    }
                    className="text-xs font-semibold text-[#6657F5] hover:underline"
                  >
                    + Add Service
                  </button>
                </div>

                {businessInput.services.map((srv, idx) => (
                  <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                    <input
                      type="text"
                      placeholder="Service name"
                      value={srv.name}
                      onChange={(e) => {
                        const next = [...businessInput.services];
                        next[idx] = { ...next[idx], name: e.target.value };
                        setBusinessInput({ ...businessInput, services: next });
                      }}
                      className="sm:col-span-4 rounded-xl border border-slate-200 px-3 py-2 text-xs"
                    />
                    <input
                      type="text"
                      placeholder="Short description"
                      value={srv.description || ''}
                      onChange={(e) => {
                        const next = [...businessInput.services];
                        next[idx] = { ...next[idx], description: e.target.value };
                        setBusinessInput({ ...businessInput, services: next });
                      }}
                      className="sm:col-span-5 rounded-xl border border-slate-200 px-3 py-2 text-xs"
                    />
                    <input
                      type="text"
                      placeholder="Price (optional)"
                      value={srv.price || ''}
                      onChange={(e) => {
                        const next = [...businessInput.services];
                        next[idx] = { ...next[idx], price: e.target.value };
                        setBusinessInput({ ...businessInput, services: next });
                      }}
                      className="sm:col-span-2 rounded-xl border border-slate-200 px-3 py-2 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setBusinessInput({
                          ...businessInput,
                          services: businessInput.services.filter((_, i) => i !== idx),
                        })
                      }
                      className="sm:col-span-1 text-xs text-slate-400 hover:text-rose-600"
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#080D1B] mb-1">
                  Additional Instructions (optional)
                </label>
                <textarea
                  rows={2}
                  value={businessInput.additionalInstructions || ''}
                  onChange={(e) => setBusinessInput({ ...businessInput, additionalInstructions: e.target.value })}
                  placeholder="Tone preferences or section notes..."
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                />
              </div>

              <div className="flex justify-end">
                <button type="button" onClick={() => setStep(2)} className="oc-btn-primary px-6 py-2.5 text-sm">
                  <span>Next: Choose Style</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {/* Step 2: Style Selection */}
          {step === 2 && (
            <div className="oc-card-light p-6 sm:p-8 space-y-6">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#6657F5]">
                <Palette className="w-4 h-4" />
                <span>Step 2 — Choose Website Style</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {STYLE_OPTIONS.map((opt) => {
                  const selected = businessInput.preferredStyle === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setBusinessInput({ ...businessInput, preferredStyle: opt.id })}
                      className={`text-left p-5 rounded-2xl border transition space-y-2 ${
                        selected
                          ? 'border-[#6657F5] bg-[#6657F5]/5 ring-2 ring-[#6657F5]/20'
                          : 'border-slate-200 hover:border-slate-300 bg-white'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-sm text-[#080D1B]">{opt.name}</span>
                        <div className="flex items-center gap-1">
                          {opt.swatch.map((hex) => (
                            <span key={hex} className="w-4 h-4 rounded-full border border-slate-200" style={{ backgroundColor: hex }} />
                          ))}
                        </div>
                      </div>
                      <p className="text-xs text-[#64748B]">{opt.desc}</p>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-3 text-xs">
                <label className="font-semibold text-[#080D1B]">Preferred Primary Color (optional):</label>
                <input
                  type="color"
                  value={businessInput.preferredColors?.primaryColor || '#6657F5'}
                  onChange={(e) =>
                    setBusinessInput({
                      ...businessInput,
                      preferredColors: { ...businessInput.preferredColors, primaryColor: e.target.value },
                    })
                  }
                  className="w-9 h-9 rounded-lg border border-slate-200 cursor-pointer"
                />
                <span className="font-mono text-[#64748B]">{businessInput.preferredColors?.primaryColor || '#6657F5'}</span>
              </div>

              <div className="flex items-center justify-between pt-4 border-t border-slate-100">
                <button type="button" onClick={() => setStep(1)} className="oc-btn-secondary-light px-4 py-2 text-xs">
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back</span>
                </button>
                <button
                  type="button"
                  onClick={handleGenerate}
                  disabled={generating}
                  className="oc-btn-primary px-6 py-3 text-sm"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>Generate Website Draft</span>
                </button>
              </div>
            </div>
          )}

          {/* Step 3: Generating */}
          {step === 3 && (
            <div className="oc-card-light p-12 text-center space-y-4">
              <Loader2 className="w-8 h-8 animate-spin text-[#6657F5] mx-auto" />
              <h2 className="text-lg font-bold text-[#080D1B]">Generating your structured website...</h2>
              <p className="text-sm text-[#64748B] max-w-md mx-auto">
                Combining your verified organization details with strict factual guardrails. This may take a few seconds.
              </p>
            </div>
          )}

          {/* Step 4 & 5: Preview & Save Draft */}
          {(step === 4 || step === 5) && activeSite?.generatedSiteData && (
            <div className="space-y-4">
              <div className="oc-card-light p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setViewport('desktop')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold ${
                      viewport === 'desktop' ? 'bg-[#080D1B] text-white' : 'bg-slate-100 text-[#64748B]'
                    }`}
                  >
                    <Monitor className="w-3.5 h-3.5" />
                    <span>Desktop</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewport('mobile')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold ${
                      viewport === 'mobile' ? 'bg-[#080D1B] text-white' : 'bg-slate-100 text-[#64748B]'
                    }`}
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                    <span>Mobile</span>
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => setStep(1)} className="oc-btn-secondary-light px-3.5 py-2 text-xs">
                    <span>Edit Business Info</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveDraft}
                    disabled={saving}
                    className="oc-btn-primary px-4 py-2 text-xs"
                  >
                    {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                    <span>Save Draft</span>
                  </button>
                </div>
              </div>

              <div className="p-4 sm:p-6 rounded-2xl bg-slate-100 border border-slate-200 overflow-x-auto">
                <WebsiteRenderer
                  siteData={activeSite.generatedSiteData}
                  theme={activeSite.themeConfig}
                  viewport={viewport}
                />
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
