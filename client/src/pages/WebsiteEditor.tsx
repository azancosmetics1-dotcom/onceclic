import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api/client';
import { Badge } from '../components/Badge';
import { WebsiteRenderer } from '../components/WebsiteRenderer';
import {
  DEFAULT_WEBSITE_THEME,
  GeneratedWebsiteData,
  WEBSITE_SECTION_TYPES,
  WebsiteAssetRecord,
  WebsiteDomainRecord,
  WebsitePageRecord,
  WebsiteRecord,
  WebsiteRevisionRecord,
  WebsiteSection,
  WebsiteSectionType,
  WebsiteTheme,
} from '@onceclic/shared';
import {
  ArrowLeft,
  ArrowUp,
  ArrowDown,
  Copy,
  Eye,
  EyeOff,
  Globe,
  History,
  Image as ImageIcon,
  Layers,
  Loader2,
  Monitor,
  Plus,
  Redo2,
  Save,
  Smartphone,
  Sparkles,
  Tablet,
  Trash2,
  Undo2,
  Upload,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  RotateCcw,
  RefreshCw,
} from 'lucide-react';

function createDefaultSection(type: WebsiteSectionType): WebsiteSection {
  const id = `${type}-${Date.now().toString(36)}`;
  switch (type) {
    case 'hero':
      return { id, type, visible: true, title: 'Welcome to Our Business', subtitle: 'Trusted service.', ctaLabel: 'Contact Us', ctaHref: '#contact' };
    case 'about':
      return { id, type, visible: true, title: 'About Us', body: 'Share your verified story and experience here.' };
    case 'services':
      return { id, type, visible: true, title: 'Our Services', items: [{ title: 'Consultation', description: 'Describe your service.' }] };
    case 'features':
      return { id, type, visible: true, title: 'Why Choose Us', items: [{ title: 'Reliable Service', description: 'Clear communication and care.' }] };
    case 'gallery':
      return { id, type, visible: true, title: 'Photo Gallery', isPlaceholder: true, placeholders: ['Add workspace photo', 'Add service photo', 'Add team photo'] };
    case 'testimonials_placeholder':
      return { id, type, visible: true, title: 'Customer Testimonials', isPlaceholder: true, placeholders: ['Placeholder: Add verified customer quote here.'] };
    case 'faq':
      return { id, type, visible: true, title: 'Frequently Asked Questions', items: [{ title: 'How do I book?', description: 'Use our contact or booking link.' }] };
    case 'hours':
      return { id, type, visible: true, title: 'Business Hours', hours: [{ day: 'Monday – Friday', hours: '9:00 AM – 5:00 PM' }] };
    case 'contact':
      return { id, type, visible: true, title: 'Contact Us', contact: { email: '', phone: '', address: '' } };
    case 'cta':
      return { id, type, visible: true, title: 'Ready to get started?', subtitle: 'Reach out or schedule your visit.', ctaLabel: 'Get in Touch', ctaHref: '#contact' };
    case 'footer':
      return { id, type, visible: true, body: 'All rights reserved.', links: [{ label: 'Contact', href: '#contact' }] };
  }
}

interface EditorSnapshot {
  siteData: GeneratedWebsiteData;
  theme: WebsiteTheme;
  sections: WebsiteSection[];
  receptionistEnabled: boolean;
}

