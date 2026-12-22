import React, { useEffect, useState } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { PublishedWebsiteSnapshot } from '@onceclic/shared';
import { api } from '../api/client';
import { WebsiteRenderer } from '../components/WebsiteRenderer';
import { Loader2, Globe } from 'lucide-react';

export interface PublicWebsiteProps {
  hostMode?: boolean;
  hostname?: string;
}

function upsertMetaTag(attrName: 'name' | 'property', attrValue: string, content: string) {
  let el = document.querySelector(`meta[${attrName}="${attrValue}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attrName, attrValue);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertCanonicalLink(href: string) {
  let el = document.querySelector('link[rel="canonical"]');
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', 'canonical');
    document.head.appendChild(el);
  }
  el.setAttribute('href', href);
}

export const PublicWebsite: React.FC<PublicWebsiteProps> = ({ hostMode = false, hostname }) => {
  const { slug, '*': wildcardPath } = useParams<{ slug: string; '*': string }>();
  const location = useLocation();
  const [snapshot, setSnapshot] = useState<PublishedWebsiteSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [activeSlug, setActiveSlug] = useState<string>('/');

  const resolvedHost = hostname || (typeof window !== 'undefined' ? window.location.hostname : '');
  const requestedPath = hostMode
    ? location.pathname === '/' || !location.pathname
      ? '/'
      : `/${location.pathname.replace(/^\/+/, '').replace(/\/+$/, '')}`
    : wildcardPath
      ? `/${wildcardPath.replace(/^\/+/, '').replace(/\/+$/, '')}`
      : '/';

  useEffect(() => {
    if (!hostMode && !slug) {
      setNotFound(true);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setNotFound(false);

    const loader = hostMode
      ? api.getPublicSiteByHost(resolvedHost)
      : api.getPublicSiteBySlug(slug!);

    loader
      .then((data) => {
        if (cancelled) return;
        setSnapshot(data);
        setActiveSlug(requestedPath);
      })
      .catch(() => {
        if (!cancelled) setNotFound(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [hostMode, resolvedHost, slug, requestedPath]);

  const activePage = snapshot
    ? snapshot.pages.find((p) => {
        const normalized = p.isHome ? '/' : `/${p.slug.replace(/^\/+/, '')}`;
        return normalized === activeSlug;
      }) || snapshot.pages.find((p) => p.isHome) || snapshot.pages[0]
    : null;

  useEffect(() => {
    if (!snapshot || !activePage) return;
    const title = activePage.seoTitle || snapshot.siteData.seo?.title || snapshot.name;
    document.title = title;

    const desc = activePage.seoDescription || snapshot.siteData.seo?.description || '';
    upsertMetaTag('name', 'description', desc);

    const ogImage = activePage.ogImageUrl || snapshot.siteData.seo?.ogImageUrl;
    if (ogImage) {
      upsertMetaTag('property', 'og:image', ogImage);
    }

    const baseUrl =
      snapshot.canonicalBaseUrl ||
      (snapshot.primaryDomain ? `https://${snapshot.primaryDomain}` : `https://${snapshot.slug}.onceclic.com`);
    const pagePath = activePage.isHome ? '/' : `/${activePage.slug.replace(/^\/+/, '')}`;
    upsertCanonicalLink(`${baseUrl.replace(/\/$/, '')}${pagePath}`);
  }, [snapshot, activePage]);

  // Inject existing ONCEClic AI Receptionist widget ONLY when receptionistEnabled is true
  useEffect(() => {
    if (!snapshot || !snapshot.receptionistEnabled || !snapshot.organizationSlug) {
      return;
    }

    (window as any).ONCECLIC_CONFIG = { orgSlug: snapshot.organizationSlug };
    const existing = document.getElementById('onceclic-public-site-widget');
    if (existing) existing.remove();

    const script = document.createElement('script');
    script.id = 'onceclic-public-site-widget';
    script.src = '/widget.js';
    script.async = true;
    document.body.appendChild(script);

    return () => {
      script.remove();
      const container = document.getElementById('onceclic-widget-container');
      if (container) container.remove();
    };
  }, [snapshot]);

  const handleNavigatePage = (nextSlug: string) => {
    setActiveSlug(nextSlug);
    if (hostMode && typeof window !== 'undefined' && window.history?.pushState) {
      const targetPath = nextSlug === '/' ? '/' : `/${nextSlug.replace(/^\/+/, '')}`;
      window.history.pushState({}, '', targetPath);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-[#6657F5]" />
      </div>
    );
  }

  if (notFound || !snapshot || !activePage) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-3 shadow-sm">
          <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
            <Globe className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-bold text-[#080D1B]">Website Not Found</h1>
          <p className="text-sm text-[#64748B]">
            This website is either unpublished, unverified, or does not exist.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen" style={{ backgroundColor: snapshot.themeConfig.backgroundColor }}>
      <WebsiteRenderer
        siteData={snapshot.siteData}
        theme={snapshot.themeConfig}
        viewport="desktop"
        sectionsOverride={activePage.sections}
        pages={snapshot.pages}
        activePageSlug={activePage.isHome ? '/' : `/${activePage.slug.replace(/^\/+/, '')}`}
        onNavigatePage={handleNavigatePage}
        receptionistEnabled={snapshot.receptionistEnabled}
        organizationSlug={snapshot.organizationSlug}
        showBranding={snapshot.showBranding}
        isPublicLive
      />
    </div>
  );
};