export const WebsiteEditorPage: React.FC = () => {
  const { websiteId } = useParams<{ websiteId: string }>();

  const [website, setWebsite] = useState<WebsiteRecord | null>(null);
  const [pages, setPages] = useState<WebsitePageRecord[]>([]);
  const [activePageId, setActivePageId] = useState<string | null>(null);
  const [revisions, setRevisions] = useState<WebsiteRevisionRecord[]>([]);
  const [domains, setDomains] = useState<WebsiteDomainRecord[]>([]);
  const [assets, setAssets] = useState<WebsiteAssetRecord[]>([]);
  const [receptionistStatus, setReceptionistStatus] = useState<{
    configured: boolean;
    aiEmployee: { name: string } | null;
    hostedChatPath: string;
    publicBookingPath: string;
    setupPath: string;
  } | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [conflictError, setConflictError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Editable state + Undo/Redo stacks
  const [siteData, setSiteData] = useState<GeneratedWebsiteData | null>(null);
  const [theme, setTheme] = useState<WebsiteTheme>(DEFAULT_WEBSITE_THEME);
  const [sections, setSections] = useState<WebsiteSection[]>([]);
  const [receptionistEnabled, setReceptionistEnabled] = useState(true);

  const [undoStack, setUndoStack] = useState<EditorSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<EditorSnapshot[]>([]);
  const [selectedSectionId, setSelectedSectionId] = useState<string | null>(null);
  const [viewport, setViewport] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');
  const [rightTab, setRightTab] = useState<'section' | 'theme' | 'nav' | 'receptionist'>('section');

  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [publishing, setPublishing] = useState(false);

  // Modals / Drawers
  const [showRevisionsModal, setShowRevisionsModal] = useState(false);
  const [showDomainsModal, setShowDomainsModal] = useState(false);
  const [showMediaModal, setShowMediaModal] = useState(false);
  const [showAddPageModal, setShowAddPageModal] = useState(false);

  const [newPageTitle, setNewPageTitle] = useState('');
  const [newPageSlug, setNewPageSlug] = useState('');
  const [newDomainInput, setNewDomainInput] = useState('');
  const [uploadingAsset, setUploadingAsset] = useState(false);

  const autosaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const versionRef = useRef<number>(1);
  const dirtyRef = useRef<boolean>(false);

  const loadAll = useCallback(async () => {
    if (!websiteId) return;
    setLoading(true);
    setError(null);
    setConflictError(null);
    try {
      const [siteRes, assetList, recStatus] = await Promise.all([
        api.getWebsite(websiteId),
        api.listWebsiteAssets().catch(() => []),
        api.getWebsiteReceptionistStatus().catch(() => null),
      ]);
      setWebsite(siteRes);
      versionRef.current = siteRes.version || 1;
      setTheme(siteRes.themeConfig || DEFAULT_WEBSITE_THEME);
      setReceptionistEnabled(siteRes.receptionistEnabled !== false);
      setRevisions(siteRes.revisions || []);
      setDomains(siteRes.domains || []);
      setAssets(assetList || []);
      setReceptionistStatus(recStatus);

      const loadedPages = siteRes.pages || [];
      setPages(loadedPages);
      const home = loadedPages.find((p) => p.isHome) || loadedPages[0];
      if (home) {
        setActivePageId(home.id);
        setSections(home.sections || []);
        setSelectedSectionId(home.sections?.[0]?.id || null);
      } else if (siteRes.generatedSiteData) {
        setSections(siteRes.generatedSiteData.sections || []);
        setSelectedSectionId(siteRes.generatedSiteData.sections?.[0]?.id || null);
      }

      if (siteRes.generatedSiteData) {
        setSiteData(siteRes.generatedSiteData);
      }
      setUndoStack([]);
      setRedoStack([]);
      dirtyRef.current = false;
      setSaveState('saved');
    } catch (err: any) {
      setError(err?.message || 'Failed to load website editor.');
    } finally {
      setLoading(false);
    }
  }, [websiteId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const activePage = pages.find((p) => p.id === activePageId) || null;
  const selectedSection = sections.find((s) => s.id === selectedSectionId) || null;

  const persistDraft = useCallback(async () => {
    if (!websiteId || !siteData) return;
    setSaveState('saving');
    setConflictError(null);
    try {
      const nextSiteData: GeneratedWebsiteData =
        !activePage || activePage.isHome ? { ...siteData, sections } : siteData;

      const updated = await api.updateWebsite(websiteId, {
        themeConfig: theme,
        generatedSiteData: nextSiteData,
        receptionistEnabled,
        expectedVersion: versionRef.current,
      });
      versionRef.current = updated.version;
      setWebsite(updated);

      if (activePage) {
        const updatedPage = await api.updateWebsitePage(websiteId, activePage.id, {
          title: activePage.title,
          ...(activePage.isHome ? {} : { slug: activePage.slug }),
          showInNav: activePage.showInNav,
          seoTitle: activePage.seoTitle || undefined,
          seoDescription: activePage.seoDescription || undefined,
          ogImageUrl: activePage.ogImageUrl || null,
          sections,
        });
        setPages((prev) => prev.map((p) => (p.id === updatedPage.id ? updatedPage : p)));
      }
      dirtyRef.current = false;
      setSaveState('saved');
    } catch (err: any) {
      setSaveState('error');
      const msg = String(err?.message || 'Autosave failed.');
      if (msg.toLowerCase().includes('another tab')) {
        setConflictError(msg);
      } else {
        setError(msg);
      }
    }
  }, [websiteId, siteData, activePage, sections, theme, receptionistEnabled]);

  const updateActivePageMeta = (patch: Partial<WebsitePageRecord>) => {
    if (!activePage) return;
    setPages((prev) => prev.map((p) => (p.id === activePage.id ? { ...p, ...patch } : p)));
    dirtyRef.current = true;
    setSaveState('idle');
  };

  useEffect(() => {
    if (!dirtyRef.current) return;
    if (autosaveTimer.current) clearTimeout(autosaveTimer.current);
    autosaveTimer.current = setTimeout(() => {
      persistDraft();
    }, 1500);
    return () => {
      if (autosaveTimer.current) clearTimeout(autosaveTimer.current);
    };
  }, [sections, theme, siteData, receptionistEnabled, pages, persistDraft]);

  const pushHistoryAndApply = (
    next: Partial<EditorSnapshot>,
    markDirty = true
  ) => {
    if (!siteData) return;
    setUndoStack((prev) => [
      ...prev.slice(-39),
      { siteData, theme, sections, receptionistEnabled },
    ]);
    setRedoStack([]);
    if (next.siteData !== undefined) setSiteData(next.siteData);
    if (next.theme !== undefined) setTheme(next.theme);
    if (next.sections !== undefined) setSections(next.sections);
    if (next.receptionistEnabled !== undefined) setReceptionistEnabled(next.receptionistEnabled);
    if (markDirty) {
      dirtyRef.current = true;
      setSaveState('idle');
    }
  };

  const handleUndo = () => {
    if (undoStack.length === 0 || !siteData) return;
    const prev = undoStack[undoStack.length - 1];
    setRedoStack((r) => [...r, { siteData, theme, sections, receptionistEnabled }]);
    setUndoStack((u) => u.slice(0, -1));
    setSiteData(prev.siteData);
    setTheme(prev.theme);
    setSections(prev.sections);
    setReceptionistEnabled(prev.receptionistEnabled);
    dirtyRef.current = true;
  };

  const handleRedo = () => {
    if (redoStack.length === 0 || !siteData) return;
    const next = redoStack[redoStack.length - 1];
    setUndoStack((u) => [...u, { siteData, theme, sections, receptionistEnabled }]);
    setRedoStack((r) => r.slice(0, -1));
    setSiteData(next.siteData);
    setTheme(next.theme);
    setSections(next.sections);
    setReceptionistEnabled(next.receptionistEnabled);
    dirtyRef.current = true;
  };

  const updateSection = (sectionId: string, patch: Partial<WebsiteSection>) => {
    const next = sections.map((s) => (s.id === sectionId ? { ...s, ...patch } : s));
    pushHistoryAndApply({ sections: next });
  };

  const moveSection = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= sections.length) return;
    const next = [...sections];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    pushHistoryAndApply({ sections: next });
  };

  const duplicateSection = (index: number) => {
    const src = sections[index];
    const copy: WebsiteSection = { ...src, id: `${src.type}-${Date.now().toString(36)}` };
    const next = [...sections];
    next.splice(index + 1, 0, copy);
    pushHistoryAndApply({ sections: next });
    setSelectedSectionId(copy.id);
  };

  const deleteSection = (sectionId: string) => {
    if (sections.length <= 1) {
      setError('A page must keep at least one section.');
      return;
    }
    const next = sections.filter((s) => s.id !== sectionId);
    pushHistoryAndApply({ sections: next });
    if (selectedSectionId === sectionId) {
      setSelectedSectionId(next[0]?.id || null);
    }
  };

  const addSection = (type: WebsiteSectionType) => {
    const sec = createDefaultSection(type);
    const next = [...sections, sec];
    pushHistoryAndApply({ sections: next });
    setSelectedSectionId(sec.id);
    setRightTab('section');
  };

  const switchPage = (page: WebsitePageRecord) => {
    setActivePageId(page.id);
    setSections(page.sections || []);
    setSelectedSectionId(page.sections?.[0]?.id || null);
    setUndoStack([]);
    setRedoStack([]);
    dirtyRef.current = false;
  };

  const handleAddPage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!websiteId || !newPageTitle.trim()) return;
    setError(null);
    try {
      const created = await api.createWebsitePage(websiteId, {
        title: newPageTitle.trim(),
        slug: newPageSlug.trim() || undefined,
      });
      setPages((prev) => [...prev, created]);
      setShowAddPageModal(false);
      setNewPageTitle('');
      setNewPageSlug('');
      switchPage(created);
      setNotice(`Page "${created.title}" created.`);
    } catch (err: any) {
      setError(err?.message || 'Failed to add page.');
    }
  };

  const handleDeletePage = async (page: WebsitePageRecord) => {
    if (!websiteId || page.isHome) return;
    try {
      await api.deleteWebsitePage(websiteId, page.id);
      const remaining = pages.filter((p) => p.id !== page.id);
      setPages(remaining);
      if (activePageId === page.id && remaining[0]) {
        switchPage(remaining[0]);
      }
      setNotice(`Page "${page.title}" deleted.`);
    } catch (err: any) {
      setError(err?.message || 'Failed to delete page.');
    }
  };

  const handlePublish = async () => {
    if (!websiteId) return;
    setPublishing(true);
    setError(null);
    setNotice(null);
    try {
      if (dirtyRef.current) {
        await persistDraft();
      }
      const res = await api.publishWebsite(websiteId);
      setWebsite(res.website);
      setRevisions((prev) => [res.revision, ...prev]);
      setNotice(`Published snapshot v${res.revision.revisionNumber} to ${res.website.publishedUrl || `/${res.website.slug}`}`);
    } catch (err: any) {
      setError(err?.message || 'Publish failed.');
    } finally {
      setPublishing(false);
    }
  };

  const handleUnpublish = async () => {
    if (!websiteId) return;
    setPublishing(true);
    setError(null);
    try {
      const updated = await api.unpublishWebsite(websiteId);
      setWebsite(updated);
      setNotice('Website unpublished. Your draft remains safely editable.');
    } catch (err: any) {
      setError(err?.message || 'Unpublish failed.');
    } finally {
      setPublishing(false);
    }
  };

  const handleCreateSnapshot = async () => {
    if (!websiteId) return;
    try {
      if (dirtyRef.current) await persistDraft();
      const rev = await api.createWebsiteRevision(websiteId, 'MANUAL');
      setRevisions((prev) => [rev, ...prev]);
      setNotice(`Saved snapshot #${rev.revisionNumber}.`);
    } catch (err: any) {
      setError(err?.message || 'Failed to create revision.');
    }
  };

  const handleRestoreRevision = async (rev: WebsiteRevisionRecord) => {
    if (!websiteId) return;
    if (!window.confirm(`Restore revision #${rev.revisionNumber}? This will create a new revision without deleting history.`)) {
      return;
    }
    try {
      await api.restoreWebsiteRevision(websiteId, rev.id);
      setShowRevisionsModal(false);
      await loadAll();
      setNotice(`Restored revision #${rev.revisionNumber}.`);
    } catch (err: any) {
      setError(err?.message || 'Failed to restore revision.');
    }
  };

  const handleUploadAssetFile = async (file: File) => {
    setUploadingAsset(true);
    setError(null);
    try {
      const base64Data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read image file.'));
        reader.readAsDataURL(file);
      });
      const asset = await api.uploadWebsiteAsset({
        websiteId,
        filename: file.name,
        mimeType: file.type,
        base64Data,
      });
      setAssets((prev) => [asset, ...prev]);
      setNotice(`Uploaded ${asset.originalFilename}.`);
    } catch (err: any) {
      setError(err?.message || 'Image upload failed.');
    } finally {
      setUploadingAsset(false);
    }
  };

  const handleAddDomain = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!websiteId || !newDomainInput.trim()) return;
    setError(null);
    try {
      const dom = await api.addWebsiteDomain(websiteId, newDomainInput.trim());
      setDomains((prev) => [...prev, dom]);
      setNewDomainInput('');
    } catch (err: any) {
      setError(err?.message || 'Failed to add custom domain.');
    }
  };

  if (loading) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-[#6657F5]" />
      </div>
    );
  }

  if (!website || !siteData) {
    return (
      <div className="oc-card-light p-8 text-center space-y-4">
        <p className="text-sm text-[#64748B]">{error || 'Generate a website draft first before opening the visual editor.'}</p>
        <Link to="/app/websites" className="oc-btn-primary px-5 py-2.5 text-sm inline-flex">
          Back to Website Builder
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-4 min-w-0">
      {/* Top Toolbar */}
      <div className="oc-card-light p-3 sm:p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <Link to="/app/websites" className="p-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-[#080D1B]">
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="font-bold text-[#080D1B] text-sm sm:text-base truncate">{website.name}</h1>
              <Badge variant={website.status === 'PUBLISHED' ? 'success' : 'warning'}>{website.status}</Badge>
            </div>
            <div className="text-[11px] text-[#64748B] flex items-center gap-2">
              <span>v{website.version}</span>
              <span>&bull;</span>
              <span>
                {saveState === 'saving'
                  ? 'Saving...'
                  : saveState === 'saved'
                  ? 'All changes saved'
                  : saveState === 'error'
                  ? 'Save error'
                  : 'Unsaved edits'}
              </span>
            </div>
          </div>
        </div>

        {/* Viewport & History Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl bg-slate-100 p-1">
            {([
              { id: 'desktop', icon: Monitor },
              { id: 'tablet', icon: Tablet },
              { id: 'mobile', icon: Smartphone },
            ] as const).map(({ id, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setViewport(id)}
                aria-label={`${id} preview`}
                className={`p-1.5 rounded-lg transition ${
                  viewport === id ? 'bg-[#080D1B] text-white' : 'text-[#64748B] hover:text-[#080D1B]'
                }`}
              >
                <Icon className="w-4 h-4" />
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleUndo}
            disabled={undoStack.length === 0}
            aria-label="Undo"
            className="p-2 rounded-xl border border-slate-200 disabled:opacity-40 hover:bg-slate-50"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleRedo}
            disabled={redoStack.length === 0}
            aria-label="Redo"
            className="p-2 rounded-xl border border-slate-200 disabled:opacity-40 hover:bg-slate-50"
          >
            <Redo2 className="w-4 h-4" />
          </button>

          <button type="button" onClick={() => setShowRevisionsModal(true)} className="oc-btn-secondary-light px-3 py-2 text-xs">
            <History className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Revisions</span>
          </button>
          <button type="button" onClick={() => setShowMediaModal(true)} className="oc-btn-secondary-light px-3 py-2 text-xs">
            <ImageIcon className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Media</span>
          </button>
          <button type="button" onClick={() => setShowDomainsModal(true)} className="oc-btn-secondary-light px-3 py-2 text-xs">
            <Globe className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Domains</span>
          </button>

          <button type="button" onClick={persistDraft} disabled={saveState === 'saving'} className="oc-btn-secondary-light px-3 py-2 text-xs">
            <Save className="w-3.5 h-3.5" />
            <span>Save</span>
          </button>

          {website.status === 'PUBLISHED' ? (
            <>
              <a
                href={`/site/${website.slug}`}
                target="_blank"
                rel="noreferrer"
                className="oc-btn-secondary-light px-3 py-2 text-xs"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>View Live</span>
              </a>
              <button type="button" onClick={handlePublish} disabled={publishing} className="oc-btn-primary px-3.5 py-2 text-xs">
                <span>Republish</span>
              </button>
              <button type="button" onClick={handleUnpublish} disabled={publishing} className="px-3 py-2 rounded-xl border border-rose-200 text-rose-700 text-xs font-semibold hover:bg-rose-50">
                Unpublish
              </button>
            </>
          ) : (
            <button type="button" onClick={handlePublish} disabled={publishing} className="oc-btn-primary px-4 py-2 text-xs">
              {publishing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              <span>Publish</span>
            </button>
          )}
        </div>
      </div>

      {conflictError && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center justify-between gap-3">
          <span>{conflictError}</span>
          <button type="button" onClick={loadAll} className="inline-flex items-center gap-1 font-bold underline">
            <RefreshCw className="w-3.5 h-3.5" />
            Reload Latest
          </button>
        </div>
      )}

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center justify-between gap-2">
          <span className="flex items-center gap-2"><AlertCircle className="w-4 h-4 shrink-0" />{error}</span>
          <button type="button" onClick={() => setError(null)} className="font-bold">Dismiss</button>
        </div>
      )}

      {notice && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center justify-between gap-2">
          <span className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 shrink-0" />{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="font-bold">Dismiss</button>
        </div>
      )}

      {/* 3-Panel Visual Editor */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* LEFT PANEL: Pages & Sections */}
        <aside className="lg:col-span-3 oc-card-light p-4 space-y-5">
          {/* Pages */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-[#64748B] flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5" />
                Pages ({pages.length})
              </span>
              <button
                type="button"
                onClick={() => setShowAddPageModal(true)}
                className="text-xs font-semibold text-[#6657F5] hover:underline flex items-center gap-0.5"
              >
                <Plus className="w-3.5 h-3.5" /> Add
              </button>
            </div>
            <div className="space-y-1">
              {pages.map((p) => (
                <div
                  key={p.id}
                  className={`flex items-center justify-between px-2.5 py-2 rounded-xl text-xs transition ${
                    activePageId === p.id ? 'bg-[#6657F5]/10 text-[#6657F5] font-semibold' : 'hover:bg-slate-50 text-[#080D1B]'
                  }`}
                >
                  <button type="button" onClick={() => switchPage(p)} className="flex-1 text-left truncate">
                    {p.title} {p.isHome ? '(Home)' : `/${p.slug}`}
                  </button>
                  {!p.isHome && (
                    <button
                      type="button"
                      onClick={() => handleDeletePage(p)}
                      aria-label={`Delete page ${p.title}`}
                      className="text-slate-400 hover:text-rose-600 p-1"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Sections Tree */}
          <div className="space-y-2 pt-3 border-t border-slate-100">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-[#64748B]">Sections</span>
              <select
                value=""
                onChange={(e) => {
                  if (e.target.value) addSection(e.target.value as WebsiteSectionType);
                }}
                aria-label="Add section"
                className="text-xs font-semibold text-[#6657F5] bg-transparent focus:outline-none cursor-pointer"
              >
                <option value="">+ Add Section</option>
                {WEBSITE_SECTION_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t.replace('_', ' ')}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5 max-h-[420px] overflow-y-auto pr-1">
              {sections.map((sec, idx) => (
                <div
                  key={sec.id}
                  onClick={() => {
                    setSelectedSectionId(sec.id);
                    setRightTab('section');
                  }}
                  className={`p-2 rounded-xl border text-xs cursor-pointer flex items-center justify-between gap-1 ${
                    selectedSectionId === sec.id
                      ? 'border-[#6657F5] bg-[#6657F5]/5'
                      : 'border-slate-200 hover:border-slate-300 bg-white'
                  }`}
                >
                  <span className={`truncate font-medium ${sec.visible === false ? 'opacity-40 line-through' : ''}`}>
                    {sec.title || sec.type}
                  </span>
                  <div className="flex items-center gap-0.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                    <button type="button" onClick={() => moveSection(idx, -1)} aria-label="Move up" className="p-1 text-slate-400 hover:text-[#080D1B]">
                      <ArrowUp className="w-3 h-3" />
                    </button>
                    <button type="button" onClick={() => moveSection(idx, 1)} aria-label="Move down" className="p-1 text-slate-400 hover:text-[#080D1B]">
                      <ArrowDown className="w-3 h-3" />
                    </button>
                    <button type="button" onClick={() => duplicateSection(idx)} aria-label="Duplicate" className="p-1 text-slate-400 hover:text-[#6657F5]">
                      <Copy className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => updateSection(sec.id, { visible: sec.visible === false })}
                      aria-label="Toggle visibility"
                      className="p-1 text-slate-400 hover:text-[#080D1B]"
                    >
                      {sec.visible === false ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                    </button>
                    <button type="button" onClick={() => deleteSection(sec.id)} aria-label="Delete section" className="p-1 text-slate-400 hover:text-rose-600">
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </aside>

        {/* CENTER CANVAS */}
        <main className="lg:col-span-6 rounded-2xl bg-slate-100 border border-slate-200 p-4 overflow-x-auto max-h-[82vh] overflow-y-auto">
          <WebsiteRenderer
            siteData={siteData}
            theme={theme}
            viewport={viewport}
            sectionsOverride={sections}
            pages={pages}
            activePageSlug={activePage ? (activePage.isHome ? '/' : `/${activePage.slug}`) : '/'}
            onNavigatePage={(slug) => {
              const target = pages.find((p) => (p.isHome ? '/' : `/${p.slug}`) === slug);
              if (target) switchPage(target);
            }}
            selectedSectionId={selectedSectionId}
            onSelectSection={(id) => {
              setSelectedSectionId(id);
              setRightTab('section');
            }}
            receptionistEnabled={receptionistEnabled}
            organizationSlug={website.slug}
          />
        </main>

        {/* RIGHT INSPECTOR */}
        <aside className="lg:col-span-3 oc-card-light p-4 space-y-4">
          <div className="grid grid-cols-4 gap-1 bg-slate-100 p-1 rounded-xl text-[11px] font-semibold">
            {([
              { id: 'section', label: 'Section' },
              { id: 'theme', label: 'Theme' },
              { id: 'nav', label: 'Nav/SEO' },
              { id: 'receptionist', label: 'AI Bot' },
            ] as const).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setRightTab(t.id)}
                className={`py-1.5 rounded-lg transition ${
                  rightTab === t.id ? 'bg-white text-[#080D1B] shadow-sm' : 'text-[#64748B]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* Section Inspector */}
          {rightTab === 'section' && selectedSection && (
            <div className="space-y-3 text-xs">
              <div className="font-bold text-[#080D1B] uppercase tracking-wider">
                Editing: {selectedSection.type}
              </div>

              <div>
                <label className="block font-semibold mb-1">Heading / Title</label>
                <input
                  type="text"
                  value={selectedSection.title || ''}
                  onChange={(e) => updateSection(selectedSection.id, { title: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2"
                />
              </div>

              <div>
                <label className="block font-semibold mb-1">Subtitle</label>
                <input
                  type="text"
                  value={selectedSection.subtitle || ''}
                  onChange={(e) => updateSection(selectedSection.id, { subtitle: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2"
                />
              </div>

              <div>
                <label className="block font-semibold mb-1">Body Copy</label>
                <textarea
                  rows={3}
                  value={selectedSection.body || ''}
                  onChange={(e) => updateSection(selectedSection.id, { body: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold mb-1">Button Label</label>
                  <input
                    type="text"
                    value={selectedSection.ctaLabel || ''}
                    onChange={(e) => updateSection(selectedSection.id, { ctaLabel: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Button Link</label>
                  <input
                    type="text"
                    value={selectedSection.ctaHref || ''}
                    onChange={(e) => updateSection(selectedSection.id, { ctaHref: e.target.value })}
                    placeholder="#contact"
                    className="w-full rounded-xl border border-slate-200 px-2.5 py-1.5"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block font-semibold mb-1">Align</label>
                  <select
                    value={selectedSection.align || 'left'}
                    onChange={(e) => updateSection(selectedSection.id, { align: e.target.value as any })}
                    className="w-full rounded-lg border border-slate-200 px-2 py-1.5"
                  >
                    <option value="left">Left</option>
                    <option value="center">Center</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">Spacing</label>
                  <select
                    value={selectedSection.padding || 'normal'}
                    onChange={(e) => updateSection(selectedSection.id, { padding: e.target.value as any })}
                    className="w-full rounded-lg border border-slate-200 px-2 py-1.5"
                  >
                    <option value="compact">Compact</option>
                    <option value="normal">Normal</option>
                    <option value="spacious">Spacious</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">Layout</label>
                  <select
                    value={selectedSection.layout || 'grid'}
                    onChange={(e) => updateSection(selectedSection.id, { layout: e.target.value as any })}
                    className="w-full rounded-lg border border-slate-200 px-2 py-1.5"
                  >
                    <option value="grid">Grid</option>
                    <option value="stacked">Stacked</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold mb-1">Section Bg</label>
                  <input
                    type="color"
                    value={selectedSection.backgroundColor || theme.backgroundColor}
                    onChange={(e) => updateSection(selectedSection.id, { backgroundColor: e.target.value })}
                    className="w-full h-8 rounded-lg border border-slate-200 cursor-pointer"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Text Color</label>
                  <input
                    type="color"
                    value={selectedSection.textColor || theme.textColor}
                    onChange={(e) => updateSection(selectedSection.id, { textColor: e.target.value })}
                    className="w-full h-8 rounded-lg border border-slate-200 cursor-pointer"
                  />
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="font-semibold">Section Image</label>
                  <button
                    type="button"
                    onClick={() => setShowMediaModal(true)}
                    className="text-[#6657F5] font-semibold hover:underline"
                  >
                    Choose from Media
                  </button>
                </div>
                <input
                  type="text"
                  placeholder="https://..."
                  value={selectedSection.imageUrl || ''}
                  onChange={(e) => updateSection(selectedSection.id, { imageUrl: e.target.value || undefined })}
                  className="w-full rounded-xl border border-slate-200 px-2.5 py-1.5"
                />
                {selectedSection.imageUrl && (
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={selectedSection.imagePosition || 'right'}
                      onChange={(e) => updateSection(selectedSection.id, { imagePosition: e.target.value as any })}
                      className="rounded-lg border border-slate-200 px-2 py-1"
                    >
                      <option value="right">Image Right</option>
                      <option value="left">Image Left</option>
                    </select>
                    <select
                      value={selectedSection.imageAspect || '4/3'}
                      onChange={(e) => updateSection(selectedSection.id, { imageAspect: e.target.value as any })}
                      className="rounded-lg border border-slate-200 px-2 py-1"
                    >
                      <option value="4/3">4:3</option>
                      <option value="16/9">16:9</option>
                      <option value="1/1">1:1</option>
                    </select>
                  </div>
                )}
              </div>

              {/* Editable Services / Features / FAQ Items */}
              {(selectedSection.type === 'services' ||
                selectedSection.type === 'features' ||
                selectedSection.type === 'faq' ||
                (selectedSection.items && selectedSection.items.length > 0)) && (
                <div className="pt-2 border-t border-slate-100 space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="font-semibold">
                      {selectedSection.type === 'faq' ? 'FAQ Items' : 'Items'} ({selectedSection.items?.length || 0})
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        updateSection(selectedSection.id, {
                          items: [...(selectedSection.items || []), { title: 'New Item', description: '' }],
                        })
                      }
                      className="text-[#6657F5] font-semibold hover:underline"
                    >
                      + Add Item
                    </button>
                  </div>
                  <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                    {(selectedSection.items || []).map((item, i) => (
                      <div key={i} className="p-2 rounded-xl border border-slate-200 bg-[#F8FAFC] space-y-1.5">
                        <div className="flex items-center gap-1">
                          <input
                            type="text"
                            placeholder="Title"
                            value={item.title}
                            onChange={(e) => {
                              const next = [...(selectedSection.items || [])];
                              next[i] = { ...next[i], title: e.target.value };
                              updateSection(selectedSection.id, { items: next });
                            }}
                            className="flex-1 rounded-lg border border-slate-200 bg-white px-2 py-1"
                          />
                          <button
                            type="button"
                            aria-label={`Remove item ${i + 1}`}
                            onClick={() => {
                              const next = (selectedSection.items || []).filter((_, idx) => idx !== i);
                              updateSection(selectedSection.id, { items: next });
                            }}
                            className="p-1 text-slate-400 hover:text-rose-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <textarea
                          rows={2}
                          placeholder="Description"
                          value={item.description || ''}
                          onChange={(e) => {
                            const next = [...(selectedSection.items || [])];
                            next[i] = { ...next[i], description: e.target.value || undefined };
                            updateSection(selectedSection.id, { items: next });
                          }}
                          className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1"
                        />
                        {selectedSection.type === 'services' && (
                          <input
                            type="text"
                            placeholder="Price (optional, e.g. $95)"
                            value={item.price || ''}
                            onChange={(e) => {
                              const next = [...(selectedSection.items || [])];
                              next[i] = { ...next[i], price: e.target.value || undefined };
                              updateSection(selectedSection.id, { items: next });
                            }}
                            className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1"
                          />
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Editable Business Hours */}
              {(selectedSection.type === 'hours' || (selectedSection.hours && selectedSection.hours.length > 0)) && (
                <div className="pt-2 border-t border-slate-100 space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="font-semibold">Opening Hours</label>
                    <button
                      type="button"
                      onClick={() =>
                        updateSection(selectedSection.id, {
                          hours: [...(selectedSection.hours || []), { day: 'Saturday', hours: '10:00 AM – 2:00 PM' }],
                        })
                      }
                      className="text-[#6657F5] font-semibold hover:underline"
                    >
                      + Add Row
                    </button>
                  </div>
                  <div className="space-y-1.5">
                    {(selectedSection.hours || []).map((h, i) => (
                      <div key={i} className="flex items-center gap-1.5">
                        <input
                          type="text"
                          placeholder="Day"
                          value={h.day}
                          onChange={(e) => {
                            const next = [...(selectedSection.hours || [])];
                            next[i] = { ...next[i], day: e.target.value };
                            updateSection(selectedSection.id, { hours: next });
                          }}
                          className="w-24 rounded-lg border border-slate-200 px-2 py-1"
                        />
                        <input
                          type="text"
                          placeholder="Hours"
                          value={h.hours}
                          onChange={(e) => {
                            const next = [...(selectedSection.hours || [])];
                            next[i] = { ...next[i], hours: e.target.value };
                            updateSection(selectedSection.id, { hours: next });
                          }}
                          className="flex-1 rounded-lg border border-slate-200 px-2 py-1"
                        />
                        <button
                          type="button"
                          aria-label={`Remove hours row ${i + 1}`}
                          onClick={() => {
                            const next = (selectedSection.hours || []).filter((_, idx) => idx !== i);
                            updateSection(selectedSection.id, { hours: next });
                          }}
                          className="p-1 text-slate-400 hover:text-rose-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Editable Contact Details */}
              {(selectedSection.type === 'contact' || selectedSection.contact) && (
                <div className="pt-2 border-t border-slate-100 space-y-2">
                  <label className="block font-semibold">Contact Details</label>
                  <input
                    type="text"
                    placeholder="Phone"
                    value={selectedSection.contact?.phone || ''}
                    onChange={(e) =>
                      updateSection(selectedSection.id, {
                        contact: { ...selectedSection.contact, phone: e.target.value || undefined },
                      })
                    }
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5"
                  />
                  <input
                    type="email"
                    placeholder="Email"
                    value={selectedSection.contact?.email || ''}
                    onChange={(e) =>
                      updateSection(selectedSection.id, {
                        contact: { ...selectedSection.contact, email: e.target.value || undefined },
                      })
                    }
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5"
                  />
                  <input
                    type="text"
                    placeholder="Address"
                    value={selectedSection.contact?.address || ''}
                    onChange={(e) =>
                      updateSection(selectedSection.id, {
                        contact: { ...selectedSection.contact, address: e.target.value || undefined },
                      })
                    }
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5"
                  />
                  <input
                    type="text"
                    placeholder="Service Area"
                    value={selectedSection.contact?.serviceArea || ''}
                    onChange={(e) =>
                      updateSection(selectedSection.id, {
                        contact: { ...selectedSection.contact, serviceArea: e.target.value || undefined },
                      })
                    }
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5"
                  />
                </div>
              )}
            </div>
          )}

          {/* Theme Inspector */}
          {rightTab === 'theme' && (
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold mb-1">Primary Color</label>
                  <input
                    type="color"
                    value={theme.primaryColor}
                    onChange={(e) => pushHistoryAndApply({ theme: { ...theme, primaryColor: e.target.value } })}
                    className="w-full h-9 rounded-lg border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Secondary / Hero</label>
                  <input
                    type="color"
                    value={theme.secondaryColor}
                    onChange={(e) => pushHistoryAndApply({ theme: { ...theme, secondaryColor: e.target.value } })}
                    className="w-full h-9 rounded-lg border border-slate-200"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold mb-1">Heading Font</label>
                <select
                  value={theme.headingFont}
                  onChange={(e) => pushHistoryAndApply({ theme: { ...theme, headingFont: e.target.value as any } })}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2"
                >
                  <option value="Plus Jakarta Sans">Plus Jakarta Sans</option>
                  <option value="Inter">Inter</option>
                  <option value="Georgia">Georgia (Serif)</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">Corner Radius</label>
                <select
                  value={theme.borderRadius}
                  onChange={(e) => pushHistoryAndApply({ theme: { ...theme, borderRadius: e.target.value as any } })}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2"
                >
                  <option value="rounded">Rounded</option>
                  <option value="sharp">Sharp</option>
                  <option value="pill">Pill</option>
                </select>
              </div>
            </div>
          )}

          {/* Nav / Footer / SEO */}
          {rightTab === 'nav' && (
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">Navbar Business Name</label>
                <input
                  type="text"
                  value={siteData.navConfig?.businessName ?? siteData.siteTitle}
                  onChange={(e) =>
                    pushHistoryAndApply({
                      siteData: {
                        ...siteData,
                        navConfig: { ...siteData.navConfig, businessName: e.target.value },
                      },
                    })
                  }
                  className="w-full rounded-xl border border-slate-200 px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Navbar CTA Label</label>
                <input
                  type="text"
                  value={siteData.navConfig?.ctaLabel || ''}
                  onChange={(e) =>
                    pushHistoryAndApply({
                      siteData: {
                        ...siteData,
                        navConfig: { ...siteData.navConfig, ctaLabel: e.target.value },
                      },
                    })
                  }
                  placeholder="Book Appointment"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Footer Copyright Text</label>
                <input
                  type="text"
                  value={siteData.footerConfig?.copyrightText || ''}
                  onChange={(e) =>
                    pushHistoryAndApply({
                      siteData: {
                        ...siteData,
                        footerConfig: { ...siteData.footerConfig, copyrightText: e.target.value },
                      },
                    })
                  }
                  className="w-full rounded-xl border border-slate-200 px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">SEO Title</label>
                <input
                  type="text"
                  value={siteData.seo.title}
                  onChange={(e) =>
                    pushHistoryAndApply({
                      siteData: { ...siteData, seo: { ...siteData.seo, title: e.target.value } },
                    })
                  }
                  className="w-full rounded-xl border border-slate-200 px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">SEO Meta Description</label>
                <textarea
                  rows={2}
                  value={siteData.seo.description}
                  onChange={(e) =>
                    pushHistoryAndApply({
                      siteData: { ...siteData, seo: { ...siteData.seo, description: e.target.value } },
                    })
                  }
                  className="w-full rounded-xl border border-slate-200 px-3 py-2"
                />
              </div>

              {activePage && (
                <div className="pt-3 border-t border-slate-100 space-y-2.5">
                  <div className="font-bold text-[#080D1B] uppercase tracking-wider">
                    Active Page ({activePage.isHome ? 'Home' : `/${activePage.slug}`})
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Page Title</label>
                    <input
                      type="text"
                      value={activePage.title}
                      onChange={(e) => updateActivePageMeta({ title: e.target.value })}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2"
                    />
                  </div>
                  {!activePage.isHome && (
                    <div>
                      <label className="block font-semibold mb-1">Page Slug</label>
                      <input
                        type="text"
                        value={activePage.slug}
                        onChange={(e) => updateActivePageMeta({ slug: e.target.value })}
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono"
                      />
                    </div>
                  )}
                  <label className="flex items-center justify-between p-2.5 rounded-xl bg-[#F8FAFC] border border-slate-200 cursor-pointer">
                    <span className="font-semibold text-[#080D1B]">Show in Navigation</span>
                    <input
                      type="checkbox"
                      checked={activePage.showInNav}
                      onChange={(e) => updateActivePageMeta({ showInNav: e.target.checked })}
                      className="rounded border-slate-300 text-[#6657F5]"
                    />
                  </label>
                  <div>
                    <label className="block font-semibold mb-1">Page SEO Title</label>
                    <input
                      type="text"
                      value={activePage.seoTitle || ''}
                      onChange={(e) => updateActivePageMeta({ seoTitle: e.target.value })}
                      placeholder={siteData.seo.title}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Page SEO Description</label>
                    <textarea
                      rows={2}
                      value={activePage.seoDescription || ''}
                      onChange={(e) => updateActivePageMeta({ seoDescription: e.target.value })}
                      placeholder={siteData.seo.description}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Page Open Graph Image URL</label>
                    <input
                      type="text"
                      value={activePage.ogImageUrl || ''}
                      onChange={(e) => updateActivePageMeta({ ogImageUrl: e.target.value || null })}
                      placeholder="https://..."
                      className="w-full rounded-xl border border-slate-200 px-3 py-2"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* AI Receptionist Integration Toggle */}
          {rightTab === 'receptionist' && (
            <div className="space-y-4 text-xs">
              <div className="p-3.5 rounded-xl bg-[#F8FAFC] border border-slate-200 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-[#080D1B]">Website AI Receptionist</span>
                  <button
                    type="button"
                    onClick={() => pushHistoryAndApply({ receptionistEnabled: !receptionistEnabled })}
                    className={`px-3 py-1 rounded-full font-bold transition ${
                      receptionistEnabled
                        ? 'bg-[#6657F5] text-white'
                        : 'bg-slate-200 text-[#64748B]'
                    }`}
                  >
                    {receptionistEnabled ? 'ON' : 'OFF'}
                  </button>
                </div>
                <p className="text-[#64748B] leading-relaxed">
                  Controls whether your existing ONCEClic AI voice &amp; chat widget loads on this published website. Turning this off never disables your standalone hosted chat or booking links.
                </p>
              </div>

              {receptionistStatus && (
                <div className="p-3.5 rounded-xl border border-slate-200 space-y-2">
                  <div className="font-semibold text-[#080D1B]">
                    {receptionistStatus.configured
                      ? `Connected: ${receptionistStatus.aiEmployee?.name || 'Luna'}`
                      : 'No active AI Receptionist found'}
                  </div>
                  <div className="flex flex-col gap-1.5 pt-1">
                    <Link to={receptionistStatus.setupPath} className="text-[#6657F5] font-semibold hover:underline">
                      Configure Receptionist &amp; Widget &rarr;
                    </Link>
                    <a href={receptionistStatus.hostedChatPath} target="_blank" rel="noreferrer" className="text-[#6657F5] hover:underline">
                      Hosted Chat ({receptionistStatus.hostedChatPath})
                    </a>
                    <a href={receptionistStatus.publicBookingPath} target="_blank" rel="noreferrer" className="text-[#6657F5] hover:underline">
                      Public Booking ({receptionistStatus.publicBookingPath})
                    </a>
                  </div>
                </div>
              )}
            </div>
          )}
        </aside>
      </div>

      {/* Add Page Modal */}
      {showAddPageModal && (
        <div className="fixed inset-0 bg-[#080D1B]/60 z-50 flex items-center justify-center p-4">
          <form onSubmit={handleAddPage} className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <h3 className="text-base font-bold text-[#080D1B]">Add Website Page</h3>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">Page Title *</label>
                <input
                  type="text"
                  required
                  value={newPageTitle}
                  onChange={(e) => setNewPageTitle(e.target.value)}
                  placeholder="Services"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Slug (optional)</label>
                <input
                  type="text"
                  value={newPageSlug}
                  onChange={(e) => setNewPageSlug(e.target.value)}
                  placeholder="services"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowAddPageModal(false)} className="oc-btn-secondary-light px-4 py-2 text-xs">
                Cancel
              </button>
              <button type="submit" className="oc-btn-primary px-4 py-2 text-xs">Create Page</button>
            </div>
          </form>
        </div>
      )}

      {/* Revisions Modal */}
      {showRevisionsModal && (
        <div className="fixed inset-0 bg-[#080D1B]/60 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-xl max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#080D1B]">Revision History</h3>
              <button type="button" onClick={handleCreateSnapshot} className="oc-btn-primary px-3 py-1.5 text-xs">
                Save Snapshot
              </button>
            </div>
            <div className="space-y-2">
              {revisions.length === 0 ? (
                <p className="text-xs text-[#64748B]">No revisions saved yet.</p>
              ) : (
                revisions.map((rev) => (
                  <div key={rev.id} className="p-3 rounded-xl border border-slate-200 flex items-center justify-between text-xs">
                    <div>
                      <div className="font-bold text-[#080D1B]">
                        Revision #{rev.revisionNumber} ({rev.kind})
                      </div>
                      <div className="text-[#64748B]">{new Date(rev.createdAt).toLocaleString()}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRestoreRevision(rev)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 font-semibold"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Restore
                    </button>
                  </div>
                ))
              )}
            </div>
            <div className="flex justify-end">
              <button type="button" onClick={() => setShowRevisionsModal(false)} className="oc-btn-secondary-light px-4 py-2 text-xs">
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Media Library Modal */}
      {showMediaModal && (
        <div className="fixed inset-0 bg-[#080D1B]/60 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-6 space-y-4 shadow-xl max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#080D1B]">Organization Media Library</h3>
              <label className="oc-btn-primary px-3.5 py-2 text-xs cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>{uploadingAsset ? 'Uploading...' : 'Upload Image'}</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleUploadAssetFile(f);
                  }}
                />
              </label>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {assets.length === 0 ? (
                <p className="col-span-full text-xs text-[#64748B] py-6 text-center">
                  No uploaded images yet. Upload PNG, JPEG, WebP, or GIF files.
                </p>
              ) : (
                assets.map((a) => (
                  <div key={a.id} className="border border-slate-200 rounded-xl overflow-hidden text-xs">
                    <img src={a.publicUrl} alt={a.originalFilename} className="w-full h-28 object-cover" />
                    <div className="p-2 flex items-center justify-between gap-1">
                      <span className="truncate">{a.originalFilename}</span>
                      {selectedSection && (
                        <button
                          type="button"
                          onClick={() => {
                            updateSection(selectedSection.id, { imageUrl: a.publicUrl, imageAlt: a.altText || a.originalFilename });
                            setShowMediaModal(false);
                          }}
                          className="text-[#6657F5] font-bold shrink-0"
                        >
                          Use
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
            <div className="flex justify-end">
              <button type="button" onClick={() => setShowMediaModal(false)} className="oc-btn-secondary-light px-4 py-2 text-xs">
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Domains Modal */}
      {showDomainsModal && (
        <div className="fixed inset-0 bg-[#080D1B]/60 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-xl max-h-[85vh] overflow-y-auto">
            <h3 className="text-base font-bold text-[#080D1B]">Subdomain &amp; Custom Domains</h3>
            <div className="p-3 rounded-xl bg-[#F8FAFC] border border-slate-200 text-xs">
              <div className="font-semibold text-[#080D1B]">Free ONCEClic Subdomain</div>
              <div className="font-mono text-[#6657F5] mt-1">{website.slug}.onceclic.com</div>
            </div>

            <form onSubmit={handleAddDomain} className="flex gap-2">
              <input
                type="text"
                placeholder="www.yourbusiness.com"
                value={newDomainInput}
                onChange={(e) => setNewDomainInput(e.target.value)}
                className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-xs"
              />
              <button type="submit" className="oc-btn-primary px-4 py-2 text-xs">Add Domain</button>
            </form>

            <div className="space-y-2">
              {domains.map((d) => (
                <div key={d.id} className="p-3 rounded-xl border border-slate-200 text-xs space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-[#080D1B]">{d.domain}</span>
                    <Badge variant={d.verificationStatus === 'ACTIVE' ? 'success' : 'warning'}>
                      {d.verificationStatus}
                    </Badge>
                  </div>
                  {d.domainType === 'CUSTOM' && (
                    <div className="text-[11px] text-[#64748B]">
                      TXT Host: <code className="font-mono">_onceclic-verify.{d.domain}</code> &bull; Value:{' '}
                      <code className="font-mono">{d.verificationToken}</code>
                    </div>
                  )}
                  {d.domainType === 'CUSTOM' && (
                    <div className="flex gap-2 pt-1">
                      <button
                        type="button"
                        onClick={async () => {
                          if (!websiteId) return;
                          const updated = await api.verifyWebsiteDomain(websiteId, d.id);
                          setDomains((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
                        }}
                        className="text-[#6657F5] font-semibold hover:underline"
                      >
                        Verify DNS
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          if (!websiteId) return;
                          await api.removeWebsiteDomain(websiteId, d.id);
                          setDomains((prev) => prev.filter((x) => x.id !== d.id));
                        }}
                        className="text-rose-600 font-semibold hover:underline"
                      >
                        Remove
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
            <div className="flex justify-end">
              <button type="button" onClick={() => setShowDomainsModal(false)} className="oc-btn-secondary-light px-4 py-2 text-xs">
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
